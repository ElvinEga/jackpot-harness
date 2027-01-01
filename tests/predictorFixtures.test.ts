import { test } from "node:test";
import assert from "node:assert/strict";
import { historyBeforeFixture, localFixtureDate, refreshedPredictorFixture, upcomingPredictorFixtures } from "../src/lib/predictorFixtures";
import { predictSeasonMatch } from "../src/lib/seasonsPredictor";
import type { UpcomingFixture } from "../src/lib/seasonTypes";

function fixture(overrides: Partial<UpcomingFixture> = {}): UpcomingFixture {
  return {
    season: "2026-2027", date: "2027-01-02", kickoff_time: "15:00", kickoff_at: "2027-01-02T15:00:00Z",
    division: "E0", league: "England – Premier League", home_team: "Arsenal", away_team: "Liverpool",
    score: null, home_goals: null, away_goals: null, total_goals: null, result: null,
    half_time_score: null, half_time_home_goals: null, half_time_away_goals: null, half_time_result: null,
    referee: null,
    stats: { home_xg: null, away_xg: null, home_shots: null, away_shots: null,
      home_shots_on_target: null, away_shots_on_target: null, home_corners: null, away_corners: null,
      home_fouls: null, away_fouls: null, home_offsides: null, away_offsides: null,
      home_yellow: null, away_yellow: null, home_red: null, away_red: null },
    odds: { home: 1.3, draw: 5, away: 10, over_2_5: null, under_2_5: null }, ...overrides,
  };
}

test("fixture days follow local midnight in both directions and during DST changes", () => {
  assert.equal(localFixtureDate("2027-01-02T00:30:00Z", "America/Los_Angeles"), "2027-01-01");
  assert.equal(localFixtureDate("2027-01-02T23:30:00Z", "Asia/Tokyo"), "2027-01-03");
  assert.equal(localFixtureDate("2027-03-28T23:30:00Z", "Europe/London"), "2027-03-29");
  assert.equal(localFixtureDate("2027-10-31T23:30:00Z", "Europe/London"), "2027-10-31");
});

test("next fixture is chronological and expired or undated fixtures are excluded", () => {
  const first = fixture();
  const later = fixture({ kickoff_at: "2027-01-02T18:00:00Z" });
  const source = [later, fixture({ kickoff_at: undefined }), first];
  assert.deepEqual(upcomingPredictorFixtures(source, Date.parse("2027-01-02T14:00:00Z")), [first, later]);
  assert.equal(source[0], later);
  assert.deepEqual(upcomingPredictorFixtures(source, Date.parse(first.kickoff_at!)), [later]);
});

test("refresh preserves the chosen match and applies its latest odds and kickoff", () => {
  const chosen = fixture();
  const updated = fixture({ kickoff_at: "2027-01-02T16:00:00Z", odds: { ...chosen.odds, home: 2, draw: 3, away: 4 } });
  assert.equal(refreshedPredictorFixture(chosen, [fixture({ away_team: "Chelsea" }), updated], true, 0), updated);
  assert.equal(refreshedPredictorFixture(chosen, [], false, 0), chosen);
  assert.equal(refreshedPredictorFixture(chosen, [], true, 0), undefined);
  assert.equal(refreshedPredictorFixture(chosen, [chosen], true, Date.parse(chosen.kickoff_at!)), undefined);
});

test("a refreshed kickoff remains selectable after its original kickoff has passed", () => {
  const chosen = fixture();
  const updated = fixture({ kickoff_at: "2027-01-02T18:00:00Z" });
  const now = Date.parse("2027-01-02T16:00:00Z");
  assert.equal(refreshedPredictorFixture(chosen, [updated], true, now), updated);
});

test("stable schedule identity follows a rescheduled game and its new history cutoff", () => {
  const chosen = fixture({ source: "espn", source_event_id: "match-123" });
  const updated = fixture({ source: "espn", source_event_id: "match-123", date: "2027-01-04", kickoff_at: "2027-01-04T18:00:00Z" });
  const rematch = fixture({ source: "espn", source_event_id: "match-456", date: "2027-01-05", kickoff_at: "2027-01-05T18:00:00Z" });
  const current = refreshedPredictorFixture(chosen, [rematch, updated], true, Date.parse("2027-01-03T12:00:00Z"));
  assert.equal(current, updated);
  const newlyPlayed = fixture({ date: "2027-01-03", result: "home" });
  assert.deepEqual(historyBeforeFixture([newlyPlayed, updated], current), [newlyPlayed]);
  assert.equal(refreshedPredictorFixture(chosen, [rematch], true, 0), undefined);
  assert.equal(refreshedPredictorFixture(chosen, [{ ...updated, division: "E1" }], true, 0), undefined);
});

test("refresh matching still canonicalises clubs when the source has no event id", () => {
  const chosen = fixture({ home_team: "Arsenal FC" });
  const updated = fixture();
  assert.equal(refreshedPredictorFixture(chosen, [updated], true, 0), updated);
  assert.equal(refreshedPredictorFixture(chosen, [updated], true, Date.parse("2027-01-02T18:00:00Z")), undefined);
});

test("manual selection carries no fixture odds even when the schedule refreshes", () => {
  assert.equal(refreshedPredictorFixture(undefined, [fixture()], true, 0), undefined);
  const homeFavoured = predictSeasonMatch([], "New home", "New away", fixture().odds);
  const awayFavoured = predictSeasonMatch([], "New home", "New away", { home: 10, draw: 5, away: 1.3 });
  assert.ok(homeFavoured.homeProb > awayFavoured.homeProb);
  const manual = predictSeasonMatch([], "New home", "New away", refreshedPredictorFixture(undefined, [fixture()], true, 0)?.odds);
  assert.deepEqual(manual, predictSeasonMatch([], "New home", "New away"));
});

test("fixture predictions exclude its own day and future history", () => {
  const before = fixture({ date: "2027-01-01", result: "home" });
  const history = [before, fixture(), fixture({ date: "2027-01-03", result: "away" })];
  assert.deepEqual(historyBeforeFixture(history, fixture()), [before]);
  assert.equal(historyBeforeFixture(history), history);
});
