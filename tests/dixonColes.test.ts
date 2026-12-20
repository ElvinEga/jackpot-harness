import {test} from "node:test";
import assert from "node:assert/strict";
import {dcScoreMatrix, dcTau, predictDixonColes, type SeasonHistoryRow} from "../src/lib/dixonColes";
import type {Match} from "../src/lib/types";

const history: SeasonHistoryRow[] = Array.from({length: 40}, (_, i) => [
  `2025-01-${String(i % 28 + 1).padStart(2, "0")}`,
  i % 2 ? "Arsenal" : "Chelsea", i % 2 ? "Chelsea" : "Arsenal", "England – Premier League",
  i % 2 ? 3 : 0, i % 2 ? 0 : 3
]);
const meta = {kickOffTime: "2025-03-01T12:00:00Z"};

test("Dixon–Coles correction and score matrix are normalized", () => {
  assert.equal(dcTau(1, 1, 1.5, 1, -0.1), 1.1);
  const {scores, probs} = dcScoreMatrix(3.8, 2.5, -0.5);
  assert.ok(scores.every(s => s.probability >= 0));
  assert.ok(Math.abs(scores.reduce((n, s) => n + s.probability, 0) - 1) < 1e-10);
  assert.ok(Math.abs(probs.home + probs.draw + probs.away - 1) < 1e-10);
  assert.ok(scores[0].probability >= scores[1].probability);
});

test("future and embargoed results cannot alter past predictions", () => {
  const before = predictDixonColes([], history, "Arsenal FC", "Chelsea", meta);
  const later: SeasonHistoryRow[] = [
    ["2025-02-28", "Arsenal", "Chelsea", "England – Premier League", 0, 8],
    ["2026-01-01", "Arsenal", "Chelsea", "England – Premier League", 0, 8]
  ];
  assert.deepEqual(predictDixonColes([], [...history, ...later], "Arsenal FC", "Chelsea", meta), before);
});

test("canonical identities and duplicate jackpot copies do not double count", () => {
  const base = predictDixonColes([], history, "Arsenal", "Chelsea", meta);
  const row = history[1];
  const duplicate = {date: row[0], home_team: "Arsenal FC", away_team: "Chelsea",
    league: row[3], home_goals: row[4], away_goals: row[5]} as Match;
  assert.deepEqual(predictDixonColes([duplicate], history, "Arsenal", "Chelsea", meta), base);
  assert.deepEqual(predictDixonColes([], history, "Arsenal FC", "Chelsea", meta).mostLikelyScores, base.mostLikelyScores);
});

test("market prices shift rates and invalid prices leave predictions unchanged", () => {
  const empty: SeasonHistoryRow[] = [];
  const base = predictDixonColes([], empty, "A", "B", meta);
  const home = predictDixonColes([], empty, "A", "B", {...meta, odds: {home: 1.3, draw: 5, away: 10}});
  const away = predictDixonColes([], empty, "A", "B", {...meta, odds: {home: 10, draw: 5, away: 1.3}});
  assert.ok(home.expectedHomeGoals > away.expectedHomeGoals);
  assert.ok(home.expectedAwayGoals < away.expectedAwayGoals);
  assert.equal(home.predictedResult, "home");
  assert.equal(away.predictedResult, "away");
  assert.equal(predictDixonColes([], empty, "A", "B", {...meta, odds: {home: Infinity, draw: 3, away: 2}}).homeProb, base.homeProb);
});

test("opponent-adjusted history produces finite predictions and independent option works", () => {
  const p = predictDixonColes([], history, "Arsenal", "Chelsea", meta);
  assert.ok(p.expectedHomeGoals > p.expectedAwayGoals);
  assert.ok(Math.abs(p.homeProb + p.drawProb + p.awayProb - 100) < 0.03);
  const independent = predictDixonColes([], history, "Arsenal", "Chelsea", meta, 1, {independent: true});
  assert.ok(independent.signals[0].detail.includes("rho 0.00"));
});
