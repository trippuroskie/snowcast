import json
import sqlite3
from datetime import date

import numpy as np
import pandas as pd
import pytest

from snowcast import emos, live, site
from snowcast.config import RESORTS_BY_KEY


def test_issue_week_is_the_thursday_on_or_before_today():
    assert live.issue_week(date(2026, 11, 19)) == (date(2026, 11, 19), date(2026, 11, 20),
                                                    date(2026, 11, 26))
    # Saturday still belongs to that Thursday's issue.
    assert live.issue_week(date(2026, 11, 21))[0] == date(2026, 11, 19)
    assert live.issue_week(date(2026, 11, 18))[0] == date(2026, 11, 12)


def test_weekly_totals_need_all_seven_days():
    idx = pd.date_range("2026-11-20", periods=7)
    daily = pd.DataFrame({"a": np.ones(7), "b": [1.0] * 6 + [np.nan]}, index=idx)
    assert live.weekly_totals(daily) == {"a": 7.0, "b": None}


def fit():
    return emos.EmosFit(resorts=["alta"], a=0.0, b={"alta": 1.5}, c=0.2, d=1.0, e=0.3)


def totals(**kw):
    base = {"ncep_nbm_conus": 1.0, "gfs_seamless": 0.8, "ecmwf_ifs025": 0.6,
            "ecmwf_aifs025_single": 0.7, "gem_seamless": 1.2, "icon_seamless": None}
    return {**base, **kw}


def test_resort_forecast_quantiles_and_chances_are_consistent():
    f = live.resort_forecast(RESORTS_BY_KEY["alta"], totals(), fit())
    assert f["ok"]
    q = [f[k] for k in ("q10", "q25", "q50", "q75", "q90")]
    assert q == sorted(q) and q[0] >= 0
    chances = [f[k] for k in ("p_over_0_1", "p_over_0_5", "p_over_1", "p_over_2")]
    assert chances == sorted(chances, reverse=True)
    assert f["snow_in"][0] <= f["snow_in"][1]


def test_resort_forecast_needs_the_required_models():
    f = live.resort_forecast(RESORTS_BY_KEY["alta"], totals(ecmwf_ifs025=None), fit())
    assert not f["ok"]


def test_frozen_forecasts_are_not_rewritten(tmp_path):
    fc = {"issued": "2026-11-19"}
    live.freeze(fc, tmp_path)
    with pytest.raises(FileExistsError):
        live.freeze({"issued": "2026-11-19", "changed": True}, tmp_path)
    assert "changed" not in json.loads((tmp_path / "2026-11-19.json").read_text())


def test_site_builds_and_grades_published_forecasts(tmp_path):
    alta = live.resort_forecast(RESORTS_BY_KEY["alta"], totals(), fit())
    fc_dir = tmp_path / "forecasts"
    live.freeze({"issued": "2026-11-12", "week_start": "2026-11-13", "week_end": "2026-11-19",
                 "resorts": [alta]}, fc_dir)
    reports, data = tmp_path / "reports", tmp_path / "data"
    reports.mkdir()
    data.mkdir()
    pd.DataFrame({"method": ["emos", "ncep_nbm_conus"], "crps": [0.37, 0.64], "n": [10, 10]}) \
        .to_csv(reports / "weekly_summary.csv", index=False)
    pd.DataFrame({"resort": ["alta", "alta"], "issue": pd.to_datetime(["2026-11-05"] * 2),
                  "season": ["2026-27"] * 2, "method": ["emos", "ncep_nbm_conus"], "obs": [0.5, 0.5],
                  "mu": [0.4, None], "sigma": [0.3, None], "crps": [0.1, 0.3],
                  "point": [0.4, 0.8]}) \
        .to_parquet(data / "weekly_scored.parquet")
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE snotel_daily (triplet TEXT, date TEXT, wteq REAL, snwd REAL, "
                 "swe_new_in REAL)")
    conn.executemany("INSERT INTO snotel_daily VALUES (?, ?, ?, ?, ?)",
                     [(RESORTS_BY_KEY["alta"].triplet, f"2026-11-{d}", 0.2 * (d - 12), None, 0.2)
                      for d in range(13, 20)])
    path = site.build(fc_dir, reports, data, tmp_path / "site", conn, today=date(2026, 11, 21))
    html = path.read_text()
    assert "__SNOWCAST_DATA__" not in html
    blob = json.loads(html.split('id="snowcast-data">')[1].split("</script>")[0])
    graded = blob["published"]
    assert len(graded) == 1 and graded[0]["obs"] == pytest.approx(1.4)
    assert blob["history"][0]["q50"] == pytest.approx(0.4, abs=1e-3)
    assert blob["by_resort"][0]["ncep_nbm_conus"] == pytest.approx(0.3)
    m = blob["matchups"]
    assert m["methods"][:2] == ["emos", "ncep_nbm_conus"]
    week = m["rows"][0]
    assert (week["resort"], week["issue"], week["obs"]) == ("alta", "2026-11-05", 0.5)
    assert week["crps"][:2] == [0.1, 0.3] and week["point"][:2] == [0.4, 0.8]
    assert week["crps"][2] is None  # GFS wasn't in this week's scores
    assert json.loads((tmp_path / "site" / "data.json").read_text())["built"] == "2026-11-21"


