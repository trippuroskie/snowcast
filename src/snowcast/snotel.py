"""SNOTEL observations from the NRCS AWDB REST API, and the observed-snow ("truth") definition.

AWDB daily WTEQ/PREC/SNWD for day d are the readings at the end of that day (local standard
midnight), so whatever fell during day d is reading(d) - reading(d-1). Every derived column
below is indexed by the day the snow fell, which is how forecast days are indexed too.

This was checked against the archived forecasts (2024-26, all five stations): NBM day-1
precipitation correlates 0.84 with SWE gain on this alignment, against 0.28 when shifted a day.
"""

from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd

from .http import get_json

AWDB_DATA_URL = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data"
ELEMENTS = ("WTEQ", "PREC", "SNWD", "TOBS")

SPIKE_IN = 3.0  # a one-day SWE change above this is a sensor fault, not weather
MISMATCH_IN = 0.5  # gauge vs pillow disagreement worth flagging
WARM_F = 34.0  # temperature where new water may be rain, not snow


def fetch_daily(triplet: str, begin: date, end: date) -> pd.DataFrame:
    """Raw daily readings, one row per calendar day in [begin, end] (missing days are NaN)."""
    payload = get_json(
        AWDB_DATA_URL,
        {
            "stationTriplets": triplet,
            "elements": ",".join(ELEMENTS),
            "duration": "DAILY",
            "beginDate": begin.isoformat(),
            "endDate": end.isoformat(),
        },
    )
    return parse_daily(payload, begin, end)


def parse_daily(payload: list[dict], begin: date, end: date) -> pd.DataFrame:
    series: dict[str, pd.Series] = {}
    for station in payload:
        for element in station.get("data", []):
            code = element["stationElement"]["elementCode"]
            values = {v["date"][:10]: v.get("value") for v in element.get("values", [])}
            series[code] = pd.Series(values, dtype="float64")
    df = pd.DataFrame(series)
    df.index = pd.to_datetime(df.index)
    df = df.reindex(pd.date_range(begin, end, freq="D", name="date"))
    for code in ELEMENTS:
        if code not in df:
            df[code] = np.nan
    return df[list(ELEMENTS)].rename(columns=str.lower)


def derive_truth(raw: pd.DataFrame) -> pd.DataFrame:
    """Observed new snow per day, with QC flags.

    swe_new_in is the primary truth: the positive change in snow-water equivalent on the pillow.
    It is robust to settling. prec_new_in (gauge) and snwd_change_in (depth) are kept for
    cross-checks and diagnostics only.
    """
    df = raw.sort_index()
    if not df.index.equals(pd.date_range(df.index[0], df.index[-1], freq="D")):
        raise ValueError("derive_truth needs a contiguous daily index")
    prev = df.shift(1)

    d_wteq = df["wteq"] - prev["wteq"]
    d_prec = df["prec"] - prev["prec"]
    # PREC resets to zero at the water-year start (Oct 1); a large drop is a reset, not data.
    d_prec = d_prec.where(d_prec >= -0.05)

    out = pd.DataFrame(index=df.index)
    out["wteq"] = df["wteq"]
    out["prec"] = df["prec"]
    out["snwd"] = df["snwd"]
    out["tobs"] = df["tobs"]
    out["swe_new_in"] = d_wteq.clip(lower=0)
    out["prec_new_in"] = d_prec.clip(lower=0)
    out["snwd_change_in"] = df["snwd"] - prev["snwd"]

    spike = d_wteq.abs() > SPIKE_IN
    # Readings at the start and end of the day bracket the temperature the snow fell in.
    warm = (np.fmax(prev["tobs"], df["tobs"]) > WARM_F) & (out["swe_new_in"] > 0)
    flags = {
        "missing": out["swe_new_in"].isna(),
        "spike": spike,
        "gauge_mismatch": (out["prec_new_in"] - out["swe_new_in"]).abs() > MISMATCH_IN,
        "warm": warm,
    }
    out.loc[spike, "swe_new_in"] = np.nan
    qc = pd.Series("", index=out.index)
    for name, mask in flags.items():
        qc = qc.where(~mask.fillna(False), qc + name + ";")
    out["qc"] = qc.str.rstrip(";")
    return out
