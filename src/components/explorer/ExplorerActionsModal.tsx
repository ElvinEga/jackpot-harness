import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Goal,
  Layers,
  Sparkles,
  Swords,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";

import { TeamLogo } from "@/components/TeamLogo";
import { computePositionStats } from "../../lib/positions";
import {
  calculateScoreProbabilities,
  predictMatch,
} from "../../lib/predictions";
import {
  computeTeamForm,
  computeTeamH2H,
  getAllTeams,
  getTeamAppearances,
} from "../../lib/teams";
import { predictDixonColes } from "../../lib/dixonColes";
import { usePredictorHistory } from "../../hooks/usePredictorHistory";
import type { Match, PositionStat } from "../../lib/types";
import { TeamSearchInput } from "../common/TeamSearchInput";

export type ExplorerActionType = "h2h" | "position" | "likelihood" | "goals";

interface ExplorerActionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAction?: ExplorerActionType;
  selectedMatches: Match[];
  allMatches: Match[];
  onNavigateToH2H?: (teamA: string, teamB: string) => void;
}

export const ExplorerActionsModal: React.FC<ExplorerActionsModalProps> = ({
  isOpen,
  onClose,
  initialAction = "h2h",
  selectedMatches,
  allMatches,
  onNavigateToH2H,
}) => {
  const [useDixonColes, setUseDixonColes] = useState(false);
  const seasonHistory = usePredictorHistory(isOpen && useDixonColes);
  const [activeTab, setActiveTab] = useState<ExplorerActionType>(initialAction);

  // Focus match (first selected or latest)
  const focusMatch = selectedMatches[0] || null;

  // Custom team inputs for Team vs Team
  const [teamA, setTeamA] = useState<string>(
    focusMatch?.home_team || "Arsenal",
  );
  const [teamB, setTeamB] = useState<string>(
    focusMatch?.away_team || "Chelsea",
  );
  const [selectedPosition, setSelectedPosition] = useState<number>(
    focusMatch?.position || 1,
  );

  // Update teams when focusMatch changes or modal opens
  useEffect(() => {
    if (focusMatch) {
      setTeamA(focusMatch.home_team);
      setTeamB(focusMatch.away_team);
      if (focusMatch.position) {
        setSelectedPosition(focusMatch.position);
      }
    }
  }, [focusMatch, isOpen]);

  useEffect(() => {
    setActiveTab(initialAction);
  }, [initialAction, isOpen]);

  // Unique teams list for autocomplete
  const allTeams = useMemo(() => getAllTeams(allMatches), [allMatches]);
  const teamAppearances = useMemo(
    () => getTeamAppearances(allMatches),
    [allMatches],
  );

  // Position statistics (1..20)
  const positionStats: PositionStat[] = useMemo(() => {
    return computePositionStats(allMatches, 20);
  }, [allMatches]);

  const currentPosStat = useMemo(() => {
    return (
      positionStats.find((p) => p.position === selectedPosition) ||
      positionStats[0]
    );
  }, [positionStats, selectedPosition]);

  // Head-to-Head analysis
  const h2h = useMemo(() => {
    return computeTeamH2H(allMatches, teamA, teamB);
  }, [allMatches, teamA, teamB]);

  // Team Forms
  const formA = useMemo(
    () => computeTeamForm(allMatches, teamA),
    [allMatches, teamA],
  );
  const formB = useMemo(
    () => computeTeamForm(allMatches, teamB),
    [allMatches, teamB],
  );

  // Poisson & Prediction
  const prediction = useMemo(() => {
    if (useDixonColes && seasonHistory.data) {
      return predictDixonColes(allMatches, seasonHistory.data, teamA, teamB, {}, selectedPosition);
    }
    return predictMatch(
      allMatches,
      teamA,
      teamB,
      selectedPosition,
      positionStats,
    );
  }, [allMatches, teamA, teamB, selectedPosition, positionStats, seasonHistory.data, useDixonColes]);

  // Goals & Probabilities
  const goalsModel = useMemo(() => {
    const baseHome = 1.35;
    const baseAway = 1.05;

    const attackA =
      formA.matchesCount >= 3
        ? Math.max(0.6, Math.min(2.2, formA.avgGF / baseHome))
        : 1.0;
    const defenseB =
      formB.matchesCount >= 3
        ? Math.max(0.6, Math.min(2.2, formB.avgGA / baseHome))
        : 1.0;
    const attackB =
      formB.matchesCount >= 3
        ? Math.max(0.6, Math.min(2.2, formB.avgGF / baseAway))
        : 1.0;
    const defenseA =
      formA.matchesCount >= 3
        ? Math.max(0.6, Math.min(2.2, formA.avgGA / baseAway))
        : 1.0;

    const lambdaH = Number(
      Math.max(0.3, Math.min(4.0, baseHome * attackA * defenseB)).toFixed(2),
    );
    const lambdaA = Number(
      Math.max(0.3, Math.min(4.0, baseAway * attackB * defenseA)).toFixed(2),
    );

    const sim = calculateScoreProbabilities(lambdaH, lambdaA, 5);

    let over15 = 0;
    let over25 = 0;
    let over35 = 0;
    let btts = 0;
    for (const sc of sim.scores) {
      const tot = sc.homeGoals + sc.awayGoals;
      if (tot > 1.5) over15 += sc.probability;
      if (tot > 2.5) over25 += sc.probability;
      if (tot > 3.5) over35 += sc.probability;
      if (sc.homeGoals > 0 && sc.awayGoals > 0) btts += sc.probability;
    }

    return {
      lambdaH,
      lambdaA,
      sim,
      over15: Number(over15.toFixed(1)),
      over25: Number(over25.toFixed(1)),
      over35: Number(over35.toFixed(1)),
      btts: Number(btts.toFixed(1)),
    };
  }, [formA, formB]);

  const handleSwap = () => {
    const temp = teamA;
    setTeamA(teamB);
    setTeamB(temp);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-full sm:max-w-3xl max-h-[90vh] overflow-y-auto bg-card border-border p-4 sm:p-6 rounded-2xl shadow-2xl">
        {/* Clean, unsqueezed Dialog Header without unnecessary row counts */}
        <DialogHeader className="pb-3 border-b border-border text-left">
          <div className="flex items-center gap-2.5">
            <div>
              <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
                Match Analysis
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
                <TeamLogo team={teamA} size={24} />
                <span className="truncate">{teamA}</span>
                <span>vs</span>
                <TeamLogo team={teamB} size={24} />
                <span className="truncate">{teamB}</span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Tab Navigation: Responsive wrap / grid */}
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as ExplorerActionType)}
          className="flex flex-col w-full justify-center"
        >
          <TabsList>
            <TabsTrigger value="h2h">
              <Swords className="h-3.5 w-3.5 text-foreground shrink-0" />
              <span>Team vs Team</span>
            </TabsTrigger>
            <TabsTrigger value="position">
              <Layers className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <span>Position Analysis</span>
            </TabsTrigger>
            <TabsTrigger value="likelihood">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>Likelihood</span>
            </TabsTrigger>
            <TabsTrigger value="goals">
              <Goal className="h-3.5 w-3.5 shrink-0" />
              <span>Average Goals</span>
            </TabsTrigger>
          </TabsList>

          {/* 1. Team vs Team View */}
          <TabsContent value="h2h" className="space-y-4 pt-3 text-xs">
            {/* Team Selectors: Responsive layout */}
            <div className="p-3 rounded-xl bg-muted/30 border border-border flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
              <div className="flex-1">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">
                  Home Team
                </label>
                <TeamSearchInput
                  size="sm"
                  value={teamA}
                  onChange={setTeamA}
                  teams={allTeams}
                  teamAppearances={teamAppearances}
                  placeholder="Search home team..."
                />
              </div>

              <div className="flex justify-center sm:pb-0.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSwap}
                  className="h-8 px-3 text-xs gap-1 text-muted-foreground hover:text-foreground"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span className="sm:hidden">Swap Teams</span>
                </Button>
              </div>

              <div className="flex-1">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">
                  Away Team
                </label>
                <TeamSearchInput
                  size="sm"
                  value={teamB}
                  onChange={setTeamB}
                  teams={allTeams}
                  teamAppearances={teamAppearances}
                  placeholder="Search away team..."
                />
              </div>
            </div>

            {/* H2H Results */}
            {h2h.totalMatches > 0 ? (
              <div className="space-y-3">
                {/* 3 Outcome Cards */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-3 rounded-xl bg-card border border-border">
                    <span className="text-xs text-muted-foreground block truncate">
                      {teamA}
                    </span>
                    <span className="text-lg sm:text-xl font-bold text-primary block my-0.5">
                      {h2h.teamAWins}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {((h2h.teamAWins / h2h.totalMatches) * 100).toFixed(0)}%
                      wins
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-card border border-border">
                    <span className="text-xs text-muted-foreground block">
                      Draws
                    </span>
                    <span className="text-lg sm:text-xl font-bold text-foreground block my-0.5">
                      {h2h.draws}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {((h2h.draws / h2h.totalMatches) * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-card border border-border">
                    <span className="text-xs text-muted-foreground block truncate">
                      {teamB}
                    </span>
                    <span className="text-lg sm:text-xl font-bold text-foreground block my-0.5">
                      {h2h.teamBWins}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {((h2h.teamBWins / h2h.totalMatches) * 100).toFixed(0)}%
                      wins
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs px-1 text-muted-foreground">
                  <span>
                    Average goals per encounter:{" "}
                    <strong className="text-foreground">{h2h.avgGoals}</strong>
                  </span>
                  <span>
                    Total recorded meetings:{" "}
                    <strong className="text-foreground">
                      {h2h.totalMatches}
                    </strong>
                  </span>
                </div>

                {/* Structured Encounters List (Not squeezed) */}
                <div className="border border-border rounded-xl overflow-hidden bg-card">
                  <div className="bg-muted/40 px-3 py-2 border-b border-border flex items-center justify-between">
                    <span className="font-semibold text-foreground text-xs">
                      Past Meetings in the Jackpot Archive
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {h2h.recentEncounters.length} recorded
                    </span>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-border p-1">
                    {h2h.recentEncounters.map((m) => (
                      <div
                        key={m.id}
                        className="p-2.5 rounded-lg hover:bg-muted/30 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Calendar className="h-3 w-3 text-muted-foreground/70" />
                          <span>{m.date || "—"}</span>
                          <span className="text-muted-foreground/40">•</span>
                          <span className="truncate max-w-[140px]">
                            {m.bookmaker.toUpperCase()}: {m.jackpot}
                          </span>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 flex-1">
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            <TeamLogo team={m.home_team} size={24} />
                            <span className="truncate max-w-[110px] text-right">
                              {m.home_team}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-muted border border-border text-foreground font-bold text-xs shrink-0">
                              {m.score || "—"}
                            </span>
                            <span className="truncate max-w-[110px] text-left">
                              {m.away_team}
                            </span>
                            <TeamLogo team={m.away_team} size={24} />
                          </div>
                          <Badge
                            variant={
                              m.result === "home"
                                ? "home"
                                : m.result === "draw"
                                  ? "draw"
                                  : m.result === "away"
                                    ? "away"
                                    : "outline"
                            }
                            className="text-xs uppercase shrink-0"
                          >
                            {m.result}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center text-muted-foreground text-xs italic bg-muted/20 rounded-xl border border-dashed border-border">
                No direct historical encounter between {teamA} and {teamB}{" "}
                recorded in the jackpot archives.
              </div>
            )}

            {/* Link to Full H2H Page */}
            {onNavigateToH2H && (
              <div className="pt-2 flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onNavigateToH2H(teamA, teamB);
                    onClose();
                  }}
                  className="text-xs gap-1.5"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open in H2H & Teams
                </Button>
              </div>
            )}
          </TabsContent>

          {/* 2. Position / Row Analysis View */}
          <TabsContent value="position" className="space-y-4 pt-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-muted/30 border border-border">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">
                  Jackpot position:
                </span>
                <NativeSelect
                  value={String(selectedPosition)}
                  onChange={(e) => setSelectedPosition(Number(e.target.value))}
                  className="h-8 text-xs w-28"
                >
                  {Array.from({ length: 20 }, (_, i) => i + 1).map((p) => (
                    <NativeSelectOption key={p} value={p}>
                      Position #{p}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <span className="text-muted-foreground text-xs">
                {currentPosStat?.totalMatches.toLocaleString()} matches in this
                position
              </span>
            </div>

            {currentPosStat && (
              <div className="space-y-3">
                {/* 1X2 Split for this row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
                  <div className="p-3 rounded-xl bg-card border border-border">
                    <span className="text-xs text-muted-foreground block">
                      Position #{selectedPosition} Home Win
                    </span>
                    <span className="text-xl font-bold text-primary block my-0.5">
                      {currentPosStat.homeWinPct}%
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {currentPosStat.homeWins} wins
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-card border border-border">
                    <span className="text-xs text-muted-foreground block">
                      Position #{selectedPosition} Draw
                    </span>
                    <span className="text-xl font-bold text-foreground block my-0.5">
                      {currentPosStat.drawPct}%
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {currentPosStat.draws} draws
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-card border border-border">
                    <span className="text-xs text-muted-foreground block">
                      Position #{selectedPosition} Away Win
                    </span>
                    <span className="text-xl font-bold text-foreground block my-0.5">
                      {currentPosStat.awayWinPct}%
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {currentPosStat.awayWins} wins
                    </span>
                  </div>
                </div>

                {/* Goal metrics for this row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-muted/40 border border-border">
                    <span className="text-xs text-muted-foreground block">
                      Avg Goals
                    </span>
                    <span className="text-lg font-bold text-foreground">
                      {currentPosStat.avgGoals}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-muted/40 border border-border">
                    <span className="text-xs text-muted-foreground block">
                      Over 2.5 %
                    </span>
                    <span className="text-lg font-bold text-foreground">
                      {currentPosStat.over25Pct}%
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-muted/40 border border-border">
                    <span className="text-xs text-muted-foreground block">
                      BTTS %
                    </span>
                    <span className="text-lg font-bold text-foreground">
                      {currentPosStat.bttsPct}%
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-muted/40 border border-border">
                    <span className="text-xs text-muted-foreground block">
                      Most Frequent
                    </span>
                    <span className="text-lg font-bold text-primary">
                      {currentPosStat.mostLikelyScore}
                    </span>
                  </div>
                </div>

                {/* Top 5 Scores for this Row (Grid format) */}
                <div className="p-3 rounded-xl bg-card border border-border">
                  <span className="font-semibold text-foreground block mb-2">
                    Most Common Scores in Position #{selectedPosition}:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {currentPosStat.topScores.map((ts) => (
                      <div
                        key={ts.score}
                        className="p-2 rounded-lg bg-muted/40 border border-border text-center"
                      >
                        <span className="font-bold text-xs text-foreground block">
                          {ts.score}
                        </span>
                        <span className="text-xs text-primary block mt-0.5">
                          {ts.pct}%
                        </span>
                        <span className="text-xs text-muted-foreground block">
                          ({ts.count} times)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </TabsContent>

          {/* 3. Team Likelihood View */}
          <TabsContent value="likelihood" className="space-y-4 pt-3 text-xs">
            <label className="flex items-center gap-2 text-muted-foreground">
              Model
              <select className="rounded-md border border-border bg-background px-2 py-1 text-foreground"
                value={useDixonColes ? "dc" : "original"} onChange={e => setUseDixonColes(e.target.value === "dc")}>
                <option value="original">Original</option>
                <option value="dc">Dixon–Coles V2</option>
              </select>
              {useDixonColes && !seasonHistory.data && (seasonHistory.isError ? "History unavailable; showing original." : "Loading history.")}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-muted-foreground text-xs block truncate">
                  Home Win ({teamA})
                </span>
                <span className="text-xl font-bold text-primary block my-0.5">
                  {prediction.homeProb}%
                </span>
              </div>
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-muted-foreground text-xs block">
                  Draw (X)
                </span>
                <span className="text-xl font-bold text-foreground block my-0.5">
                  {prediction.drawProb}%
                </span>
              </div>
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-muted-foreground text-xs block truncate">
                  Away Win ({teamB})
                </span>
                <span className="text-xl font-bold text-foreground block my-0.5">
                  {prediction.awayProb}%
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-card border border-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">
                  Model Verdict:
                </span>
                <div className="flex items-center gap-2">
                  <Badge
                    variant="default"
                    className="text-xs uppercase font-bold"
                  >
                    {prediction.predictedResult.toUpperCase()}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    Confidence: <strong>{prediction.confidence}</strong>
                  </span>
                </div>
              </div>

              {/* Signals */}
              <div className="space-y-1.5 pt-1">
                {prediction.signals.map((sig, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 p-2 rounded-lg bg-muted/30 border border-border"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-medium text-foreground">
                        {sig.label}:
                      </span>{" "}
                      <span className="text-muted-foreground text-xs">
                        {sig.detail}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Likely Scores (Grid) */}
            <div className="space-y-2">
              <span className="font-semibold text-foreground block">
                Top Predicted Scores (Poisson):
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {prediction.mostLikelyScores.map((sc) => (
                  <div
                    key={sc.score}
                    className="p-2 rounded-lg bg-muted/40 border border-border text-center"
                  >
                    <span className="font-bold text-sm text-foreground block">
                      {sc.score}
                    </span>
                    <span className="text-xs text-primary">
                      {sc.probability}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>

          {/* 4. Average Goals View */}
          <TabsContent value="goals" className="space-y-4 pt-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-xs text-muted-foreground block truncate">
                  Exp Goals ({teamA})
                </span>
                <span className="text-xl font-bold text-primary block my-0.5">
                  {goalsModel.lambdaH}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-xs text-muted-foreground block truncate">
                  Exp Goals ({teamB})
                </span>
                <span className="text-xl font-bold text-foreground block my-0.5">
                  {goalsModel.lambdaA}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-xs text-muted-foreground block">
                  Total Expected
                </span>
                <span className="text-xl font-bold text-primary block my-0.5">
                  {Number((goalsModel.lambdaH + goalsModel.lambdaA).toFixed(2))}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-xs text-muted-foreground block">
                  BTTS %
                </span>
                <span className="text-xl font-bold text-foreground block my-0.5">
                  {goalsModel.btts}%
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-muted/40 border border-border">
                <span className="text-xs text-muted-foreground block">
                  Over 1.5 Goals %
                </span>
                <span className="text-base font-bold text-foreground">
                  {goalsModel.over15}%
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/40 border border-border">
                <span className="text-xs text-muted-foreground block">
                  Over 2.5 Goals %
                </span>
                <span className="text-base font-bold text-foreground">
                  {goalsModel.over25}%
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-muted/40 border border-border">
                <span className="text-xs text-muted-foreground block">
                  Over 3.5 Goals %
                </span>
                <span className="text-base font-bold text-foreground">
                  {goalsModel.over35}%
                </span>
              </div>
            </div>

            {/* Top 6 Scores */}
            <div className="space-y-2">
              <span className="font-semibold text-foreground block">
                Poisson Score Distribution:
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {goalsModel.sim.scores.slice(0, 6).map((sc) => (
                  <div
                    key={sc.score}
                    className="p-2 rounded-lg bg-muted/30 border border-border text-center"
                  >
                    <span className="font-bold text-xs text-foreground block">
                      {sc.score}
                    </span>
                    <span className="text-xs text-primary">
                      {sc.probability}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
