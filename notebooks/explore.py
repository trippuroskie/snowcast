import marimo

__generated_with = "0.25.2"
app = marimo.App(width="medium", app_title="Snowcast Phase 1 explorer")


@app.cell
def _():
    import os
    import sqlite3
    from pathlib import Path

    import altair as alt
    import marimo as mo
    import pandas as pd

    from snowcast.report import label

    DATA = Path(os.environ.get("SNOWCAST_DATA", Path(__file__).resolve().parent.parent / "data"))
    return DATA, alt, label, mo, pd, sqlite3


@app.cell
def _(mo):
    mo.md("""
    # Snowcast Phase 1: baseline explorer

    Units are inches of SWE. Truth is SNOTEL new SWE (day-over-day pillow rise).
    Weekly = Thursday issue, Friday to Thursday total. Lower CRPS is better.
    """)
    return


@app.cell
def _(DATA, label, pd):
    weekly = pd.read_parquet(DATA / "weekly_scored.parquet")
    daily = pd.read_parquet(DATA / "daily_scored.parquet")
    for _df in (weekly, daily):
        _df["Method"] = _df["method"].map(label)
        _df["err"] = _df["point"] - _df["obs"]
    return daily, weekly


@app.cell
def _(mo, weekly):
    resorts = sorted(weekly["resort"].unique())
    seasons = sorted(weekly["season"].unique())
    methods = sorted(weekly["Method"].unique())
    resort_pick = mo.ui.multiselect(resorts, value=resorts, label="Resorts")
    season_pick = mo.ui.multiselect(seasons, value=[s for s in seasons if s != "2026-27"], label="Seasons")
    method_pick = mo.ui.multiselect(
        methods,
        value=["NBM", "EMOS (censored normal)", "LightGBM quantiles", "Bias-corrected ensemble",
               "Multi-model ensemble", "Climatology"],
        label="Methods",
    )
    mo.hstack([resort_pick, season_pick, method_pick], justify="start")
    return method_pick, resort_pick, season_pick


@app.cell
def _(daily, method_pick, resort_pick, season_pick, weekly):
    def _filt(df):
        return df[
            df["resort"].isin(resort_pick.value)
            & df["season"].isin(season_pick.value)
            & df["Method"].isin(method_pick.value)
        ]

    w = _filt(weekly)
    d = _filt(daily)
    return d, w


@app.cell
def _(mo, w):
    summary = (
        w.groupby("Method")
        .agg(
            cases=("crps", "size"),
            MAE=("err", lambda e: e.abs().mean()),
            bias=("err", "mean"),
            CRPS=("crps", "mean"),
        )
        .sort_values("CRPS")
        .round(3)
    )
    mo.vstack([mo.md("## Weekly scores (current filter)"), mo.ui.table(summary.reset_index(), selection=None)])
    return


@app.cell
def _(alt, mo, w):
    by_resort = w.groupby(["resort", "Method"], as_index=False)["crps"].mean()
    _chart = (
        alt.Chart(by_resort)
        .mark_bar()
        .encode(
            x=alt.X("crps:Q", title="Mean weekly CRPS (in)"),
            y=alt.Y("Method:N", sort="x", title=None),
            color=alt.Color("Method:N", legend=None),
            row=alt.Row("resort:N", title=None),
            tooltip=["resort", "Method", alt.Tooltip("crps:Q", format=".3f")],
        )
        .properties(width=420, height=110)
    )
    mo.vstack([mo.md("## Weekly CRPS by resort"), mo.ui.altair_chart(_chart)])
    return


@app.cell
def _(alt, d, mo):
    by_lead = d.groupby(["lead", "Method"], as_index=False).agg(
        MAE=("err", lambda e: e.abs().mean()), bias=("err", "mean")
    )
    _base = alt.Chart(by_lead).encode(
        x=alt.X("lead:O", title="Lead day"),
        color="Method:N",
        tooltip=["Method", "lead", alt.Tooltip("MAE:Q", format=".3f"), alt.Tooltip("bias:Q", format=".3f")],
    )
    _mae = _base.mark_line(point=True).encode(y=alt.Y("MAE:Q", title="Daily MAE (in)")).properties(width=330)
    _bias = _base.mark_line(point=True).encode(y=alt.Y("bias:Q", title="Daily bias (in)")).properties(width=330)
    mo.vstack([mo.md("## Daily error vs lead day"), mo.ui.altair_chart(_mae | _bias)])
    return


