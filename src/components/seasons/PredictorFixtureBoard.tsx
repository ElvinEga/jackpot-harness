import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { TeamLogo } from "@/components/TeamLogo";
import { fixtureKey } from "../../lib/seasonsCombos";
import { localFixtureDate } from "../../lib/predictorFixtures";
import type { UpcomingFixture } from "../../lib/seasonTypes";

interface Props {
  fixtures: UpcomingFixture[];
  selected?: UpcomingFixture;
  loading: boolean;
  failed: boolean;
  refreshing: boolean;
  unavailable: boolean;
  now: number;
  onSelect: (fixture: UpcomingFixture) => void;
  onRetry: () => void;
}

export function PredictorFixtureBoard({ fixtures, selected, loading, failed, refreshing, unavailable, now, onSelect, onRetry }: Props) {
  const [pickedDate, setPickedDate] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  const selectedDate = selected?.kickoff_at ? localFixtureDate(selected.kickoff_at) : undefined;
  const previousSelectedDate = useRef(selectedDate);
  useEffect(() => {
    // Follow a moved game only when viewing its old day; preserve other date browsing.
    if (selectedDate && pickedDate === previousSelectedDate.current && selectedDate !== previousSelectedDate.current) {
      setPickedDate(selectedDate);
    }
    previousSelectedDate.current = selectedDate;
  }, [selectedDate, pickedDate]);
  const dates = [...new Set(fixtures.map((fixture) => localFixtureDate(fixture.kickoff_at!)))];
  const activeDate = pickedDate ?? selectedDate ?? dates[0] ?? localFixtureDate(now);
  const games = fixtures.filter((fixture) => localFixtureDate(fixture.kickoff_at!) === activeDate);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const chooseDate = (date: string) => { setPickedDate(date); setExpanded(false); };

  return (
    <section aria-label="Upcoming fixtures" className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div>
          <h2 className="text-sm font-semibold">Upcoming fixtures</h2>
          <p className="text-xs text-muted-foreground">Choose a game to see its prediction · {timezone}</p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium">
          Match date
          <input type="date" aria-label="Fixture date" value={activeDate} min={localFixtureDate(now)}
            onChange={(event) => { if (event.target.value) chooseDate(event.target.value); }}
            className="rounded-md border border-input bg-background px-2 py-1.5 focus-visible:outline-2 focus-visible:outline-ring" />
        </label>
      </div>
      {dates.length > 0 && <div aria-label="Available fixture days" className="flex gap-2 overflow-x-auto p-3">
        {dates.map((date) => <button key={date} type="button" aria-pressed={activeDate === date}
          onClick={() => chooseDate(date)}
          className={`shrink-0 rounded-lg border px-3 py-2 text-xs focus-visible:outline-2 focus-visible:outline-ring ${activeDate === date ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted/30 hover:bg-muted"}`}>
          {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
        </button>)}
      </div>}
      <div role="status" className="px-4 text-xs text-muted-foreground">
        {loading && <p className="py-3">Loading upcoming games… You can still choose teams below.</p>}
        {failed && <p className="py-3">Could not refresh the schedule. You can still choose teams below. <button type="button" onClick={onRetry} className="underline">Retry</button></p>}
        {refreshing && !loading && <p className="pb-2">Refreshing schedule…</p>}
        {unavailable && <p className="pb-3">The selected fixture is no longer upcoming or available. Choose another game below.{fixtures[0] && <> <button type="button" className="underline" onClick={() => { chooseDate(localFixtureDate(fixtures[0].kickoff_at!)); onSelect(fixtures[0]); }}>Select next game</button></>}</p>}
        {!loading && !failed && fixtures.length === 0 && <p className="py-3">No upcoming fixtures in the available schedule. Choose teams below or <button type="button" onClick={onRetry} className="underline">refresh</button>.</p>}
        {fixtures.length > 0 && games.length === 0 && <p className="pb-4">No games scheduled for this date. <button type="button" className="underline" onClick={() => chooseDate(dates.find((date) => date > activeDate) ?? dates[0])}>Go to next available day</button></p>}
      </div>
      <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2 xl:grid-cols-3">
        {games.map((fixture, index) => {
          const chosen = !!selected && fixtureKey(selected) === fixtureKey(fixture);
          return <button key={fixtureKey(fixture)} type="button" aria-pressed={chosen} onClick={() => onSelect(fixture)}
            className={`${!expanded && index >= 3 && !chosen ? "hidden sm:flex" : "flex"} min-w-0 flex-col gap-2 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${chosen ? "border-primary bg-primary/10" : "border-border hover:bg-muted/50"}`}>
            <span className="flex w-full justify-between gap-2 text-[11px] text-muted-foreground">
              <time dateTime={fixture.kickoff_at}>{new Date(fixture.kickoff_at!).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</time>
              <span>{chosen ? "Selected · Prediction below" : "View prediction"}</span>
            </span>
            <span className="flex items-center gap-2 text-sm font-medium"><TeamLogo team={fixture.home_team} size={20} />{fixture.home_team}</span>
            <span className="flex items-center gap-2 text-sm font-medium"><TeamLogo team={fixture.away_team} size={20} />{fixture.away_team}</span>
          </button>;
        })}
      </div>
      {games.length > 3 && <div className="px-3 pb-3 sm:hidden"><Button variant="outline" size="sm" className="w-full" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Show fewer games" : `Show all games (${games.length})`}</Button></div>}
    </section>
  );
}
