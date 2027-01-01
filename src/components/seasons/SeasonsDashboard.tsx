import React, { useState, useMemo } from "react";
import {
  Loader2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import type { SeasonMatch, UpcomingFixture } from "../../lib/seasonTypes";
import { useSeasonMatches, useSeasonIndex } from "../../hooks/useSeasonMatches";
import { AVAILABLE_COMPETITIONS, getCompetitionFlag } from "../../lib/seasonsData";
import { canonicalTeam } from "../../lib/teamRegistry";
import { getAllSeasonTeams } from "../../lib/seasonsAnalytics";
import { SeasonOverview } from "./SeasonOverview";
import { SeasonTeamAnalysis } from "./SeasonTeamAnalysis";
import { SeasonMatchPredictor } from "./SeasonMatchPredictor";
import { SeasonComboPredictor } from "./SeasonComboPredictor";
import { SeasonTrends } from "./SeasonTrends";
import { SeasonBacktestView } from "./SeasonBacktestView";
import { SeasonFixturesTable } from "./SeasonFixturesTable";
import { SeasonDataTable } from "./SeasonDataTable";
import { SeasonFilterBar, type SeasonFiltersState } from "./SeasonFilterBar";
import { SeasonMatchDetailSheet } from "./SeasonMatchDetailSheet";
import type { SeasonsTab } from "../layout/Header";

export type { SeasonsTab } from "../layout/Header";

interface SeasonsDashboardProps {
  activeTab?: SeasonsTab;
  onTabChange?: (tab: SeasonsTab) => void;
  competition?: string;
  onCompetitionChange?: (comp: string) => void;
}

export const SeasonsDashboard: React.FC<SeasonsDashboardProps> = ({
  activeTab: controlledTab,
  onTabChange: setControlledTab,
  competition: controlledCompetition,
  onCompetitionChange: setControlledCompetition,
}) => {
  const [internalCompetition, setInternalCompetition] = useState<string>("premier_league");
  const activeCompetition = controlledCompetition ?? internalCompetition;

  const currentCompConfig = useMemo(() => {
    return (
      AVAILABLE_COMPETITIONS.find((c) => c.id === activeCompetition) ||
      AVAILABLE_COMPETITIONS[0]
    );
  }, [activeCompetition]);

  const { data: allMatches = [], isLoading, error, refetch } = useSeasonMatches(activeCompetition);
  const { data: seasonIndex } = useSeasonIndex(activeCompetition);

  const [selectedSeason, setSelectedSeason] = useState<string | null>(null);
  const [internalTab, setInternalTab] = useState<SeasonsTab>("explorer");
  const rawTab = controlledTab ?? internalTab;
  const currentTab =
    rawTab === "overview"
      ? "standings"
      : rawTab === "teams"
      ? "deepdive"
      : rawTab;

  const setCurrentTab = (tab: SeasonsTab) => {
    if (setControlledTab) {
      setControlledTab(tab);
    } else {
      setInternalTab(tab);
    }
  };

  const [selectedTeam, setSelectedTeam] = useState<string>("Arsenal");
  const [predHome, setPredHome] = useState<string>("Liverpool");
  const [predAway, setPredAway] = useState<string>("Arsenal");
  const [predictionRequest, setPredictionRequest] = useState<{
    home: string; away: string; fixture?: UpcomingFixture; competition: string; id: number;
  }>();
  React.useEffect(() => {
    if (currentTab !== "predictor" || predictionRequest?.competition !== activeCompetition) {
      setPredictionRequest(undefined);
    }
  }, [currentTab, activeCompetition, predictionRequest?.competition]);

  const handleCompetitionChange = (compId: string) => {
    if (setControlledCompetition) {
      setControlledCompetition(compId);
    } else {
      setInternalCompetition(compId);
    }

    if (compId === "efl_championship") {
      setSelectedTeam("Millwall");
      setPredHome("Millwall");
      setPredAway("QPR");
    } else if (compId === "laliga_primera") {
      setSelectedTeam("Real Madrid");
      setPredHome("Real Madrid");
      setPredAway("Barcelona");
    } else if (compId === "laliga_segunda") {
      setSelectedTeam("Las Palmas");
      setPredHome("Las Palmas");
      setPredAway("Eibar");
    } else if (compId === "bundesliga_1") {
      setSelectedTeam("Bayern Munich");
      setPredHome("Bayern Munich");
      setPredAway("Dortmund");
    } else if (compId === "bundesliga_2") {
      setSelectedTeam("Nurnberg");
      setPredHome("Nurnberg");
      setPredAway("Greuther Furth");
    } else if (compId === "serie_a") {
      setSelectedTeam("Inter");
      setPredHome("Inter");
      setPredAway("Milan");
    } else if (compId === "serie_b") {
      setSelectedTeam("Palermo");
      setPredHome("Palermo");
      setPredAway("Sampdoria");
    } else if (compId === "le_championnat") {
      setSelectedTeam("Paris SG");
      setPredHome("Paris SG");
      setPredAway("Marseille");
    } else if (compId === "ligue_2") {
      setSelectedTeam("Clermont");
      setPredHome("Clermont");
      setPredAway("Grenoble");
    } else if (compId === "eredivisie") {
      setSelectedTeam("Ajax");
      setPredHome("Ajax");
      setPredAway("Feyenoord");
    } else if (compId === "liga_1") {
      setSelectedTeam("Benfica");
      setPredHome("Benfica");
      setPredAway("Porto");
    } else if (compId === "jupiter_league") {
      setSelectedTeam("Club Brugge");
      setPredHome("Club Brugge");
      setPredAway("Anderlecht");
    } else if (compId === "sco_premier_league") {
      setSelectedTeam("Celtic");
      setPredHome("Celtic");
      setPredAway("Rangers");
    } else if (compId === "sco_championship") {
      setSelectedTeam("Dunfermline");
      setPredHome("Dunfermline");
      setPredAway("Raith Rvs");
    } else if (compId === "ligi_1") {
      setSelectedTeam("Galatasaray");
      setPredHome("Galatasaray");
      setPredAway("Fenerbahce");
    } else if (compId === "ethniki_katigoria") {
      setSelectedTeam("Olympiakos");
      setPredHome("Olympiakos");
      setPredAway("Panathinaikos");
    } else {
      setSelectedTeam("Arsenal");
      setPredHome("Liverpool");
      setPredAway("Arsenal");
    }

    setExplorerFilters((prev) => ({ ...prev, team: "all" }));
  };

  // Explorer state
  const [selectedDetailMatch, setSelectedDetailMatch] = useState<SeasonMatch | null>(null);
  const [explorerFilterState, setExplorerFilters] = useState<SeasonFiltersState>({
    search: "",
    season: "",
    team: "all",
    result: "all",
    goals: "all",
  });

  // Extract distinct available seasons from index or matches
  const availableSeasons = useMemo(() => {
    if (seasonIndex?.seasons) {
      return [...seasonIndex.seasons].map((s) => s.season).sort().reverse();
    }
    const set = new Set<string>();
    for (const m of allMatches) {
      if (m.season) set.add(m.season);
    }
    return Array.from(set).sort().reverse();
  }, [seasonIndex, allMatches]);

  // An untouched Explorer filter follows the latest available season.
  const explorerFilters = useMemo(() => ({
    ...explorerFilterState,
    season: explorerFilterState.season || availableSeasons[0] || "all",
  }), [explorerFilterState, availableSeasons]);

  // Default to the latest available season until the user selects one.
  const activeSeason =
    selectedSeason === "all" || (selectedSeason && availableSeasons.includes(selectedSeason))
      ? selectedSeason
      : availableSeasons[0] ?? "";

  // Filter matches based on selected season (for overview, teams, fixtures)
  const seasonFilteredMatches = useMemo(() => {
    if (activeSeason === "all") return allMatches;
    return allMatches.filter((m) => m.season === activeSeason);
  }, [allMatches, activeSeason]);

  // Teams available across all seasons: one entry per club, labelled with the
  // spelling the season files use most.
  const availableTeams = useMemo(() => getAllSeasonTeams(allMatches), [allMatches]);

  // A club picked from a standings row or a competition preset can arrive spelled
  // differently from that label ("Sheffield Utd"), so match on the id instead of
  // letting a strict includes() drop the choice to the first team in the list.
  const deepDiveTeam = useMemo(() => {
    const id = canonicalTeam(selectedTeam);
    return (
      availableTeams.find((t) => canonicalTeam(t) === id) ??
      availableTeams[0] ??
      "Arsenal"
    );
  }, [availableTeams, selectedTeam]);

  // Explorer filtered matches
  const explorerFilteredMatches = useMemo(() => {
    let res = allMatches;

    if (explorerFilters.season !== "all") {
      res = res.filter((m) => m.season === explorerFilters.season);
    }

    if (explorerFilters.team !== "all") {
      const teamId = canonicalTeam(explorerFilters.team);
      res = res.filter(
        (m) =>
          canonicalTeam(m.home_team) === teamId ||
          canonicalTeam(m.away_team) === teamId
      );
    }

    if (explorerFilters.result !== "all") {
      res = res.filter((m) => m.result === explorerFilters.result);
    }

    if (explorerFilters.goals !== "all") {
      // A fixture with no full-time result has no total, so it belongs to no
      // goals band; `?? 0` would file it as under 2.5.
      if (explorerFilters.goals === "over25") {
        res = res.filter((m) => m.total_goals !== null && m.total_goals > 2.5);
      } else if (explorerFilters.goals === "under25") {
        res = res.filter((m) => m.total_goals !== null && m.total_goals < 2.5);
      } else if (explorerFilters.goals === "btts") {
        res = res.filter(
          (m) => m.home_goals !== null && m.away_goals !== null &&
            m.home_goals > 0 && m.away_goals > 0
        );
      }
    }

    if (explorerFilters.search.trim()) {
      const q = explorerFilters.search.trim().toLowerCase();
      // Search by club, not by spelling: the tables print the source's own
      // string, and one club has more than one ("Sheffield Utd").
      const id = canonicalTeam(q);
      res = res.filter(
        (m) =>
          m.home_team.toLowerCase().includes(q) ||
          m.away_team.toLowerCase().includes(q) ||
          canonicalTeam(m.home_team) === id ||
          canonicalTeam(m.away_team) === id ||
          (m.referee && m.referee.toLowerCase().includes(q)) ||
          (m.score && m.score.toLowerCase().includes(q))
      );
    }

    return res;
  }, [allMatches, explorerFilters]);

  const handleSelectTeamFromStandings = (team: string) => {
    setSelectedTeam(team);
    setCurrentTab("deepdive");
  };

  const handlePredictMatchup = (home: string, away: string, fixture?: UpcomingFixture) => {
    setPredHome(home);
    setPredAway(away);
    setPredictionRequest({ home, away, fixture, competition: activeCompetition, id: Date.now() });
    setCurrentTab("predictor");
  };

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
        <Loader2 className="h-8 w-8 text-primary animate-spin mb-3" />
        <h3 className="text-sm font-bold text-foreground">Loading {currentCompConfig.name} seasons</h3>
        <p className="text-xs text-muted-foreground mt-1 max-w-sm">
          Fetching six seasons of match stats and odds (2021–2022 to 2026–2027)...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
        <AlertCircle className="h-8 w-8 text-destructive mb-3" />
        <h3 className="text-sm font-bold text-foreground">Couldn't load the seasons data</h3>
        <p className="text-xs text-muted-foreground mt-1">
          {error instanceof Error ? error.message : "Network error"}
        </p>
        <p className="text-xs text-muted-foreground mt-1 mb-4">
          Check your connection, then try again.
        </p>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col mx-auto w-full">
      {/* Top Banner & Season Selector Bar. Explorer and Combos carry their own
          header with the league picker, because the season window means nothing
          to either of them. */}
      {currentTab !== "explorer" && currentTab !== "combos" && (
        <div className="flex flex-col md:flex-row md:items-center justify-between py-2 gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold text-foreground flex items-center gap-2">
                <span>{getCompetitionFlag(currentCompConfig.countryCode)}</span>
                <span>{currentCompConfig.name} Seasons</span>
              </h1>
            </div>
          </div>

          {/* Competition & Season Selectors */}
          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-muted-foreground">League:</label>
              <SearchableSelect
                size="sm"
                value={activeCompetition}
                onValueChange={handleCompetitionChange}
                options={AVAILABLE_COMPETITIONS.map((c) => ({
                  value: c.id,
                  label: c.name,
                  icon: getCompetitionFlag(c.countryCode),
                  sublabel: `${c.division} · ${c.country}`,
                }))}
                searchPlaceholder="Search leagues..."
                className="min-w-44 font-semibold"
                popoverWidth="w-56"
              />
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-muted-foreground">Season:</label>
              <NativeSelect
                value={activeSeason}
                onChange={(e) => setSelectedSeason(e.target.value)}
                className="text-xs font-semibold h-8 min-w-40"
              >
                <NativeSelectOption value="all">All Seasons Combined (2021–2027)</NativeSelectOption>
                {availableSeasons.map((s) => (
                  <NativeSelectOption key={s} value={s}>
                    Season {s}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </div>
        </div>
      )}

      {/* Active Tab Content Area */}
      {currentTab === "explorer" && (
        <div>
          <SeasonFilterBar
            filters={explorerFilters}
            onFilterChange={setExplorerFilters}
            onReset={() =>
              setExplorerFilters({
                search: "",
                season: "",
                team: "all",
                result: "all",
                goals: "all",
              })
            }
            availableSeasons={availableSeasons}
            availableTeams={availableTeams}
            filteredCount={explorerFilteredMatches.length}
            totalCount={allMatches.length}
            activeCompetition={activeCompetition}
            onCompetitionChange={handleCompetitionChange}
          />
          <SeasonDataTable
            matches={explorerFilteredMatches}
            allMatches={allMatches}
            onSelectMatch={(m) => setSelectedDetailMatch(m)}
            onNavigateToPredictor={handlePredictMatchup}
            onNavigateToTeam={handleSelectTeamFromStandings}
          />
        </div>
      )}

      {currentTab === "standings" && (
        <SeasonOverview
          matches={seasonFilteredMatches}
          seasonName={activeSeason === "all" ? "All Seasons (2021–2027)" : `Season ${activeSeason}`}
          leagueName={currentCompConfig.name}
          onSelectTeam={handleSelectTeamFromStandings}
        />
      )}

      {currentTab === "deepdive" && (
        <SeasonTeamAnalysis
          matches={seasonFilteredMatches}
          seasonName={activeSeason === "all" ? "All Seasons" : `Season ${activeSeason}`}
          selectedTeam={deepDiveTeam}
          onSelectTeam={setSelectedTeam}
          onPredictWithTeam={handlePredictMatchup}
        />
      )}

      {currentTab === "predictor" && (
        <SeasonMatchPredictor
          key={`${activeCompetition}-${predictionRequest?.id ?? "next"}`}
          matches={allMatches}
          competition={activeCompetition}
          initialMatchup={predictionRequest?.competition === activeCompetition ? predictionRequest : undefined}
          defaultHomeTeam={predHome}
          defaultAwayTeam={predAway}
        />
      )}

      {currentTab === "combos" && (
        <SeasonComboPredictor
          matches={allMatches}
          competition={activeCompetition}
          onCompetitionChange={handleCompetitionChange}
          onPredictMatchup={handlePredictMatchup}
        />
      )}

      {currentTab === "trends" && <SeasonTrends allMatches={allMatches} />}

      {currentTab === "backtest" && <SeasonBacktestView allMatches={allMatches} />}

      {currentTab === "fixtures" && (
        <SeasonFixturesTable
          matches={seasonFilteredMatches}
          onSelectTeamForAnalysis={handleSelectTeamFromStandings}
        />
      )}

      {/* Full 132-column stats and odds detail sheet */}
      <SeasonMatchDetailSheet
        match={selectedDetailMatch}
        onClose={() => setSelectedDetailMatch(null)}
        onSelectTeamForAnalysis={handleSelectTeamFromStandings}
        onPredictMatchup={handlePredictMatchup}
      />
    </div>
  );
};
