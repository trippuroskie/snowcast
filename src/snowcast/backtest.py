"""Phase 1 baseline ladder, scored against SNOTEL new SWE.

Methods (a method has to beat the ones before it to be worth shipping):
  climatology     historical SNOTEL distribution for that time of year (probabilistic)
  <model>         each raw model's precipitation (deterministic)
  mean            equal-weight multi-model mean
  ensemble        the raw models treated as an ensemble (probabilistic)
  corrected_mean  per resort x lead multiplicative bias correction, leave-one-season-out, then mean
  corrected_ensemble  the same bias-corrected models kept as an ensemble (probabilistic)
  emos            weekly only: censored-normal EMOS on the raw ensemble, leave-one-season-out

Cases are daily (resort, issue day, lead 1-7) and weekly (resort, Thursday issue, Fri-Thu total).
Everything is liquid-equivalent inches, compared with observed new SWE.
"""

from __future__ import annotations

import sqlite3
import warnings
from collections.abc import Callable, Sequence
from dataclasses import dataclass

import numpy as np
import pandas as pd

from . import emos, ml, store
from .config import (
    BASELINE_MODEL,
    CLIM_END,
    CLIM_START,
    MODELS,
    REQUIRED_MODELS,
    RESORTS,
    in_scoring_season,
    season_label,
)
from .scoring import bootstrap_crps_diff, crps_samples, summarize

PRIOR_IN = 2.0  # shrinks bias-correction factors toward 1 (inches of liquid on each side)
MIN_MEMBERS = 3  # fewest models for a mean/ensemble
EMOS_MIN_TRAIN = 30  # fewest training cases for an EMOS fit
CLIM_DAILY_HALF_WINDOW = 7  # days either side of the calendar day
CLIM_WEEKLY_HALF_WINDOW = 10

DAILY_CASE = ["resort", "issue", "lead"]
WEEKLY_CASE = ["resort", "issue"]
REFS = {"clim": "climatology", "nbm": BASELINE_MODEL}

ClimFn = Callable[[str, pd.Timestamp], np.ndarray]


def bc_col(model: str) -> str:
    """Column holding a model's leave-one-season-out bias-corrected forecast."""
    return f"{model}__bc"


@dataclass
class BacktestResult:
    daily_scored: pd.DataFrame
    weekly_scored: pd.DataFrame
    weekly_summary: pd.DataFrame
    weekly_by_resort: pd.DataFrame
    weekly_by_season: pd.DataFrame
    daily_by_lead: pd.DataFrame
    weekly_vs_nbm: pd.DataFrame
    coverage: pd.DataFrame
    truth_qc: pd.DataFrame
    models: list[str]


# ---------------------------------------------------------------- inputs


def load_inputs(conn: sqlite3.Connection) -> tuple[pd.DataFrame, pd.DataFrame, dict[str, pd.Series]]:
    fc = store.read(conn, "SELECT resort, model, lead, date, precip_in FROM fcst_daily")
    snotel = store.read(conn, "SELECT triplet, date, swe_new_in, qc FROM snotel_daily")
    obs_parts, clim = [], {}
    for r in RESORTS:
        s = snotel[snotel["triplet"] == r.triplet]
        obs_parts.append(s.assign(resort=r.key).rename(columns={"swe_new_in": "obs"}))
        c = snotel[snotel["triplet"] == r.climatology_triplet].set_index("date")["swe_new_in"]
        clim[r.key] = c[(c.index >= pd.Timestamp(CLIM_START)) & (c.index <= pd.Timestamp(CLIM_END))]
    obs = pd.concat(obs_parts, ignore_index=True)[["resort", "date", "obs", "qc"]]
    return fc, obs, clim


