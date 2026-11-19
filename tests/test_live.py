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
    pd.DataFrame({"resort": ["alta"], "issue": pd.to_datetime(["2026-11-05"]), "method": ["emos"],
                  "obs": [0.5], "mu": [0.4], "sigma": [0.3]}).to_parquet(data / "weekly_scored.parquet")
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE snotel_daily (triplet TEXT, date TEXT, swe_new_in REAL)")
    conn.executemany("INSERT INTO snotel_daily VALUES (?, ?, ?)",
                     [(RESORTS_BY_KEY["alta"].triplet, f"2026-11-{d}", 0.2) for d in range(13, 20)])
    path = site.build(fc_dir, reports, data, tmp_path / "site", conn, today=date(2026, 11, 21))
    html = path.read_text()
    assert "__SNOWCAST_DATA__" not in html
    blob = json.loads(html.split('id="snowcast-data">')[1].split("</script>")[0])
    graded = blob["published"]
    assert len(graded) == 1 and graded[0]["obs"] == pytest.approx(1.4)
