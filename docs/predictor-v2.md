# Predictor V2

The jackpot predictor and the Explorer likelihood dialog offer an optional Dixon–Coles model. The original remains the default while the new model is evaluated.

## Data and model

The compact `data/processed/predictor-history.json` contains dated season results and goals. Regenerate it with `bun run build:predictor-history`. The season build and sync commands regenerate it automatically.

The model canonicalises club names, combines season and jackpot results, and removes duplicate fixtures. It prefers season records when the same teams and score occur within two days. It excludes results on or after the prediction date minus two days. Undated predictions use the current UTC date.

For each inferred league, the model fits time-weighted attack and defence strengths against opponents, with shrinkage for sparse data. It estimates a bounded Dixon–Coles correction for low scores. Available complete 1X2 prices are stripped of margin and used to adjust scoring rates. The resulting score matrix supplies the 1X2 and top-score probabilities. Position patterns are excluded from the model.

## Validation

Run `bun run benchmark:dixon-coles [competition] [season]` for a chronological season replay. Defaults are `premier_league` and `2025-2026`. Run `bun run benchmark:dixon-coles:jackpot` for the repository's frozen 374-fixture jackpot sample, including the 104-fixture market subset.

On the frozen jackpot sample, V2 without market prices achieved 37.43% 1X2 accuracy and 11.76% exact-score accuracy. The original achieved 38.24% and 11.50%. Constant 1-1 achieved 12.03% exact-score accuracy. On the matched-market subset, calibrated V2 achieved 40.38% 1X2 accuracy, compared with 36.54% for the original and 37.50% for market-only picks. These are small samples and do not establish a reliable improvement.

The Premier League 2025–2026 replay covered 380 fixtures. Calibrated V2 achieved 49.21% 1X2 accuracy, compared with 49.47% for market-only picks. Uncalibrated V2 achieved 11.32% exact-score accuracy, compared with 12.37% for constant 1-1.

The frozen sample has already been used during earlier development. A future untouched period is needed before selecting a new default. Market prices in the season files are historical averages and their precise availability at prediction time is not independently verified. CatBoost and ensemble training are deferred pending evidence of improvement.
