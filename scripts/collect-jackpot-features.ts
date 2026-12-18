// Cache causal model evidence once so weight searches do not rerun match histories.
import { readFileSync, writeFileSync } from 'node:fs';
import { all, market, key, baseline, sample } from './benchmark-jackpot';
import { evaluateMatch, calculateScoreProbabilities } from '../src/lib/predictions';
import { eloProbabilities, type OutcomeProbabilities as P } from './jackpotElo';
import { canonicalTeam } from '../src/lib/teamRegistry';
const rows = [];
const original = new Set(JSON.parse(readFileSync('data/processed/validation/jackpot-original-sample.json', 'utf8')).fixtures.map(f => f.key));
const lastTarget = new Map<string, string>();
for (const [i, m] of sample.entries()) {
  const cutoff = new Date(Date.parse(m.date!) - 2 * 86400000).toISOString().slice(0, 10);
  const history = all.filter(h => h.date! < cutoff);
  const meta = {kickOffTime: `${m.date}T00:00:00Z`, odds: market.get(key(m))};
  const {evidence} = evaluateMatch(all, m.home_team, m.away_team, 1, [], meta);
  const features = {...evidence, elo: eloProbabilities(all, m.home_team, m.away_team, cutoff)};
  const cells = calculateScoreProbabilities(evidence.lambdaHome, evidence.lambdaAway).scores;
  const peaks = Object.fromEntries((['home', 'draw', 'away'] as const).map(o => [o, cells.find(c => (c.homeGoals > c.awayGoals ? 'home' : c.homeGoals < c.awayGoals ? 'away' : 'draw') === o)!])) as Record<keyof P, typeof cells[number]>;
  const old = baseline(history, m.home_team, m.away_team, 1, [], {kickOffTime: meta.kickOffTime});
  const oldMarket = meta.odds ? baseline(history, m.home_team, m.away_team, 1, [], meta) : undefined;
  const fixture = `${canonicalTeam(m.home_team)}|${canonicalTeam(m.away_team)}|${m.score}`;
  const previous = lastTarget.get(fixture);
  const collapsed = !previous || Date.parse(m.date!) - Date.parse(previous) > 2 * 86400000;
  if (collapsed) lastTarget.set(fixture, m.date!);
  rows.push({key: key(m), date: m.date, original: original.has(key(m)), collapsed,
    actual: m.result, score: m.score, evidence: features, peaks,
    oldCorrect: old.predictedResult === m.result, oldScore: old.mostLikelyScores[0]?.score === m.score,
    oldMarketCorrect: oldMarket?.predictedResult === m.result, oldMarketScore: oldMarket?.mostLikelyScores[0]?.score === m.score});
  if (i % 400 === 0) console.error(`Prepared ${i + 1}/${sample.length} chronological fixtures`);
}
const output = process.env.FEATURE_REPORT || `/tmp/jackpot-features-${process.env.BENCHMARK_YEAR || '2026'}.json`;
writeFileSync(output, JSON.stringify(rows));
console.log(`Saved ${rows.length} fixtures to ${output}`);
