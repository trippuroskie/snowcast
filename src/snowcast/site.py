"""Static web page: this week's forecast on a terrain map, plus the track record.

The page is one self-contained HTML file with its data embedded, so it can be served from any
static host (or opened from disk). Map tiles and chart libraries load from public CDNs.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import date
from importlib import resources
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.special import ndtr

from . import emos, store
from .config import RESORTS_BY_KEY
from .report import label

SHOWN_METHODS = ["emos", "lgbm_quantile", "corrected_ensemble", "ensemble", "corrected_mean",
                 "mean", "ncep_nbm_conus", "climatology", "gfs_seamless", "ecmwf_ifs025"]


def latest_forecast(forecast_dir: Path) -> dict:
    files = sorted(forecast_dir.glob("*.json"))
    if not files:
        raise FileNotFoundError(f"no forecasts in {forecast_dir}; run `snowcast forecast` first")
    return json.loads(files[-1].read_text())


def leaderboard(summary: pd.DataFrame) -> list[dict]:
    s = summary[summary["method"].isin(SHOWN_METHODS)].sort_values("crps")
    return [{"method": label(m), "key": m, "crps": round(float(c), 3), "n": int(n)}
            for m, c, n in zip(s["method"], s["crps"], s["n"], strict=True)]


def calibration(weekly_scored: pd.DataFrame) -> dict:
    """Share of weeks inside EMOS's 10-90% band, and the share it promised."""
    e = weekly_scored[(weekly_scored["method"] == "emos") & weekly_scored["mu"].notna()]
    mu, sd, y = e["mu"].to_numpy(), e["sigma"].to_numpy(), e["obs"].to_numpy()
    q10, q90 = emos.quantile(mu, sd, 0.1), emos.quantile(mu, sd, 0.9)
    promised = ndtr((q90 - mu) / sd) - np.where(q10 > 0, ndtr((q10 - mu) / sd), 0.0)
    return {"inside": round(float(((y >= q10) & (y <= q90)).mean()), 3),
            "promised": round(float(promised.mean()), 3), "weeks": int(len(e))}


def recent_weeks(weekly_scored: pd.DataFrame, n_issues: int = 4) -> list[dict]:
    """The last few replayed weeks: EMOS's range against what fell."""
    e = weekly_scored[(weekly_scored["method"] == "emos") & weekly_scored["mu"].notna()].copy()
    issues = sorted(e["issue"].unique())[-n_issues:]
    e = e[e["issue"].isin(issues)].sort_values(["issue", "resort"])
    mu, sd = e["mu"].to_numpy(), e["sigma"].to_numpy()
    return [{"issue": pd.Timestamp(i).date().isoformat(), "resort": RESORTS_BY_KEY[r].name,
             "q10": round(float(a), 2), "q50": round(float(b), 2), "q90": round(float(c), 2),
             "obs": round(float(y), 2)}
            for i, r, a, b, c, y in zip(e["issue"], e["resort"], emos.quantile(mu, sd, 0.1),
                                        emos.quantile(mu, sd, 0.5), emos.quantile(mu, sd, 0.9),
                                        e["obs"], strict=True)]


def published_record(conn: sqlite3.Connection, forecast_dir: Path, today: date) -> list[dict]:
    """Frozen forecasts whose week is over, graded against SNOTEL once all 7 days are in."""
    out = []
    for path in sorted(forecast_dir.glob("*.json")):
        f = json.loads(path.read_text())
        if date.fromisoformat(f["week_end"]) >= today:
            continue
        for r in f["resorts"]:
            if not r.get("ok"):
                continue
            obs = store.read(conn, "SELECT date, swe_new_in FROM snotel_daily WHERE triplet = ? "
                             "AND date BETWEEN ? AND ?",
                             (RESORTS_BY_KEY[r["resort"]].triplet, f["week_start"], f["week_end"]))
            if len(obs) < 7 or obs["swe_new_in"].isna().any():
                continue
            y = float(obs["swe_new_in"].sum())
            out.append({"issue": f["issued"], "resort": r["name"], "q10": r["q10"],
                        "q50": r["q50"], "q90": r["q90"], "obs": round(y, 2),
                        "crps": round(float(emos.crps_censored_normal(r["mu"], r["sigma"], y)), 3)})
    return out


def build(forecast_dir: Path, reports: Path, data: Path, out_dir: Path,
          conn: sqlite3.Connection, today: date | None = None) -> Path:
    today = today or date.today()
    weekly_scored = pd.read_parquet(data / "weekly_scored.parquet")
    payload = {
        "forecast": latest_forecast(forecast_dir),
        "leaderboard": leaderboard(pd.read_csv(reports / "weekly_summary.csv")),
        "calibration": calibration(weekly_scored),
        "recent": recent_weeks(weekly_scored),
        "published": published_record(conn, forecast_dir, today),
        "built": today.isoformat(),
    }
    template = resources.files("snowcast").joinpath("templates/index.html").read_text()
    # Embedded as JSON inside a <script type="application/json"> block; "</" is escaped so the
    # data can never close the tag.
    blob = json.dumps(payload).replace("</", "<\\/")
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / "index.html"
    path.write_text(template.replace("__SNOWCAST_DATA__", blob))
    return path
