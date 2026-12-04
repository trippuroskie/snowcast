"""Static web page: this week's forecast on a terrain map, plus the track record.

The page is one self-contained HTML file with its data embedded, so it can be served from any
static host (or opened from disk). Its template is the React app in `web/`, built into
`templates/index.html` by `pnpm --dir web build`; only the map tiles load from outside.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import UTC, date, datetime
from importlib import resources
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.special import ndtr

from . import emos, store
from .config import RESORTS, RESORTS_BY_KEY
from .report import label

UPDATE_UTC = "12:30"  # the daily Update workflow's cron time; keep in step with update.yml

SHOWN_METHODS = ["emos", "lgbm_quantile", "corrected_ensemble", "ensemble", "corrected_mean",
                 "mean", "ncep_nbm_conus", "climatology", "gfs_seamless", "ecmwf_ifs025"]


def latest_outlook(outlook_dir: Path | None, today: date) -> dict | None:
    """The newest daily outlook issued by `today`, if it is recent enough to be useful (2 days).

    Outlooks dated after `today` (e.g. when rebuilding the page for a past date) are ignored.
    """
    files = sorted(outlook_dir.glob("*.json"), reverse=True) if outlook_dir and outlook_dir.exists() else []
    for path in files:
        age = (today - date.fromisoformat(path.stem)).days
        if age < 0:
            continue
        return json.loads(path.read_text()) if age <= 2 else None
    return None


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


def _emos_rows(weekly_scored: pd.DataFrame) -> pd.DataFrame:
    e = weekly_scored[(weekly_scored["method"] == "emos") & weekly_scored["mu"].notna()].copy()
    mu, sd = e["mu"].to_numpy(), e["sigma"].to_numpy()
    for p in (0.1, 0.25, 0.5, 0.75, 0.9):
        e[f"q{int(p * 100)}"] = emos.quantile(mu, sd, p)
    return e.sort_values(["issue", "resort"])


def history(weekly_scored: pd.DataFrame) -> list[dict]:
    """Every replayed week: EMOS's forecast range against what fell (leave-one-season-out)."""
    e = _emos_rows(weekly_scored)
    cols = ["q10", "q25", "q50", "q75", "q90", "obs", "crps"]
    return [{"issue": pd.Timestamp(row.issue).date().isoformat(), "resort": row.resort,
             "season": row.season, **{c: round(float(getattr(row, c)), 3) for c in cols}}
            for row in e.itertuples()]


def by_resort(weekly_scored: pd.DataFrame) -> list[dict]:
    """Per resort: EMOS error against NBM and the raw ensemble, and how often its range held."""
    cases = _emos_rows(weekly_scored)[["resort", "issue"]]
    same = weekly_scored.merge(cases, on=["resort", "issue"])  # same weeks for every method
    crps = same.pivot_table(index="resort", columns="method", values="crps", aggfunc="mean")
    e = _emos_rows(weekly_scored)
    inside = ((e["obs"] >= e["q10"]) & (e["obs"] <= e["q90"])).groupby(e["resort"]).mean()
    out = []
    for key in crps.index:
        row = {"resort": key, "name": RESORTS_BY_KEY[key].name, "weeks": int((e["resort"] == key).sum()),
               "inside": round(float(inside[key]), 3)}
        for m in ("emos", "ncep_nbm_conus", "ensemble"):
            if m in crps:
                row[m] = round(float(crps.loc[key, m]), 3)
        out.append(row)
    return out


# Forecasts compared week by week in "Who called it best": ours first, then the raw models and
# the typical week for the date. Each one's weekly score is CRPS (the plain miss for one number).
MATCHUP_METHODS = ["emos", "ncep_nbm_conus", "gfs_seamless", "ecmwf_ifs025",
                   "ecmwf_aifs025_single", "gem_seamless", "climatology"]


def matchups(weekly_scored: pd.DataFrame) -> dict:
    """Every replayed resort-week with each forecast's number and score, for the winner grid.

    Rows are compact: `point` and `crps` follow the order of `methods`, null where a model
    has no forecast that week (AIFS starts later). Only weeks our forecast was scored are kept.
    """
    ws = weekly_scored[weekly_scored["method"].isin(MATCHUP_METHODS)]
    weeks = _emos_rows(weekly_scored).set_index(["resort", "issue"])
    has_point = "point" in ws.columns
    crps = ws.pivot_table(index=["resort", "issue"], columns="method", values="crps", aggfunc="first")
    point = ws.pivot_table(index=["resort", "issue"], columns="method", values="point",
                           aggfunc="first") if has_point else pd.DataFrame(index=crps.index)

    def cell(frame: pd.DataFrame, key: tuple, m: str, nd: int) -> float | None:
        if m not in frame.columns or key not in frame.index:
            return None
        v = frame.at[key, m]
        return None if pd.isna(v) else round(float(v), nd)

    rows = []
    for key, w in weeks.iterrows():
        rows.append({"issue": pd.Timestamp(key[1]).date().isoformat(), "resort": key[0],
                     "season": w["season"], "obs": round(float(w["obs"]), 2),
                     "q10": round(float(w["q10"]), 2), "q90": round(float(w["q90"]), 2),
                     "point": [cell(point, key, m, 2) for m in MATCHUP_METHODS],
                     "crps": [cell(crps, key, m, 3) for m in MATCHUP_METHODS]})
    return {"methods": MATCHUP_METHODS, "rows": rows}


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


