"""Write the backtest as a Markdown report plus CSVs."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

import pandas as pd

from .backtest import BacktestResult
from .config import BASELINE_MODEL, MODELS, REQUIRED_MODELS, RESORTS_BY_KEY

LABELS = {
    **MODELS,
    "mean": "Multi-model mean",
    "corrected_mean": "Bias-corrected mean",
    "ensemble": "Multi-model ensemble",
    "corrected_ensemble": "Bias-corrected ensemble",
    "emos": "EMOS (censored normal)",
    "lgbm_quantile": "LightGBM quantiles",
    "climatology": "Climatology",
}


def label(method: str) -> str:
    return LABELS.get(method, method)


def _fmt(df: pd.DataFrame, floatfmt: str = ".3f") -> str:
    return df.to_markdown(index=False, floatfmt=floatfmt)


def _leaderboard(result: BacktestResult) -> pd.DataFrame:
    s = result.weekly_summary.merge(result.weekly_vs_nbm, on="method", how="left")
    s = s.sort_values("crps")
    ci = [
        "baseline" if m == BASELINE_MODEL
        else (f"{d:+.3f} [{lo:+.3f}, {hi:+.3f}]" if pd.notna(d) else "-")
        for m, d, lo, hi in zip(s["method"], s["crps_diff"], s["ci_lo"], s["ci_hi"], strict=True)
    ]
    return pd.DataFrame({
        "Method": s["method"].map(label),
        "Weeks x resorts": s["n"],
        "MAE (in)": s["mae"],
        "Bias (in)": s["bias"],
        "CRPS (in)": s["crps"],
        "CRPSS vs clim": s["crpss_clim"],
        "CRPSS vs NBM": s["crpss_nbm"],
        "CRPS - NBM, 90% CI": ci,
    })


def _pivot(summary: pd.DataFrame, col: str, value: str, rename=None) -> pd.DataFrame:
    p = summary.pivot(index="method", columns=col, values=value)
    order = summary.groupby("method")[value].mean().sort_values().index
    p = p.loc[order]
    if rename:
        p.columns = [rename(c) for c in p.columns]
    p.index = p.index.map(label)
    return p.reset_index().rename(columns={"method": "Method"})


def write(result: BacktestResult, out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    result.weekly_summary.to_csv(out_dir / "weekly_summary.csv", index=False)
    result.weekly_by_resort.to_csv(out_dir / "weekly_by_resort.csv", index=False)
    result.weekly_by_season.to_csv(out_dir / "weekly_by_season.csv", index=False)
    result.daily_by_lead.to_csv(out_dir / "daily_by_lead.csv", index=False)
    result.weekly_vs_nbm.to_csv(out_dir / "weekly_vs_nbm.csv", index=False)

    ws = result.weekly_scored
    seasons = ws.groupby("season")["issue"].nunique()
    cov = result.coverage.assign(method=result.coverage["method"].map(label)).rename(
        columns={"method": "Model", "first_day": "First day", "last_day": "Last day",
                 "leads": "Lead days", "daily_rows": "Daily rows"})
    qc = result.truth_qc.rename(columns={
        "resort": "Resort", "station": "SNOTEL station", "days": "Season days",
        "missing_pct": "Missing %", "gauge_mismatch_pct": "Gauge mismatch %",
        "warm_pct": "Warm (rain risk) %", "season_swe_in": "SWE per season (in)"})

    lines = [
        "# Snowcast Phase 1: baseline backtest",
        "",
        f"Generated {datetime.now():%Y-%m-%d %H:%M}. Units are inches of liquid water "
        "(SWE). Truth is SNOTEL new SWE: the day-over-day rise in snow water on the pillow.",
        "",
        "- **Scoring season:** Nov 1 to Apr 15. Days are MST (UTC-7), as SNOTEL reports them.",
        "- **Weekly case:** a forecast issued Thursday for the Friday to Thursday total, "
        "using lead days 1 to 7.",
        f"- **Common sample:** a case counts only when {', '.join(label(m) for m in REQUIRED_MODELS)} "
        "and the observation are all present, so methods are compared on the same days. "
        "Models with shorter archives (AIFS) are scored on the subset where they exist.",
        "- **Skill:** CRPSS = 1 - CRPS / CRPS(reference), on paired cases. Above 0 beats the "
        "reference. For a single-value forecast CRPS equals absolute error.",
        f"- **Weeks scored per season:** {', '.join(f'{k}: {v}' for k, v in seasons.items())}.",
        "",
        "## Weekly totals, all resorts",
        "",
        _fmt(_leaderboard(result)),
        "",
        "The last column is the mean CRPS difference from NBM, with a 90% bootstrap interval "
        "that resamples whole weeks. Negative means better than NBM. An interval that "
        "includes 0 is not a reliable win.",
        "",
        "## Weekly CRPS by resort (in)",
        "",
        _fmt(_pivot(result.weekly_by_resort, "resort", "crps",
                    rename=lambda k: RESORTS_BY_KEY[k].name)),
        "",
        "## Weekly CRPS by season (in)",
        "",
        _fmt(_pivot(result.weekly_by_season, "season", "crps")),
        "",
        "## Daily MAE by lead day (in)",
        "",
        _fmt(_pivot(result.daily_by_lead, "lead", "mae", rename=lambda k: f"Day {k}")),
        "",
        "## Daily CRPSS vs climatology by lead day",
        "",
        _fmt(_pivot(result.daily_by_lead, "lead", "crpss_clim", rename=lambda k: f"Day {k}")),
        "",
        "## Forecast archive coverage (valid days fetched, Nov to Apr)",
        "",
        _fmt(cov),
        "",
        "## Truth QC (scoring-season days in the backtest period)",
        "",
        _fmt(qc, floatfmt=".1f"),
        "",
        "## Caveats",
        "",
        "- **Short history.** About two and a half winters for GFS, NBM and IFS, and about "
        "one and a half for AIFS. Differences between close methods are noisy, so read the "
        "intervals before the point estimates.",
        "- **Lead days are approximate.** Open-Meteo's `previous_dayN` is the run from N days "
        "before each valid hour, not exactly a Thursday 8:30 PM issue. The live phase freezes "
        "real issues.",
        "- **The bias-corrected mean is leave-one-season-out.** Factors for a season come "
        "from the other seasons, including later ones. That's fair cross-validation, but the "
        "live season is the honest test.",
        "- **Climatology** uses water years 2001-2023. Alta borrows Snowbird's record "
        "because Atwater only starts in 2022.",
        "- **Solitude's truth is a proxy station** (Mill-D North), not on the hill.",
        "- **Not an avalanche or official forecast.** See NWS Salt Lake City and the Utah "
        "Avalanche Center.",
        "",
    ]
    path = out_dir / "baselines.md"
    path.write_text("\n".join(lines))
    return path
