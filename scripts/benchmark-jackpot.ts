// Offline chronological replay. Usage: bun scripts/benchmark-jackpot.ts [baseline-git-ref]
import { readdirSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { predictMatch } from '../src/lib/predictions';
import { canonicalTeam } from '../src/lib/teamRegistry';
import type { Match, MatchPrediction } from '../src/lib/types';

const ref = process.argv.slice(2).find(arg => !arg.startsWith('--')) || '6ac4e7e';
// Memoize normalization only: the baseline's formulas remain byte-for-byte old.
const temporary = mkdtempSync(join(tmpdir(), 'jackpot-benchmark-'));
writeFileSync(join(temporary, 'registry.mjs'), new Bun.Transpiler({loader: 'ts'}).transformSync(execFileSync('git', ['show', `${ref}:src/lib/teamRegistry.ts`], {encoding: 'utf8'})));
const teamsSource = execFileSync('git', ['show', `${ref}:src/lib/teams.ts`], {encoding: 'utf8'})
  .replace('import { canonicalTeam } from "./teamRegistry";', `import { canonicalTeam as canonicalId } from ${JSON.stringify(pathToFileURL(join(temporary, 'registry.mjs')).href)};
const ids = new Map();
function canonicalTeam(name) { if (!ids.has(name)) ids.set(name, canonicalId(name)); return ids.get(name); }`);
writeFileSync(join(temporary, 'teams.mjs'), new Bun.Transpiler({loader: 'ts'}).transformSync(teamsSource));
const legacy = execFileSync('git', ['show', `${ref}:src/lib/predictions.ts`], {encoding: 'utf8'})
  .replace('"./teams"', JSON.stringify(pathToFileURL(join(temporary, 'teams.mjs')).href))
  .replace('"./teamRegistry"', JSON.stringify(pathToFileURL(join(temporary, 'registry.mjs')).href));
const js = new Bun.Transpiler({loader: 'ts'}).transformSync(legacy);
writeFileSync(join(temporary, 'baseline.mjs'), js);
const baseline = (await import(pathToFileURL(join(temporary, 'baseline.mjs')).href)).predictMatch as typeof predictMatch;
rmSync(temporary, {recursive: true});
const key = (m: {date: string | null; home_team: string; away_team: string}) => `${m.date}|${canonicalTeam(m.home_team)}|${canonicalTeam(m.away_team)}`;
const unique = new Map<string, Match>();
for (const bookmaker of ['betika', 'mozzart', 'sportpesa'] as const) {
  for (const file of readdirSync(`data/processed/${bookmaker}`).filter(f => f.endsWith('.json'))) {
    const rows = JSON.parse(readFileSync(`data/processed/${bookmaker}/${file}`, 'utf8'));
    for (const [i, row] of rows.entries()) {
      if (!row.date || !['home', 'draw', 'away'].includes(row.result)) continue;
      const score = /^(\d+)-(\d+)$/.exec(row.score || '');
      const m = {...row, id: `${file}:${i}`, bookmaker, jackpot: file, position: 1, source_file: file,
        jackpot_event_id: row.date, home_goals: score ? +score[1] : null, away_goals: score ? +score[2] : null,
        total_goals: score ? +score[1] + +score[2] : null} as Match;
      if (!unique.has(key(m))) unique.set(key(m), m);
    }
  }
}
const market = new Map<string, {home: number; draw: number; away: number}>();
for (const competition of readdirSync('data/processed/seasons', {withFileTypes: true}).filter(f => f.isDirectory())) {
  for (const file of readdirSync(`data/processed/seasons/${competition.name}`).filter(f => f.endsWith('.json') && f !== 'index.json')) {
    for (const m of JSON.parse(readFileSync(`data/processed/seasons/${competition.name}/${file}`, 'utf8'))) {
      if ([m.odds?.home, m.odds?.draw, m.odds?.away].every(v => Number.isFinite(v) && v > 1)) market.set(key(m), m.odds);
    }
  }
}
const all = [...unique.values()].sort((a, b) => a.date!.localeCompare(b.date!));
const year = process.env.BENCHMARK_YEAR || '2026';
const checking = process.argv.includes('--check');
if (checking && (year !== '2026' || process.env.BENCHMARK_SIZE || process.env.CURRENT_ONLY || ref !== '6ac4e7e')) {
  throw new Error('--check requires the full 2026 cohort, pinned baseline, and both algorithms; subset overrides cannot bypass a gate.');
}
const frozen = JSON.parse(readFileSync('data/processed/validation/jackpot-original-sample.json', 'utf8')) as {
  year: string; fixtures: {key: string; score: string; result: string; hasMarket: boolean}[];
};
const originalKeys = new Set(frozen.fixtures.map(f => f.key));
if (originalKeys.size !== frozen.fixtures.length) throw new Error('Frozen original sample contains duplicate fixture keys.');
const byKey = new Map(all.map(m => [key(m), m]));
const original = year === frozen.year ? frozen.fixtures.map(f => {
  const m = byKey.get(f.key);
  if (!m || m.score !== f.score || m.result !== f.result || market.has(f.key) !== f.hasMarket) {
    throw new Error(`Frozen original fixture changed or disappeared: ${f.key}`);
  }
  return m;
}) : [];
if (original.length && (original.length !== 374 || original.filter(m => market.has(key(m))).length !== 104)) {
  throw new Error('Original sample membership must remain 374 history fixtures and 104 market fixtures.');
}
const candidates = all.filter(m => m.date!.startsWith(year) && m.home_goals !== null);
// Full year by default; an explicit smaller size retains the original diagnostic sample.
const size = process.env.BENCHMARK_SIZE ? Number(process.env.BENCHMARK_SIZE) : candidates.length;
if (!candidates.length || !Number.isFinite(size) || size < 1) throw new Error('No valid replay fixtures or invalid BENCHMARK_SIZE.');
const sample = process.env.BENCHMARK_SIZE === '400' && original.length ? original : candidates.filter((_, i) => i % Math.max(1, Math.ceil(candidates.length / size)) === 0);
function metrics(predictions: MatchPrediction[], rows: Match[]) {
  let correct = 0, score = 0, logLoss = 0, brier = 0;
  for (const [i, p] of predictions.entries()) {
    const m = rows[i];
    correct += Number(p.predictedResult === m.result);
    score += Number(p.mostLikelyScores[0]?.score === m.score);
    const probs = {home: p.homeProb / 100, draw: p.drawProb / 100, away: p.awayProb / 100};
    logLoss -= Math.log(Math.max(1e-6, probs[m.result as keyof typeof probs]));
    for (const o of ['home', 'draw', 'away'] as const) brier += (probs[o] - Number(m.result === o)) ** 2;
  }
  return {n: rows.length, correctPicks: correct, correctScores: score, accuracy: +(correct / rows.length * 100).toFixed(2), exactScore: +(score / rows.length * 100).toFixed(2),
    logLoss: +(logLoss / rows.length).toFixed(4), brier: +(brier / rows.length).toFixed(4)};
}
export async function runBenchmark() {
const report = [];
// Sensitivity cohort: collapse same-club, same-score targets within two days.
// This is a diagnostic assumption, not a repair to the collected source data.
const uniqueTargets = new Set<Match>();
const lastTarget = new Map<string, string>();
for (const m of sample) {
  const fixture = `${canonicalTeam(m.home_team)}|${canonicalTeam(m.away_team)}|${m.score}`;
  const previous = lastTarget.get(fixture);
  if (previous && Date.parse(m.date!) - Date.parse(previous) <= 2 * 86400000) continue;
  uniqueTargets.add(m);
  lastTarget.set(fixture, m.date!);
}
for (const withMarket of [false, true]) {
  const rows = withMarket ? sample.filter(m => market.has(key(m))) : sample;
  const old: MatchPrediction[] = [], current: MatchPrediction[] = [];
  for (const m of rows) {
    const trainingCutoff = new Date(Date.parse(m.date!) - 2 * 86400000).toISOString().slice(0, 10);
    const history = all.filter(h => h.date! < trainingCutoff);
    const meta = {kickOffTime: `${m.date}T00:00:00Z`, odds: withMarket ? market.get(key(m)) : undefined};
    if (!process.env.CURRENT_ONLY) old.push(baseline(history, m.home_team, m.away_team, 1, [], meta));
    current.push(predictMatch(all, m.home_team, m.away_team, 1, [], meta));
  }
  const result = {scenario: withMarket ? 'Matched pre-match 1X2 odds' : 'History only', baselineRef: ref, year, embargoDays: 2,
    baseline: old.length ? metrics(old, rows) : undefined, current: metrics(current, rows)};
  report.push(result);
  console.log(JSON.stringify(result, null, 2));
  if (sample.length === candidates.length) {
    const indices = rows.flatMap((m, i) => uniqueTargets.has(m) ? [i] : []);
    const sensitivity = {...result, scenario: `${result.scenario} (near-date targets collapsed)`,
      baseline: old.length ? metrics(indices.map(i => old[i]), indices.map(i => rows[i])) : undefined,
      current: metrics(indices.map(i => current[i]), indices.map(i => rows[i]))};
    report.push(sensitivity);
    console.log(JSON.stringify(sensitivity, null, 2));
    if (original.length) {
      const originalIndices = rows.flatMap((m, i) => originalKeys.has(key(m)) ? [i] : []);
      const originalResult = {...result, scenario: `${result.scenario} (frozen original sample)`,
        baseline: old.length ? metrics(originalIndices.map(i => old[i]), originalIndices.map(i => rows[i])) : undefined,
        current: metrics(originalIndices.map(i => current[i]), originalIndices.map(i => rows[i]))};
      if (originalResult.current.n !== (withMarket ? 104 : 374)) throw new Error('Scored original cohort membership changed.');
      report.push(originalResult);
      console.log(JSON.stringify(originalResult, null, 2));
    }

  }
}

if (checking) {
  if (report.length !== 6) throw new Error('Accuracy gate requires all six fixed cohorts.');
  if (report.some(r => !r.current.n || !r.baseline || r.current.correctPicks <= r.baseline.correctPicks || r.current.correctScores <= r.baseline.correctScores)) {
    throw new Error('Accuracy gate failed: both 1X2 and exact scores must beat the baseline in each scenario.');
  }
  console.log('PASS: both 1X2 and exact-score accuracy beat the baseline in each scenario.');
}
if (process.env.BENCHMARK_REPORT) writeFileSync(process.env.BENCHMARK_REPORT, JSON.stringify(report, null, 2) + '\n');
return report;
}
export { all, market, key, baseline, metrics, sample };
if (import.meta.main) await runBenchmark();