@app.cell
def _(mo, weekly):
    ts_resort = mo.ui.dropdown(sorted(weekly["resort"].unique()), value="alta", label="Resort")
    ts_season = mo.ui.dropdown(sorted(weekly["season"].unique()), value="2024-25", label="Season")
    mo.vstack([mo.md("## Weekly forecasts vs observed"), mo.hstack([ts_resort, ts_season], justify="start")])
    return ts_resort, ts_season


@app.cell
def _(alt, method_pick, mo, ts_resort, ts_season, weekly):
    _sub = weekly[(weekly["resort"] == ts_resort.value) & (weekly["season"] == ts_season.value)]
    _obs = _sub.drop_duplicates("issue")[["issue", "obs"]]
    _fc = _sub[_sub["Method"].isin(method_pick.value)]
    _bars = (
        alt.Chart(_obs)
        .mark_bar(color="#9ecae1", opacity=0.7)
        .encode(x=alt.X("issue:T", title="Issue Thursday"), y=alt.Y("obs:Q", title="Weekly SWE (in)"),
                tooltip=["issue:T", alt.Tooltip("obs:Q", format=".2f")])
    )
    _lines = (
        alt.Chart(_fc)
        .mark_line(point=True)
        .encode(x="issue:T", y="point:Q", color="Method:N",
                tooltip=["Method", "issue:T", alt.Tooltip("point:Q", format=".2f"), alt.Tooltip("obs:Q", format=".2f")])
    )
    _layers = [_bars]
    _note = ""
    _e = _fc[(_fc["method"] == "emos") & _fc["mu"].notna()].copy()
    if len(_e):
        from scipy.special import ndtr as _ndtr

        from snowcast.emos import quantile as _q

        _mu, _sd = _e["mu"].to_numpy(), _e["sigma"].to_numpy()
        _e["q10"] = _q(_mu, _sd, 0.1)
        _e["q90"] = _q(_mu, _sd, 0.9)
        # The forecast puts a lump of probability at exactly zero. When the 10% point is 0,
        # the band [0, q90] holds that lump too, so it promises 90%, not 80%.
        _promised = (_ndtr((_e["q90"] - _mu) / _sd)
                     - (_e["q10"] > 0) * _ndtr((_e["q10"] - _mu) / _sd)).mean()
        _layers.append(
            alt.Chart(_e)
            .mark_area(color="#e45756", opacity=0.18, interpolate="monotone")
            .encode(x="issue:T", y="q10:Q", y2="q90:Q",
                    tooltip=["issue:T", alt.Tooltip("q10:Q", title="EMOS 10%", format=".2f"),
                             alt.Tooltip("q90:Q", title="EMOS 90%", format=".2f"),
                             alt.Tooltip("obs:Q", format=".2f")])
        )
        _inside = ((_e["obs"] >= _e["q10"]) & (_e["obs"] <= _e["q90"])).mean()
        _note = (f"Shaded band: EMOS 10–90% range. The observed total fell inside it in "
                 f"{_inside:.0%} of {len(_e)} weeks here. A calibrated forecast would catch "
                 f"{_promised:.0%}: above 80% because, when a dry week is possible, the band "
                 f"starts at zero and also holds the chance of no snow.")
    _layers.append(_lines)
    mo.vstack([
        mo.ui.altair_chart(alt.layer(*_layers).properties(width=720, height=320)),
        mo.md(_note),
    ])
    return


@app.cell
def _(alt, mo, w):
    _sc = (
        alt.Chart(w)
        .mark_circle(opacity=0.5)
        .encode(
            x=alt.X("obs:Q", title="Observed weekly SWE (in)"),
            y=alt.Y("point:Q", title="Forecast (in)"),
            color="Method:N",
            tooltip=["resort", "issue:T", "Method", "obs", alt.Tooltip("point:Q", format=".2f")],
        )
    )
    _diag = alt.Chart(w.assign(x=w["obs"])).mark_line(color="gray", strokeDash=[4, 4]).encode(x="obs:Q", y="x:Q")
    mo.vstack(
        [
            mo.md("## Forecast vs observed (points below the dashed line = under-forecast)"),
            mo.ui.altair_chart((_sc + _diag).properties(width=520, height=420)),
        ]
    )
    return


