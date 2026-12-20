import { useQuery } from "@tanstack/react-query";
import type { SeasonHistoryRow } from "../lib/dixonColes";

export function usePredictorHistory(enabled = true) {
  return useQuery<SeasonHistoryRow[]>({
    queryKey: ["predictor-season-history"],
    queryFn: async () => {
      const response = await fetch("/data/predictor-history.json");
      if (!response.ok) throw new Error(`Predictor history unavailable (HTTP ${response.status})`);
      return response.json();
    },
    enabled,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    refetchOnWindowFocus: false,
  });
}