def test_forecast_keeps_each_models_daily_values():
    days = pd.date_range("2026-11-18", periods=9)
    daily = pd.DataFrame({"gfs_seamless": [0.1] * 9, "icon_seamless": [0.2] * 8 + [None]}, index=days)
    out = live.resort_forecast(RESORTS_BY_KEY["alta"], totals(), fit(), daily)
    assert out["daily"]["dates"][0] == "2026-11-18"
    assert out["daily"]["models"]["icon_seamless"][-1] is None


def test_snowpack_normals_and_current_standing():
    brighton = RESORTS_BY_KEY["brighton"]
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE snotel_daily (triplet TEXT, date TEXT, wteq REAL, snwd REAL)")
    rows = []
    for wy in range(2001, 2028):  # 26 complete winters, then the current one so far
        for i, day in enumerate(pd.date_range(f"{wy - 1}-10-01", f"{wy}-09-30")):
            if wy == 2027 and day > pd.Timestamp("2026-11-17"):
                break
            swe = (wy - 2000) * 0.01 * i if wy < 2027 else 0.0
            rows.append((brighton.triplet, day.date().isoformat(), swe, swe * 4))
    conn.executemany("INSERT INTO snotel_daily VALUES (?, ?, ?, ?)", rows)
    sp = site.snowpack(conn, date(2026, 11, 19))
    b = sp["resorts"]["brighton"]
    # The normal uses only the most recent 20 complete winters.
    assert sp["current"] == 2027 and b["normals"]["years"] == 20
    assert (b["normals"]["first"], b["normals"]["last"]) == (2007, 2026)
    assert b["now"] == {**b["now"], "date": "2026-11-17", "day": 47, "swe": 0, "percentile": 0}
    assert sp["resorts"]["alta"]["normals"] is None  # no rows for the other stations


def test_outlook_corrects_seven_days_and_keeps_raw_days_to_fifteen(monkeypatch):
    keys = list(RESORTS_BY_KEY)
    all_fit = emos.EmosFit(resorts=keys, a=0.0, b=dict.fromkeys(keys, 1.5), c=0.2, d=1.0, e=0.3)
    monkeypatch.setattr(live, "training_cases", lambda conn: None)
    monkeypatch.setattr(live, "fit_emos", lambda cases: all_fit)
    asked = []

    def fake_latest(resort, start, end):
        asked.append((start, end))
        days = pd.date_range(start, end)
        return pd.DataFrame({m: [0.1] * len(days) for m in totals() if m != "icon_seamless"}, index=days)

    monkeypatch.setattr(live, "fetch_latest", fake_latest)
    out = live.make_outlook(None, today=date(2026, 11, 20), log=lambda *_: None)
    assert out["kind"] == "outlook"
    assert (out["issued"], out["week_start"], out["week_end"]) == ("2026-11-20", "2026-11-21", "2026-11-27")
    # One day of lead-in for the chart, and raw daily values 14 days ahead (15 with today).
    assert asked[0] == (date(2026, 11, 19), date(2026, 12, 4))
    assert out["horizon_end"] == "2026-12-04"
    assert all(r["ok"] for r in out["resorts"])
    # The corrected total still covers only the 7-day week...
    assert out["resorts"][0]["models_in"]["gfs_seamless"] == pytest.approx(0.7)
    # ...while the daily values run on to the horizon.
    assert out["resorts"][0]["daily"]["dates"][-1] == "2026-12-04"


