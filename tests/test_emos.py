import numpy as np
import pytest
from scipy.special import ndtr

from snowcast import emos


def crps_by_integration(mu, sigma, y, lo=-0.0, hi=60.0, n=600_001):
    """CRPS = int (F(x) - 1{x >= y})^2 dx for max(0, Z); F is 0 below zero."""
    x = np.linspace(lo, hi, n)
    f = ndtr((x - mu) / sigma)
    return np.trapezoid((f - (x >= y)) ** 2, x)


@pytest.mark.parametrize(
    "mu,sigma,y",
    [(1.0, 0.5, 0.8), (0.2, 1.0, 0.0), (-0.5, 0.7, 0.0), (-0.5, 0.7, 1.3), (3.0, 2.0, 7.5)],
)
def test_closed_form_matches_integral(mu, sigma, y):
    assert emos.crps_censored_normal(mu, sigma, y) == pytest.approx(
        crps_by_integration(mu, sigma, y), abs=1e-4)


def test_reduces_to_normal_crps_when_mass_below_zero_is_negligible():
    mu, sigma, y = 10.0, 1.0, 9.0
    z = (y - mu) / sigma
    normal = sigma * (z * (2 * ndtr(z) - 1) + 2 * np.exp(-z**2 / 2) / np.sqrt(2 * np.pi)
                      - 1 / np.sqrt(np.pi))
    assert emos.crps_censored_normal(mu, sigma, y) == pytest.approx(normal, rel=1e-9)


def test_fit_recovers_per_resort_bias():
    rng = np.random.default_rng(0)
    n = 400
    resort = np.where(np.arange(n) % 2 == 0, "wet", "dry")
    m = rng.gamma(2.0, 0.5, n)  # ensemble mean
    s = 0.3 * m + 0.05
    true_b = np.where(resort == "wet", 1.5, 0.8)
    y = np.maximum(0, true_b * m + rng.normal(0, 0.2 + 0.5 * s))
    f = emos.fit(resort, m, s, y)
    assert f.b["wet"] == pytest.approx(1.5, abs=0.15)
    assert f.b["dry"] == pytest.approx(0.8, abs=0.15)
    mu, sigma = f.params(resort, m, s)
    assert emos.crps_censored_normal(mu, sigma, y).mean() < np.abs(m - y).mean()


def test_median_and_quantiles_are_floored_at_zero():
    mu, sigma = np.array([-1.0, 2.0]), np.array([0.5, 1.0])
    assert emos.predict_median(mu, sigma).tolist() == [0.0, 2.0]
    assert emos.quantile(mu, sigma, 0.1)[0] == 0.0


def test_fit_rejects_missing_inputs():
    with pytest.raises(ValueError):
        emos.fit(["a", "a"], np.array([1.0, np.nan]), np.array([0.1, 0.1]), np.array([1.0, 0.0]))


def test_fit_keeps_parameters_in_range_for_a_dry_resort():
    rng = np.random.default_rng(1)
    n = 200
    resort = np.where(np.arange(n) % 2 == 0, "wet", "dry")
    m = rng.gamma(2.0, 0.5, n)
    s = 0.3 * m + 0.05
    y = np.where(resort == "wet", np.maximum(0, m + rng.normal(0, 0.3, n)), 0.0)
    f = emos.fit(resort, m, s, y)
    assert f.b["dry"] >= 0.05 - 1e-9
    assert min(f.c, f.d, f.e) >= 0
