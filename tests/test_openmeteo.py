from datetime import date

import numpy as np
import pandas as pd
import pytest

from snowcast.openmeteo import month_chunks, parse_hourly, to_daily


def payload(hours=49, start="2025-01-10T00:00"):
    times = pd.date_range(start, periods=hours, freq="h").strftime("%Y-%m-%dT%H:%M").tolist()
    # 1 mm in every hour for GFS lead 1; NBM lead 1 has a gap.
    nbm = [1.0] * hours
    nbm[5] = None
    return {"hourly": {
        "time": times,
        "precipitation_previous_day1_gfs_seamless": [1.0] * hours,
        "precipitation_previous_day1_ncep_nbm_conus": nbm,
        "temperature_2m_previous_day1_gfs_seamless": [-5.0] * hours,
    }}


def test_parse_hourly_finds_model_and_lead_columns():
    h = parse_hourly(payload(), ["gfs_seamless", "ncep_nbm_conus"], [1, 2],
                     ["precipitation", "temperature_2m"])
    assert set(h["model"]) == {"gfs_seamless", "ncep_nbm_conus"}
    assert set(h["lead"]) == {1}
    assert h["value"].isna().sum() == 1


def test_daily_sum_uses_hour_ending_convention():
    # 49 hours from Jan 10 00:00 to Jan 12 00:00. The 00:00 Jan 10 hour belongs to Jan 9, and the
    # 00:00 Jan 12 hour closes Jan 11, so Jan 10 and Jan 11 are complete days.
    h = parse_hourly(payload(), ["gfs_seamless", "ncep_nbm_conus"], [1],
                     ["precipitation", "temperature_2m"])
    d = to_daily(h).set_index(["model", "date"])
    gfs = d.loc["gfs_seamless"]
    assert gfs.loc["2025-01-10", "precip_in"] == pytest.approx(24 / 25.4)
    assert gfs.loc["2025-01-11", "precip_in"] == pytest.approx(24 / 25.4)
    assert np.isnan(gfs.loc["2025-01-09", "precip_in"])  # only 1 hour
    assert gfs.loc["2025-01-10", "t2m_mean_c"] == pytest.approx(-5.0)


def test_day_with_missing_hour_is_nan():
    h = parse_hourly(payload(), ["gfs_seamless", "ncep_nbm_conus"], [1], ["precipitation"])
    d = to_daily(h).set_index(["model", "date"])
    assert np.isnan(d.loc[("ncep_nbm_conus", pd.Timestamp("2025-01-10")), "precip_in"])
    assert not np.isnan(d.loc[("ncep_nbm_conus", pd.Timestamp("2025-01-11")), "precip_in"])


def test_month_chunks_skip_summer_and_clip_to_range():
    chunks = list(month_chunks(date(2024, 3, 15), date(2024, 11, 20)))
    assert chunks == [
        (date(2024, 3, 15), date(2024, 3, 31)),
        (date(2024, 4, 1), date(2024, 4, 30)),
        (date(2024, 11, 1), date(2024, 11, 20)),
    ]


def test_month_chunks_cross_year():
    chunks = list(month_chunks(date(2024, 12, 1), date(2025, 1, 31)))
    assert chunks == [(date(2024, 12, 1), date(2024, 12, 31)), (date(2025, 1, 1), date(2025, 1, 31))]
