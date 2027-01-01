import type { SeasonMatch, UpcomingFixture } from "./seasonTypes";
import { fixtureKey } from "./seasonsCombos";

/** Use the same timezone for the date input, day groups and displayed kickoff. */
export function localFixtureDate(instant: string | number, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function upcomingPredictorFixtures(fixtures: UpcomingFixture[], now: number): UpcomingFixture[] {
  return fixtures.filter((fixture) => fixture.kickoff_at && Date.parse(fixture.kickoff_at) > now)
    .sort((a, b) => Date.parse(a.kickoff_at!) - Date.parse(b.kickoff_at!));
}

export function refreshedPredictorFixture(
  selected: UpcomingFixture | undefined,
  fixtures: UpcomingFixture[],
  scheduleLoaded: boolean,
  now: number,
): UpcomingFixture | undefined {
  if (!selected) return undefined;
  const current = scheduleLoaded ? fixtures.find((fixture) => {
    if (fixture.division !== selected.division) return false;
    if (fixture.source === selected.source && fixture.source_event_id && selected.source_event_id) {
      return fixture.source_event_id === selected.source_event_id;
    }
    return fixtureKey(fixture) === fixtureKey(selected);
  }) : selected;
  return current?.kickoff_at && Date.parse(current.kickoff_at) > now ? current : undefined;
}

export function historyBeforeFixture(matches: SeasonMatch[], fixture?: UpcomingFixture): SeasonMatch[] {
  // Season kickoff_time uses the source timezone. Exclude the fixture's whole source day
  // rather than interpreting an ambiguous historical time as device-local time.
  return fixture ? matches.filter((match) => match.date < fixture.date) : matches;
}
