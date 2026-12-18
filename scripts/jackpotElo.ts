import type { Match } from '../src/lib/types';
import { canonicalTeam } from '../src/lib/teamRegistry';

export type OutcomeProbabilities = { home: number; draw: number; away: number };
type Rating = { date: string; value: number };
const ids = new Map<string, string>();
function club(name: string): string {
  let id = ids.get(name);
  if (id === undefined) { id = canonicalTeam(name); ids.set(name, id); }
  return id;
}
const timelines = new WeakMap<Match[], Map<string, Rating[]>>();
function ratingHistory(matches: Match[]): Map<string, Rating[]> {
  const cached = timelines.get(matches);
  if (cached) return cached;
  const ratings = new Map<string, number>();
  const timeline = new Map<string, Rating[]>();
  const days = new Map<string, Match[]>();
  for (const m of matches) {
    if (!m.date || !['home', 'draw', 'away'].includes(m.result || '')) continue;
    const day = days.get(m.date) || [];
    day.push(m);
    days.set(m.date, day);
  }
  for (const date of [...days.keys()].sort()) {
    const changes = new Map<string, number>();
    // Simultaneous daily updates avoid source-file-order effects.
    for (const m of days.get(date)!) {
      const home = club(m.home_team), away = club(m.away_team);
      const expected = 1 / (1 + 10 ** (((ratings.get(away) || 0) - (ratings.get(home) || 0) - 45) / 400));
      const actual = m.result === 'home' ? 1 : m.result === 'draw' ? 0.5 : 0;
      const change = 24 * (actual - expected);
      changes.set(home, (changes.get(home) || 0) + change);
      changes.set(away, (changes.get(away) || 0) - change);
    }
    for (const [id, change] of changes) {
      const value = (ratings.get(id) || 0) + change;
      ratings.set(id, value);
      const entries = timeline.get(id) || [];
      entries.push({date, value});
      timeline.set(id, entries);
    }
  }
  timelines.set(matches, timeline);
  return timeline;
}

/** Opponent-adjusted ratings, queried strictly before a prediction's cutoff. */
export function eloProbabilities(matches: Match[], homeTeam: string, awayTeam: string, cutoff?: string): OutcomeProbabilities {
  const timeline = ratingHistory(matches);
  function rating(name: string): number {
    const entries = timeline.get(club(name)) || [];
    let lo = 0, hi = entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (!cutoff || entries[mid].date < cutoff) lo = mid + 1;
      else hi = mid;
    }
    return entries[lo - 1]?.value || 0;
  }
  const share = 1 / (1 + 10 ** ((rating(awayTeam) - rating(homeTeam) - 45) / 400));
  const draw = 0.29 * 4 * share * (1 - share);
  return { home: (1 - draw) * share, draw, away: (1 - draw) * (1 - share) };
}