def daily_cases(fc: pd.DataFrame, obs: pd.DataFrame, models: Sequence[str]) -> pd.DataFrame:
    wide = fc.pivot_table(index=["resort", "date", "lead"], columns="model", values="precip_in",
                          aggfunc="first")
    wide = wide.reindex(columns=list(models)).reset_index()
    wide.columns.name = None
    wide = wide.merge(obs[["resort", "date", "obs"]], on=["resort", "date"], how="left")
    wide["issue"] = wide["date"] - pd.to_timedelta(wide["lead"], unit="D")
    dates = wide["date"].dt.date
    wide["season"] = [season_label(d) for d in dates]
    return wide[[in_scoring_season(d) for d in dates]].reset_index(drop=True)


# ---------------------------------------------------------------- methods


def correction_factors(train: pd.DataFrame, model: str, prior: float = PRIOR_IN) -> pd.DataFrame:
    t = train[["resort", "lead", model, "obs"]].dropna()
    sums = t.groupby(["resort", "lead"])[[model, "obs"]].sum()
    factor = (sums["obs"] + prior) / (sums[model] + prior)
    return factor.rename("factor").reset_index()


def add_methods(wide: pd.DataFrame, models: Sequence[str]) -> pd.DataFrame:
    out = wide.copy()
    out["mean"] = out[list(models)].mean(axis=1).where(
        out[list(models)].notna().sum(axis=1) >= MIN_MEMBERS)

    corrected = pd.DataFrame(index=out.index, columns=list(models), dtype=float)
    for season in out["season"].unique():
        test = out["season"] == season
        train = out[~test & out["obs"].notna()]
        keys = out.loc[test, ["resort", "lead"]]
        for m in models:
            f = keys.merge(correction_factors(train, m), on=["resort", "lead"], how="left")
            corrected.loc[test, m] = out.loc[test, m].to_numpy() * f["factor"].fillna(1.0).to_numpy()
    out["corrected_mean"] = corrected.mean(axis=1).where(
        corrected.notna().sum(axis=1) >= MIN_MEMBERS)
    for m in models:
        out[bc_col(m)] = corrected[m].astype(float)
    return out


def weekly_cases(wide: pd.DataFrame, value_cols: Sequence[str]) -> pd.DataFrame:
    """Fri-Thu totals from a Thursday issue: leads 1..7 land on Fri..Thu."""
    w = wide[wide["issue"].dt.day_of_week == 3]
    cols = [*value_cols, "obs"]
    totals = w.groupby(WEEKLY_CASE)[cols].sum(min_count=7)
    complete = w.groupby(WEEKLY_CASE)["lead"].nunique() == 7
    totals = totals[complete].reset_index()
    totals["start"] = totals["issue"] + pd.Timedelta(days=1)
    totals["season"] = [season_label(d) for d in totals["start"].dt.date]
    return totals


def clim_sampler(clim: dict[str, pd.Series], window_days: int, half_window: int) -> ClimFn:
    """Climatological samples of `window_days`-day totals starting near the same calendar day."""
    tables = {}
    for resort, s in clim.items():
        totals = s.rolling(window_days, min_periods=window_days).sum().shift(-(window_days - 1))
        totals = totals.dropna()
        tables[resort] = (totals.index.day_of_year.to_numpy(), totals.to_numpy())
    cache: dict[tuple[str, int], np.ndarray] = {}

    def samples(resort: str, day: pd.Timestamp) -> np.ndarray:
        key = (resort, day.day_of_year)
        if key not in cache:
            doy, vals = tables[resort]
            dist = np.abs(doy - key[1])
            dist = np.minimum(dist, 365 - dist)
            cache[key] = vals[dist <= half_window]
        return cache[key]

    return samples


