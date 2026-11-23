"""This week's forecast and the daily outlook: latest model runs, EMOS fit on every scored week,
frozen to JSON.

A forecast is issued on a Thursday for the Friday to Thursday total, the same case the backtest
scores. Once written, a forecast file is never changed, so the live season can be graded
honestly against what was actually published.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.special import ndtr

from . import backtest, emos
from .config import MM_PER_INCH, MODELS, REQUIRED_MODELS, RESORTS, TZ, Resort
from .http import get_json

# The archive host also serves each model's latest run, including the days ahead.
LATEST_RUNS_URL = "https://previous-runs-api.open-meteo.com/v1/forecast"
QUANTILES = (0.1, 0.25, 0.5, 0.75, 0.9)
THRESHOLDS_IN = (0.1, 0.5, 1.0, 2.0)  # chance the week's water total exceeds each
# Resort-reported new snow is typically 10-15 in. per inch of water in the Wasatch (Utah
# storms average about 14:1, Alcott & Steenburgh 2010). Shown as a rough range only.
SLR_RANGE = (10, 15)
# The outlook also keeps each model's raw daily forecast out to 15 days. Only days 1-7 are
# corrected and graded: the Previous Runs archive (what EMOS is fit on) stops at lead day 7.
# Saving days 8-15 every morning builds the archive needed to correct and grade them later.
# Today plus 14 days ahead makes 15. Open-Meteo serves up to 15 days after today and
# fetch_latest asks for one extra day to close the last one, so 14 ahead is the most it can get.
OUTLOOK_DAYS = 14


def issue_week(today: date) -> tuple[date, date, date]:
    """The Thursday issue on or before `today`, and the Friday-Thursday week it covers."""
    issue = today - timedelta(days=(today.weekday() - 3) % 7)
    return issue, issue + timedelta(days=1), issue + timedelta(days=7)


def fetch_latest(resort: Resort, start: date, end: date, models=tuple(MODELS)) -> pd.DataFrame:
    """Daily precipitation (in.) per model for valid days [start, end] from the latest runs."""
    payload = get_json(LATEST_RUNS_URL, {
        "latitude": f"{resort.lat:.5f}", "longitude": f"{resort.lon:.5f}",
        "elevation": f"{resort.elev_m:.0f}", "hourly": "precipitation",
        "models": ",".join(models), "start_date": start.isoformat(),
        # One extra day so the last day's midnight hour (which closes it) is included.
        "end_date": (end + timedelta(days=1)).isoformat(), "timezone": TZ,
    })
    hourly = payload["hourly"]
    times = pd.to_datetime(hourly["time"])
    days = (times - pd.Timedelta(hours=1)).normalize()
    out = {}
    for model in models:
        values = hourly.get(f"precipitation_{model}")
        if values is None and len(models) == 1:
            values = hourly.get("precipitation")
        if values is None:
            continue
        s = pd.Series(pd.array(values, dtype="Float64").astype("float64"), index=days)
        g = s.groupby(level=0).agg(["sum", "count"])
        out[model] = (g["sum"] / MM_PER_INCH).where(g["count"] == 24)
    daily = pd.DataFrame(out)
    return daily.loc[pd.Timestamp(start):pd.Timestamp(end)]


def weekly_totals(daily: pd.DataFrame) -> dict[str, float | None]:
    """7-day totals; a model missing any day (e.g. ICON's short range) gets None."""
    return {m: (float(daily[m].sum()) if len(daily) == 7 and daily[m].notna().all() else None)
            for m in daily.columns}


def training_cases(conn: sqlite3.Connection) -> pd.DataFrame:
    """Every scored weekly case, the same sample the backtest's EMOS is fit on."""
    fc, obs, _ = backtest.load_inputs(conn)
    models = [m for m in MODELS if m in set(fc["model"])]
    weekly = backtest.weekly_cases(backtest.daily_cases(fc, obs, models), models)
    required = [m for m in REQUIRED_MODELS if m in weekly]
    weekly = weekly[weekly["obs"].notna() & weekly[required].notna().all(axis=1)]
    members = weekly[models].to_numpy(float)
    enough = (~np.isnan(members)).sum(axis=1) >= backtest.MIN_MEMBERS
    return weekly[enough].reset_index(drop=True)


def fit_emos(cases: pd.DataFrame) -> emos.EmosFit:
    members = cases[[m for m in MODELS if m in cases]].to_numpy(float)
    m, s = emos.ensemble_stats(members)
    return emos.fit(cases["resort"], m, s, cases["obs"].to_numpy(float))


def daily_guidance(daily: pd.DataFrame) -> dict:
    """Each model's daily water (in.) from the latest runs, for the snowpack chart."""
    return {"dates": [d.date().isoformat() for d in daily.index],
            "models": {m: [_r(v) for v in daily[m]] for m in daily.columns}}


def resort_forecast(resort: Resort, totals: dict[str, float | None], fit: emos.EmosFit,
                    daily: pd.DataFrame | None = None) -> dict:
    members = np.array([[v if v is not None else np.nan for v in totals.values()]])
    have = int((~np.isnan(members)).sum())
    out = {"resort": resort.key, "name": resort.name, "station": resort.station_name,
           "proxy": resort.proxy, "lat": resort.lat, "lon": resort.lon,
           "elev_ft": resort.elev_ft, "models_in": {k: _r(v) for k, v in totals.items()}}
    if daily is not None:
        out["daily"] = daily_guidance(daily)
    missing_required = [m for m in REQUIRED_MODELS if totals.get(m) is None]
    if have < backtest.MIN_MEMBERS or missing_required:
        return {**out, "ok": False, "reason": "not enough model forecasts this week"}
    m, s = emos.ensemble_stats(members)
    mu, sigma = fit.params([resort.key], m, s)
    q = {f"q{int(p * 100)}": _r(float(emos.quantile(mu, sigma, p)[0])) for p in QUANTILES}
    chance = {f"p_over_{t:g}".replace(".", "_"): _r(float(1 - ndtr((t - mu[0]) / sigma[0])), 3)
              for t in THRESHOLDS_IN}
    median = q["q50"]
    return {**out, "ok": True, "mu": _r(float(mu[0]), 4), "sigma": _r(float(sigma[0]), 4),
            "ens_mean": _r(float(m[0])), "ens_min": _r(float(np.nanmin(members))),
            "ens_max": _r(float(np.nanmax(members))), **q, **chance,
            "snow_in": [round(median * SLR_RANGE[0]), round(median * SLR_RANGE[1])]}


def make_forecast(conn: sqlite3.Connection, today: date | None = None, log=print) -> dict:
    """The graded weekly forecast: issued Thursday for the Friday to Thursday total."""
    issue, start, end = issue_week(today or date.today())
    return _make(conn, issue, start, end, log)


def make_outlook(conn: sqlite3.Connection, today: date | None = None, log=print) -> dict:
    """The daily outlook: the next 7 days from today's latest runs, plus raw days 8-15.

    Days 1-7 use the same models, leads and EMOS fit as the weekly forecast, so that part is the
    weekly forecast re-issued each morning. Each model's daily values run on uncorrected to
    `horizon_end`, 14 days ahead (15 days counting today). The outlook is saved for the record
    but not graded on the page.
    """
    today = today or date.today()
    horizon = today + timedelta(days=OUTLOOK_DAYS)
    return {"kind": "outlook", **_make(conn, today, today + timedelta(days=1),
                                       today + timedelta(days=7), log, horizon_end=horizon),
            "horizon_end": horizon.isoformat()}


def _make(conn: sqlite3.Connection, issue: date, start: date, end: date, log=print,
          horizon_end: date | None = None) -> dict:
    fit = fit_emos(training_cases(conn))
    resorts = []
    # From the day before the issue, so the snowpack chart bridges SNOTEL's one-day reporting lag.
    lead_in = issue - timedelta(days=1)
    last = max(end, horizon_end or end)
    for r in RESORTS:
        log(f"latest runs {r.key} {lead_in}..{last}")
        daily = fetch_latest(r, lead_in, last)
        week = daily.loc[pd.Timestamp(start):pd.Timestamp(end)]
        resorts.append(resort_forecast(r, weekly_totals(week), fit, daily))
    return {
        "issued": issue.isoformat(), "week_start": start.isoformat(), "week_end": end.isoformat(),
        "made_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "method": "emos", "units": "inches of snow water equivalent (SWE)",
        "emos": {"a": fit.a, "b": fit.b, "c": fit.c, "d": fit.d, "e": fit.e},
        "slr_range": list(SLR_RANGE), "resorts": resorts,
    }


def freeze(forecast: dict, out_dir: Path, force: bool = False) -> Path:
    """Write the forecast once. Refuses to change a published forecast unless forced."""
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{forecast['issued']}.json"
    if path.exists() and not force:
        raise FileExistsError(f"{path} is already published; frozen forecasts are not rewritten")
    path.write_text(json.dumps(forecast, indent=2) + "\n")
    return path


def _r(v: float | None, nd: int = 2) -> float | None:
    return None if v is None or not np.isfinite(v) else round(float(v), nd)
