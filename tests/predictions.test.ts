import { test } from 'node:test';
import assert from 'node:assert/strict';
import { predictMatch, calculateScoreProbabilities } from '../src/lib/predictions';
import type { Match } from '../src/lib/types';

function match(i: number, overrides: Partial<Match> = {}): Match {
  return { id: String(i), date: `2025-01-${String(i + 1).padStart(2, '0')}`,
    home_team: 'Arsenal', away_team: 'Liverpool', league: null, score: '3-0',
    home_goals: 3, away_goals: 0, total_goals: 3, result: 'home', odds: null,
    bookmaker: 'betika', jackpot: 'Mega', position: 1, jackpot_event_id: String(i),
    source_file: 'test', ...overrides };
}

test('all outcome probabilities remain nonnegative, including perfect form', () => {
  const p = predictMatch(Array.from({length: 20}, (_, i) => match(i)), 'Arsenal', 'Liverpool');
  for (const v of [p.homeProb, p.drawProb, p.awayProb]) assert.ok(v >= 0 && v <= 100);
  assert.ok(Math.abs(p.homeProb + p.drawProb + p.awayProb - 100) < 0.2);
});

test('full market odds affect scorelines as well as the outcome pick', () => {
  const h = predictMatch([], 'Unknown A', 'Unknown B', 1, [], { odds: {home: 1.3, draw: 5, away: 10} });
  const a = predictMatch([], 'Unknown A', 'Unknown B', 1, [], { odds: {home: 10, draw: 5, away: 1.3} });
  assert.equal(h.predictedResult, 'home');
  assert.equal(a.predictedResult, 'away');
  assert.notEqual(h.mostLikelyScores[0].score, a.mostLikelyScores[0].score);
  assert.ok(h.expectedHomeGoals > h.expectedAwayGoals);
  assert.ok(a.expectedAwayGoals > a.expectedHomeGoals);
});

test('duplicate extracts and undecided fixtures do not change predictions', () => {
  const history = Array.from({length: 8}, (_, i) => match(i));
  const expected = predictMatch(history, 'Arsenal', 'Liverpool');
  const actual = predictMatch([...history, ...history.map(m => ({...m, home_team: 'Arsenal FC'})),
    match(9, {result: 'postponed', score: 'Postp', home_goals: null, away_goals: null, total_goals: null})], 'Arsenal', 'Liverpool');
  assert.deepEqual(actual, expected);
});

test('dated predictions exclude target-day and future outcomes', () => {
  const history = Array.from({length: 8}, (_, i) => match(i));
  const meta = {kickOffTime: '2025-02-01T15:00:00Z'};
  assert.deepEqual(predictMatch(history, 'Arsenal', 'Liverpool', 1, [], meta),
    predictMatch([...history, match(10, {date: '2025-02-01'}), match(11, {date: '2026-01-01'})], 'Arsenal', 'Liverpool', 1, [], meta));
});

test('invalid market odds cannot contaminate probabilities', () => {
  const base = predictMatch([], 'Unknown A', 'Unknown B');
  const invalid = predictMatch([], 'Unknown A', 'Unknown B', 1, [], {odds: {home: Infinity, draw: 3, away: 2}});
  assert.equal(invalid.homeProb, base.homeProb);
  assert.equal(invalid.awayProb, base.awayProb);
});

test('score matrix preserves the high-scoring tail', () => {
  const scores = calculateScoreProbabilities(4, 3);
  assert.ok(scores.scores.some(s => s.homeGoals > 5));
  assert.ok(Math.abs(scores.homeProb + scores.drawProb + scores.awayProb - 100) < 0.2);
});

test('score ranking and expected goals use the same outcome distribution', () => {
  const p = predictMatch([], 'Unknown A', 'Unknown B', 1, [], {odds: {home: 8, draw: 4, away: 1.45}});
  const raw = calculateScoreProbabilities(1.35, 1.1);
  const totals = {home: raw.homeProb, draw: raw.drawProb, away: raw.awayProb};
  const target = {home: p.homeProb, draw: p.drawProb, away: p.awayProb};
  const cells = raw.scores.map(s => {
    const o = s.homeGoals > s.awayGoals ? 'home' : s.homeGoals < s.awayGoals ? 'away' : 'draw';
    return {...s, probability: s.probability * target[o] / totals[o]};
  }).sort((a, b) => b.probability - a.probability);
  assert.equal(p.mostLikelyScores[0].score, cells[0].score);
  assert.ok(Math.abs(p.expectedHomeGoals - cells.reduce((n, s) => n + s.homeGoals * s.probability / 100, 0)) < 0.02);
  assert.ok(Math.abs(p.expectedAwayGoals - cells.reduce((n, s) => n + s.awayGoals * s.probability / 100, 0)) < 0.02);
});

