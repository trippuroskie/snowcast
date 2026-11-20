import numpy as np
import pandas as pd

from snowcast import ml


def weeks_frame(seasons=("2023-24", "2024-25", "2025-26"), n=300, seed=0):
    rng = np.random.default_rng(seed)
    rows = []
    for season in seasons:
        for i in range(n):
            m = rng.gamma(2.0, 0.5)
            rows.append({"resort": "alta" if i % 2 else "brighton",
                         "issue": pd.Timestamp("2020-01-01") + pd.Timedelta(days=i),
                         "season": season, "a": 0.8 * m, "b": m, "c": 1.2 * m,
                         "obs": max(0.0, 1.5 * m + rng.normal(0, 0.3))})
    return ml.add_features(pd.DataFrame(rows), ["a", "b", "c"])


def test_quantiles_are_sorted_and_non_negative():
    w = weeks_frame()
    q = ml.fit_quantiles(w[w.season != "2025-26"], w[w.season == "2025-26"])
    assert q.shape[1] == ml.N_QUANTILES
    assert (q >= 0).all() and (np.diff(q, axis=1) >= 0).all()


def test_lgbm_cases_are_leave_one_season_out():
    w = weeks_frame()
    keep = ["resort", "issue", "season", "obs"]
    targets = w[keep]
    before = ml.lgbm_cases(w, targets, keep).set_index(["season", "resort", "issue"]).sort_index()
    poisoned = w.copy()
    poisoned.loc[poisoned.season == "2024-25", "obs"] = 99.0
    after = (ml.lgbm_cases(poisoned, poisoned[keep], keep)
             .set_index(["season", "resort", "issue"]).sort_index())
    # 2024-25's quantiles come from the other seasons only, so its own obs can't move them.
    assert np.allclose(before.loc["2024-25", ["q10", "q90"]], after.loc["2024-25", ["q10", "q90"]])
    assert not np.allclose(before.loc["2023-24", "q90"], after.loc["2023-24", "q90"])


def test_large_storms_stay_large():
    # Trees predict the ensemble's error, so a forecast bigger than anything in training
    # still comes out big instead of being capped at the largest training week.
    w = weeks_frame()
    test = w[w.season == "2025-26"].head(1).copy()
    test[["a", "b", "c"]] = [8.0, 10.0, 12.0]
    test = ml.add_features(test.drop(columns=["ens_mean", "ens_sd", "resort_code"]), ["a", "b", "c"])
    test["resort_code"] = w.loc[w.resort == test.resort.iloc[0], "resort_code"].iloc[0]
    q = ml.fit_quantiles(w[w.season != "2025-26"], test)
    assert np.median(q) > w["obs"].max()