def score_cases(
    cases: pd.DataFrame,
    case_cols: Sequence[str],
    models: Sequence[str],
    clim_fn: ClimFn,
    clim_date_col: str,
    with_emos: bool = False,
) -> pd.DataFrame:
    """Long table, one row per (case, method): point, crps, obs."""
    required = [m for m in REQUIRED_MODELS if m in cases]
    cases = cases[cases["obs"].notna() & cases[required].notna().all(axis=1)].reset_index(drop=True)
    keep = [*case_cols, "season", "obs"]
    parts = []

    for col in [*models, "mean", "corrected_mean"]:
        p = cases[keep].assign(method=col, point=cases[col].to_numpy())
        p["crps"] = (p["point"] - p["obs"]).abs()
        parts.append(p[p["point"].notna()])

    obs = cases["obs"].to_numpy(dtype=float)

    def ensemble(method: str, cols: Sequence[str]) -> pd.DataFrame:
        members = cases[list(cols)].to_numpy(dtype=float)
        enough = (~np.isnan(members)).sum(axis=1) >= MIN_MEMBERS
        with np.errstate(all="ignore"):
            point = np.nanmedian(members, axis=1)
        e = cases[keep].assign(
            method=method,
            point=point,
            crps=[crps_samples(row, y) for row, y in zip(members, obs, strict=True)],
        )
        return e[enough]

    parts.append(ensemble("ensemble", models))
    bc_cols = [bc_col(m) for m in models]
    if all(c in cases for c in bc_cols):
        parts.append(ensemble("corrected_ensemble", bc_cols))
    if with_emos:
        parts.append(emos_cases(cases, keep, models))

    clim_samples = [clim_fn(r, d) for r, d in zip(cases["resort"], cases[clim_date_col],
                                                   strict=True)]
    clim = cases[keep].assign(
        method="climatology",
        point=[np.median(s) if s.size else np.nan for s in clim_samples],
        crps=[crps_samples(s, y) for s, y in zip(clim_samples, obs, strict=True)],
    )
    parts.append(clim[clim["point"].notna()])
    return pd.concat(parts, ignore_index=True)


def emos_cases(cases: pd.DataFrame, keep: Sequence[str], models: Sequence[str]) -> pd.DataFrame:
    """EMOS fit leave-one-season-out on the raw ensemble: each season is predicted from a fit
    on the other seasons only. Rows carry the censored-normal parameters for diagnostics."""
    members = cases[list(models)].to_numpy(dtype=float)
    m, s = emos.ensemble_stats(members)
    enough = (~np.isnan(members)).sum(axis=1) >= MIN_MEMBERS
    y = cases["obs"].to_numpy(dtype=float)
    mu = np.full(len(cases), np.nan)
    sigma = np.full(len(cases), np.nan)
    for season in cases["season"].unique():
        test = (cases["season"] == season).to_numpy() & enough
        train = (cases["season"] != season).to_numpy() & enough
        if not test.any():
            continue
        if train.sum() < EMOS_MIN_TRAIN:
            # Other methods still score this season, so EMOS's own averages would cover
            # different weeks. Paired comparisons (CRPSS, bootstrap) stay fair; say so.
            warnings.warn(f"EMOS skips {season}: only {int(train.sum())} training cases",
                          stacklevel=2)
            continue
        f = emos.fit(cases.loc[train, "resort"], m[train], s[train], y[train])
        mu[test], sigma[test] = f.params(cases.loc[test, "resort"], m[test], s[test])
    out = cases[list(keep)].assign(
        method="emos",
        point=emos.predict_median(mu, sigma),
        crps=emos.crps_censored_normal(mu, sigma, y),
        mu=mu, sigma=sigma,
    )
    return out[~np.isnan(mu)]


# ---------------------------------------------------------------- diagnostics


def coverage(fc: pd.DataFrame, models: Sequence[str]) -> pd.DataFrame:
    rows = []
    for m in models:
        d = fc[(fc["model"] == m) & fc["precip_in"].notna()]
        leads = sorted(d["lead"].unique().tolist())
        rows.append({
            "method": m,
            "first_day": d["date"].min().date() if len(d) else None,
            "last_day": d["date"].max().date() if len(d) else None,
            "leads": f"{leads[0]}-{leads[-1]}" if leads else "-",
            "daily_rows": len(d),
        })
    return pd.DataFrame(rows)