test('result-only PD rows do not become zero-goal observations', () => {
  const p = predictMatch([match(0, {score: 'PD-1', home_goals: null, away_goals: null, total_goals: null})], 'Arsenal', 'Liverpool');
  // Result-only evidence may nudge 1X2, but cannot imply a goalless attack.
  assert.ok(p.expectedHomeGoals > 1);
  assert.ok(p.expectedAwayGoals > 0.9);
});

test('one H2H result is weak evidence, not a high-confidence prediction', () => {
  const p = predictMatch([match(0)], 'Arsenal', 'Liverpool');
  assert.equal(p.confidence, 'Low');
  assert.ok(p.homeProb < 65);
});

test('two-day gap excludes earlier ticket copies of the target fixture', () => {
  const history = Array.from({length: 8}, (_, i) => match(i));
  const meta = {kickOffTime: '2025-02-01T15:00:00Z'};
  const copies = [match(9, {date: '2025-01-30'}), match(10, {date: '2025-01-31'})];
  assert.deepEqual(predictMatch(history, 'Arsenal', 'Liverpool', 1, [], meta),
    predictMatch([...history, ...copies], 'Arsenal', 'Liverpool', 1, [], meta));
});

test('ticket position cannot overturn a named fixture prediction', () => {
  const history = Array.from({length: 8}, (_, i) => match(i));
  const base = predictMatch(history, 'Arsenal', 'Liverpool');
  const extreme = predictMatch(history, 'Arsenal', 'Liverpool', 1, [{position: 1, totalMatches: 10000,
    homeWinPct: 0, drawPct: 0, awayWinPct: 100} as import('../src/lib/types').PositionStat]);
  assert.equal(extreme.homeProb, base.homeProb);
  assert.equal(extreme.awayProb, base.awayProb);
  assert.deepEqual(extreme.mostLikelyScores, base.mostLikelyScores);
});

test('malformed kickoff metadata does not make the model throw or return NaN', () => {
  const p = predictMatch([], 'Unknown A', 'Unknown B', 1, [], {kickOffTime: '2025-99-99'});
  assert.ok(Number.isFinite(p.homeProb));
  assert.ok(Number.isFinite(p.expectedHomeGoals));
});

test('future results cannot enter cached opponent ratings through the full input', () => {
  const history = Array.from({length: 8}, (_, i) => match(i));
  const meta = {kickOffTime: '2025-02-01T15:00:00Z'};
  const complete = [...history, ...Array.from({length: 12}, (_, i) => match(i, {
    date: `2026-01-${String(i+1).padStart(2,'0')}`, home_goals: 0, away_goals: 5,
    total_goals: 5, score: '0-5', result: 'away'}))];
  // Query a later date first to populate the complete rating timeline.
  predictMatch(complete, 'Arsenal', 'Liverpool', 1, [], {kickOffTime: '2027-01-01T00:00:00Z'});
  assert.deepEqual(predictMatch(complete, 'Arsenal', 'Liverpool', 1, [], meta),
    predictMatch(history, 'Arsenal', 'Liverpool', 1, [], meta));
});

test('opponent ratings reward defeating the stronger opponent', async () => {
  const {eloProbabilities} = await import('../src/lib/jackpotElo');
  const history = Array.from({length: 20}, (_, i) => match(i, {home_team: 'Strong Club', away_team: 'Weak Club'}));
  history.push(match(21, {date: '2025-01-22', home_team: 'Candidate A', away_team: 'Strong Club'}));
  history.push(match(22, {date: '2025-01-22', home_team: 'Candidate B', away_team: 'Weak Club'}));
  const p = eloProbabilities(history, 'Candidate A', 'Candidate B', '2025-01-23');
  const reversed = eloProbabilities(history, 'Candidate B', 'Candidate A', '2025-01-23');
  assert.ok(p.home > reversed.home);
  assert.ok(Math.abs(p.home + p.draw + p.away - 1) < 1e-10);
});