MIN_NORMAL_YEARS = 10  # fewer complete winters than this and the "normal" band is not drawn
NORMAL_YEARS = 20  # the normal is the most recent 20 complete winters


def _water_year(d: pd.Series) -> pd.Series:
    """Water year ending Sep 30: Oct 2025 to Sep 2026 is 2026."""
    return d.dt.year + (d.dt.month >= 10).astype(int)


def _station_series(conn: sqlite3.Connection, triplet: str,
                    today: date) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Snow water and depth by day of water year (rows) and water year (columns), plus the raw rows."""
    df = store.read(conn, "SELECT date, wteq, snwd FROM snotel_daily WHERE triplet = ? "
                          "AND date <= ? ORDER BY date", (triplet, today.isoformat()))
    df["date"] = pd.to_datetime(df["date"])
    df["wy"] = _water_year(df["date"])
    df["day"] = (df["date"] - pd.to_datetime((df["wy"] - 1).astype(str) + "-10-01")).dt.days
    swe = df.pivot(index="day", columns="wy", values="wteq").reindex(range(366))
    depth = df.pivot(index="day", columns="wy", values="snwd").reindex(range(366))
    return swe, depth, df


def _new_snow(conn: sqlite3.Connection, triplet: str, today: date) -> pd.DataFrame:
    """Daily new snow water (`swe_new_in`, the backtest's truth: full precision, sensor spikes
    removed) by day of water year and water year. Empty if the table has no such column."""
    cols = {row[1] for row in conn.execute("PRAGMA table_info(snotel_daily)")}
    if "swe_new_in" not in cols:
        return pd.DataFrame(index=range(366))
    df = store.read(conn, "SELECT date, swe_new_in FROM snotel_daily WHERE triplet = ? "
                          "AND date <= ? ORDER BY date", (triplet, today.isoformat()))
    df["date"] = pd.to_datetime(df["date"])
    df["wy"] = _water_year(df["date"])
    df["day"] = (df["date"] - pd.to_datetime((df["wy"] - 1).astype(str) + "-10-01")).dt.days
    return df.pivot(index="day", columns="wy", values="swe_new_in").reindex(range(366))


def _new_to_date(new: pd.DataFrame, years: list[int], day: int) -> dict[str, float]:
    """Each winter's new snow water from Oct 1 through `day`, when at least 80% of days reported."""
    out = {}
    for y in years:
        if y not in new.columns:
            continue
        s = new[y].loc[:day]
        if s.notna().sum() >= 0.8 * (day + 1):
            out[str(y)] = round(float(s.sum()), 2)
    return out


