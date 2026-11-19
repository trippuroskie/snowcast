"""Machine-learning challenger: LightGBM quantile regression for weekly SWE totals.

Gradient-boosted trees predict 20 quantiles of the week's total, one model per quantile.
Two choices matter with only a few winters of data:

- **Every issue day is a training week.** A forecast issued on any day covers the next 7 days,
  so the training set has about 7x more (overlapping) weeks than Thursdays alone. Scoring still
  uses only Thursday issues, the same weeks as every other method.
- **Trees predict the ensemble's error, not the total.** A tree can't predict a value outside
  the range it was trained on, so it under-forecasts the biggest storms. Predicting
  obs - ensemble mean and adding the ensemble mean back keeps large storms large.

Fit leave-one-season-out like everything else. The 20 quantiles are scored as an
equally weighted sample, the standard quantile approximation of CRPS.
"""

from __future__ import annotations

from collections.abc import Sequence

import lightgbm as lgb
import numpy as np
import pandas as pd

from . import emos
from .config import REQUIRED_MODELS, season_label
from .scoring import crps_samples

N_QUANTILES = 20
LEVELS = (np.arange(N_QUANTILES) + 0.5) / N_QUANTILES
FEATURES = ["ens_mean", "ens_sd", "resort_code"]
PARAMS = dict(objective="quantile", learning_rate=0.03, num_leaves=4, min_data_in_leaf=100,
              feature_fraction=1.0, lambda_l2=1.0, verbose=-1, seed=0, num_threads=1)
ROUNDS = 300
MIN_TRAIN = 200


def all_issue_weeks(wide: pd.DataFrame, models: Sequence[str]) -> pd.DataFrame:
    """7-day totals for every issue day with all 7 leads (the Thursday ones included)."""
    g = wide.groupby(["resort", "issue"])
    tot = g[[*models, "obs"]].sum(min_count=7)
    tot = tot[g["lead"].nunique() == 7].reset_index()
    required = [m for m in REQUIRED_MODELS if m in tot]
    tot = tot[tot["obs"].notna() & tot[required].notna().all(axis=1)].reset_index(drop=True)
    tot["start"] = tot["issue"] + pd.Timedelta(days=1)
    tot["season"] = [season_label(d) for d in tot["start"].dt.date]
    return add_features(tot, models)


def add_features(cases: pd.DataFrame, models: Sequence[str]) -> pd.DataFrame:
    out = cases.copy()
    out["ens_mean"], out["ens_sd"] = emos.ensemble_stats(out[list(models)].to_numpy(float))
    out["resort_code"] = pd.Categorical(out["resort"]).codes
    return out


def fit_quantiles(train: pd.DataFrame, test: pd.DataFrame) -> np.ndarray:
    """Sorted, non-negative quantiles of each test week's total, shape (n_test, N_QUANTILES)."""
    data = lgb.Dataset(train[FEATURES], train["obs"] - train["ens_mean"],
                       categorical_feature=["resort_code"])
    q = np.column_stack([
        lgb.train({**PARAMS, "alpha": a}, data, ROUNDS).predict(test[FEATURES])
        for a in LEVELS
    ]) + test["ens_mean"].to_numpy()[:, None]
    return np.sort(np.maximum(q, 0.0), axis=1)


def lgbm_cases(weeks: pd.DataFrame, targets: pd.DataFrame, keep: Sequence[str]) -> pd.DataFrame:
    """Score `targets` (the Thursday cases) leave-one-season-out, training on `weeks`."""
    t = targets.merge(weeks[["resort", "issue", "ens_mean", "ens_sd", "resort_code"]],
                      on=["resort", "issue"], how="inner")
    parts = []
    for season in t["season"].unique():
        test = t[t["season"] == season]
        train = weeks[weeks["season"] != season]
        if len(train) < MIN_TRAIN:
            continue
        q = fit_quantiles(train, test)
        parts.append(test[list(keep)].assign(
            method="lgbm_quantile",
            point=q[:, N_QUANTILES // 2 - 1:N_QUANTILES // 2 + 1].mean(axis=1),
            crps=[crps_samples(row, y) for row, y in zip(q, test["obs"], strict=True)],
            q10=np.quantile(q, 0.1, axis=1),
            q90=np.quantile(q, 0.9, axis=1),
        ))
    return pd.concat(parts, ignore_index=True) if parts else pd.DataFrame(columns=[*keep])
