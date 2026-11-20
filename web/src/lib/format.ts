export const MODEL_NAMES: Record<string, string> = {
  ncep_nbm_conus: "NBM",
  gfs_seamless: "GFS",
  ecmwf_ifs025: "ECMWF IFS",
  ecmwf_aifs025_single: "ECMWF AIFS",
  gem_seamless: "GEM",
  icon_seamless: "ICON",
}

const day = (s: string) => new Date(`${s}T12:00:00`)

export const fmtDay = (s: string) =>
  day(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
export const fmtShort = (s: string) =>
  day(s).toLocaleDateString("en-US", { month: "short", day: "numeric" })
export const pct = (x: number) => `${Math.round(x * 100)}%`
export const inches = (x: number, d = 1) => `${x.toFixed(d)}″`
