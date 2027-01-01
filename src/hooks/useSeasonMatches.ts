import { useQuery } from "@tanstack/react-query";
import {
  fetchSeasonIndex,
  fetchAllSeasonMatches,
} from "../lib/seasonsData";
import { fetchLeagueFixtures } from "../lib/upcomingFixtures";
import type { SeasonIndex, SeasonMatch, UpcomingFixture } from "../lib/seasonTypes";

export function useSeasonIndex(competition = "premier_league") {
  return useQuery<SeasonIndex>({
    queryKey: ["season-index", competition],
    queryFn: () => fetchSeasonIndex(competition),
    staleTime: Infinity,
    gcTime: 1000 * 60 * 60 * 2, // 2 hours
    refetchOnWindowFocus: false,
  });
}

export function useSeasonMatches(competition = "premier_league") {
  return useQuery<SeasonMatch[]>({
    queryKey: ["season-matches", competition],
    queryFn: () => fetchAllSeasonMatches(competition),
    staleTime: Infinity,
    gcTime: 1000 * 60 * 60 * 2,
    refetchOnWindowFocus: false,
  });
}

export function useUpcomingFixtures(division: string, history: SeasonMatch[]) {
  return useQuery<UpcomingFixture[]>({
    queryKey: ["season-fixtures", division],
    queryFn: () => fetchLeagueFixtures(division, history),
    staleTime: 1000 * 60 * 5,
    refetchInterval: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 30,
  });
}
