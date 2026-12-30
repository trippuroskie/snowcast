# Snowcast

> Calibrated weekly snowfall forecasts for five Utah ski resorts, scored honestly against SNOTEL.

[![Live Site](https://img.shields.io/badge/site-snowcast.trippuroskie.com-0ea5e9?style=flat-square)](https://snowcast.trippuroskie.com)
[![CI](https://img.shields.io/github/actions/workflow/status/trippuroskie/snowcast/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/trippuroskie/snowcast/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-6e5aff?style=flat-square)](LICENSE)

<p align="center">
  <a href="https://snowcast.trippuroskie.com">
    <img src="docs/assets/demo.gif" alt="Snowcast dashboard demo on snowcast.trippuroskie.com" width="380" />
  </a>
</p>

> **Not an avalanche or official forecast.** For safety decisions use
> [NWS Salt Lake City](https://www.weather.gov/slc/) and the
> [Utah Avalanche Center](https://utahavalanchecenter.org/).

## Overview

Snowcast blends six numerical weather models (NBM, GFS, ECMWF IFS, ECMWF AIFS, GEM, and ICON) into
calibrated probabilistic weekly snowfall forecasts for five Wasatch ski resorts, then grades every
frozen Thursday forecast publicly against USDA SNOTEL snow-pillow measurements.

**Backtest headline** (228 resort-weeks across the 2024-25 and 2025-26 seasons plus the first week
of 2026-27; full tables in [`reports/baselines.md`](reports/baselines.md)):
- **Raw models under-forecast mountain snow.** GFS is low by 0.43 in. of SWE per week and IFS by
  0.56 in., with the biggest misses at Alta and Snowbird.
- **NBM barely beats climatology** (CRPS skill +0.02).
- **EMOS beats NBM and every raw model** — weekly CRPS **0.370** vs **0.450** for the raw
  multi-model ensemble and **0.637** for NBM, best at every resort and in both full seasons. Its
  10–90% range catches **86.0%** of outcomes (matching its 85.6% promised coverage).

## Resorts and truth stations

| Resort | SNOTEL station | Note |
|---|---|---|
| Alta | Atwater (1308) | record starts 2022; climatology borrows Snowbird's |
| Snowbird | Snowbird (766) | |
| Brighton | Brighton (366) | |
| Solitude | Mill-D North (628) | proxy: same canyon, not on the hill |
| Park City | Thaynes Canyon (814) | |

**Truth** is new snow-water equivalent (SWE): the day-over-day rise on the snow pillow,
assigned to the MST day it fell. AWDB daily readings are end-of-day, so day d's new snow is
reading(d) − reading(d−1). This was checked against the forecasts: NBM day-1 correlation is
0.84 on this alignment and 0.28 one day off. Gauge precipitation and depth change are kept for QC only.
Days with sensor spikes are dropped. Gauge/pillow mismatches and warm (possible rain) days
are flagged.

## Forecast inputs

Point forecasts from the [Open-Meteo Previous Runs API](https://open-meteo.com/en/docs/previous-runs-api)
at each station's coordinates and elevation, lead days 1 to 7:
NBM (the baseline to beat), GFS, ECMWF IFS, ECMWF AIFS, GEM and ICON (no day-7 lead).
Archives start around Jan 2024, and later for some models (see the coverage table in the report).

## Baseline ladder

Each rung has to beat the one before it to be worth shipping:

1. **Climatology:** the SNOTEL distribution for that time of year, water years 2001-2023
2. **Each raw model**, with NBM as the reference
3. **Multi-model mean**, plus the raw models as a probabilistic **ensemble**
4. **Bias-corrected mean:** a per resort × lead-day scaling factor, fit leave-one-season-out
5. **Bias-corrected ensemble** (Phase 2): the same corrected models kept as an ensemble instead
   of averaged. Weekly CRPS 0.413, the best so far. It reliably beats the corrected mean, but its
   lead over the raw ensemble (−0.038, 90% CI −0.086 to +0.010) is not yet significant.
6. **EMOS** (Phase 2, weekly only): a normal distribution censored at zero, fit by minimum
   CRPS on the raw ensemble mean and spread with a per-resort multiplier, leave-one-season-out.
   Weekly CRPS 0.370, best at every resort and in both full seasons. It reliably beats the raw
   ensemble (−0.080, 90% CI −0.153 to −0.011) and NBM (−0.267). Its 10–90% band catches 86.0%
   of outcomes, and the forecasts themselves put 85.6% of their probability in it, so it is
   calibrated. (The target is above 80% because in 54% of weeks the 10% point is zero, and
   then the band also holds the whole chance of no snow.) The raw ensemble's member range
   catches only 58%. On the two full seasons alone (223 resort-weeks), EMOS scores 0.378 against
   the raw ensemble's 0.461.
7. **LightGBM quantile regression** (Phase 2, weekly only, the machine-learning challenger):
   gradient-boosted trees predict 20 quantiles of the week's total from the ensemble mean,
   spread and resort. They learn the ensemble's error rather than the total (trees can't
   extrapolate to storms bigger than any in training), and they train on weeks from every
   issue day, about 7x more than Thursdays alone. Weekly CRPS 0.391: second best, but it
   does **not** beat EMOS (+0.021, 90% CI −0.004 to +0.047), and its 10–90% band catches only
   74% of outcomes, so it is overconfident. EMOS stays the method to ship. Without the two
   tricks above it was far worse (0.71 trained on Thursdays only). Adding single-model
   totals, temperature, day of season and climatology as features made it worse, not better.
   A few tree settings were tried on this same backtest, so if anything its score is
   flattered.

Also tested and not adopted: a separate EMOS spread for each resort. It improved
calibration a little at Alta and Snowbird but left CRPS unchanged (0.371 vs 0.370), so it
doesn't earn its extra parameters yet.

Also tested and not adopted yet: **storm wind direction** ([`experiments/`](experiments/)).
Research from the University of Utah ([`docs/forecasting-challenges.md`](docs/forecasting-challenges.md))
says wind direction decides which canyon gets the most snow. The archive has no past
ridge-top wind forecasts, so the test used ECMWF IFS 100 m winds, weighted by forecast
precipitation and averaged over the five resorts into one flow direction per week. EMOS's
per-resort multiplier was then scaled by how northwesterly that flow was. The signal points the
way the research predicts: the fitted northwest boost is largest at Snowbird and Alta and
smallest at Brighton, in every season held out. CRPS improved to 0.352, but the gain over EMOS
(−0.018, 90% CI −0.055 to +0.015) is not yet reliable. One shared wind parameter gave −0.013
(CI −0.047 to +0.017). Worth re-testing once a live season adds data.

Scores are MAE, bias, CRPS and CRPS skill against climatology and NBM, broken out by resort,
season and lead day. The weekly case is a Thursday issue for the Friday to Thursday total.
Differences against NBM come with a 90% bootstrap interval that resamples whole weeks.

## Usage

```sh
uv sync
uv run snowcast all          # ingest SNOTEL + forecasts, then backtest
# or step by step
uv run snowcast ingest-snotel
uv run snowcast ingest-forecasts
uv run snowcast backtest     # writes reports/baselines.md and CSVs
uv run pytest

# this week's forecast and the web page
uv run snowcast forecast     # Thursday: freeze this week's EMOS forecast to forecasts/YYYY-MM-DD.json
uv run snowcast outlook      # daily: save the next 7 days (+ raw days 8-15) to outlooks/YYYY-MM-DD.json
uv run snowcast site         # build site/index.html (static dashboard with the data embedded)

# changing the page itself (React + Tailwind + shadcn/ui, in web/)
pnpm --dir web install
pnpm --dir web dev           # live preview against site/data.json from the last `snowcast site`
pnpm --dir web build         # rebuilds src/snowcast/templates/index.html (committed)
```

**Forecasts are frozen.** `snowcast forecast` takes each model's latest run for the coming Friday
to Thursday, fits EMOS on every scored week, and writes one JSON per Thursday into `forecasts/`
(committed), including each model's daily values for the snowpack chart. It refuses to overwrite a published week (`--force` only for fixing a mistake before
publishing), so the live season is graded against what was actually shown. The page grades each
frozen forecast against SNOTEL once its week is over and all 7 days are in.

**The daily outlook.** `snowcast outlook` runs the same models and EMOS fit each morning for
the next 7 days (tomorrow to a week out, the same 1-7 day leads as the weekly forecast) and saves
it to `outlooks/` (committed, never rewritten). The front page shows the latest outlook, so the
number moves with the models during the week; the frozen Thursday forecast stays the graded one.
An outlook older than 2 days isn't shown.

The outlook also keeps each model's **raw daily forecast out to 15 days** (today plus 14 ahead,
the most Open-Meteo serves). Days 8-15 are not corrected or graded: the Previous Runs archive that
EMOS is fit on stops at lead day 7, so there is nothing to learn a correction from or score
against. The page shows them as the plain model average and spread, styled apart from the
corrected days. Fewer models reach that far (NBM 11 days, GEM 9, ICON 7; only GFS by day 15).
Saving them every morning builds our own archive, so once a season has been checked against
SNOTEL they can be corrected and graded like days 1-7.

**The web page** is one static HTML file with its data embedded, so it can be served from
anywhere or opened from disk, and it loads nothing from outside.

New snow is shown as **snow** by default (a Snow / Water toggle in the header switches every
new-snow amount). Snow is the forecast water times 10-15 in. per inch of water, so it is marked ≈.
Snowpack and the track record are always in water: settled snow is much denser than fresh snow,
and grades have to compare like with like.

It is a single page for the resort picked at the top:

- **Estimated snowfall at the SNOTEL station**: this winter's total against the median and its rank on this date.
- **Snow summary**: a horizontally scrolling strip of daily bars — measured season-to-date on
  the left, then the next 15 days of forecast (days 8–15 raw models). The default view is the
  forecast; scroll left to see past measured days.
- **Season snowpack**: this winter's snowpack against any of the last 20 winters (snow water
  with the median, mean and shaded middle 50% and 80%, or snow depth), Season/Month/Week
  windows, and a ranking of winters on today's date (Snowiest).
- **Week by week**: each week's forecast range against what fell, with resort and season chips.

**How it works** (a diagram of one forecast's life and the terms used on the page) is linked from
the footer. Old tab links (`#current`, `#forecast`, `#historical`, and the earlier six-tab
hashes `#overview`, `#week`, `#snowpack`, `#record`, `#resort/<resort>/<view>`) open the same
page for that resort.

The front end lives in `web/` (Vite, React, Tailwind, shadcn/ui, TanStack Table, Recharts) and
builds into one file that is committed as the Python template, so the server only needs Python,
not Node. Everything is for the resort's SNOTEL station: the page doesn't draw a snowfall surface
between stations, because station snow can differ from the surrounding slopes by ±75%
([research notes](docs/forecasting-challenges.md)). Snow depth is shown only as a rough range
(10–15 in. per inch of water).

Data goes to `./data` (SQLite + Parquet cache, not committed). Override it with
`SNOWCAST_DATA` and `SNOWCAST_REPORTS`. Settled months of forecasts are cached, so re-runs only
fetch the last few weeks.

## Deployment

The page is live at <https://snowcast.trippuroskie.com>. It runs without a server:

- **`.github/workflows/update.yml`** runs daily at 05:30 MST / 06:30 MDT (12:30 UTC). It downloads
  the SQLite database from the `state` release, refreshes the last 45 days of SNOTEL, fits EMOS and
  saves the daily outlook to `outlooks/`, builds the static page, and deploys `index.html` to
  Vercel. On **Thursdays** it also refreshes the last 21 days of archived model runs (so newly
  finished weeks enter EMOS's training set automatically), freezes the week's graded forecast to
  `forecasts/YYYY-MM-DD.json`, and saves a dated backup of the database to the release.
- **`.github/workflows/ci.yml`** runs `ruff`, `pytest`, and the web build on each push, and fails if
  the committed page template doesn't match what `web/` builds.
- **State:** the `state` release holds `snowcast.sqlite.gz` (overwritten daily) and
  `weekly_scored.parquet`. The full seasonal backtest runs locally; after a new backtest, upload
  updated scores with `gh release upload state data/weekly_scored.parquet --clobber`.
- **Settings:** secret `VERCEL_TOKEN`; variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`.

## Contributing

This is a personal project shared publicly for reference and inspiration. **I am not actively
accepting pull requests, issues, or feature requests** (see [`CONTRIBUTING.md`](CONTRIBUTING.md)).
Feel free to fork it and adapt it to your own resorts under the MIT License.

## Data credits

- Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0)
- ECMWF IFS and AIFS forecasts, © ECMWF, CC BY 4.0
- NOAA NCEP (GFS, NBM), Environment and Climate Change Canada (GEM) and DWD (ICON)
- USDA NRCS SNOTEL via the AWDB API

## License

[MIT](LICENSE) • Tripp Uroskie
