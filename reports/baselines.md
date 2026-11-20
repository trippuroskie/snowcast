# Snowcast Phase 1: baseline backtest

Generated 2026-11-19 06:52. Units are inches of liquid water (SWE). Truth is SNOTEL new SWE: the day-over-day rise in snow water on the pillow.

- **Scoring season:** Nov 1 to Apr 15. Days are MST (UTC-7), as SNOTEL reports them.
- **Weekly case:** a forecast issued Thursday for the Friday to Thursday total, using lead days 1 to 7.
- **Common sample:** a case counts only when NBM, GFS, ECMWF IFS and the observation are all present, so methods are compared on the same days. Models with shorter archives (AIFS) are scored on the subset where they exist.
- **Skill:** CRPSS = 1 - CRPS / CRPS(reference), on paired cases. Above 0 beats the reference. For a single-value forecast CRPS equals absolute error.
- **Weeks scored per season:** 2024-25: 23, 2025-26: 22, 2026-27: 1.

## Weekly totals, all resorts

| Method                  |   Weeks x resorts |   MAE (in) |   Bias (in) |   CRPS (in) |   CRPSS vs clim |   CRPSS vs NBM | CRPS - NBM, 90% CI      |
|:------------------------|------------------:|-----------:|------------:|------------:|----------------:|---------------:|:------------------------|
| EMOS (censored normal)  |               228 |      0.506 |      -0.030 |       0.370 |           0.433 |          0.419 | -0.267 [-0.390, -0.163] |
| LightGBM quantiles      |               228 |      0.546 |      -0.078 |       0.391 |           0.401 |          0.387 | -0.247 [-0.380, -0.142] |
| Bias-corrected ensemble |               228 |      0.521 |      -0.096 |       0.413 |           0.368 |          0.352 | -0.225 [-0.374, -0.105] |
| Multi-model ensemble    |               228 |      0.592 |      -0.326 |       0.451 |           0.310 |          0.293 | -0.187 [-0.346, -0.053] |
| Bias-corrected mean     |               228 |      0.498 |      -0.050 |       0.498 |           0.236 |          0.218 | -0.139 [-0.253, -0.041] |
| GEM                     |               228 |      0.543 |      -0.148 |       0.543 |           0.168 |          0.148 | -0.094 [-0.245, +0.044] |
| Multi-model mean        |               228 |      0.565 |      -0.245 |       0.565 |           0.134 |          0.113 | -0.072 [-0.204, +0.047] |
| ECMWF AIFS              |               148 |      0.574 |      -0.430 |       0.574 |           0.081 |         -0.084 | +0.044 [-0.142, +0.209] |
| NBM                     |               228 |      0.637 |       0.157 |       0.637 |           0.023 |          0.000 | baseline                |
| Climatology             |               228 |      0.932 |      -0.150 |       0.652 |           0.000 |         -0.024 | +0.015 [-0.191, +0.190] |
| GFS                     |               228 |      0.686 |      -0.434 |       0.686 |          -0.051 |         -0.077 | +0.049 [-0.142, +0.212] |
| ECMWF IFS               |               228 |      0.722 |      -0.558 |       0.722 |          -0.107 |         -0.133 | +0.085 [-0.120, +0.270] |

The last column is the mean CRPS difference from NBM, with a 90% bootstrap interval that resamples whole weeks. Negative means better than NBM. An interval that includes 0 is not a reliable win.

## Weekly CRPS by resort (in)

