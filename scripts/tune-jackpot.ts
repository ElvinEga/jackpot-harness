// Select only on 2025; benchmark-jackpot.ts evaluates the later year separately.
// BENCHMARK_YEAR=2025 BENCHMARK_SIZE=1200 bun scripts/tune-jackpot.ts 6ac4e7e
import { writeFileSync } from 'node:fs';
import { all, market, key, baseline, sample } from './benchmark-jackpot';
import { evaluateMatch, calculateScoreProbabilities } from '../src/lib/predictions';
import { eloProbabilities, type OutcomeProbabilities as P } from './jackpotElo';

if (process.env.BENCHMARK_YEAR !== '2025') throw new Error('Tune only on 2025; reserve 2026 for evaluation.');
type Weights = {goal: number; form: number; h2h: number; elo: number; market: number};
const outcomes = ['home', 'draw', 'away'] as const;
const winner = (p: P) => outcomes.reduce((a, b) => p[b] > p[a] ? b : a);
const rows = [];
for (const [i, m] of sample.entries()) {
  const cutoff = new Date(Date.parse(m.date!) - 2 * 86400000).toISOString().slice(0, 10);
  const history = all.filter(h => h.date! < cutoff);
  const meta = {kickOffTime: `${m.date}T00:00:00Z`, odds: market.get(key(m))};
  const {evidence} = evaluateMatch(all, m.home_team, m.away_team, 1, [], meta);
  const features = {...evidence, elo: eloProbabilities(all, m.home_team, m.away_team, cutoff)};
  const cells = calculateScoreProbabilities(evidence.lambdaHome, evidence.lambdaAway).scores;
  const peaks = Object.fromEntries(outcomes.map(o => [o, cells.find(c => (c.homeGoals > c.awayGoals ? 'home' : c.homeGoals < c.awayGoals ? 'away' : 'draw') === o)!])) as Record<keyof P, typeof cells[number]>;
  const old = baseline(history, m.home_team, m.away_team, 1, [], {kickOffTime: meta.kickOffTime});
  const oldMarket = meta.odds ? baseline(history, m.home_team, m.away_team, 1, [], meta) : undefined;
  rows.push({actual: m.result, score: m.score, evidence: features, peaks,
    oldCorrect: old.predictedResult === m.result, oldScore: old.mostLikelyScores[0]?.score === m.score,
    oldMarketCorrect: oldMarket?.predictedResult === m.result, oldMarketScore: oldMarket?.mostLikelyScores[0]?.score === m.score});
  if (i % 200 === 0) console.error(`Prepared ${i + 1}/${sample.length} chronological tuning fixtures`);
}
writeFileSync('/tmp/jackpot-tuning-features.json', JSON.stringify(rows));
const base = {n: rows.length, wins: rows.filter(r => r.oldCorrect).length, scores: rows.filter(r => r.oldScore).length,
  marketN: rows.filter(r => r.evidence.market).length, marketWins: rows.filter(r => r.evidence.market && r.oldMarketCorrect).length,
  marketScores: rows.filter(r => r.evidence.market && r.oldMarketScore).length};
console.log('Baseline', base);
const results = [];
for (let goal = 0; goal <= 4; goal++) for (let form = 0; form <= 4 - goal; form++) for (let h2h = 0; h2h <= 4 - goal - form; h2h++) {
  const elo = 4 - goal - form - h2h;
  for (let mw = 0; mw <= 10; mw++) {
    const weights: Weights = {goal, form, h2h, elo, market: mw / 10};
    let wins = 0, scores = 0, marketWins = 0, marketScores = 0, loss = 0;
    for (const row of rows) {
      const p: P = {home: 0, draw: 0, away: 0};
      let total = 0;
      for (const source of ['goal', 'form', 'h2h', 'elo'] as const) {
        if (!row.evidence[source]) continue;
        total += weights[source];
        for (const o of outcomes) p[o] += weights[source] * row.evidence[source]![o];
      }
      if (!total) continue;
      for (const o of outcomes) p[o] /= total;
      const scorePick = (q: P) => outcomes.reduce((a, b) => row.peaks[b].probability * q[b] / row.evidence.goal[b] > row.peaks[a].probability * q[a] / row.evidence.goal[a] ? b : a);
      wins += Number(winner(p) === row.actual);
      scores += Number(row.peaks[scorePick(p)].score === row.score);
      loss -= Math.log(Math.max(1e-8, p[row.actual as keyof P]));
      if (row.evidence.market) {
        for (const o of outcomes) p[o] = p[o] * (1 - weights.market) + row.evidence.market[o] * weights.market;
        marketWins += Number(winner(p) === row.actual);
        marketScores += Number(row.peaks[scorePick(p)].score === row.score);
      }
    }
    results.push({weights, wins, scores, marketWins, marketScores, loss: loss / rows.length});
  }
}
const passing = results.filter(r => r.wins > base.wins && r.scores > base.scores && r.marketWins > base.marketWins && r.marketScores > base.marketScores)
  .sort((a, b) => (b.wins + b.marketWins) - (a.wins + a.marketWins) || a.loss - b.loss);
console.log('Passing configurations:', passing.length);
console.log(JSON.stringify(passing.slice(0, 12), null, 2));
writeFileSync('/tmp/jackpot-tuning-results.json', JSON.stringify({baseline: base, passing, bestByWins: results.sort((a,b) => b.wins + b.marketWins - a.wins - a.marketWins).slice(0, 10)}, null, 2));
