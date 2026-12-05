/*
 * The forecasts Snowcast is compared with, in plain words. Square sizes are for the feeds Snowcast
 * reads (Open-Meteo), not each model's finest run: ECMWF runs IFS finer than the free 0.25° feed.
 */

export type Source = {
  name: string
  short: string
  color: string
  full?: string
  who: string
  kind: "Corrected blend" | "Blend" | "Physics" | "AI" | "History"
  /** Grid square size in the feed we use; null where there isn't one. */
  grid: string | null
  range: boolean
  line: string
}

// Categorical slots from index.css; ours keeps the page's blue.
export const SOURCES: Record<string, Source> = {
  emos: {
    name: "Snowcast", short: "Ours", color: "var(--s1)", who: "This site", kind: "Corrected blend", grid: null, range: true,
    line: "Takes the five forecasts below, corrects each resort's known lean using past SNOTEL weeks, and gives a range instead of one number.",
  },
  ncep_nbm_conus: {
    name: "NBM", short: "NBM", color: "var(--s2)", full: "National Blend of Models", who: "NOAA's National Weather Service",
    kind: "Blend", grid: "2.5 km", range: false,
    line: "The Weather Service's own blend of dozens of models, adjusted for the whole country. A strong all-rounder, but not tuned to these snow pillows.",
  },
  gem_seamless: {
    name: "GEM", short: "GEM", color: "var(--s3)", full: "Global Environmental Multiscale model", who: "Environment and Climate Change Canada",
    kind: "Physics", grid: "2.5–15 km", range: false,
    line: "Canada's model. Its first days come from a 2.5 km version that sees the peaks more sharply than the other global models.",
  },
  gfs_seamless: {
    name: "GFS", short: "GFS", color: "var(--s4)", full: "Global Forecast System", who: "NOAA (United States)",
    kind: "Physics", grid: "13 km", range: false,
    line: "America's main global model. It works out the atmosphere's physics on 13 km squares, so the Cottonwoods' steep ridges are smoothed into gentler hills.",
  },
  ecmwf_aifs025_single: {
    name: "ECMWF AIFS", short: "AIFS", color: "var(--s5)", full: "Artificial Intelligence Forecasting System", who: "ECMWF (Europe)",
    kind: "AI", grid: "25 km", range: false,
    line: "The European centre's AI model. Instead of solving physics, it learned from decades of past weather. In our record since February 2025.",
  },
  ecmwf_ifs025: {
    name: "ECMWF IFS", short: "IFS", color: "var(--chart-5)", full: "Integrated Forecasting System", who: "ECMWF (Europe)",
    kind: "Physics", grid: "25 km", range: false,
    line: "Europe's flagship physics model, often rated the best in the world for big storms. The free feed has 25 km squares, the coarsest here, so it sees the least of the mountains.",
  },
  climatology: {
    name: "Typical week", short: "Clim.", color: "var(--viz-muted)", who: "SNOTEL history", kind: "History", grid: null, range: false,
    line: "Not a forecast: what usually falls at this snow pillow in this week of the year (winters 2001–2023). Every model should beat it, and not all do.",
  },
}

export const sourceOf = (method: string): Source =>
  SOURCES[method] ?? { name: method, short: method, color: "var(--viz-muted)", who: "", kind: "Physics", grid: null, range: false, line: "" }

/** "says 0.88″ too little a week" from an average of said minus fell, in inches of water. */
export function leanText(v: number): string {
  if (Math.abs(v) < 0.1) return "about right on average"
  return `says ${Math.abs(v).toFixed(2)}″ too ${v < 0 ? "little" : "much"} a week`
}
