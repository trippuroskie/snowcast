export type Resort = {
  resort: string
  name: string
  station: string
  proxy: boolean
  lat: number
  lon: number
  elev_ft: number
  models_in: Record<string, number | null>
  ok: boolean
  reason?: string
  mu?: number
  sigma?: number
  ens_mean?: number
  ens_min?: number
  ens_max?: number
  q10?: number
  q25?: number
  q50?: number
  q75?: number
  q90?: number
  p_over_0_1?: number
  p_over_0_5?: number
  p_over_1?: number
  p_over_2?: number
  snow_in?: [number, number]
  daily?: { dates: string[]; models: Record<string, (number | null)[]> }
}

export type OkResort = Resort & Required<Pick<Resort,
  "q10" | "q25" | "q50" | "q75" | "q90" | "p_over_0_1" | "p_over_0_5" | "p_over_1" | "p_over_2" |
  "snow_in" | "ens_mean" | "ens_min" | "ens_max">>

export type Forecast = {
  issued: string
  week_start: string
  week_end: string
  made_at: string
  method: string
  slr_range: [number, number]
  resorts: Resort[]
}

export type HistoryRow = {
  issue: string
  resort: string
  season: string
  q10: number
  q25: number
  q50: number
  q75: number
  q90: number
  obs: number
  crps: number
}

export type Payload = {
  forecast: Forecast
  /** Next 7 days from the latest morning's runs; null when none is recent. */
  outlook: (Forecast & { kind: "outlook" }) | null
  leaderboard: { method: string; key: string; crps: number; n: number }[]
  calibration: { inside: number; promised: number; weeks: number }
  history: HistoryRow[]
  by_resort: {
    resort: string
    name: string
    weeks: number
    inside: number
    emos: number
    ncep_nbm_conus?: number
    ensemble?: number
  }[]
  published: { issue: string; resort: string; q10: number; q50: number; q90: number; obs: number; crps: number }[]
  /** Every replayed resort-week with each forecast's number and score (absent on older pages). */
  matchups?: Matchups
  snowpack: { current: number; resorts: Record<string, StationPack> }
  built: string
  /** UTC timestamp of the build (absent on pages built before it was added). */
  built_at?: string
  /** The daily update's time ("HH:MM" UTC) and the ISO weekday (1=Mon) the graded forecast is issued. */
  schedule?: { daily_utc: string; forecast_weekday: number }
}

/** `point` and `crps` follow the order of `methods` (ours first); null where a model had no forecast. */
export type Matchups = {
  methods: string[]
  rows: {
    issue: string
    resort: string
    season: string
    obs: number
    q10: number
    q90: number
    point: (number | null)[]
    crps: (number | null)[]
  }[]
}

type Series = (number | null)[]

export type StationPack = {
  name: string
  station: string
  elev_ft: number
  proxy: boolean
  now: null | {
    date: string
    day: number
    swe: number
    depth: number | null
    pct_median?: number | null
    percentile?: number
    median_peak?: number
    median_peak_day?: number
  }
  borrowed?: { station: string; years: number[] } | null
  normals: null | {
    first: number; last: number; years: number; station?: string
    p10: Series; p25: Series; p50: Series; p75: Series; p90: Series; mean: Series
  }
  swe: Record<string, Series>
  depth: Record<string, Series>
  /** This winter's daily new snow water (QC'd swe_new_in), Oct 1 to the latest reading. */
  new?: Series | null
  /** Each past winter's new snow water from Oct 1 to the same day of the season. */
  new_to_date?: Record<string, number>
}

export const isOk = (r: Resort): r is OkResort => r.ok
