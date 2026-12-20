import { canonicalTeam } from "./teamRegistry";
import type { Match, MatchPrediction, ScoreProbability } from "./types";

export type SeasonHistoryRow = [date: string, home: string, away: string, league: string, homeGoals: number, awayGoals: number];
type Outcome = "home" | "draw" | "away";
type Distribution = Record<Outcome, number>;
type Game = { day: number; date: string; home: string; away: string; league: string; hg: number; ag: number };
type Index = { leagues: Map<string, Game[]>; teams: Map<string, Game[]>; fits: Map<string, Fit> };
type Fit = { homeBase: number; awayBase: number; attack: Map<string, number>; defense: Map<string, number>; rho: number; counts: Map<string, number> };
export type PredictorMarket = { home?: number | null; draw?: number | null; away?: number | null };

const DAY = 86400000;
const ids = new Map<string, string>();
function club(name: string) {
  let id = ids.get(name);
  if (id === undefined) { id = canonicalTeam(name); ids.set(name, id); }
  return id;
}
const outcomes: Outcome[] = ["home", "draw", "away"];
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const result = (h: number, a: number): Outcome => h > a ? "home" : h < a ? "away" : "draw";
const rounded = (n: number) => +n.toFixed(2);
const cache = new WeakMap<Match[], WeakMap<SeasonHistoryRow[], Index>>();

function indexHistory(matches: Match[], seasons: SeasonHistoryRow[]): Index {
  let bySeason = cache.get(matches);
  if (!bySeason) { bySeason = new WeakMap(); cache.set(matches, bySeason); }
  const cached = bySeason.get(seasons);
  if (cached) return cached;
  const index: Index = { leagues: new Map(), teams: new Map(), fits: new Map() };
  const fixtures = new Map<string, Game>();
  function add(date: string | null, homeName: string, awayName: string, league: string | null, hg: number | null, ag: number | null) {
    if (!date || !homeName || !awayName || hg === null || ag === null ||
        !Number.isInteger(hg) || !Number.isInteger(ag) || hg < 0 || ag < 0) return;
    const day = Date.parse(date.slice(0, 10));
    const home = club(homeName), away = club(awayName);
    if (!Number.isFinite(day) || home === away) return;
    // Season fixtures take precedence over ticket dates and duplicate extracts.
    for (let offset = -2; offset <= 2; offset++) {
      const key = `${day + offset * DAY}|${home}|${away}`;
      const existing = fixtures.get(key);
      if (existing && (offset === 0 || (existing.hg === hg && existing.ag === ag))) return;
    }
    fixtures.set(`${day}|${home}|${away}`, {day, date: date.slice(0, 10), home, away, league: league || "", hg, ag});
  }
  for (const [date, home, away, league, hg, ag] of seasons) add(date, home, away, league, hg, ag);
  for (const m of matches) add(m.date, m.home_team, m.away_team, m.league, m.home_goals, m.away_goals);
  for (const game of fixtures.values()) {
    if (game.league) {
      const games = index.leagues.get(game.league) || [];
      games.push(game); index.leagues.set(game.league, games);
    }
    for (const id of [game.home, game.away]) {
      const games = index.teams.get(id) || [];
      games.push(game); index.teams.set(id, games);
    }
  }
  bySeason.set(seasons, index);
  return index;
}

/** Dixon–Coles low-score correction. The caller bounds rho to keep all cells positive. */
export function dcTau(x: number, y: number, home: number, away: number, rho: number) {
  if (x === 0 && y === 0) return 1 - home * away * rho;
  if (x === 0 && y === 1) return 1 + home * rho;
  if (x === 1 && y === 0) return 1 + away * rho;
  if (x === 1 && y === 1) return 1 - rho;
  return 1;
}
function safeRho(home: number, away: number, rho: number) {
  return clamp(rho, Math.max(-0.99 / home, -0.99 / away), Math.min(0.99, 0.99 / (home * away)));
}
export function dcScoreMatrix(home: number, away: number, rho: number, maxGoals = 12) {
  home = clamp(Number.isFinite(home) ? home : 1.35, 0.1, 5);
  away = clamp(Number.isFinite(away) ? away : 1.1, 0.1, 5);
  rho = safeRho(home, away, Number.isFinite(rho) ? rho : 0);
  const hp = [Math.exp(-home)], ap = [Math.exp(-away)];
  for (let i = 1; i <= maxGoals; i++) { hp.push(hp[i - 1] * home / i); ap.push(ap[i - 1] * away / i); }
  const scores: ScoreProbability[] = [];
  const probs: Distribution = {home: 0, draw: 0, away: 0};
  let sum = 0;
  for (let h = 0; h <= maxGoals; h++) for (let a = 0; a <= maxGoals; a++) {
    const p = hp[h] * ap[a] * dcTau(h, a, home, away, rho);
    scores.push({score: `${h}-${a}`, homeGoals: h, awayGoals: a, probability: p});
    probs[result(h, a)] += p; sum += p;
  }
  for (const cell of scores) cell.probability /= sum;
  for (const o of outcomes) probs[o] /= sum;
  scores.sort((a, b) => b.probability - a.probability);
  return {scores, probs};
}

