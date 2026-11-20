from datetime import date

import numpy as np
import pandas as pd
import pytest

from snowcast.snotel import derive_truth, parse_daily


def raw(wteq, prec=None, snwd=None, tobs=None, start="2025-01-01"):
    n = len(wteq)
    idx = pd.date_range(start, periods=n, freq="D", name="date")
    return pd.DataFrame({
        "wteq": wteq,
        "prec": prec if prec is not None else wteq,
        "snwd": snwd if snwd is not None else [10.0] * n,
        "tobs": tobs if tobs is not None else [20.0] * n,
    }, index=idx, dtype=float)


def test_new_snow_is_assigned_to_the_day_it_fell():
    # End-of-day readings: 1.0 in fell during Jan 3 (Jan 3's reading is the first to show it).
    t = derive_truth(raw([10.0, 10.0, 11.0, 11.0]))
    assert np.isnan(t["swe_new_in"].iloc[0])  # no earlier reading
    assert t["swe_new_in"].tolist()[1:] == [0.0, 1.0, 0.0]
    assert t.index[2] == pd.Timestamp("2025-01-03")


def test_melt_counts_as_zero_new_snow():
    t = derive_truth(raw([10.0, 9.5, 9.5], prec=[5.0, 5.0, 5.0]))
    assert t["swe_new_in"].iloc[1] == 0.0


def test_water_year_reset_is_not_negative_precip():
    t = derive_truth(raw([0.0, 0.0, 0.2], prec=[30.0, 0.0, 0.2], start="2025-09-30"))
    assert np.isnan(t["prec_new_in"].iloc[1])
    assert t["prec_new_in"].iloc[2] == pytest.approx(0.2)


def test_spike_is_removed_and_flagged():
    t = derive_truth(raw([10.0, 15.0, 15.0]))
    assert np.isnan(t["swe_new_in"].iloc[1])
    assert "spike" in t["qc"].iloc[1]


def test_flags_gauge_mismatch_and_warm_days():
    t = derive_truth(raw([10.0, 10.2, 10.2], prec=[5.0, 6.0, 6.0], tobs=[36.0, 30.0, 30.0]))
    assert "gauge_mismatch" in t["qc"].iloc[1]
    assert "warm" in t["qc"].iloc[1]
    assert t["qc"].iloc[2] == ""


def test_parse_daily_fills_missing_days_and_elements():
    payload = [{"stationTriplet": "766:UT:SNTL", "data": [
        {"stationElement": {"elementCode": "WTEQ"},
         "values": [{"date": "2025-01-01", "value": 10.2}, {"date": "2025-01-03", "value": 11.0}]},
    ]}]
    df = parse_daily(payload, date(2025, 1, 1), date(2025, 1, 3))
    assert list(df.columns) == ["wteq", "prec", "snwd", "tobs"]
    assert len(df) == 3
    assert np.isnan(df.loc["2025-01-02", "wteq"])
    assert df["prec"].isna().all()


def test_ingest_window_does_not_blank_the_first_day(tmp_path, monkeypatch):
    # A short refresh window must keep the stored new snow on its first day: the reading from the
    # day before is fetched as a lead-in and dropped.
    import argparse

    from snowcast import cli, store

    monkeypatch.setenv("SNOWCAST_DATA", str(tmp_path))
    readings = raw([10.0, 10.0, 11.0, 11.5, 11.5], start="2025-01-01")

    def fake_fetch(triplet, begin, end):
        return readings.loc[pd.Timestamp(begin):pd.Timestamp(end)]

    monkeypatch.setattr(cli.snotel, "fetch_daily", fake_fetch)
    args = argparse.Namespace(start=date(2025, 1, 3), end=date(2025, 1, 5), resort=["alta"])
    cli.ingest_snotel(args)
    conn = store.connect(tmp_path / "snowcast.sqlite")
    got = store.read(conn, "SELECT date, swe_new_in FROM snotel_daily ORDER BY triplet, date")
    assert got["date"].min() == pd.Timestamp("2025-01-03")
    assert got.groupby("date")["swe_new_in"].first().tolist() == [1.0, 0.5, 0.0]
