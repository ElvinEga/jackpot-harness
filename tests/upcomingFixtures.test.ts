import { test } from "node:test";
import assert from "node:assert/strict";
import { AVAILABLE_COMPETITIONS } from "../src/lib/seasonsData";
import { fetchLeagueFixtures } from "../src/lib/upcomingFixtures";
import { historyBeforeFixture, refreshedPredictorFixture } from "../src/lib/predictorFixtures";
import { predictSeasonMatch } from "../src/lib/seasonsPredictor";
import type { UpcomingFixture } from "../src/lib/seasonTypes";

const now = Date.parse("2027-01-01T12:00:00Z");
const leagues: Record<string, string> = {
  E0: "eng.1", E1: "eng.2", SP1: "esp.1", SP2: "esp.2", D1: "ger.1", D2: "ger.2",
  I1: "ita.1", I2: "ita.2", F1: "fra.1", F2: "fra.2", N1: "ned.1", P1: "por.1",
  B1: "bel.1", SC0: "sco.1", SC1: "sco.2", T1: "tur.1", G1: "gre.1",
};

function event(id: string, date: string, home = "Home Club", away = "Away Club", state = "pre", status = "STATUS_SCHEDULED") {
  return { id, date, competitions: [{ date, timeValid: true, status: { type: { state, name: status } }, competitors: [
    { homeAway: "home", team: { displayName: home } }, { homeAway: "away", team: { displayName: away } },
  ] }] };
}

async function withSchedule(
  events: ReturnType<typeof event>[],
  card: UpcomingFixture[],
  check: (requested: URL[]) => Promise<void>,
) {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const requested: URL[] = [];
  Date.now = () => now;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).startsWith("/data/")) return Response.json(card);
    const url = new URL(String(input));
    requested.push(url);
    return Response.json({ events: events.filter((item) => item.date.slice(0, 10).replaceAll("-", "") === url.searchParams.get("dates")) });
  }) as typeof fetch;
  try { await check(requested); } finally { globalThis.fetch = originalFetch; Date.now = originalNow; }
}

// Verify the public loading → selection → model path for every configured league,
// including all six second tiers, without relying on a changing live calendar.
for (const competition of AVAILABLE_COMPETITIONS) {
  test(`${competition.division}: correct schedule and selected game reach Predictor`, async () => {
    await withSchedule([
      event("first", "2027-01-02T15:00:00Z"),
      event("second", "2027-01-03T18:00:00Z", "Another Home", "Another Away"),
    ], [], async (requested) => {
      const fixtures = await fetchLeagueFixtures(competition.division, []);
      assert.equal(fixtures.length, 2);
      assert.ok(requested.every((url) => url.pathname.includes(`/${leagues[competition.division]}/scoreboard`)));
      assert.deepEqual(fixtures.map((fixture) => fixture.source_event_id), ["first", "second"]);
      for (const chosen of fixtures) {
        const selected = refreshedPredictorFixture(chosen, fixtures, true, now)!;
        assert.equal(selected.division, competition.division);
        const prediction = predictSeasonMatch(historyBeforeFixture([], selected), selected.home_team, selected.away_team, selected.odds);
        assert.equal(prediction.homeTeam, chosen.home_team);
        assert.equal(prediction.awayTeam, chosen.away_team);
        assert.ok([prediction.homeProb, prediction.drawProb, prediction.awayProb].every(Number.isFinite));
        assert.ok(Math.abs(prediction.homeProb + prediction.drawProb + prediction.awayProb - 100) < 0.2);
      }
    });
  });
}

test("winter-break leagues find the next round beyond the first week", async () => {
  await withSchedule([event("winter", "2027-01-16T15:00:00Z")], [], async (requested) => {
    const fixtures = await fetchLeagueFixtures("D2", []);
    assert.equal(fixtures[0]?.source_event_id, "winter");
    assert.equal(fixtures[0]?.kickoff_at, "2027-01-16T15:00:00.000Z");
    assert.ok(requested.some((url) => url.searchParams.get("dates") === "20270116"));
  });
});

test("cancelled, started, expired and unconfirmed-time games cannot reappear from the card", async () => {
  // Build realistic card rows through the loader, then replay them against updated statuses.
  let card: UpcomingFixture[] = [];
  await withSchedule([event("cancelled", "2027-01-02T15:00:00Z")], [], async () => {
    card = await fetchLeagueFixtures("E1", []);
  });
  const unconfirmed = event("unconfirmed", "2027-01-03T15:00:00Z");
  unconfirmed.competitions[0].timeValid = false;
  await withSchedule([
    event("cancelled", "2027-01-02T15:00:00Z", "Home Club", "Away Club", "pre", "STATUS_CANCELED"),
    event("started", "2027-01-02T16:00:00Z", "Playing Home", "Playing Away", "in", "STATUS_IN_PROGRESS"),
    event("expired", "2027-01-01T10:00:00Z"), unconfirmed,
  ], card, async () => { assert.deepEqual(await fetchLeagueFixtures("E1", []), []); });
});

test("live kickoff changes retain matching Football Data prices for the selected game", async () => {
  let card: UpcomingFixture[] = [];
  await withSchedule([event("priced", "2027-01-02T15:00:00Z")], [], async () => {
    card = (await fetchLeagueFixtures("I2", [])).map((fixture) => ({ ...fixture, odds: { ...fixture.odds, home: 1.4, draw: 4, away: 8 } }));
  });
  await withSchedule([event("priced", "2027-01-02T18:00:00Z")], card, async () => {
    const [selected] = await fetchLeagueFixtures("I2", []);
    assert.equal(selected.kickoff_at, "2027-01-02T18:00:00.000Z");
    const prediction = predictSeasonMatch([], selected.home_team, selected.away_team, selected.odds);
    assert.equal(prediction.marketImplied?.homeOdds, 1.4);
    assert.equal(prediction.marketImplied?.awayOdds, 8);
    assert.ok(prediction.homeProb > prediction.awayProb);
    assert.equal(predictSeasonMatch([], "Another Home", "Another Away").marketImplied, undefined);
  });
});