function fitModel(games: Game[], day: number): Fit {
  const weighted = games.filter(g => g.day < day && day - g.day <= 1095 * DAY)
    .map(g => ({g, w: 2 ** (-(day - g.day) / (365 * DAY))}));
  let weight = 0, hg = 0, ag = 0;
  for (const {g, w} of weighted) { weight += w; hg += w * g.hg; ag += w * g.ag; }
  const homeBase = clamp((hg + 20 * 1.35) / (weight + 20), 0.6, 2.8);
  const awayBase = clamp((ag + 20 * 1.1) / (weight + 20), 0.5, 2.6);
  const attack = new Map<string, number>(), defense = new Map<string, number>(), counts = new Map<string, number>();
  for (const {g, w} of weighted) for (const id of [g.home, g.away]) {
    attack.set(id, 1); defense.set(id, 1); counts.set(id, (counts.get(id) || 0) + w);
  }
  // Alternating penalized Poisson updates adjust each rate for the opponent.
  // Six prior matches on each side stabilize promoted and sparsely observed clubs.
  const prior = 6;
  for (let iteration = 0; iteration < 12; iteration++) {
    const attackStats = new Map<string, [number, number]>();
    const defenseStats = new Map<string, [number, number]>();
    const accumulate = (map: Map<string, [number, number]>, id: string, goals: number, exposure: number) => {
      const s = map.get(id) || [prior, prior];
      s[0] += goals; s[1] += exposure; map.set(id, s);
    };
    for (const {g, w} of weighted) {
      accumulate(attackStats, g.home, w * g.hg, w * homeBase * defense.get(g.away)!);
      accumulate(attackStats, g.away, w * g.ag, w * awayBase * defense.get(g.home)!);
    }
    for (const [id, [goals, exposure]] of attackStats) attack.set(id, clamp(goals / exposure, 0.25, 4));
    for (const {g, w} of weighted) {
      accumulate(defenseStats, g.away, w * g.hg, w * homeBase * attack.get(g.home)!);
      accumulate(defenseStats, g.home, w * g.ag, w * awayBase * attack.get(g.away)!);
    }
    for (const [id, [goals, exposure]] of defenseStats) defense.set(id, clamp(goals / exposure, 0.25, 4));
  }
  // Estimate the low-score dependence from the same past fixtures, shrunk to zero.
  let rho = 0, best = -Infinity;
  const low = weighted.filter(({g}) => g.hg <= 1 && g.ag <= 1).map(({g, w}) => ({
    g, w, h: clamp(homeBase * attack.get(g.home)! * defense.get(g.away)!, 0.1, 5),
    a: clamp(awayBase * attack.get(g.away)! * defense.get(g.home)!, 0.1, 5)
  }));
  for (let step = -15; step <= 10; step++) {
    const candidate = step / 100;
    let likelihood = -20 * candidate * candidate;
    for (const {g, w, h, a} of low) likelihood += w * Math.log(dcTau(g.hg, g.ag, h, a, safeRho(h, a, candidate)));
    if (likelihood > best) { best = likelihood; rho = candidate; }
  }
  return {homeBase, awayBase, attack, defense, rho, counts};
}

function marketDistribution(odds?: PredictorMarket): Distribution | undefined {
  if (!odds || ![odds.home, odds.draw, odds.away].every(v => typeof v === "number" && Number.isFinite(v) && v > 1)) return;
  const h = 1 / odds.home!, d = 1 / odds.draw!, a = 1 / odds.away!, total = h + d + a;
  return {home: h / total, draw: d / total, away: a / total};
}

/** Adjust scoring rates toward the de-vigged market, penalizing large changes. */
function calibrate(home: number, away: number, rho: number, market: Distribution) {
  const baseH = home, baseA = away;
  function loss(h: number, a: number) {
    // A small grid is sufficient for the three outcome probabilities.
    const p = dcScoreMatrix(h, a, rho, 10).probs;
    return outcomes.reduce((s, o) => s + market[o] * Math.log(market[o] / Math.max(1e-12, p[o])), 0)
      + 0.08 * (Math.log(h / baseH) ** 2 + Math.log(a / baseA) ** 2);
  }
  let best = loss(home, away);
  for (const step of [0.24, 0.12, 0.06, 0.03]) {
    for (let iteration = 0; iteration < 4; iteration++) {
      let changed = false;
      for (const [dh, da] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const h = clamp(home * Math.exp(dh), 0.2, 4.5), a = clamp(away * Math.exp(da), 0.2, 4.5);
        const score = loss(h, a);
        if (score < best - 1e-9) { home = h; away = a; best = score; changed = true; }
      }
      if (!changed) break;
    }
  }
  return {home, away};
}