def snowpack(conn: sqlite3.Connection, today: date) -> dict:
    """Daily snowpack per water year at each station, plus the normal range for each day.

    Readings are indexed by day of the water year (Oct 1 = 0). Values are the pillow's snow
    water (in.) and the snow depth (in.), as reported; no forecast is involved. A resort whose
    station has a short record (Alta) borrows its longer-record neighbour for the winters its own
    station lacks and for the normal; those winters are listed in `borrowed`.

    New snow comes from `swe_new_in` rather than differencing the rounded series above: `new` is
    this winter's daily new water and `new_to_date` each winter's total through today's day of
    the season (borrowing the same winters as the snowpack series).
    """
    current = today.year + (today.month >= 10)
    out = {}
    for r in RESORTS:
        swe, depth, df = _station_series(conn, r.triplet, today)
        new = _new_snow(conn, r.triplet, today)
        years = [int(y) for y in swe.columns if swe[y].notna().sum() >= 30]
        is_complete = lambda s, y: y < current and s[y].notna().sum() >= 300  # noqa: E731
        borrowed: list[int] = []
        clim_name = None
        norm_swe = swe
        if r.climatology_triplet != r.triplet:
            c_swe, c_depth, _ = _station_series(conn, r.climatology_triplet, today)
            c_new = _new_snow(conn, r.climatology_triplet, today)
            clim_name = next(x.station_name for x in RESORTS if x.triplet == r.climatology_triplet)
            for y in [int(y) for y in c_swe.columns if is_complete(c_swe, y)]:
                if y not in swe.columns or not is_complete(swe, y):
                    swe[y], depth[y] = c_swe[y], c_depth[y]
                    if y in c_new.columns:
                        new[y] = c_new[y]
                    borrowed.append(y)
            years = sorted({*years, *borrowed})
            norm_swe = c_swe
        norm_years = [int(y) for y in norm_swe.columns if is_complete(norm_swe, y)][-NORMAL_YEARS:]
        normals = None
        if len(norm_years) >= MIN_NORMAL_YEARS:
            past = norm_swe[norm_years]
            q = past.quantile([0.1, 0.25, 0.5, 0.75, 0.9], axis=1).T
            normals = {"first": min(norm_years), "last": max(norm_years), "years": len(norm_years),
                       "station": clim_name or r.station_name,
                       **{k: _arr(q[p]) for k, p in
                          zip(("p10", "p25", "p50", "p75", "p90"), q.columns, strict=True)},
                       "mean": _arr(past.mean(axis=1))}
        seen = df.dropna(subset=["wteq"])
        last = seen.iloc[-1] if len(seen) else None
        now = None
        if last is not None and int(last["wy"]) == current:
            day = int(last["day"])
            now = {"date": last["date"].date().isoformat(), "day": day,
                   "swe": round(float(last["wteq"]), 1),
                   "depth": None if pd.isna(last["snwd"]) else round(float(last["snwd"]))}
            if normals is not None:
                on_day = norm_swe.loc[day, norm_years].dropna()
                med = float(on_day.median())
                peaks = norm_swe[norm_years].max()
                now |= {"pct_median": round(now["swe"] / med, 3) if med > 0 else None,
                        "percentile": round(float((on_day < now["swe"]).mean()), 3),
                        "median_peak": round(float(peaks.median()), 1),
                        "median_peak_day": int(np.median(norm_swe[norm_years].idxmax()))}
        this_new = _arr(new[current].loc[:now["day"]], 2) if now and current in new.columns else None
        to_date = _new_to_date(new, [y for y in years if y != current], now["day"]) if now else {}
        out[r.key] = {"name": r.name, "station": r.station_name, "elev_ft": r.elev_ft,
                      "proxy": r.proxy, "now": now, "normals": normals,
                      "borrowed": {"station": clim_name, "years": sorted(borrowed)} if borrowed else None,
                      "swe": {str(y): _arr(swe[y]) for y in years},
                      "depth": {str(y): _arr(depth[y], 0) for y in years},
                      "new": this_new, "new_to_date": to_date}
    return {"current": current, "resorts": out}


def _arr(s: pd.Series, nd: int = 1) -> list[float | int | None]:
    """Rounded, with whole numbers written as ints (most summer days are 0) to keep the page small."""
    out: list[float | int | None] = []
    for v in s:
        if pd.isna(v):
            out.append(None)
        else:
            x = round(float(v), nd)
            out.append(int(x) if x == int(x) else x)
    return out


def build(forecast_dir: Path, reports: Path, data: Path, out_dir: Path,
          conn: sqlite3.Connection, today: date | None = None,
          outlook_dir: Path | None = None) -> Path:
    today = today or date.today()
    weekly_scored = pd.read_parquet(data / "weekly_scored.parquet")
    payload = {
        "forecast": latest_forecast(forecast_dir),
        "outlook": latest_outlook(outlook_dir, today),
        "leaderboard": leaderboard(pd.read_csv(reports / "weekly_summary.csv")),
        "calibration": calibration(weekly_scored),
        "history": history(weekly_scored),
        "by_resort": by_resort(weekly_scored),
        "matchups": matchups(weekly_scored),
        "published": published_record(conn, forecast_dir, today),
        "snowpack": snowpack(conn, today),
        "built": today.isoformat(),
        # When this build ran, and when the daily job runs (see .github/workflows/update.yml), so
        # the page can say how fresh it is and when the next update is due.
        "built_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "schedule": {"daily_utc": UPDATE_UTC, "forecast_weekday": 4},
    }
    template = resources.files("snowcast").joinpath("templates/index.html").read_text()
    # Embedded as JSON inside a <script type="application/json"> block; "</" is escaped so the
    # data can never close the tag.
    blob = json.dumps(payload).replace("</", "<\\/")
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "data.json").write_text(json.dumps(payload, indent=1) + "\n")  # for `pnpm dev`
    path = out_dir / "index.html"
    path.write_text(template.replace("__SNOWCAST_DATA__", blob))
    return path
