"""Does storm wind direction improve EMOS? Leave-one-season-out on the Thursday weekly cases.

Run experiments/wind_fetch.py first, then `uv run snowcast backtest`, then this. Result
(Nov 2026): every variant improved CRPS slightly (best -0.018) but no 90% interval
excluded zero, so EMOS was left unchanged. See README, ladder notes."""
import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import minimize

from snowcast import backtest as bt
from snowcast import emos
from snowcast.config import MODELS
from snowcast.scoring import bootstrap_crps_diff

HERE = Path("data/cache")  # run from the repo root
wind = pd.read_parquet(HERE / "wind_daily_ifs.parquet")

conn = sqlite3.connect("data/snowcast.sqlite")
fc, obs, clim = bt.load_inputs(conn)
models = [m for m in MODELS if m in set(fc["model"])]
wide = bt.add_methods(bt.daily_cases(fc, obs, models), models)
weekly = bt.weekly_cases(wide, models)
ws = pd.read_parquet("data/weekly_scored.parquet")
cases = weekly.merge(ws.loc[ws.method == "emos", ["resort", "issue"]], on=["resort", "issue"])

# Weekly precip-weighted wind from the Thursday run: valid days issue+1..issue+7 at lead 1..7.
w = wind.copy()
w["issue"] = w["date"] - pd.to_timedelta(w["lead"], unit="D")
w = w[w["issue"].dt.day_of_week == 3]
wk = w.groupby(["resort", "issue"]).agg(p=("p", "sum"), pu=("pu", "sum"), pv=("pv", "sum"),
                                        n=("lead", "nunique")).reset_index()
wk = wk[wk["n"] == 7]
# One shared flow per week: sum the precip-weighted vectors over all five resorts.
common = wk.groupby("issue")[["p", "pu", "pv"]].sum()
wk = wk.drop(columns=["p", "pu", "pv"]).merge(common, on="issue")
wk["theta"] = np.degrees(np.arctan2(wk["pu"], wk["pv"])) % 360  # direction wind comes FROM
wk["R"] = np.hypot(wk["pu"], wk["pv"]) / wk["p"].where(wk["p"] > 0)  # 1 = steady direction
cases = cases.merge(wk[["resort", "issue", "theta", "R", "p"]], on=["resort", "issue"], how="left")
print("cases", len(cases), "with wind", cases["theta"].notna().sum())

members = cases[models].to_numpy(float)
m, s = emos.ensemble_stats(members)
y = cases["obs"].to_numpy(float)
resorts = sorted(cases["resort"].unique())
ri = np.array([resorts.index(r) for r in cases["resort"]])
k = len(resorts)
x_cos = (cases["R"].fillna(0) * np.cos(np.radians(cases["theta"].fillna(0) - 315))).to_numpy()

sector = np.select([cases["theta"].between(270, 360), cases["theta"].between(180, 270, inclusive="left")],
                   [0, 1], 2)
sector = np.where(cases["p"].fillna(0) < 2.5, 2, sector)  # under ~0.1 in. of IFS precip: no regime


def make(kind):
    """Return n_extra, multiplier(theta_extra, idx)."""
    if kind == "base":
        return 0, lambda t, i: 1.0
    if kind == "cos_shared":
        return 1, lambda t, i: np.exp(t[0] * x_cos[i])
    if kind == "cos_resort":
        return k, lambda t, i: np.exp(t[ri[i]] * x_cos[i])
    if kind == "sector_resort":  # NW and SW get their own per-resort factor, "other" = 1
        return 2 * k, lambda t, i: np.exp(np.where(sector[i] == 0, t[ri[i]],
                                                   np.where(sector[i] == 1, t[k + ri[i]], 0.0)))
    raise ValueError(kind)


def fit_predict(kind, train, test):
    n_extra, mult = make(kind)

    def params(theta, i):
        a, b = theta[0], np.exp(theta[1:1 + k])[ri[i]]
        c, d, e = theta[1 + k:4 + k]
        mu = a + b * mult(theta[4 + k:], i) * m[i]
        sd = np.sqrt(c**2 + d**2 * s[i] ** 2 + e**2 * np.maximum(m[i], 0)) + emos.MIN_SIGMA
        return mu, sd

    def loss(theta):
        mu, sd = params(theta, train)
        return emos.crps_censored_normal(mu, sd, y[train]).mean()

    t0 = np.concatenate([[0], np.zeros(k), [0.2, 1.0, 0.3], np.zeros(n_extra)])
    bounds = ([(None, None)] + [emos.B_LOG_BOUNDS] * k + [(0, None)] * 3
              + [(-1.5, 1.5)] * n_extra)
    res = minimize(loss, t0, method="L-BFGS-B", bounds=bounds)
    assert res.success, res.message
    return params(res.x, test), res.x[4 + k:]


ref = ws[ws.method == "emos"]
# (A per-resort NW/SW sector version is defined above but not identifiable with one shared
# flow: every week is NW or SW, so it just trades off against b.)
for kind in ["base", "cos_shared", "cos_resort"]:
    crps = np.full(len(cases), np.nan)
    extras = []
    for season in cases["season"].unique():
        te = np.where(cases["season"] == season)[0]
        tr = np.where(cases["season"] != season)[0]
        (mu, sd), extra = fit_predict(kind, tr, te)
        crps[te] = emos.crps_censored_normal(mu, sd, y[te])
        extras.append(np.round(extra, 2))
    out = cases[["resort", "issue", "season", "obs"]].assign(method="cand", crps=crps, point=0.0)
    both = pd.concat([ref, out], ignore_index=True)
    d, lo, hi, n = bootstrap_crps_diff(both, "cand", "emos", "issue", ["resort", "issue"])
    print(f"{kind:14s} crps={crps.mean():.3f} vs EMOS {d:+.3f} [{lo:+.3f},{hi:+.3f}]")
    if kind != "base":
        for e in extras:
            print("   extra params per fold:", e.tolist())

# How much signal is there? Mean obs / ensemble mean by resort and regime (weeks with snow).
cases["ratio_obs"] = y
cases["m"] = m
cases["regime"] = np.array(["NW", "SW", "other/dry"])[sector]
wet = cases[cases["m"] > 0.3]
print(wet.groupby(["resort", "regime"]).apply(
    lambda g: pd.Series({"weeks": len(g), "obs/ens": g["obs"].sum() / g["m"].sum()}),
    include_groups=False).unstack().round(2))
