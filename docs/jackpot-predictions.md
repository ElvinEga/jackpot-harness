# Jackpot prediction validation

The current model beats the pinned legacy algorithm on **both winner picks and
exact scores** in the frozen original sample, the full-year replay, both market
subsets, and both near-date duplicate sensitivity cohorts.

One global history recipe combines opponent-adjusted Elo ratings (87.5%) with
shrunk H2H evidence (12.5%). Without previous meetings, it uses Elo alone. Full
pre-match 1X2 odds receive 70% weight when available. Recent venue-adjusted scoring
rates determine the shape of scorelines within each outcome. The score matrix is
then reweighted to the final outcome probabilities, so 1X2, expected goals and
likely scores describe the same distribution. Raw W/D/L and ticket position do
not receive additional weights for named fixtures.

## Production replay results

Every comparison uses the same two-day history gap and the same reference model
and helpers from commit `6ac4e7e`. Counts are old → new.

| Cohort | Matches | Correct winners | Winner accuracy | Correct exact scores | Exact-score accuracy |
| --- | ---: | ---: | --- | ---: | --- |
| Frozen original | 374 | 131 → 143 | 35.03% → 38.24% | 41 → 43 | 10.96% → 11.50% |
| Frozen original with odds | 104 | 36 → 38 | 34.62% → 36.54% | 10 → 11 | 9.62% → 10.58% |
| Full 2026 | 2,240 | 741 → 806 | 33.08% → 35.98% | 217 → 300 | 9.69% → 13.39% |
| Full 2026 with odds | 626 | 215 → 257 | 34.35% → 41.05% | 57 → 68 | 9.11% → 10.86% |
| Near-date targets collapsed | 1,877 | 611 → 686 | 32.55% → 36.55% | 175 → 244 | 9.32% → 13.00% |
| Collapsed with odds | 453 | 150 → 181 | 33.11% → 39.96% | 38 → 45 | 8.39% → 9.93% |

Log loss and Brier also improve in all six cohorts. The earlier 2025 regression
sample improves both metrics too: winners 385 → 389 and exact scores 120 → 152
across 1,073 fixtures; winners 112 → 114 and exact scores 30 → 51 across its 286
fixtures with odds.

The source reports are [`jackpot-2026.json`](../data/processed/validation/jackpot-2026.json)
and [`jackpot-2025.json`](../data/processed/validation/jackpot-2025.json).

## Selection and fixed acceptance gates

The original 374 targets and their 104 odds memberships are frozen in
[`jackpot-original-sample.json`](../data/processed/validation/jackpot-original-sample.json).
The replay fails if a target's key, score, result or market membership changes.
It does not regenerate the original stride as new data arrives.

The joint development search compared 1,815 global mixtures of venue-goal,
W/D/L, H2H and Elo probabilities and market weights. Every candidate had to
strictly beat both success counts in **all six 2026 cohorts and both earlier
2025 cohorts**. Passing candidates were ranked by their smallest normalized
gain, then historical log loss. The selected coefficients, counts and manifest
hash are in [`jackpot-joint-tuning.json`](../data/processed/validation/jackpot-joint-tuning.json).
The older `jackpot-tuning-2025.json` records the superseded selection.

These are development regression checks: **2026 labels influenced joint
selection**, so neither year is an untouched holdout. Gains on these fixtures do
not establish future accuracy. No fixture-specific or cohort-specific weights,
result lookups, or target-score features are used at prediction time.

The default `--check` requires strict improvements in integer winner and
exact-score counts in every one of the six cohorts. Year/subset overrides and
`CURRENT_ONLY` cannot bypass a gate. The check runs production predictions,
rather than trusting the grid search's score-ranking approximation.

## Historical evidence and leakage controls

Club identities are canonicalized; `(date, home club, away club)` duplicates are
collapsed across extracts/products. Postponed and abandoned fixtures are excluded.
PD result-only rows supply no goal counts. Sparse goal samples borrow eight games
from competition priors. Elo updates are simultaneous by day; its cached timeline
is queried strictly before the eligible-history cutoff, even when future matches
are present in the input array.

Bookmakers sometimes date one played fixture a day apart. Both algorithms
therefore see only `history date < target date minus two days`. Past slips pass
their dates through the UI. Earlier figures without this gap are not directly
comparable. Sensitivity cohorts additionally collapse same-club/same-score targets
within two days without changing the collected data.

The odds scenario joins season fixtures by date and canonical clubs, requiring
complete pre-match market-average 1X2 prices. It never treats the jackpot's
ambiguous single price as a 1X2 market. No source data is edited, and no network
or new dependencies are required.

## Reproduction

```sh
bun run test
bun run build
bun run lint
bun run benchmark:jackpot 6ac4e7e --check
BENCHMARK_SIZE=400 bun run benchmark:jackpot 6ac4e7e
BENCHMARK_YEAR=2025 BENCHMARK_SIZE=1200 bun run benchmark:jackpot 6ac4e7e
```

To reproduce the development search, regenerate evidence before searching:

```sh
BENCHMARK_YEAR=2025 BENCHMARK_SIZE=1200 bun run tune:jackpot 6ac4e7e
bun scripts/collect-jackpot-features.ts 6ac4e7e
bun scripts/search-jackpot-weights.ts
```

Feature/search caches are written under `/tmp`; `BENCHMARK_REPORT=<path>` saves
production replay results as JSON. Search results propose coefficients; the
production replay remains the acceptance check after implementing a proposal.
