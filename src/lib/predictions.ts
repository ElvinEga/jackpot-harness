import type { Match, MatchPrediction, ScoreProbability, PositionStat } from "./types";
import { eloProbabilities, type OutcomeProbabilities } from "./jackpotElo";
import { canonicalTeam as canonicalId } from "./teamRegistry";

const clubIds = new Map<string, string>();
function canonicalTeam(name: string): string {
  let id = clubIds.get(name);
  if (id === undefined) { id = canonicalId(name); clubIds.set(name, id); }
  return id;
}

type Outcome = "home" | "draw" | "away";
type Distribution = Record<Outcome, number>;
// One global recipe selected against the full year, frozen original sample,
// duplicate sensitivity cohorts, and the earlier 2025 development period.
const MARKET_WEIGHT = 0.7;
const H2H_WEIGHT = 1 / 8;
const outcomes: Outcome[] = ["home", "draw", "away"];
const round = (n: number) => Number(n.toFixed(2));
const winner = (p: Distribution): Outcome => outcomes.reduce((a, b) => p[b] > p[a] ? b : a);
const outcome = (h: number, a: number): Outcome => h > a ? "home" : h < a ? "away" : "draw";

export function poissonProbability(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

export function calculateScoreProbabilities(expectedHomeGoals: number, expectedAwayGoals: number, maxGoals = 12) {
  const scores: ScoreProbability[] = [];
  const sums: Distribution = { home: 0, draw: 0, away: 0 };
  let total = 0;
  for (let h = 0; h <= maxGoals; h++) {
    for (let a = 0; a <= maxGoals; a++) {
      const probability = poissonProbability(h, expectedHomeGoals) * poissonProbability(a, expectedAwayGoals);
      scores.push({ score: `${h}-${a}`, homeGoals: h, awayGoals: a, probability });
      sums[outcome(h, a)] += probability;
      total += probability;
    }
  }
  // Preserve precision until display: rounding cells first can change their ranking.
  for (const s of scores) s.probability = 100 * s.probability / total;
  scores.sort((a, b) => b.probability - a.probability);
  return { scores, homeProb: sums.home / total * 100, drawProb: sums.draw / total * 100, awayProb: sums.away / total * 100 };
}

// Cache immutable React inputs, not individual predictions. Cross-product extracts
// are evidence of the same fixture, rather than additional observations.
const historyCache = new WeakMap<Match[], Match[]>();
function cleanHistory(matches: Match[]): Match[] {
  const cached = historyCache.get(matches);
  if (cached) return cached;
  const seen = new Set<string>();
  const history = matches.filter(m => {
    if (!m.date || !m.home_team || !m.away_team || !outcomes.includes(m.result as Outcome)) return false;
    const key = `${m.date}|${canonicalTeam(m.home_team)}|${canonicalTeam(m.away_team)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => b.date!.localeCompare(a.date!));
  historyCache.set(matches, history);
  return history;
}

const hasGoals = (m: Match) => Number.isFinite(m.home_goals) && Number.isFinite(m.away_goals)
  && m.home_goals! >= 0 && m.away_goals! >= 0;

export function evaluateMatch(
  matches: Match[], homeTeam: string, awayTeam: string, position = 1, positionStats?: PositionStat[],
  fixtureMeta?: { odds?: { home?: number; draw?: number; away?: number }; tournament?: string; country?: string; kickOffTime?: string }
) {
  const cutoff = fixtureMeta?.kickOffTime && /^\d{4}-\d{2}-\d{2}/.test(fixtureMeta.kickOffTime) && Number.isFinite(Date.parse(fixtureMeta.kickOffTime))
    ? fixtureMeta.kickOffTime.slice(0, 10) : undefined;
  // Jackpot ticket dates can differ from kickoff by a day. Exclude the two
  // preceding dates as well as target-day results to avoid observing the target.
  const trainingCutoff = cutoff ? new Date(Date.parse(cutoff) - 2 * 86400000).toISOString().slice(0, 10) : undefined;
  const history = cleanHistory(matches).filter(m => !trainingCutoff || m.date! < trainingCutoff);
  const homeId = canonicalTeam(homeTeam);
  const awayId = canonicalTeam(awayTeam);
  const isTeam = (m: Match, id: string) => canonicalTeam(m.home_team) === id || canonicalTeam(m.away_team) === id;
  const homeHistory = history.filter(m => isTeam(m, homeId));
  const awayHistory = history.filter(m => isTeam(m, awayId));
  const h2h = homeHistory.filter(m => isTeam(m, awayId)).slice(0, 10);
  const signals: MatchPrediction["signals"] = [];

  // A competition's goal environment is more informative than a fixed 2.4-goal
  // prior. Sparse competitions borrow strength from the wider dataset.
  const scored = history.filter(hasGoals);
  const avg = (rows: Match[], home: boolean, prior: number, strength: number) =>
    (rows.reduce((s, m) => s + (home ? m.home_goals! : m.away_goals!), 0) + prior * strength) / (rows.length + strength);
  const globalHome = avg(scored, true, 1.35, 30);
  const globalAway = avg(scored, false, 1.1, 30);
  const league = homeHistory.find(m => m.league && awayHistory.some(a => a.league === m.league))?.league;
  const leagueRows = league ? scored.filter(m => m.league === league) : [];
  const baseHome = avg(leagueRows, true, globalHome, 40);
  const baseAway = avg(leagueRows, false, globalAway, 40);
  const reference = Date.parse(cutoff || history[0]?.date || '2000-01-01');

  function strength(rows: Match[], id: string, venue: boolean) {
    let weight = 0, attack = 0, defense = 0;
    for (const m of rows.filter(hasGoals).slice(0, 20)) {
      const home = canonicalTeam(m.home_team) === id;
      const days = Math.max(0, (reference - Date.parse(m.date!)) / 86400000);
      const w = Math.pow(0.5, days / 180) * (home === venue ? 1 : 0.4);
      weight += w;
      attack += w * (home ? m.home_goals! / baseHome : m.away_goals! / baseAway);
      defense += w * (home ? m.away_goals! / baseAway : m.home_goals! / baseHome);
    }
    // Eight equivalent games of prior prevent a short run or missing goal counts
    // from making a team look unbeatable or unable to score.
    return { attack: (attack + 8) / (weight + 8), defense: (defense + 8) / (weight + 8), weight };
  }
  const h = strength(homeHistory, homeId, true);
  const a = strength(awayHistory, awayId, false);
  const lambdaHome = Math.max(0.2, Math.min(4.5, baseHome * h.attack * a.defense));
  const lambdaAway = Math.max(0.2, Math.min(4.5, baseAway * a.attack * h.defense));
  const poisson = calculateScoreProbabilities(lambdaHome, lambdaAway);
  const probs: Distribution = {home: poisson.homeProb / 100, draw: poisson.drawProb / 100, away: poisson.awayProb / 100};
  const evidence: {goal: OutcomeProbabilities; form: OutcomeProbabilities; elo: OutcomeProbabilities;
    h2h?: OutcomeProbabilities; market?: OutcomeProbabilities; lambdaHome: number; lambdaAway: number} = {
    goal: {...probs}, form: {...probs}, elo: eloProbabilities(cleanHistory(matches), homeTeam, awayTeam, trainingCutoff), lambdaHome, lambdaAway,
  };
  const blend = (other: Distribution, w: number) => {
    for (const o of outcomes) probs[o] = probs[o] * (1 - w) + other[o] * w;
  };
  signals.push({label: "Recent Venue & Goal Form", detail: `Recency-weighted attack and defence, with sparse samples shrunk towards ${league || 'historical'} averages. ${homeTeam}: ${homeHistory.slice(0, 20).length} recent games; ${awayTeam}: ${awayHistory.slice(0, 20).length}.`, impact: winner(probs)});

  // Venue-specific W/D/L evidence complements goals without inventing a
  // fixed draw rate or allowing negative losing probabilities.
  function formDistribution(rows: Match[], id: string, venue: boolean): Distribution {
    const counts: Distribution = {home: probs.home * 8, draw: probs.draw * 8, away: probs.away * 8};
    let total = 8;
    for (const m of rows.slice(0, 20)) {
      const home = canonicalTeam(m.home_team) === id;
      const days = Math.max(0, (reference - Date.parse(m.date!)) / 86400000);
      const w = Math.pow(0.5, days / 180) * (home === venue ? 1 : 0.4);
      const won = m.result === (home ? 'home' : 'away');
      const result = m.result === 'draw' ? 'draw' : won === venue ? 'home' : 'away';
      counts[result] += w;
      total += w;
    }
    return {home: counts.home / total, draw: counts.draw / total, away: counts.away / total};
  }
  const homeForm = formDistribution(homeHistory, homeId, true);
  const awayForm = formDistribution(awayHistory, awayId, false);
  evidence.form = {home: (homeForm.home + awayForm.home) / 2, draw: (homeForm.draw + awayForm.draw) / 2,
    away: (homeForm.away + awayForm.away) / 2};
  // W/D/L form is available to tuning, but does not receive a second weight.

  // H2H is supporting evidence; a single old meeting must not carry 30% weight.
  if (h2h.length) {
    const record: Distribution = {home: 0, draw: 0, away: 0};
    for (const m of h2h) {
      const result = m.result as Outcome;
      record[result === 'draw' ? 'draw' : (canonicalTeam(m.home_team) === homeId ? result : result === 'home' ? 'away' : 'home')]++;
    }
    const shrunk = Object.fromEntries(outcomes.map(o => [o, (record[o] + 8 * probs[o]) / (h2h.length + 8)])) as Distribution;
    evidence.h2h = Object.fromEntries(outcomes.map(o => [o, (record[o] + 2 * evidence.goal[o]) / (h2h.length + 2)])) as Distribution;
    // Sparse H2H records are shrunk towards the goal-model prior.
    signals.push({label: "Head-to-Head Record", detail: `${h2h.length} previous meetings: ${record.home} home-team wins, ${record.draw} draws, ${record.away} away-team wins. Small samples are shrunk towards the goal-model prior; H2H receives at most 12.5% of the history model.`, impact: winner(shrunk)});
  }

  Object.assign(probs, evidence.elo);
  if (evidence.h2h) blend(evidence.h2h, H2H_WEIGHT);
  signals.push({label: "Opponent-Adjusted Team Strength", detail: "Chronological ratings account for the strength of previous opponents. History combines 87.5% team strength with 12.5% shrunk H2H when meetings exist; scoring rates determine the scoreline shape.", impact: winner(probs)});

  // Supplied position aggregates may contain the target or later results. For
  // dated fixtures derive the pattern only from the eligible history instead.
  let pos = positionStats?.find(p => p.position === position);
  if (cutoff && positionStats?.length) {
    const rows = history.filter(m => m.position === position);
    const n = rows.length;
    pos = n ? { totalMatches: n, homeWinPct: rows.filter(m => m.result === 'home').length / n * 100,
      drawPct: rows.filter(m => m.result === 'draw').length / n * 100,
      awayWinPct: rows.filter(m => m.result === 'away').length / n * 100 } as PositionStat : undefined;
  }
  if (pos && pos.totalMatches >= 10) {
    const pattern = {home: pos.homeWinPct / 100, draw: pos.drawPct / 100, away: pos.awayWinPct / 100};
    // Position is descriptive context for named fixtures, not team strength.
    signals.push({label: `Position #${position} Pattern`, detail: `${pos.totalMatches} historical matches; position is shown as context and does not alter the team-based pick.`, impact: winner(pattern)});
  }

  const odds = fixtureMeta?.odds;
  const validOdds = odds && [odds.home, odds.draw, odds.away].every(v => typeof v === 'number' && Number.isFinite(v) && v > 1);
  if (validOdds) {
    const total = 1 / odds.home! + 1 / odds.draw! + 1 / odds.away!;
    const market = {home: 1 / odds.home! / total, draw: 1 / odds.draw! / total, away: 1 / odds.away! / total};
    evidence.market = market;
    blend(market, MARKET_WEIGHT);
    signals.push({label: "Live 1X2 Market Odds", detail: `Margin removed: ${(market.home * 100).toFixed(1)}% / ${(market.draw * 100).toFixed(1)}% / ${(market.away * 100).toFixed(1)}%. Full 1X2 prices inform outcomes and scorelines.`, impact: winner(market)});
  }

  // Reweight each outcome's score cells to the SAME blended probabilities. This
  // retains the Poisson shape within 1/X/2 and makes every displayed number agree.
  const original = {home: poisson.homeProb / 100, draw: poisson.drawProb / 100, away: poisson.awayProb / 100};
  const scores = poisson.scores.map(s => ({...s, probability: s.probability * probs[outcome(s.homeGoals, s.awayGoals)] / original[outcome(s.homeGoals, s.awayGoals)]}));
  scores.sort((a, b) => b.probability - a.probability);
  const expectedHomeGoals = scores.reduce((s, c) => s + c.homeGoals * c.probability / 100, 0);
  const expectedAwayGoals = scores.reduce((s, c) => s + c.awayGoals * c.probability / 100, 0);
  const predictedResult = winner(probs);
  const ordered = Object.values(probs).sort((x, y) => y - x);
  const hasEvidence = validOdds || Math.min(h.weight, a.weight) >= 5;
  const confidence = hasEvidence && ordered[0] >= 0.6 && ordered[0] - ordered[1] >= 0.2 ? "High"
    : hasEvidence && ordered[0] >= 0.45 && ordered[0] - ordered[1] >= 0.1 ? "Medium" : "Low";
  signals.push({label: "Blended Score Model", detail: `Expected goals: ${round(expectedHomeGoals)} – ${round(expectedAwayGoals)}. Most likely exact score: ${scores[0].score} (${scores[0].probability.toFixed(1)}%). An exact draw can be the largest single score even when all winning scorelines together favour a team.`, impact: predictedResult});
  const prediction: MatchPrediction = {
    position, homeTeam, awayTeam, homeProb: round(probs.home * 100), drawProb: round(probs.draw * 100), awayProb: round(probs.away * 100),
    predictedResult, confidence, expectedHomeGoals: round(expectedHomeGoals), expectedAwayGoals: round(expectedAwayGoals),
    totalExpectedGoals: round(expectedHomeGoals + expectedAwayGoals), mostLikelyScores: scores.slice(0, 5).map(s => ({...s, probability: round(s.probability)})),
    h2hMatchesCount: h2h.length, positionSampleSize: pos?.totalMatches || 0, signals,
    bookmakerOdds: odds, tournament: fixtureMeta?.tournament, country: fixtureMeta?.country, kickOffTime: fixtureMeta?.kickOffTime,
  };
  return {prediction, evidence};
}

export function predictMatch(...args: Parameters<typeof evaluateMatch>): MatchPrediction {
  return evaluateMatch(...args).prediction;
}
