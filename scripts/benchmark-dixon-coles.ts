// Chronological season replay. Usage: bun scripts/benchmark-dixon-coles.ts [folder] [season]
import {readFileSync, readdirSync} from "node:fs";
import {predictDixonColes, type SeasonHistoryRow} from "../src/lib/dixonColes";
import {predictMatch} from "../src/lib/predictions";
import type {Match, MatchPrediction} from "../src/lib/types";
import type {SeasonMatch} from "../src/lib/seasonTypes";

const competition = process.argv[2] || "premier_league";
const season = process.argv[3] || "2025-2026";
if (!/^[a-z0-9_]+$/.test(competition) || !/^\d{4}-\d{4}$/.test(season)) {
  throw new Error("Expected a competition folder and season, e.g. premier_league 2025-2026");
}
const dir = `data/processed/seasons/${competition}`;
const rows: SeasonMatch[] = readdirSync(dir).filter(f => /^\d{4}-\d{4}\.json$/.test(f)).sort()
  .flatMap(f => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as SeasonMatch[])
  .filter(m => m.result && m.home_goals !== null && m.away_goals !== null);
const history: SeasonHistoryRow[] = rows.map(m => [m.date, m.home_team, m.away_team, m.league, m.home_goals!, m.away_goals!]);
const legacyHistory: Match[] = rows.map((m, i) => ({
  id: String(i), date: m.date, home_team: m.home_team, away_team: m.away_team, league: m.league,
  score: m.score, home_goals: m.home_goals, away_goals: m.away_goals, total_goals: m.total_goals,
  result: m.result, odds: null, bookmaker: "betika", jackpot: "season replay", position: 1,
  jackpot_event_id: m.date, source_file: competition
}));
const targets = rows.filter(m => m.season === season);
if (!targets.length) throw new Error("No decided matches in requested season");
const outcomes = ["home", "draw", "away"] as const;
type Outcome = typeof outcomes[number];
type Forecast = {prob: Record<Outcome, number>; scores?: string[]; goals?: [number, number]};
function fromPrediction(p: MatchPrediction): Forecast {
  return {prob: {home: p.homeProb / 100, draw: p.drawProb / 100, away: p.awayProb / 100},
    scores: p.mostLikelyScores.map(s => s.score), goals: [p.expectedHomeGoals, p.expectedAwayGoals]};
}
type Stats = {n: number; correct: number; scoreN: number; exact: number; top3: number; log: number; brier: number; goalN: number; mae: number};
const stats = new Map<string, Stats>();
function record(name: string, m: SeasonMatch, f: Forecast) {
  const s = stats.get(name) || {n: 0, correct: 0, scoreN: 0, exact: 0, top3: 0, log: 0, brier: 0, goalN: 0, mae: 0};
  const actual = m.result!;
  const pick = outcomes.reduce((a, b) => f.prob[b] > f.prob[a] ? b : a);
  s.n++; s.correct += Number(pick === actual);
  s.log -= Math.log(Math.max(1e-12, f.prob[actual]));
  for (const o of outcomes) s.brier += (f.prob[o] - Number(o === actual)) ** 2;
  if (f.scores) {
    s.scoreN++; s.exact += Number(f.scores[0] === m.score);
    s.top3 += Number(f.scores.slice(0, 3).includes(m.score!));
  }
  if (f.goals) {
    s.goalN++; s.mae += (Math.abs(f.goals[0] - m.home_goals!) + Math.abs(f.goals[1] - m.away_goals!)) / 2;
  }
  stats.set(name, s);
}

let marketCount = 0;
for (const m of targets) {
  const meta = {kickOffTime: `${m.date}T00:00:00Z`, league: m.league};
  const odds = m.odds;
  const valid = [odds?.home, odds?.draw, odds?.away].every(v => typeof v === "number" && Number.isFinite(v) && v > 1);
  const cohort = valid ? "matched-market" : "no-market";
  const dc = predictDixonColes([], history, m.home_team, m.away_team, meta);
  const independent = predictDixonColes([], history, m.home_team, m.away_team, meta, 1, {independent: true});
  const legacy = predictMatch(legacyHistory, m.home_team, m.away_team, 1, [], meta);
  record("all / Dixon-Coles", m, fromPrediction(dc));
  record("all / independent Poisson", m, fromPrediction(independent));
  record("all / original", m, fromPrediction(legacy));
  record("all / 1-1 score baseline", m, {prob: {home: 0, draw: 1, away: 0}, scores: ["1-1"]});
  if (valid) {
    marketCount++;
    const h = 1 / odds.home!, d = 1 / odds.draw!, a = 1 / odds.away!, sum = h + d + a;
    record(`${cohort} / market only`, m, {prob: {home: h / sum, draw: d / sum, away: a / sum}});
    record(`${cohort} / Dixon-Coles uncalibrated`, m, fromPrediction(dc));
    record(`${cohort} / Dixon-Coles calibrated`, m, fromPrediction(predictDixonColes([], history, m.home_team, m.away_team, {...meta, odds})));
    record(`${cohort} / original with market`, m, fromPrediction(predictMatch(legacyHistory, m.home_team, m.away_team, 1, [], {...meta, odds: {home: odds.home!, draw: odds.draw!, away: odds.away!}})));
    record(`${cohort} / 1-1 score baseline`, m, {prob: {home: 0, draw: 1, away: 0}, scores: ["1-1"]});
  }
}
const pct = (n: number, total: number) => +(100 * n / total).toFixed(2);
const report = Object.fromEntries([...stats].map(([name, s]) => [name, {
  n: s.n,
  accuracy1X2: name.includes("score baseline") ? null : pct(s.correct, s.n),
  exactScore: s.scoreN ? pct(s.exact, s.scoreN) : null,
  topThree: s.scoreN && !name.includes("score baseline") ? pct(s.top3, s.scoreN) : null,
  logLoss: name.includes("score baseline") ? null : +(s.log / s.n).toFixed(4),
  brier: name.includes("score baseline") ? null : +(s.brier / s.n).toFixed(4),
  goalMAE: s.goalN ? +(s.mae / s.goalN).toFixed(4) : null
}]));
console.log(JSON.stringify({competition, season, embargoDays: 2, targets: targets.length, marketCount,
  training: "Season results strictly before kickoff minus two days; no jackpot rows", report}, null, 2));
