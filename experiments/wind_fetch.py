"""Prototype: fetch archived ECMWF IFS 100 m wind + precip, leads 1-7, and keep daily
precipitation-weighted wind vectors per (resort, lead, valid day)."""
import time
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from snowcast.config import RESORTS, TZ
from snowcast.http import get_json
from snowcast.openmeteo import PREVIOUS_RUNS_URL, month_chunks

OUT = Path("data/cache/wind_daily_ifs.parquet")  # run from the repo root
MODEL = "ecmwf_ifs025"
LEADS = range(1, 8)
VARS = ("precipitation", "wind_speed_100m", "wind_direction_100m")

frames = []
for r in RESORTS:
    for start, end in month_chunks(date(2024, 11, 1), date(2026, 11, 17)):
        params = {
            "latitude": f"{r.lat:.5f}", "longitude": f"{r.lon:.5f}", "elevation": f"{r.elev_m:.0f}",
            "hourly": ",".join(f"{v}_previous_day{lead}" for v in VARS for lead in LEADS),
            "models": MODEL, "start_date": start.isoformat(),
            "end_date": (end + timedelta(days=1)).isoformat(), "timezone": TZ,
        }
        h = get_json(PREVIOUS_RUNS_URL, params)["hourly"]
        t = pd.to_datetime(h["time"])
        for lead in LEADS:
            p = np.array(h[f"precipitation_previous_day{lead}"], dtype=float)
            s = np.array(h[f"wind_speed_100m_previous_day{lead}"], dtype=float)
            d = np.radians(np.array(h[f"wind_direction_100m_previous_day{lead}"], dtype=float))
            df = pd.DataFrame({
                "date": (t - pd.Timedelta(hours=1)).normalize(), "p": p,
                # Unit vector pointing to where the wind comes FROM, weighted by precipitation.
                "pu": p * np.sin(d), "pv": p * np.cos(d), "u": np.sin(d), "v": np.cos(d),
                "spd": s,
            })
            g = df.groupby("date").agg(p=("p", "sum"), pu=("pu", "sum"), pv=("pv", "sum"),
                                       u=("u", "mean"), v=("v", "mean"), spd=("spd", "mean"),
                                       n=("p", "count"))
            g = g[g["n"] == 24].reset_index().assign(resort=r.key, lead=lead)
            frames.append(g[(g["date"] >= pd.Timestamp(start)) & (g["date"] <= pd.Timestamp(end))])
        print(r.key, start, flush=True)
        time.sleep(1.0)

pd.concat(frames, ignore_index=True).to_parquet(OUT, index=False)
print("wrote", OUT)
