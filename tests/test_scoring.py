import numpy as np
import pandas as pd
import pytest

from snowcast.scoring import bootstrap_crps_diff, crps_samples, summarize


def brute_crps(x, y):
    x = np.asarray(x, dtype=float)
    return np.abs(x - y).mean() - 0.5 * np.abs(x[:, None] - x[None, :]).mean()


def test_single_sample_is_absolute_error():
    assert crps_samples(np.array([2.5]), 1.0) == pytest.approx(1.5)


@pytest.mark.parametrize("seed", range(5))
def test_matches_pairwise_definition(seed):
    rng = np.random.default_rng(seed)
    x = rng.gamma(0.8, 0.4, size=rng.integers(2, 40))
    y = float(rng.gamma(0.8, 0.4))
    assert crps_samples(x, y) == pytest.approx(brute_crps(x, y))


def test_ignores_nan_members_and_nan_obs():
    assert crps_samples(np.array([1.0, np.nan, 3.0]), 2.0) == pytest.approx(brute_crps([1, 3], 2))
    assert np.isnan(crps_samples(np.array([1.0]), np.nan))
    assert np.isnan(crps_samples(np.array([np.nan]), 1.0))


def test_sharp_correct_forecast_beats_spread():
    assert crps_samples(np.array([1.0, 1.0]), 1.0) < crps_samples(np.array([0.0, 2.0]), 1.0)


def _scored():
    return pd.DataFrame({
        "case": [1, 2, 1, 2],
        "method": ["a", "a", "ref", "ref"],
        "point": [1.0, 3.0, 0.0, 0.0],
        "obs": [1.0, 2.0, 1.0, 2.0],
        "crps": [0.0, 1.0, 1.0, 2.0],
    })


def test_summarize_metrics_and_skill():
    s = summarize(_scored(), ["case"], refs={"ref": "ref"}).set_index("method")
    assert s.loc["a", "mae"] == pytest.approx(0.5)
    assert s.loc["a", "bias"] == pytest.approx(0.5)
    assert s.loc["a", "crpss_ref"] == pytest.approx(1 - 0.5 / 1.5)
    assert s.loc["ref", "crpss_ref"] == pytest.approx(0.0)


def test_skill_uses_only_paired_cases():
    scored = pd.concat([_scored(), pd.DataFrame({
        "case": [3], "method": ["ref"], "point": [0.0], "obs": [9.0], "crps": [9.0]})])
    s = summarize(scored, ["case"], refs={"ref": "ref"}).set_index("method")
    assert s.loc["a", "crpss_ref"] == pytest.approx(1 - 0.5 / 1.5)


def test_bootstrap_diff_sign_and_interval():
    rows = []
    for week in range(30):
        for resort in ("x", "y"):
            rows.append({"resort": resort, "issue": week, "method": "good", "crps": 1.0})
            rows.append({"resort": resort, "issue": week, "method": "ref", "crps": 2.0})
    diff, lo, hi, n = bootstrap_crps_diff(pd.DataFrame(rows), "good", "ref", "issue",
                                          ["resort", "issue"])
    assert diff == pytest.approx(-1.0) and lo == pytest.approx(-1.0) and hi == pytest.approx(-1.0)
    assert n == 30
