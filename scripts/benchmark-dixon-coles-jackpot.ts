// Replay the repository's frozen 374-fixture sample using season and jackpot history.
import {readFileSync, readdirSync} from "node:fs";
import {canonicalTeam} from "../src/lib/teamRegistry";
import {predictDixonColes, type SeasonHistoryRow, type PredictorMarket} from "../src/lib/dixonColes";
import {predictMatch} from "../src/lib/predictions";
import type {Match, MatchPrediction} from "../src/lib/types";
import type {SeasonMatch} from "../src/lib/seasonTypes";

const key = (date: string, home: string, away: string) => `${date}|${canonicalTeam(home)}|${canonicalTeam(away)}`;
const matches: Match[] = [];
for (const bookmaker of ["betika", "mozzart", "sportpesa"] as const) {
  for (const file of readdirSync(`data/processed/${bookmaker}`).filter(f => f.endsWith(".json"))) {
    const rows = JSON.parse(readFileSync(`data/processed/${bookmaker}/${file}`, "utf8"));
    for (const [i, row] of rows.entries()) {
      const score = /^(\d+)-(\d+)$/.exec(row.score || "");
      matches.push({...row, id: `${file}:${i}`, bookmaker, jackpot: file, position: 1,
        source_file: file, jackpot_event_id: row.date, home_goals: score ? +score[1] : null,
        away_goals: score ? +score[2] : null, total_goals: score ? +score[1] + +score[2] : null} as Match);
    }
  }
}
const byKey = new Map<string, Match>();
for (const m of matches) if (m.date && !byKey.has(key(m.date, m.home_team, m.away_team)))
  byKey.set(key(m.date, m.home_team, m.away_team), m);
const history: SeasonHistoryRow[] = [];
const markets = new Map<string, PredictorMarket>();
for (const folder of readdirSync("data/processed/seasons", {withFileTypes: true}).filter(f => f.isDirectory())) {
  const dir = `data/processed/seasons/${folder.name}`;
  for (const file of readdirSync(dir).filter(f => /^\d{4}-\d{4}\.json$/.test(f))) {
    for (const m of JSON.parse(readFileSync(`${dir}/${file}`, "utf8")) as SeasonMatch[]) {
      if (m.home_goals !== null && m.away_goals !== null && m.result)
        history.push([m.date, m.home_team, m.away_team, m.league, m.home_goals, m.away_goals]);
      if ([m.odds?.home, m.odds?.draw, m.odds?.away].every(v => typeof v === "number" && Number.isFinite(v) && v > 1))
        markets.set(key(m.date, m.home_team, m.away_team), m.odds);
    }
  }
}
type Target = {key: string; score: string; result: "home" | "draw" | "away"; hasMarket: boolean};
const frozen = JSON.parse(readFileSync("data/processed/validation/jackpot-original-sample.json", "utf8")).fixtures as Target[];
const outcomes = ["home", "draw", "away"] as const;
type Forecast = {prob: Record<typeof outcomes[number], number>; scores?: string[]; goals?: [number, number]};
function convert(p: MatchPrediction): Forecast {
  return {prob: {home: p.homeProb / 100, draw: p.drawProb / 100, away: p.awayProb / 100},
    scores: p.mostLikelyScores.map(s => s.score), goals: [p.expectedHomeGoals, p.expectedAwayGoals]};
}
type Totals = {n: number; correct: number; exact: number; top3: number; scoreN: number; loss: number; brier: number; mae: number; goalN: number};
const totals = new Map<string, Totals>();
function record(name: string, t: Target, f: Forecast) {
  const s = totals.get(name) || {n: 0, correct: 0, exact: 0, top3: 0, scoreN: 0, loss: 0, brier: 0, mae: 0, goalN: 0};
  s.n++;
  const pick = outcomes.reduce((a, b) => f.prob[b] > f.prob[a] ? b : a);
  s.correct += Number(pick === t.result);
  s.loss -= Math.log(Math.max(1e-12, f.prob[t.result]));
  for (const o of outcomes) s.brier += (f.prob[o] - Number(o === t.result)) ** 2;
  if (f.scores) {
    s.scoreN++; s.exact += Number(f.scores[0] === t.score); s.top3 += Number(f.scores.slice(0, 3).includes(t.score));
  }
  if (f.goals) {
    const [h, a] = t.score.split("-").map(Number);
    s.goalN++; s.mae += (Math.abs(h - f.goals[0]) + Math.abs(a - f.goals[1])) / 2;
  }
  totals.set(name, s);
}
for (const t of frozen) {
  const m = byKey.get(t.key), odds = markets.get(t.key);
  if (!m || m.score !== t.score || m.result !== t.result || !!odds !== t.hasMarket)
    throw new Error(`Frozen fixture changed: ${t.key}`);
  const meta = {kickOffTime: `${m.date}T00:00:00Z`};
  const dc = predictDixonColes(matches, history, m.home_team, m.away_team, meta);
  const original = predictMatch(matches, m.home_team, m.away_team, 1, [], meta);
  record("all / Dixon-Coles", t, convert(dc));
  record("all / original", t, convert(original));
  record("all / independent Poisson", t, convert(predictDixonColes(matches, history, m.home_team, m.away_team, meta, 1, {independent: true})));
  if (odds) {
    record("matched-market / Dixon-Coles", t, convert(predictDixonColes(matches, history, m.home_team, m.away_team, {...meta, odds})));
    record("matched-market / original", t, convert(predictMatch(matches, m.home_team, m.away_team, 1, [],
      {...meta, odds: {home: odds.home!, draw: odds.draw!, away: odds.away!}})));
    const h = 1 / odds.home!, d = 1 / odds.draw!, a = 1 / odds.away!, sum = h + d + a;
    record("matched-market / market only", t, {prob: {home: h / sum, draw: d / sum, away: a / sum}});
  }
}
const pct = (n: number, d: number) => +(100 * n / d).toFixed(2);
const baseline = frozen.filter(t => t.score === "1-1").length;
console.log(JSON.stringify({sample: "frozen jackpot original", embargoDays: 2,
  constantScoreBaseline: {score: "1-1", correct: baseline, n: frozen.length, accuracy: pct(baseline, frozen.length)}, report: Object.fromEntries(
  [...totals].map(([name, s]) => [name, {n: s.n, accuracy1X2: pct(s.correct, s.n),
    exactScore: s.scoreN ? pct(s.exact, s.scoreN) : null, topThree: s.scoreN ? pct(s.top3, s.scoreN) : null,
    logLoss: +(s.loss / s.n).toFixed(4), brier: +(s.brier / s.n).toFixed(4),
    goalMAE: s.goalN ? +(s.mae / s.goalN).toFixed(4) : null}])
)}, null, 2));
