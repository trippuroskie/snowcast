import numpy as np
import pandas as pd
import pytest

from snowcast.backtest import add_methods, bc_col, clim_sampler, correction_factors, weekly_cases


def wide_frame(issue="2025-01-09", value=0.1, obs=0.2, leads=range(1, 8), season="2024-25"):
    issue = pd.Timestamp(issue)
    rows = []
    for lead in leads:
        rows.append({
            "resort": "snowbird", "lead": lead, "issue": issue,
            "date": issue + pd.Timedelta(days=lead), "season": season,
            "a": value, "b": value * 2, "c": value * 3, "obs": obs,
        })
    return pd.DataFrame(rows)


def test_weekly_total_sums_fri_to_thu_from_thursday_issue():
    w = weekly_cases(wide_frame(), ["a"])  # 2025-01-09 is a Thursday
    assert len(w) == 1
    assert w["a"].iloc[0] == pytest.approx(0.7)
    assert w["obs"].iloc[0] == pytest.approx(1.4)
    assert w["start"].iloc[0] == pd.Timestamp("2025-01-10")  # Friday


def test_weekly_skips_non_thursday_and_incomplete_weeks():
    assert weekly_cases(wide_frame(issue="2025-01-08"), ["a"]).empty
    assert weekly_cases(wide_frame(leads=range(1, 7)), ["a"]).empty


def test_weekly_missing_day_makes_total_nan():
    wf = wide_frame()
    wf.loc[3, "a"] = np.nan
    assert np.isnan(weekly_cases(wf, ["a"])["a"].iloc[0])


def test_correction_factor_with_shrinkage():
    train = wide_frame(value=1.0, obs=0.5)  # model over-forecasts 2x
    f = correction_factors(train, "a", prior=0.0)
    assert f["factor"].tolist() == pytest.approx([0.5] * 7)
    # One row per (resort, lead): obs 0.5 vs model 1.0, pulled toward 1 by the prior.
    f2 = correction_factors(train, "a", prior=1.0)
    assert f2["factor"].iloc[0] == pytest.approx((0.5 + 1.0) / (1.0 + 1.0))


def test_corrected_mean_is_leave_one_season_out():
    train = wide_frame(issue="2024-01-11", value=1.0, obs=0.5, season="2023-24")
    test = wide_frame(issue="2025-01-09", value=1.0, obs=99.0, season="2024-25")
    out = add_methods(pd.concat([train, test], ignore_index=True), ["a", "b", "c"])
    t = out[out["season"] == "2024-25"]
    # Factors come from 2023-24 only, so the 2024-25 obs of 99 can't leak in.
    assert (t["corrected_mean"] < t["mean"]).all()
    assert t["mean"].iloc[0] == pytest.approx(2.0)


def test_corrected_members_are_kept_for_the_ensemble():
    train = wide_frame(issue="2024-01-11", value=1.0, obs=0.5, season="2023-24")
    test = wide_frame(issue="2025-01-09", value=1.0, obs=99.0, season="2024-25")
    out = add_methods(pd.concat([train, test], ignore_index=True), ["a", "b", "c"])
    t = out[out["season"] == "2024-25"]
    for m in ["a", "b", "c"]:
        # Each member is scaled down by factors fit on 2023-24, where models over-forecast.
        assert (t[bc_col(m)] < t[m]).all()
    # The corrected mean is exactly the mean of the corrected members.
    members = t[[bc_col(m) for m in ["a", "b", "c"]]].mean(axis=1)
    assert np.allclose(members, t["corrected_mean"])


def test_clim_sampler_window_and_wraparound():
    idx = pd.date_range("2001-01-01", "2002-12-31", freq="D")
    s = pd.Series(1.0, index=idx)
    daily = clim_sampler({"x": s}, 1, 7)
    assert daily("x", pd.Timestamp("2025-01-15")).size == 2 * 15
    assert daily("x", pd.Timestamp("2025-01-02")).size > 0  # wraps into late December
    weekly = clim_sampler({"x": s}, 7, 10)
    assert np.allclose(weekly("x", pd.Timestamp("2025-02-01")), 7.0)
