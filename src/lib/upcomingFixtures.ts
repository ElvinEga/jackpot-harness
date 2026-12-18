import { canonicalTeam } from "./teamRegistry";
import { fetchUpcomingFixtures } from "./seasonsData";
import type { SeasonMatch, UpcomingFixture } from "./seasonTypes";

// ESPN scoreboard league slugs, keyed by Football Data division.
const ESPN_LEAGUES: Record<string, string> = {
  E0: "eng.1", E1: "eng.2", SP1: "esp.1", SP2: "esp.2",
  D1: "ger.1", D2: "ger.2", I1: "ita.1", I2: "ita.2",
  F1: "fra.1", F2: "fra.2", N1: "ned.1", P1: "por.1",
  B1: "bel.1", SC0: "sco.1", SC1: "sco.2", T1: "tur.1", G1: "gre.1",
};

interface ESPNCompetitor {
  homeAway: string;
  team?: { displayName?: string; shortDisplayName?: string; location?: string; name?: string };
}

interface ESPNEvent {
  date?: string;
  competitions?: {
    date?: string;
    timeValid?: boolean;
    status?: { type?: { name?: string; state?: string } };
    competitors?: ESPNCompetitor[];
  }[];
}

function teamName(competitor: ESPNCompetitor, knownTeams: Map<string, string>): string | null {
  const team = competitor.team;
  const names = [team?.displayName, team?.shortDisplayName, team?.location, team?.name]
    .filter((name): name is string => Boolean(name));
  for (const name of names) {
    const known = knownTeams.get(canonicalTeam(name));
    if (known) return known;
  }
  return names[0] ?? null;
}

function scheduleFixture(
  event: ESPNEvent,
  division: string,
  league: string,
  knownTeams: Map<string, string>,
  now: number
): UpcomingFixture | null {
  const competition = event.competitions?.[0];
  const status = competition?.status?.type;
  if (status?.state !== "pre" || status.name !== "STATUS_SCHEDULED" || competition?.timeValid === false) {
    return null;
  }
  const kickoff = new Date(competition?.date ?? event.date ?? "");
  if (!Number.isFinite(kickoff.getTime()) || kickoff.getTime() < now) return null;
  const home = competition?.competitors?.find((team) => team.homeAway === "home");
  const away = competition?.competitors?.find((team) => team.homeAway === "away");
  const homeName = home && teamName(home, knownTeams);
  const awayName = away && teamName(away, knownTeams);
  if (!homeName || !awayName) return null;

  const date = kickoff.toISOString().slice(0, 10);
  const year = kickoff.getUTCFullYear() - (kickoff.getUTCMonth() < 6 ? 1 : 0);
  return {
    source: "espn",
    season: `${year}-${year + 1}`,
    date,
    kickoff_time: kickoff.toISOString().slice(11, 16),
    home_team: homeName,
    away_team: awayName,
    division,
    league,
    score: null, home_goals: null, away_goals: null, total_goals: null, result: null,
    half_time_score: null, half_time_home_goals: null, half_time_away_goals: null,
    half_time_result: null, referee: null,
    stats: {
      home_xg: null, away_xg: null, home_shots: null, away_shots: null,
      home_shots_on_target: null, away_shots_on_target: null,
      home_corners: null, away_corners: null, home_fouls: null, away_fouls: null,
      home_yellow: null, away_yellow: null, home_red: null, away_red: null,
    },
    odds: { home: null, draw: null, away: null, over_2_5: null, under_2_5: null },
  };
}

const fixtureIdentity = (fixture: UpcomingFixture) =>
  `${fixture.date}|${canonicalTeam(fixture.home_team)}|${canonicalTeam(fixture.away_team)}`;

/** Load the next week's schedule for one division, keeping Football Data prices when present. */
export async function fetchLeagueFixtures(
  division: string,
  history: SeasonMatch[]
): Promise<UpcomingFixture[]> {
  const slug = ESPN_LEAGUES[division];
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const knownTeams = new Map<string, string>();
  for (const match of history) {
    for (const name of [match.home_team, match.away_team]) {
      knownTeams.set(canonicalTeam(name), name);
    }
  }
  const league = history[history.length - 1]?.league ?? division;
  const days = Array.from({ length: 9 }, (_, i) =>
    new Date(now + (i - 1) * 86400000).toISOString().slice(0, 10).replaceAll("-", "")
  );
  const requests: Promise<UpcomingFixture[]>[] = slug ? days.map(async (day) => {
    const response = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${day}`,
      { signal: AbortSignal.timeout(15000) }
    );
    if (!response.ok) throw new Error(`ESPN schedule returned HTTP ${response.status}`);
    const data: { events?: ESPNEvent[] } = await response.json();
    return (data.events ?? [])
      .map((event) => scheduleFixture(event, division, league, knownTeams, now))
      .filter((fixture): fixture is UpcomingFixture => fixture !== null);
  }) : [];
  const [card, ...schedules] = await Promise.allSettled([
    fetchUpcomingFixtures(),
    ...requests,
  ]);
  const fixtures = new Map<string, UpcomingFixture>();
  for (const schedule of schedules) {
    if (schedule.status === "fulfilled") {
      for (const fixture of schedule.value) fixtures.set(fixtureIdentity(fixture), fixture);
    }
  }
  if (card.status === "fulfilled") {
    for (const fixture of card.value) {
      if (fixture.division === division && fixture.date >= today && !fixture.result) {
        fixtures.set(fixtureIdentity(fixture), { ...fixture, source: "football-data" });
      }
    }
  }
  if (!fixtures.size && schedules.some((schedule) => schedule.status === "rejected")) {
    throw new Error("The live schedule could not be loaded. Please try again.");
  }
  return [...fixtures.values()].sort((a, b) =>
    a.date.localeCompare(b.date) || (a.kickoff_time ?? "").localeCompare(b.kickoff_time ?? "")
  );
}