@app.cell
def _(DATA, mo, pd, sqlite3):
    with sqlite3.connect(DATA / "snowcast.sqlite") as _c:
        snotel = pd.read_sql("select * from snotel_daily", _c, parse_dates=["date"])
    qc_counts = snotel["qc"].fillna("ok").value_counts().rename_axis("qc").reset_index(name="days")
    mo.vstack([mo.md("## SNOTEL raw data: QC flags"), mo.ui.table(qc_counts, selection=None)])
    return (snotel,)


@app.cell
def _(mo, snotel):
    mo.vstack([mo.md("### Browse raw SNOTEL rows"), mo.ui.dataframe(snotel)])
    return


@app.cell
def _(DATA, pd, sqlite3):
    with sqlite3.connect(DATA / "snowcast.sqlite") as _c:
        fcst = pd.read_sql(
            "select resort, model, lead, date, precip_in from fcst_daily", _c, parse_dates=["date"]
        )
    return (fcst,)


@app.cell
def _(fcst, label, mo):
    from snowcast.config import RESORTS_BY_KEY

    cum_resort = mo.ui.dropdown(
        {r.name: k for k, r in RESORTS_BY_KEY.items()}, value="Brighton", label="Resort"
    )
    # Forecast archives start Jan 2024, so 2024-25 is the first full water year.
    cum_season = mo.ui.dropdown(["2024-25", "2025-26", "2026-27"], value="2025-26", label="Water year")
    cum_lead = mo.ui.slider(1, 7, value=1, label="Lead day", show_value=True)
    _models = sorted(fcst["model"].unique())
    cum_models = mo.ui.multiselect(
        {label(m): m for m in _models}, value=[label(m) for m in _models], label="Models"
    )
    mo.vstack(
        [
            mo.md(
                """
                ## Season accumulation: models vs SNOTEL

                Running totals from the first day with forecasts (the archive covers Nov-Apr).
                **Observed new SWE** adds up each day's rise on the
                snow pillow (the backtest's truth). Each model line adds up that model's
                forecast precipitation at the chosen lead, counted only on days with an
                observation so the totals stay comparable. Model precipitation includes rain,
                so expect models to pull ahead in warm spells. The dashed line is the actual
                snowpack, which also falls as snow melts.
                """
            ),
            mo.hstack([cum_resort, cum_season, cum_lead, cum_models], justify="start"),
        ]
    )
    return RESORTS_BY_KEY, cum_lead, cum_models, cum_resort, cum_season


