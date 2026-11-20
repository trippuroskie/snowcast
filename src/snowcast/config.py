"""Resorts, stations, models and the date conventions everything else relies on."""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import date
from pathlib import Path

# Fixed UTC-7 (MST, no daylight saving). SNOTEL daily values are on local standard time,
# so forecast days are cut on the same midnight. Note the inverted POSIX sign in Etc/ zones.
TZ = "Etc/GMT+7"

MM_PER_INCH = 25.4


@dataclass(frozen=True)
class Resort:
    key: str
    name: str
    station_name: str
    triplet: str  # NRCS AWDB station triplet
    lat: float
    lon: float
    elev_ft: float
    proxy: bool = False  # station is near, not on, the resort
    clim_triplet: str | None = None  # longer-record station used for climatology

    @property
    def elev_m(self) -> float:
        return self.elev_ft * 0.3048

    @property
    def climatology_triplet(self) -> str:
        return self.clim_triplet or self.triplet


# Coordinates and elevations from the AWDB stations endpoint (checked 2026-11-18).
RESORTS: tuple[Resort, ...] = (
    # Atwater's record starts Aug 2022, so climatology borrows Snowbird's (1.4 mi away).
    Resort("alta", "Alta", "Atwater", "1308:UT:SNTL", 40.59124, -111.63775, 8750,
           clim_triplet="766:UT:SNTL"),
    Resort("snowbird", "Snowbird", "Snowbird", "766:UT:SNTL", 40.56914, -111.65852, 9170),
    Resort("brighton", "Brighton", "Brighton", "366:UT:SNTL", 40.59936, -111.58167, 8790),
    Resort("solitude", "Solitude", "Mill-D North", "628:UT:SNTL", 40.65883, -111.63683, 8940,
           proxy=True),
    Resort("park_city", "Park City", "Thaynes Canyon", "814:UT:SNTL", 40.6235, -111.53322, 9260),
)
RESORTS_BY_KEY = {r.key: r for r in RESORTS}

# Open-Meteo model ids -> display names. All have Previous Runs archives at lead days 1-7,
# except ICON (no day-7 lead). RRFS is live-only, so it joins in the live phase.
MODELS: dict[str, str] = {
    "ncep_nbm_conus": "NBM",
    "gfs_seamless": "GFS",
    "ecmwf_ifs025": "ECMWF IFS",
    "ecmwf_aifs025_single": "ECMWF AIFS",
    "gem_seamless": "GEM",
    "icon_seamless": "ICON",
}
BASELINE_MODEL = "ncep_nbm_conus"  # the bar to beat
# A case is only scored when these are all present, so every method is compared on the same
# days. AIFS (archive from Feb 2025) is scored where it exists, paired against the baseline.
REQUIRED_MODELS = ("ncep_nbm_conus", "gfs_seamless", "ecmwf_ifs025")

LEADS = tuple(range(1, 8))
FORECAST_VARIABLES = ("precipitation", "temperature_2m")

# Open-Meteo Previous Runs archives start around Jan 2024.
BACKFILL_START = date(2024, 1, 1)
# Climatology years: water years 2001-2023, all before any backtest season.
CLIM_START = date(2000, 10, 1)
CLIM_END = date(2023, 9, 30)

# Forecast data is fetched for valid dates in these months.
FETCH_MONTHS = (11, 12, 1, 2, 3, 4)


def in_scoring_season(d: date) -> bool:
    """Core ski season: Nov 1 - Apr 15."""
    return d.month in (11, 12, 1, 2, 3) or (d.month == 4 and d.day <= 15)


def season_label(d: date) -> str:
    """Winter label, e.g. 2025-01-10 -> '2024-25'."""
    start = d.year if d.month >= 7 else d.year - 1
    return f"{start}-{(start + 1) % 100:02d}"


def data_dir() -> Path:
    return Path(os.environ.get("SNOWCAST_DATA", "data")).resolve()


def reports_dir() -> Path:
    return Path(os.environ.get("SNOWCAST_REPORTS", "reports")).resolve()


def forecasts_dir() -> Path:
    """Frozen weekly forecasts, one JSON per Thursday issue (committed, never rewritten)."""
    return Path(os.environ.get("SNOWCAST_FORECASTS", "forecasts")).resolve()


def outlooks_dir() -> Path:
    """Daily outlooks for the next 7 days, one JSON per morning (committed, never rewritten)."""
    return Path(os.environ.get("SNOWCAST_OUTLOOKS", "outlooks")).resolve()


def site_dir() -> Path:
    """Generated static site (build output)."""
    return Path(os.environ.get("SNOWCAST_SITE", "site")).resolve()
