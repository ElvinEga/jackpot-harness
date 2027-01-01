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

// League-scoped names prevent ambiguous global aliases from joining unrelated clubs.
const SCHEDULE_NAMES: Record<string, Record<string, string>> = {
  E0: { "Manchester United": "Man United" },
  D2: { "Karlsruher SC": "Karlsruhe" },
  G1: { "Asteras Tripoli": "Asteras Tripolis" },
  SP1: { "Athletic Club": "Ath Bilbao", "Deportivo": "La Coruna" },
  SP2: { "Real Sociedad II": "Sociedad B", "CD Sabadell": "Sabadell", "RC Celta Fortuna": "Celta B" },
  I1: { "Internazionale": "Inter" },
  F2: { "Dijon FCO": "Dijon", "Red Star FC 93": "Red Star", "Stade Laval": "Laval" },
  N1: { "FC Twente": "Twente" },
  P1: { "Vitória de Guimaraes": "Guimaraes" },
  SC1: { "Queen's Park": "Queens Park" },
};

interface ESPNCompetitor {
  homeAway: string;
  team?: { displayName?: string; shortDisplayName?: string; location?: string; name?: string };
}

interface ESPNEvent {
  id?: string;
  date?: string;
  competitions?: {
    date?: string;
    timeValid?: boolean;
    status?: { type?: { name?: string; state?: string } };
    competitors?: ESPNCompetitor[];
  }[];
}

function teamName(competitor: ESPNCompetitor, knownTeams: Map<string, string>, division: string): string | null {
  const team = competitor.team;
  const names = [team?.displayName, team?.shortDisplayName, team?.location, team?.name]
    .filter((name): name is string => Boolean(name));
  for (const name of names) {
    const alias = SCHEDULE_NAMES[division]?.[name];
    if (alias) return knownTeams.get(canonicalTeam(alias)) ?? alias;
  }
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
  const homeName = home && teamName(home, knownTeams, division);
  const awayName = away && teamName(away, knownTeams, division);
  if (!homeName || !awayName) return null;

  const date = kickoff.toISOString().slice(0, 10);
  const year = kickoff.getUTCFullYear() - (kickoff.getUTCMonth() < 6 ? 1 : 0);
  return {
    source: "espn",
    source_event_id: event.id,
    kickoff_at: kickoff.toISOString(),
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

  const knownTeams = new Map<string, string>();
  for (const match of history) {
    for (const name of [match.home_team, match.away_team]) {
      knownTeams.set(canonicalTeam(name), name);
    }
  }
  const league = history[history.length - 1]?.league ?? division;
  const observed = new Set<string>();
  const loadDay = async (offset: number): Promise<UpcomingFixture[]> => {
    const day = new Date(now + offset * 86400000).toISOString().slice(0, 10).replaceAll("-", "");
    const response = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${day}`,
      { signal: AbortSignal.timeout(15000) }
    );
    if (!response.ok) throw new Error(`ESPN schedule returned HTTP ${response.status}`);
    const data: { events?: ESPNEvent[] } = await response.json();
    if (!Array.isArray(data.events)) throw new Error("The live schedule returned invalid data");
    for (const event of data.events) {
      const competition = event.competitions?.[0];
      const home = competition?.competitors?.find((team) => team.homeAway === "home");
      const away = competition?.competitors?.find((team) => team.homeAway === "away");
      const homeName = home && teamName(home, knownTeams, division);
      const awayName = away && teamName(away, knownTeams, division);
      const date = (competition?.date ?? event.date ?? "").slice(0, 10);
      if (date && homeName && awayName) {
        observed.add(`${date}|${canonicalTeam(homeName)}|${canonicalTeam(awayName)}`);
      }
    }
    return data.events
      .map((event) => scheduleFixture(event, division, league, knownTeams, now))
      .filter((fixture): fixture is UpcomingFixture => fixture !== null);
  };
  const [card, ...schedules] = await Promise.allSettled([
    fetchUpcomingFixtures(),
    ...(slug ? Array.from({ length: 9 }, (_, i) => loadDay(i - 1)) : []),
  ]);
  // During winter breaks look farther ahead to show the next league round.
  if (slug && !schedules.some((s) => s.status === "fulfilled" && s.value.length)) {
    for (let start = 8; start < 29; start += 7) {
      const next = await Promise.allSettled(Array.from({ length: 7 }, (_, i) => loadDay(start + i)));
      schedules.push(...next);
      if (next.some((s) => s.status === "fulfilled" && s.value.length)) break;
    }
  }
  const fixtures = new Map<string, UpcomingFixture>();
  for (const schedule of schedules) {
    if (schedule.status === "fulfilled") {
      for (const fixture of schedule.value) fixtures.set(fixtureIdentity(fixture), fixture);
    }
  }
  if (card.status === "fulfilled") {
    for (const fixture of card.value) {
      if (fixture.division !== division || fixture.result) continue;
      const key = fixtureIdentity(fixture);
      const live = fixtures.get(key);
      if (live) {
        // Keep current kickoff and status from ESPN, retaining market prices.
        fixtures.set(key, { ...live, odds: fixture.odds });
      } else if (!observed.has(key) && fixture.kickoff_time) {
        // Football Data times are UK local time, including British Summer Time.
        const noon = new Date(`${fixture.date}T12:00:00Z`);
        const ukHour = Number(new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23",
        }).format(noon));
        const kickoff = new Date(`${fixture.date}T${fixture.kickoff_time}:00Z`).getTime()
          - (ukHour - 12) * 3600000;
        if (Number.isFinite(kickoff) && kickoff > now) {
          fixtures.set(key, { ...fixture, source: "football-data", kickoff_at: new Date(kickoff).toISOString() });
        }
      }
    }
  }
  if (!fixtures.size && (card.status === "rejected" || schedules.some((s) => s.status === "rejected"))) {
    throw new Error("The live schedule could not be loaded. Please try again.");
  }
  return [...fixtures.values()].sort((a, b) =>
    (a.kickoff_at ?? a.date).localeCompare(b.kickoff_at ?? b.date)
  );
}
