# Jackpot prediction validation

The selected model beats the legacy algorithm on both winner picks and exact
scores in the full 2026 replay. It uses recent venue-adjusted attack/defence,
competition goal baselines, and (when available) an 80% market / 20% model blend.
Raw W/D/L, head-to-head and ticket position remain diagnostic context for named
fixtures; separately weighting them did not win the 2025 selection. Elo was
also tested and rejected; its implementation lives only in the tuning scripts.

Scorelines, expected goals and 1X2 probabilities come from one reweighted score
distribution. A 1–1 exact score can still be the largest individual score while
all winning scorelines together favour a team. Variety is not an accuracy target.

## Full 2026 comparison

Both algorithms see exactly the same eligible history, with a two-day gap before
each target date. The reference model **and its helpers** are pinned to `6ac4e7e`.

| Scenario | Matches | Correct winners, old → new | Winner accuracy | Correct exact scores, old → new | Exact-score accuracy |
| --- | ---: | ---: | --- | ---: | --- |
| History only | 2,240 | 741 → 774 | 33.08% → 34.55% | 217 → 293 | 9.69% → 13.08% |
| Matched pre-match 1X2 odds | 626 | 215 → 254 | 34.35% → 40.58% | 57 → 67 | 9.11% → 10.70% |

Log loss and Brier also improve in both scenarios. Complete metrics and a
sensitivity cohort collapsing near-date duplicate targets are recorded in
[`jackpot-2026.json`](../data/processed/validation/jackpot-2026.json).

## Selection and leakage controls

Weights were selected on an evenly spaced **2025** sample of 1,073 fixtures,
including 286 with matching full market odds. The grid compared venue-goal,
W/D/L, H2H and opponent-adjusted Elo probabilities, plus market weights. A
candidate first had to beat the reference in both metrics, with and without
odds; selection then maximized correct winners across those two scenarios,
using history log loss to break ties. The selected weights and counts are in
[`jackpot-tuning-2025.json`](../data/processed/validation/jackpot-tuning-2025.json).
The 2026 labels are not read by the tuning script.

The full-year cohort replaces the earlier arbitrary stride sample as the primary
gate. This is a broader development replay, **not an untouched test**: earlier
versions were inspected on 2026. Gains are not uniform across subsets. On the
original 374-match sample with the corrected two-day gap, history-only winner
accuracy falls from 35.03% to 31.82%, and exact scores from 10.96% to 10.70%.
The matching 104-fixture odds subset improves both (34.62% → 38.46% winners;
9.62% → 10.58% exact scores). Those diagnostics are retained, rather than tuning
to the subset to manufacture a pass. Future accuracy remains unproven.

Historical evidence canonicalizes club identities and deduplicates the same
`(date, home club, away club)` across extracts/products. Postponed and abandoned
fixtures are excluded; PD result-only rows provide no goal counts. Sparse goal
samples borrow eight equivalent games from the competition prior.

Some bookmakers date the same played fixture a day apart, so simply filtering
`date < target date` leaks target outcomes. Named dated fixtures now use
`history date < target date minus two days`; the baseline replay receives that
same history. Past slips pass their dates through the UI. Results from the
initial comparison without this gap cannot be compared directly to this table.

The odds scenario joins jackpot fixtures to season fixtures by date and canonical
clubs, retaining only complete pre-match market-average 1X2 prices. It does not
interpret the jackpot's ambiguous single price as 1X2 odds. Source files are never
edited, and no network or additional dependencies are required.

## Reproduction

```sh
bun run test
bun run build
bun run lint
bun run benchmark:jackpot 6ac4e7e --check
BENCHMARK_YEAR=2025 BENCHMARK_SIZE=1200 bun run tune:jackpot 6ac4e7e
BENCHMARK_SIZE=400 bun run benchmark:jackpot 6ac4e7e
```

The default benchmark checks the full year and reports an additional target
cohort collapsing same-club/same-score targets within two days. `--check` fails
unless both winner and exact-score success counts strictly exceed the reference
in every reported scenario. The smaller diagnostic command is expected to fail
that gate if `--check` is added. `BENCHMARK_REPORT=<path>` saves the JSON report.