| Method                  |   Alta |   Brighton |   Park City |   Snowbird |   Solitude |
|:------------------------|-------:|-----------:|------------:|-----------:|-----------:|
| EMOS (censored normal)  |  0.513 |      0.279 |       0.251 |      0.530 |      0.283 |
| LightGBM quantiles      |  0.554 |      0.294 |       0.267 |      0.550 |      0.295 |
| Bias-corrected ensemble |  0.567 |      0.315 |       0.278 |      0.600 |      0.311 |
| Multi-model ensemble    |  0.720 |      0.304 |       0.272 |      0.678 |      0.290 |
| Bias-corrected mean     |  0.652 |      0.408 |       0.361 |      0.725 |      0.353 |
| GEM                     |  0.736 |      0.389 |       0.366 |      0.792 |      0.441 |
| Multi-model mean        |  0.883 |      0.418 |       0.363 |      0.829 |      0.345 |
| ECMWF AIFS              |  0.904 |      0.448 |       0.378 |      0.841 |      0.316 |
| NBM                     |  0.778 |      0.583 |       0.460 |      0.818 |      0.554 |
| Climatology             |  0.904 |      0.531 |       0.438 |      0.865 |      0.534 |
| GFS                     |  1.026 |      0.520 |       0.462 |      0.924 |      0.511 |
| ECMWF IFS               |  1.200 |      0.458 |       0.393 |      1.072 |      0.506 |

## Weekly CRPS by season (in)

| Method                  |   2024-25 |   2025-26 |   2026-27 |
|:------------------------|----------:|----------:|----------:|
| EMOS (censored normal)  |     0.442 |     0.310 |     0.001 |
| LightGBM quantiles      |     0.464 |     0.330 |     0.004 |
| Bias-corrected ensemble |     0.509 |     0.329 |     0.001 |
| Multi-model ensemble    |     0.554 |     0.361 |     0.001 |
| Bias-corrected mean     |     0.613 |     0.400 |     0.004 |
| GEM                     |     0.705 |     0.395 |     0.000 |
| Multi-model mean        |     0.680 |     0.468 |     0.005 |
| ECMWF AIFS              |     0.660 |     0.572 |     0.000 |
| NBM                     |     0.754 |     0.541 |     0.024 |
| GFS                     |     0.788 |     0.609 |     0.000 |
| ECMWF IFS               |     0.866 |     0.602 |     0.000 |
| Climatology             |     0.708 |     0.605 |     0.403 |

## Daily MAE by lead day (in)

| Method                  |   Day 1 |   Day 2 |   Day 3 |   Day 4 |   Day 5 |   Day 6 |   Day 7 |
|:------------------------|--------:|--------:|--------:|--------:|--------:|--------:|--------:|
| ECMWF AIFS              |   0.098 |   0.098 |   0.102 |   0.109 |   0.118 |   0.115 |   0.129 |
| Bias-corrected ensemble |   0.088 |   0.092 |   0.102 |   0.109 |   0.121 |   0.133 |   0.138 |
| Multi-model ensemble    |   0.092 |   0.096 |   0.105 |   0.112 |   0.122 |   0.134 |   0.137 |
| Multi-model mean        |   0.091 |   0.096 |   0.106 |   0.115 |   0.127 |   0.138 |   0.142 |
| Bias-corrected mean     |   0.091 |   0.095 |   0.104 |   0.113 |   0.128 |   0.141 |   0.146 |
| GFS                     |   0.107 |   0.101 |   0.114 |   0.133 |   0.137 |   0.148 |   0.147 |
| NBM                     |   0.099 |   0.101 |   0.117 |   0.129 |   0.137 |   0.150 |   0.165 |
| ICON                    |   0.103 |   0.115 |   0.123 |   0.138 |   0.148 |   0.157 | nan     |
| ECMWF IFS               |   0.117 |   0.122 |   0.123 |   0.127 |   0.140 |   0.147 |   0.149 |
| GEM                     |   0.108 |   0.116 |   0.117 |   0.125 |   0.147 |   0.169 |   0.169 |
| Climatology             |   0.165 |   0.165 |   0.165 |   0.165 |   0.165 |   0.165 |   0.165 |

## Daily CRPSS vs climatology by lead day

