"""Archived point forecasts from the Open-Meteo Previous Runs API.

`precipitation_previous_dayN` at a valid hour is the value from the run issued N days earlier,
so lead day N for valid day d is roughly what a forecast issued on day d-N said. Hourly
precipitation at time T covers (T-1h, T]; it is summed into the MST day it fell in.
"""

from __future__ import annotations

import time
from collections.abc import Iterator, Sequence
from datetime import date, timedelta
from pathlib import Path

import pandas as pd

from .config import FETCH_MONTHS, MM_PER_INCH, TZ, Resort
from .http import get_json

PREVIOUS_RUNS_URL = "https://previous-runs-api.open-meteo.com/v1/forecast"
PAUSE_S = 1.0  # be polite to the free tier between calls


def build_params(
    resort: Resort,
    start: date,
    end: date,
    models: Sequence[str],
    leads: Sequence[int],
    variables: Sequence[str],
) -> dict[str, str]:
    hourly = [f"{var}_previous_day{lead}" for var in variables for lead in leads]
    return {
        "latitude": f"{resort.lat:.5f}",
        "longitude": f"{resort.lon:.5f}",
        # Station elevation, so Open-Meteo applies its lapse-rate downscaling to temperature.
        "elevation": f"{resort.elev_m:.0f}",
        "hourly": ",".join(hourly),
        "models": ",".join(models),
        "start_date": start.isoformat(),
        "end_date": end.isoformat(),
        "timezone": TZ,
    }


def parse_hourly(
    payload: dict, models: Sequence[str], leads: Sequence[int], variables: Sequence[str]
) -> pd.DataFrame:
    """Long hourly frame: time, model, lead, variable, value."""
    hourly = payload["hourly"]
    times = pd.to_datetime(hourly["time"])
    frames = []
    for var in variables:
        for lead in leads:
            for model in models:
                key = f"{var}_previous_day{lead}_{model}"
                if key not in hourly and len(models) == 1:
                    key = f"{var}_previous_day{lead}"
                values = hourly.get(key)
                if values is None:
                    continue
                frames.append(
                    pd.DataFrame(
                        {"time": times, "model": model, "lead": lead, "variable": var,
                         "value": pd.array(values, dtype="Float64").astype("float64")}
                    )
                )
    if not frames:
        return pd.DataFrame(columns=["time", "model", "lead", "variable", "value"])
    return pd.concat(frames, ignore_index=True)


def to_daily(hourly: pd.DataFrame) -> pd.DataFrame:
    """Daily rows per (date, model, lead). A day needs all 24 hours or it is NaN."""
    cols = ["date", "model", "lead", "precip_in", "t2m_mean_c", "t2m_max_c", "t2m_min_c"]
    if hourly.empty:
        return pd.DataFrame(columns=cols)
    keys = ["date", "model", "lead"]

    p = hourly[hourly["variable"] == "precipitation"].copy()
    p["date"] = (p["time"] - pd.Timedelta(hours=1)).dt.normalize()
    precip = p.groupby(keys)["value"].agg(["sum", "count"])
    precip_in = (precip["sum"] / MM_PER_INCH).where(precip["count"] == 24).rename("precip_in")

    t = hourly[hourly["variable"] == "temperature_2m"].copy()
    t["date"] = t["time"].dt.normalize()
    temp = t.groupby(keys)["value"].agg(["mean", "max", "min", "count"])
    full = temp["count"] == 24
    temp = temp[["mean", "max", "min"]].where(full, axis=0)
    temp.columns = ["t2m_mean_c", "t2m_max_c", "t2m_min_c"]

    daily = pd.concat([precip_in, temp], axis=1).reset_index()
    return daily[cols]


def fetch_daily(
    resort: Resort,
    start: date,
    end: date,
    models: Sequence[str],
    leads: Sequence[int],
    variables: Sequence[str],
) -> pd.DataFrame:
    """Daily forecasts for valid dates [start, end]."""
    # Ask for one extra day so the last day's midnight hour (which closes it) is included.
    payload = get_json(
        PREVIOUS_RUNS_URL, build_params(resort, start, end + timedelta(days=1), models, leads,
                                        variables)
    )
    daily = to_daily(parse_hourly(payload, models, leads, variables))
    in_range = (daily["date"] >= pd.Timestamp(start)) & (daily["date"] <= pd.Timestamp(end))
    return daily[in_range].reset_index(drop=True)


def month_chunks(start: date, end: date, months: Sequence[int] = FETCH_MONTHS) -> Iterator[
    tuple[date, date]
]:
    """Calendar-month chunks within [start, end], limited to the given months."""
    cur = date(start.year, start.month, 1)
    while cur <= end:
        nxt = date(cur.year + (cur.month == 12), cur.month % 12 + 1, 1)
        if cur.month in months:
            yield max(cur, start), min(nxt - timedelta(days=1), end)
        cur = nxt


def backfill(
    resort: Resort,
    start: date,
    end: date,
    cache_dir: Path,
    models: Sequence[str],
    leads: Sequence[int],
    variables: Sequence[str],
    today: date | None = None,
    log=print,
) -> pd.DataFrame:
    """Fetch month by month, caching chunks old enough that the archive won't change."""
    today = today or date.today()
    cache_dir.mkdir(parents=True, exist_ok=True)
    frames = []
    for c_start, c_end in month_chunks(start, end):
        path = cache_dir / f"{resort.key}_{c_start}_{c_end}.parquet"
        settled = c_end < today - timedelta(days=10)
        if settled and path.exists():
            frames.append(pd.read_parquet(path))
            continue
        log(f"  open-meteo {resort.key} {c_start}..{c_end}")
        chunk = fetch_daily(resort, c_start, c_end, models, leads, variables)
        if settled:
            chunk.to_parquet(path, index=False)
        frames.append(chunk)
        time.sleep(PAUSE_S)
    if not frames:
        return to_daily(pd.DataFrame())
    out = pd.concat(frames, ignore_index=True)
    out.insert(0, "resort", resort.key)
    return out