def truth_qc(obs: pd.DataFrame, start: pd.Timestamp) -> pd.DataFrame:
    in_season = np.array([in_scoring_season(d) for d in obs["date"].dt.date], dtype=bool)
    o = obs[(obs["date"] >= start).to_numpy() & in_season]
    o = o.assign(season=[season_label(d) for d in o["date"].dt.date])
    rows = []
    for r in RESORTS:
        g = o[o["resort"] == r.key]
        qc = g["qc"].fillna("")
        by_season = g.groupby("season")["obs"].agg(["sum", "size"])
        full = by_season[by_season["size"] >= 160]  # a whole Nov 1 - Apr 15 season
        rows.append({
            "resort": r.name,
            "station": f"{r.station_name} ({r.triplet.split(':')[0]})" + (" proxy" if r.proxy else ""),
            "days": len(g),
            "missing_pct": 100 * g["obs"].isna().mean(),
            "gauge_mismatch_pct": 100 * qc.str.contains("gauge_mismatch").mean(),
            "warm_pct": 100 * qc.str.contains("warm").mean(),
            "season_swe_in": full["sum"].mean() if len(full) else np.nan,
        })
    return pd.DataFrame(rows)


# ---------------------------------------------------------------- driver


def run(conn: sqlite3.Connection) -> BacktestResult:
    fc, obs, clim = load_inputs(conn)
    if fc.empty:
        raise RuntimeError("no forecasts in the database; run `snowcast ingest-forecasts` first")
    models = [m for m in MODELS if m in set(fc["model"])]

    wide = add_methods(daily_cases(fc, obs, models), models)
    daily_scored = score_cases(
        wide, DAILY_CASE, models,
        clim_sampler(clim, 1, CLIM_DAILY_HALF_WINDOW), clim_date_col="date",
    )
    weekly = weekly_cases(wide, [*models, *(bc_col(m) for m in models), "mean", "corrected_mean"])
    weekly_scored = score_cases(
        weekly, WEEKLY_CASE, models,
        clim_sampler(clim, 7, CLIM_WEEKLY_HALF_WINDOW), clim_date_col="start", with_emos=True,
    )
    # The ML challenger trains on weeks from every issue day but is scored on the same
    # Thursday cases as the other methods (the ensemble's rows define that sample).
    keep = [*WEEKLY_CASE, "season", "obs"]
    targets = weekly_scored.loc[weekly_scored["method"] == "ensemble", keep]
    weekly_scored = pd.concat(
        [weekly_scored, ml.lgbm_cases(ml.all_issue_weeks(wide, models), targets, keep)],
        ignore_index=True)

    vs_nbm = []
    for method in weekly_scored["method"].unique():
        if method == BASELINE_MODEL:
            continue
        diff, lo, hi, n_weeks = bootstrap_crps_diff(
            weekly_scored, method, BASELINE_MODEL, cluster_col="issue", case_cols=WEEKLY_CASE)
        vs_nbm.append({"method": method, "crps_diff": diff, "ci_lo": lo, "ci_hi": hi,
                       "weeks": n_weeks})

    return BacktestResult(
        daily_scored=daily_scored,
        weekly_scored=weekly_scored,
        weekly_summary=summarize(weekly_scored, WEEKLY_CASE, refs=REFS),
        weekly_by_resort=summarize(weekly_scored, WEEKLY_CASE, ["resort"], refs=REFS),
        weekly_by_season=summarize(weekly_scored, WEEKLY_CASE, ["season"], refs=REFS),
        daily_by_lead=summarize(daily_scored, DAILY_CASE, ["lead"], refs=REFS),
        weekly_vs_nbm=pd.DataFrame(vs_nbm),
        coverage=coverage(fc, models),
        truth_qc=truth_qc(obs, fc["date"].min()),
        models=models,
    )
