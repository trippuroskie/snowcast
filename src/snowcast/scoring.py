"""Forecast verification: CRPS, point errors, skill scores and a block bootstrap."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np
import pandas as pd


def crps_samples(samples: np.ndarray, obs: float) -> float:
    """CRPS of an empirical (ensemble/sample) forecast.

    CRPS = E|X - y| - 0.5 E|X - X'|, with E|X - X'| from the sorted-sample identity
    (2 / n^2) * sum_i (2i - n - 1) x_(i). For one sample it reduces to absolute error.
    """
    x = np.sort(np.asarray(samples, dtype=float))
    x = x[~np.isnan(x)]
    n = x.size
    if n == 0 or np.isnan(obs):
        return np.nan
    term1 = np.abs(x - obs).mean()
    i = np.arange(1, n + 1)
    term2 = ((2 * i - n - 1) * x).sum() / n**2
    return float(term1 - term2)


def summarize(
    scored: pd.DataFrame,
    case_cols: Sequence[str],
    group_cols: Sequence[str] = (),
    refs: dict[str, str] | None = None,
) -> pd.DataFrame:
    """Per-method metrics. Skill vs each reference uses only the cases both methods have.

    `scored` has one row per (case, method) with point, crps and obs columns.
    `refs` maps a short label to a reference method, e.g. {"clim": "climatology"}.
    """
    refs = refs or {}
    df = scored
    for label, ref in refs.items():
        ref_rows = scored.loc[scored["method"] == ref, [*case_cols, "crps"]]
        df = df.merge(ref_rows.rename(columns={"crps": f"_ref_{label}"}), on=list(case_cols),
                      how="left")
    out = []
    for keys, g in df.groupby([*group_cols, "method"], sort=False):
        keys = keys if isinstance(keys, tuple) else (keys,)
        err = g["point"] - g["obs"]
        row = dict(zip([*group_cols, "method"], keys, strict=True))
        row.update(
            n=len(g),
            mae=err.abs().mean(),
            bias=err.mean(),
            rmse=float(np.sqrt((err**2).mean())),
            crps=g["crps"].mean(),
        )
        for label in refs:
            paired = g[f"_ref_{label}"].notna()
            ref_crps = g.loc[paired, f"_ref_{label}"].mean()
            row[f"crpss_{label}"] = (
                1 - g.loc[paired, "crps"].mean() / ref_crps if paired.any() and ref_crps > 0
                else np.nan
            )
        out.append(row)
    return pd.DataFrame(out)


def bootstrap_crps_diff(
    scored: pd.DataFrame,
    method: str,
    ref: str,
    cluster_col: str,
    case_cols: Sequence[str],
    n_boot: int = 2000,
    seed: int = 0,
    ci: float = 0.9,
) -> tuple[float, float, float, int]:
    """Mean CRPS(method) - CRPS(ref) with a cluster bootstrap CI (negative = method better).

    Cases in the same cluster (e.g. all resorts in one forecast week) share weather, so they
    are resampled together.
    """
    wide = scored.pivot_table(index=list(case_cols), columns="method", values="crps")
    if method not in wide or ref not in wide:
        return np.nan, np.nan, np.nan, 0
    diff = (wide[method] - wide[ref]).dropna()
    if diff.empty:
        return np.nan, np.nan, np.nan, 0
    by_cluster = diff.groupby(level=cluster_col).agg(["sum", "count"])
    sums, counts = by_cluster["sum"].to_numpy(), by_cluster["count"].to_numpy()
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(sums), size=(n_boot, len(sums)))
    boots = sums[idx].sum(axis=1) / counts[idx].sum(axis=1)
    alpha = (1 - ci) / 2
    lo, hi = np.quantile(boots, [alpha, 1 - alpha])
    return float(diff.mean()), float(lo), float(hi), len(sums)