def test_weekly_forecast_stays_seven_days(monkeypatch):
    keys = list(RESORTS_BY_KEY)
    all_fit = emos.EmosFit(resorts=keys, a=0.0, b=dict.fromkeys(keys, 1.5), c=0.2, d=1.0, e=0.3)
    monkeypatch.setattr(live, "training_cases", lambda conn: None)
    monkeypatch.setattr(live, "fit_emos", lambda cases: all_fit)
    asked = []

    def fake_latest(resort, start, end):
        asked.append(end)
        days = pd.date_range(start, end)
        return pd.DataFrame({m: [0.1] * len(days) for m in totals() if m != "icon_seamless"}, index=days)

    monkeypatch.setattr(live, "fetch_latest", fake_latest)
    out = live.make_forecast(None, today=date(2026, 11, 19), log=lambda *_: None)
    assert set(asked) == {date(2026, 11, 26)} and "horizon_end" not in out


def test_site_uses_only_a_recent_outlook(tmp_path):
    live.freeze({"issued": "2026-11-18", "kind": "outlook"}, tmp_path)
    assert site.latest_outlook(tmp_path, date(2026, 11, 20))["issued"] == "2026-11-18"
    assert site.latest_outlook(tmp_path, date(2026, 11, 21)) is None  # 3 days old: stale
    assert site.latest_outlook(tmp_path / "missing", date(2026, 11, 20)) is None
    live.freeze({"issued": "2026-11-25", "kind": "outlook"}, tmp_path)
    # Rebuilding for a past date ignores outlooks issued after it.
    assert site.latest_outlook(tmp_path, date(2026, 11, 20))["issued"] == "2026-11-18"


def test_short_record_station_borrows_its_neighbour():
    alta, snowbird = RESORTS_BY_KEY["alta"], RESORTS_BY_KEY["snowbird"]
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE snotel_daily (triplet TEXT, date TEXT, wteq REAL, snwd REAL)")
    rows = []
    for triplet, first in ((snowbird.triplet, 2001), (alta.triplet, 2024)):
        for wy in range(first, 2028):
            for i, day in enumerate(pd.date_range(f"{wy - 1}-10-01", f"{wy}-09-30")):
                if day > pd.Timestamp("2026-11-17"):
                    break
                swe = (2.0 if triplet == alta.triplet else 1.0) * 0.01 * i
                rows.append((triplet, day.date().isoformat(), swe, swe * 4))
    conn.executemany("INSERT INTO snotel_daily VALUES (?, ?, ?, ?)", rows)
    a = site.snowpack(conn, date(2026, 11, 19))["resorts"]["alta"]
    assert a["normals"]["station"] == "Snowbird" and a["normals"]["years"] == 20
    assert a["borrowed"]["years"] == list(range(2001, 2024))  # own record from 2023-24 on
    assert a["swe"]["2024"][100] == pytest.approx(2.0)  # own station where it has the winter
    assert a["swe"]["2010"][100] == pytest.approx(1.0)  # Snowbird before that


def test_new_snow_comes_from_the_qc_truth_not_the_rounded_snowpack():
    brighton = RESORTS_BY_KEY["brighton"]
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE snotel_daily (triplet TEXT, date TEXT, wteq REAL, snwd REAL, "
                 "swe_new_in REAL)")
    rows = []
    for wy in (2026, 2027):
        for i, day in enumerate(pd.date_range(f"{wy - 1}-10-01", f"{wy}-09-30")):
            if wy == 2027 and day > pd.Timestamp("2026-11-17"):
                break
            new = 0.05 if wy == 2026 else 0.12
            if wy == 2027 and i == 20:
                new = None  # a sensor spike, removed by QC
            rows.append((brighton.triplet, day.date().isoformat(), 0.12 * i, None, new))
    conn.executemany("INSERT INTO snotel_daily VALUES (?, ?, ?, ?, ?)", rows)
    b = site.snowpack(conn, date(2026, 11, 19))["resorts"]["brighton"]
    day = b["now"]["day"]
    assert len(b["new"]) == day + 1
    assert b["new"][0] == pytest.approx(0.12)  # full precision, and Oct 1 is that day's snow only
    assert b["new"][20] is None
    # Last winter's total through the same day of the season.
    assert b["new_to_date"]["2026"] == pytest.approx(0.05 * (day + 1), abs=0.01)
    assert "2027" not in b["new_to_date"]
