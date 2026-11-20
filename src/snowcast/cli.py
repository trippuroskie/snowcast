"""Command line: ingest observations and forecasts, run the backtest, write the report."""

from __future__ import annotations

import argparse
from datetime import date, timedelta

import pandas as pd

from . import backtest, live, openmeteo, report, snotel, store
from . import site as site_mod
from .config import (
    BACKFILL_START,
    CLIM_START,
    FORECAST_VARIABLES,
    LEADS,
    MODELS,
    RESORTS,
    RESORTS_BY_KEY,
    data_dir,
    forecasts_dir,
    outlooks_dir,
    reports_dir,
    site_dir,
)


def _db():
    return store.connect(data_dir() / "snowcast.sqlite")


def _resorts(keys: list[str] | None):
    return [RESORTS_BY_KEY[k] for k in keys] if keys else list(RESORTS)


def ingest_snotel(args: argparse.Namespace) -> None:
    conn = _db()
    end = args.end or date.today()
    triplets = sorted({t for r in _resorts(args.resort) for t in (r.triplet, r.climatology_triplet)})
    for triplet in triplets:
        print(f"snotel {triplet} {args.start}..{end}")
        # One day of lead-in: each day's new snow is a change from the day before, so the first
        # fetched day has none and must not overwrite a good stored value.
        raw = snotel.fetch_daily(triplet, args.start - timedelta(days=1), end)
        truth = snotel.derive_truth(raw).loc[pd.Timestamp(args.start):]
        rows = truth.reset_index().assign(triplet=triplet)
        print(f"  {store.upsert(conn, 'snotel_daily', rows)} rows")


def ingest_forecasts(args: argparse.Namespace) -> None:
    conn = _db()
    end = args.end or date.today() - timedelta(days=1)
    for resort in _resorts(args.resort):
        print(f"forecasts {resort.key} {args.start}..{end}")
        daily = openmeteo.backfill(
            resort, args.start, end, data_dir() / "cache" / "openmeteo",
            models=list(MODELS), leads=LEADS, variables=FORECAST_VARIABLES,
        )
        print(f"  {store.upsert(conn, 'fcst_daily', daily)} rows")


def run_backtest(args: argparse.Namespace) -> None:
    result = backtest.run(_db())
    out = reports_dir()
    result.weekly_scored.to_parquet(data_dir() / "weekly_scored.parquet", index=False)
    result.daily_scored.to_parquet(data_dir() / "daily_scored.parquet", index=False)
    path = report.write(result, out)
    print(f"wrote {path}")


def make_forecast(args: argparse.Namespace) -> None:
    forecast = live.make_forecast(_db(), today=args.date)
    path = live.freeze(forecast, forecasts_dir(), force=args.force)
    for r in forecast["resorts"]:
        line = (f"{r['q50']:.2f} in. (80%: {r['q10']:.2f}-{r['q90']:.2f})" if r["ok"]
                else r["reason"])
        print(f"  {r['name']:10s} {line}")
    print(f"wrote {path}")


def make_outlook(args: argparse.Namespace) -> None:
    path = outlooks_dir() / f"{(args.date or date.today()).isoformat()}.json"
    if path.exists():
        print(f"{path} already exists; outlooks are not rewritten")
        return
    outlook = live.make_outlook(_db(), today=args.date)
    path = live.freeze(outlook, outlooks_dir())
    for r in outlook["resorts"]:
        print(f"  {r['name']:10s} " + (f"{r['q50']:.2f} in." if r["ok"] else r["reason"]))
    print(f"wrote {path}")


def build_site(args: argparse.Namespace) -> None:
    path = site_mod.build(forecasts_dir(), reports_dir(), data_dir(), site_dir(), _db(),
                          outlook_dir=outlooks_dir())
    print(f"wrote {path}")


def run_all(args: argparse.Namespace) -> None:
    ingest_snotel(argparse.Namespace(start=CLIM_START, end=None, resort=args.resort))
    ingest_forecasts(argparse.Namespace(start=BACKFILL_START, end=None, resort=args.resort))
    run_backtest(args)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="snowcast", description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    def add(name, fn, help_, start=None):
        p = sub.add_parser(name, help=help_)
        p.set_defaults(fn=fn)
        p.add_argument("--resort", nargs="*", choices=list(RESORTS_BY_KEY),
                       help="limit to these resorts (default: all)")
        if start is not None:
            p.add_argument("--start", type=date.fromisoformat, default=start)
            p.add_argument("--end", type=date.fromisoformat, default=None)
        return p

    add("ingest-snotel", ingest_snotel, "pull SNOTEL readings and derive observed snow",
        start=CLIM_START)
    add("ingest-forecasts", ingest_forecasts, "pull archived Open-Meteo forecasts",
        start=BACKFILL_START)
    add("backtest", run_backtest, "score the baselines and write reports/baselines.md")
    add("all", run_all, "ingest everything, then backtest")
    p = add("forecast", make_forecast, "make and freeze this week's forecast (Thursday issue)")
    p.add_argument("--date", type=date.fromisoformat, default=None,
                   help="pretend today is this date (default: today)")
    p.add_argument("--force", action="store_true", help="overwrite an already frozen forecast")
    p = add("outlook", make_outlook, "save today's outlook for the next 7 days (daily)")
    p.add_argument("--date", type=date.fromisoformat, default=None,
                   help="pretend today is this date (default: today)")
    add("site", build_site, "build the static web page from the latest forecast")

    args = parser.parse_args(argv)
    args.fn(args)


if __name__ == "__main__":
    main()