| Method                  |   Day 1 |   Day 2 |   Day 3 |   Day 4 |   Day 5 |   Day 6 |   Day 7 |
|:------------------------|--------:|--------:|--------:|--------:|--------:|--------:|--------:|
| GEM                     |   0.193 |   0.131 |   0.122 |   0.061 |  -0.097 |  -0.266 |  -0.263 |
| Climatology             |   0.000 |   0.000 |   0.000 |   0.000 |   0.000 |   0.000 |   0.000 |
| ECMWF IFS               |   0.123 |   0.085 |   0.078 |   0.048 |  -0.047 |  -0.102 |  -0.115 |
| ICON                    |   0.235 |   0.145 |   0.077 |  -0.035 |  -0.106 |  -0.166 | nan     |
| NBM                     |   0.261 |   0.248 |   0.126 |   0.032 |  -0.023 |  -0.119 |  -0.232 |
| GFS                     |   0.198 |   0.245 |   0.151 |   0.004 |  -0.021 |  -0.111 |  -0.102 |
| Bias-corrected mean     |   0.319 |   0.287 |   0.221 |   0.154 |   0.042 |  -0.057 |  -0.090 |
| Multi-model mean        |   0.319 |   0.280 |   0.204 |   0.136 |   0.052 |  -0.030 |  -0.059 |
| ECMWF AIFS              |   0.230 |   0.230 |   0.200 |   0.137 |   0.067 |   0.088 |  -0.014 |
| Multi-model ensemble    |   0.483 |   0.442 |   0.379 |   0.338 |   0.269 |   0.199 |   0.169 |
| Bias-corrected ensemble |   0.496 |   0.468 |   0.415 |   0.360 |   0.295 |   0.223 |   0.180 |

## Forecast archive coverage (valid days fetched, Nov to Apr)

| Model      | First day   | Last day   | Lead days   |   Daily rows |
|:-----------|:------------|:-----------|:------------|-------------:|
| NBM        | 2024-11-01  | 2026-11-17 | 1-7         |        13265 |
| GFS        | 2024-01-20  | 2026-11-17 | 1-7         |        16730 |
| ECMWF IFS  | 2024-02-04  | 2026-11-17 | 1-7         |        16145 |
| ECMWF AIFS | 2025-02-18  | 2026-11-17 | 1-7         |         9275 |
| GEM        | 2024-01-20  | 2026-11-17 | 1-7         |        16720 |
| ICON       | 2024-01-20  | 2026-11-17 | 1-6         |        14295 |

## Truth QC (scoring-season days in the backtest period)

| Resort    | SNOTEL station           |   Season days |   Missing % |   Gauge mismatch % |   Warm (rain risk) % |   SWE per season (in) |
|:----------|:-------------------------|--------------:|------------:|-------------------:|---------------------:|----------------------:|
| Alta      | Atwater (1308)           |           456 |         0.4 |                2.0 |                  4.8 |                  36.6 |
| Snowbird  | Snowbird (766)           |           456 |         0.4 |                3.5 |                  7.2 |                  33.9 |
| Brighton  | Brighton (366)           |           456 |         0.2 |                0.9 |                  4.8 |                  21.4 |
| Solitude  | Mill-D North (628) proxy |           456 |         0.2 |                0.9 |                  5.3 |                  21.9 |
| Park City | Thaynes Canyon (814)     |           456 |         0.2 |                0.2 |                  3.3 |                  18.6 |

## Caveats

- **Short history.** About two and a half winters for GFS, NBM and IFS, and about one and a half for AIFS. Differences between close methods are noisy, so read the intervals before the point estimates.
- **Lead days are approximate.** Open-Meteo's `previous_dayN` is the run from N days before each valid hour, not exactly a Thursday 8:30 PM issue. The live phase freezes real issues.
- **The bias-corrected mean is leave-one-season-out.** Factors for a season come from the other seasons, including later ones. That's fair cross-validation, but the live season is the honest test.
- **Climatology** uses water years 2001-2023. Alta borrows Snowbird's record because Atwater only starts in 2022.
- **Solitude's truth is a proxy station** (Mill-D North), not on the hill.
- **Not an avalanche or official forecast.** See NWS Salt Lake City and the Utah Avalanche Center.