@app.cell
def _(
    RESORTS_BY_KEY,
    alt,
    cum_lead,
    cum_models,
    cum_resort,
    cum_season,
    fcst,
    label,
    mo,
    pd,
    snotel,
):
    _r = RESORTS_BY_KEY[cum_resort.value]
    _y0 = int(cum_season.value[:4])
    _start, _end = pd.Timestamp(_y0, 10, 1), pd.Timestamp(_y0 + 1, 6, 30)

    _st = snotel[snotel["triplet"] == _r.triplet].set_index("date").sort_index()
    _st = _st.loc[_start:_end]
    _days = pd.date_range(_start, min(_end, _st.index.max()), freq="D")
    _obs = _st["swe_new_in"].reindex(_days)
    _have_obs = _obs.notna()

    _f = fcst[(fcst["resort"] == _r.key) & (fcst["lead"] == cum_lead.value)
              & fcst["model"].isin(cum_models.value)]
    _fc = {m: g.set_index("date")["precip_in"].reindex(_days) for m, g in _f.groupby("model")}
    _fc = {m: p for m, p in _fc.items() if p.notna().any()}
    # The forecast archive covers Nov-Apr, so every running total starts on the first forecast day.
    _first = min((p.first_valid_index() for p in _fc.values()), default=_start)
    _acc = _days >= _first

    _lines = [
        pd.DataFrame({"date": _days[_acc], "swe": _obs[_acc].fillna(0).cumsum(),
                      "series": "Observed new SWE"}),
        pd.DataFrame({"date": _days, "swe": _st["wteq"].reindex(_days), "series": "Observed snowpack"}),
    ]
    _totals = []
    for _m, _p in _fc.items():
        _ok = _have_obs & _p.notna() & _acc
        # On observed days the model has no forecast for (before its archive starts, or a
        # gap), its line takes the observed amount, so the gap between a model's line and
        # the observed line is only ever the model's own miss on its own days.
        _inc = _p.where(_ok, _obs.where(_have_obs, 0).fillna(0))
        _mine = _days >= _p.first_valid_index()
        _lines.append(pd.DataFrame({
            "date": _days[_acc & _mine], "swe": _inc[_acc].cumsum()[_mine[_acc]].to_numpy(),
            "series": label(_m),
        }))
        _mt, _ot = _p[_ok].sum(), _obs[_ok].sum()
        _totals.append({
            "Model": label(_m), "Days": int(_ok.sum()),
            "Model total (in)": round(_mt, 2), "Observed, same days (in)": round(_ot, 2),
            "Difference": f"{_mt / _ot - 1:+.0%}" if _ot > 0 else "",
        })

    # Median accumulation over water years 2001-2023 from the climatology station,
    # counted from the same day of the water year as the other totals.
    _c = snotel[(snotel["triplet"] == _r.climatology_triplet)].set_index("date")["swe_new_in"]
    _c = _c.sort_index().loc["2000-10-01":"2023-09-30"].fillna(0)
    _wy = _c.index.year + (_c.index.month >= 10)
    _dowy = (_c.index - pd.to_datetime((_wy - 1).astype(str) + "-10-01")).days
    _from = (_first - _start).days
    _c = _c[_dowy >= _from]
    _clim = _c.groupby(_wy[_dowy >= _from]).cumsum().groupby(_dowy[_dowy >= _from]).median()
    _lines.append(pd.DataFrame({
        "date": _days[_acc], "swe": _clim.reindex((_days[_acc] - _start).days).to_numpy(),
        "series": "Median new SWE, 2001-23",
    }))

    _df = pd.concat(_lines, ignore_index=True).dropna(subset=["swe"])
    _df["style"] = _df["series"].map(
        {"Observed snowpack": "dashed", "Median new SWE, 2001-23": "dotted"}).fillna("solid")
    _df["width"] = (_df["series"] == "Observed new SWE").map({True: 3.5, False: 1.8})
    _obs_names = ["Observed new SWE", "Observed snowpack", "Median new SWE, 2001-23"]
    _order = _obs_names + [s for s in _df["series"].unique() if s not in _obs_names]
    _palette = ["#111111", "#777777", "#999999", "#e45756", "#4c78a8", "#f58518", "#54a24b",
                "#b279a2", "#72b7b2", "#9d755d"]
    _chart = (
        alt.Chart(_df)
        .mark_line(interpolate="step-after")
        .encode(
            x=alt.X("date:T", title=None, axis=alt.Axis(format="%b %-d")),
            y=alt.Y("swe:Q", title="Snow water equivalent (in)"),
            color=alt.Color("series:N", sort=_order, title=None,
                            scale=alt.Scale(domain=_order, range=_palette[: len(_order)])),
            strokeDash=alt.StrokeDash(
                "style:N", legend=None,
                scale=alt.Scale(domain=["solid", "dashed", "dotted"],
                                range=[[1, 0], [6, 4], [2, 3]])),
            strokeWidth=alt.StrokeWidth("width:Q", legend=None, scale=None),
            tooltip=["series", alt.Tooltip("date:T", format="%b %-d, %Y"),
                     alt.Tooltip("swe:Q", format=".2f")],
        )
        .properties(
            width=760, height=400,
            title=f"{_r.name} ({_r.station_name} SNOTEL) - water year {cum_season.value}, "
                  f"lead {cum_lead.value} day",
        )
    )
    mo.vstack([
        mo.ui.altair_chart(_chart),
        mo.md(f"Accumulation starts {_first:%b %-d}, the first day with forecasts. On days a "
              "model has no forecast (before its archive starts, or a gap), its line adds the "
              "observed amount instead, so a model's distance from the observed line is only its "
              "own miss. The table compares each model with observations on exactly its days."),
        mo.ui.table(pd.DataFrame(_totals), selection=None),
    ])
    return


if __name__ == "__main__":
    app.run()
