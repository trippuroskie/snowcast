"""SQLite storage for observations and archived forecasts."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import numpy as np
import pandas as pd

SCHEMA = """
CREATE TABLE IF NOT EXISTS snotel_daily (
    triplet TEXT NOT NULL,
    date TEXT NOT NULL,          -- MST day; readings are end of day, new snow is what fell that day
    wteq REAL, prec REAL, snwd REAL, tobs REAL,   -- end-of-day readings (in, in, in, F)
    swe_new_in REAL,             -- primary truth
    prec_new_in REAL,
    snwd_change_in REAL,
    qc TEXT,
    PRIMARY KEY (triplet, date)
);
CREATE TABLE IF NOT EXISTS fcst_daily (
    resort TEXT NOT NULL,
    model TEXT NOT NULL,
    lead INTEGER NOT NULL,       -- days between issue and valid day
    date TEXT NOT NULL,          -- valid MST day
    precip_in REAL,              -- liquid-equivalent precipitation
    t2m_mean_c REAL, t2m_max_c REAL, t2m_min_c REAL,
    PRIMARY KEY (resort, model, lead, date)
);
"""


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.executescript(SCHEMA)
    return conn


def upsert(conn: sqlite3.Connection, table: str, df: pd.DataFrame) -> int:
    if df.empty:
        return 0
    df = df.copy()
    for col in df.columns:
        if pd.api.types.is_datetime64_any_dtype(df[col]):
            df[col] = df[col].dt.strftime("%Y-%m-%d")
    df = df.astype(object).where(df.notna(), None)
    rows = [tuple(None if isinstance(v, float) and np.isnan(v) else v for v in r)
            for r in df.itertuples(index=False, name=None)]
    cols = ", ".join(df.columns)
    marks = ", ".join("?" for _ in df.columns)
    with conn:
        conn.executemany(f"INSERT OR REPLACE INTO {table} ({cols}) VALUES ({marks})", rows)
    return len(rows)


def read(conn: sqlite3.Connection, sql: str, params: tuple = ()) -> pd.DataFrame:
    df = pd.read_sql_query(sql, conn, params=params)
    if "date" in df:
        df["date"] = pd.to_datetime(df["date"])
    return df