export function predictDixonColes(matches: Match[], seasons: SeasonHistoryRow[], homeTeam: string, awayTeam: string,
  meta: {kickOffTime?: string; odds?: PredictorMarket; league?: string; tournament?: string; country?: string} = {}, position = 1, options: {independent?: boolean} = {}): MatchPrediction {
  const index = indexHistory(matches, seasons);
  const requested = meta.kickOffTime?.slice(0, 10);
  const date = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) && Number.isFinite(Date.parse(requested))
    ? requested : new Date().toISOString().slice(0, 10);
  // Ticket dates can precede kickoff. Apply a two-day embargo to all sources.
  const day = Date.parse(date) - 2 * DAY;
  const homeId = club(homeTeam), awayId = club(awayTeam);
  const eligible = (g: Game) => g.day < day && day - g.day <= 1095 * DAY;
  let league = meta.league && index.leagues.has(meta.league) ? meta.league : "";
  if (!league) {
    const votes = new Map<string, number>();
    for (const id of [homeId, awayId]) {
      const teamVotes = new Map<string, number>();
      for (const g of index.teams.get(id) || []) if (eligible(g) && g.league) {
        teamVotes.set(g.league, (teamVotes.get(g.league) || 0) + 2 ** (-(day - g.day) / (365 * DAY)));
      }
      for (const [key, value] of teamVotes) votes.set(key, (votes.get(key) || 0) + value);
    }
    league = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "";
  }
  const cacheKey = league ? `${league}|${day}` : `unknown|${homeId}|${awayId}|${day}`;
  let fit = index.fits.get(cacheKey);
  if (!fit) {
    const games = league ? index.leagues.get(league) || [] :
      [...new Set([...(index.teams.get(homeId) || []), ...(index.teams.get(awayId) || [])])];
    fit = fitModel(games, day);
    if (index.fits.size >= 512) index.fits.delete(index.fits.keys().next().value!);
    index.fits.set(cacheKey, fit);
  }
  const rateH = clamp(fit.homeBase * (fit.attack.get(homeId) || 1) * (fit.defense.get(awayId) || 1), 0.2, 4.5);
  const rateA = clamp(fit.awayBase * (fit.attack.get(awayId) || 1) * (fit.defense.get(homeId) || 1), 0.2, 4.5);
  const rho = options.independent ? 0 : fit.rho;
  const market = marketDistribution(meta.odds);
  const rates = market ? calibrate(rateH, rateA, rho, market) : {home: rateH, away: rateA};
  const {scores, probs} = dcScoreMatrix(rates.home, rates.away, rho);
  const pick = outcomes.reduce((a, b) => probs[b] > probs[a] ? b : a);
  const sorted = Object.values(probs).sort((a, b) => b - a);
  const h2hMatchesCount = (index.teams.get(homeId) || []).filter(g =>
    eligible(g) && (g.home === awayId || g.away === awayId)).length;
  const evidence = Math.min(fit.counts.get(homeId) || 0, fit.counts.get(awayId) || 0);
  const confidence = (market || evidence >= 5) && sorted[0] >= 0.6 && sorted[0] - sorted[1] >= 0.2 ? "High"
    : (market || evidence >= 5) && sorted[0] >= 0.45 && sorted[0] - sorted[1] >= 0.1 ? "Medium" : "Low";
  return {
    position, homeTeam, awayTeam, homeProb: rounded(probs.home * 100), drawProb: rounded(probs.draw * 100),
    awayProb: rounded(probs.away * 100), predictedResult: pick, confidence,
    expectedHomeGoals: rounded(rates.home), expectedAwayGoals: rounded(rates.away),
    totalExpectedGoals: rounded(rates.home + rates.away),
    mostLikelyScores: scores.slice(0, 5).map(s => ({...s, probability: rounded(s.probability * 100)})),
    h2hMatchesCount, positionSampleSize: 0,
    signals: [
      {label: "Dixon–Coles", detail: `Time-weighted attack and defence in ${league || "the default league prior"}. Effective team samples ${(fit.counts.get(homeId) || 0).toFixed(1)} and ${(fit.counts.get(awayId) || 0).toFixed(1)}. Low-score correction rho ${rho.toFixed(2)}.`, impact: pick},
      ...(market ? [{label: "Market calibration", detail: "Scoring rates adjusted toward margin-free 1X2 prices.", impact: pick}] : []),
    ],
    bookmakerOdds: meta.odds ? {home: meta.odds.home ?? undefined, draw: meta.odds.draw ?? undefined, away: meta.odds.away ?? undefined} : undefined,
    tournament: meta.tournament, country: meta.country, kickOffTime: meta.kickOffTime,
  };
}
