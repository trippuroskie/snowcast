"""EMOS: a calibrated forecast distribution fit on top of the raw multi-model ensemble.

The forecast for a total Y (inches of SWE) is a normal distribution censored at zero:
Y = max(0, Z) with Z ~ N(mu, sigma^2). The mass below zero becomes the chance of no snow.

    mu    = a + b[resort] * m        m = ensemble mean, b learns each resort's bias
    sigma = sqrt(c^2 + d^2 * s^2 + e^2 * m)   s = ensemble spread; grows with the amount

Parameters are fit by minimising mean CRPS over the training cases (Gneiting et al. 2005,
"minimum CRPS estimation"); the backtest fits them leave-one-season-out.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from scipy.optimize import minimize
from scipy.special import ndtr, ndtri

SQRT_PI = np.sqrt(np.pi)
MIN_SIGMA = 1e-3
B_LOG_BOUNDS = (np.log(0.05), np.log(20.0))


def _phi(z: np.ndarray) -> np.ndarray:
    return np.exp(-0.5 * z**2) / np.sqrt(2 * np.pi)


def crps_censored_normal(mu, sigma, y) -> np.ndarray:
    """CRPS of max(0, Z), Z ~ N(mu, sigma^2), for observations y >= 0.

    The CRPS integral over x < 0 vanishes for the censored forecast (its CDF is 0 there and
    so is the step at y >= 0), so it equals the ordinary normal CRPS minus that piece of the
    normal integral, sigma * int_{-inf}^{l} Phi(t)^2 dt with l = -mu / sigma. The integral has
    the antiderivative t Phi(t)^2 + 2 Phi(t) phi(t) - Phi(t sqrt 2) / sqrt(pi).
    """
    mu, sigma, y = (np.asarray(v, dtype=float) for v in (mu, sigma, y))
    z = (y - mu) / sigma
    normal = z * (2 * ndtr(z) - 1) + 2 * _phi(z) - 1 / SQRT_PI
    lo = -mu / sigma
    below = lo * ndtr(lo) ** 2 + 2 * ndtr(lo) * _phi(lo) - ndtr(lo * np.sqrt(2)) / SQRT_PI
    return sigma * (normal - below)


@dataclass
class EmosFit:
    resorts: list[str]
    a: float
    b: dict[str, float]
    c: float
    d: float
    e: float

    def params(self, resort: Sequence[str], m: np.ndarray, s: np.ndarray):
        b = np.array([self.b.get(r, np.mean(list(self.b.values()))) for r in resort])
        mu = self.a + b * m
        sigma = np.sqrt(self.c**2 + self.d**2 * s**2 + self.e**2 * np.maximum(m, 0)) + MIN_SIGMA
        return mu, sigma


def _unpack(theta: np.ndarray, resorts: list[str]) -> EmosFit:
    k = len(resorts)
    return EmosFit(
        resorts=resorts,
        a=float(theta[0]),
        b={r: float(np.exp(theta[1 + i])) for i, r in enumerate(resorts)},  # b > 0
        c=float(theta[1 + k]), d=float(theta[2 + k]), e=float(theta[3 + k]),
    )


def fit(resort: Sequence[str], m: np.ndarray, s: np.ndarray, y: np.ndarray) -> EmosFit:
    resort = np.asarray(resort)
    resorts = sorted(set(resort.tolist()))
    m, s, y = (np.asarray(v, dtype=float) for v in (m, s, y))
    if not (np.isfinite(m).all() and np.isfinite(s).all() and np.isfinite(y).all()):
        raise ValueError("EMOS fit needs finite ensemble mean, spread and observations")

    def loss(theta: np.ndarray) -> float:
        f = _unpack(theta, resorts)
        mu, sigma = f.params(resort, m, s)
        return float(crps_censored_normal(mu, sigma, y).mean())

    k = len(resorts)
    theta0 = np.concatenate([[0.0], np.zeros(k), [0.2, 1.0, 0.3]])
    # log b is kept to b in [0.05, 20] so a dry training fold can't zero out a resort, and
    # c, d, e (which only enter squared) are kept non-negative so the fit is unique.
    bounds = [(None, None)] + [B_LOG_BOUNDS] * k + [(0.0, None)] * 3
    res = minimize(loss, theta0, method="L-BFGS-B", bounds=bounds)
    if not res.success or not np.isfinite(res.fun):
        raise RuntimeError(f"EMOS fit did not converge: {res.message}")
    return _unpack(res.x, resorts)


def ensemble_stats(members: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Mean and spread (population std) of each row's non-missing members."""
    with np.errstate(all="ignore"):
        return np.nanmean(members, axis=1), np.nanstd(members, axis=1)


def predict_median(mu: np.ndarray, sigma: np.ndarray) -> np.ndarray:
    """Median of max(0, Z): the normal median, floored at zero."""
    del sigma
    return np.maximum(mu, 0.0)


def quantile(mu: np.ndarray, sigma: np.ndarray, p: float) -> np.ndarray:
    return np.maximum(mu + sigma * ndtri(p), 0.0)
