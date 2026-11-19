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
        value=["NBM", "Bias-corrected ensemble", "Multi-model ensemble", "Bias-corrected mean", "Climatology"],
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
    mo.ui.altair_chart((_bars + _lines).properties(width=720, height=320))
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


if __name__ == "__main__":
    app.run()
