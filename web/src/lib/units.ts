import { createContext, useContext, useMemo } from "react"

/*
 * Snowcast forecasts and grades new snow as WATER (what the SNOTEL pillow weighs). People think in
 * SNOW, so new-snow amounts are shown as snow by default: water times the snow-to-liquid ratio,
 * marked ≈ because the ratio is an assumption. Snowpack (snow already on the ground) and the
 * track record stay in water: settled snow is much denser than fresh, and grades must compare
 * like with like.
 */

export type Unit = "snow" | "water"

export type Fmt = {
  unit: Unit
  /** One amount: ≈9″ of snow or 0.72″ of water. */
  amt: (water: number) => string
  /** A low–high range; snow uses the low ratio for the low end and the high ratio for the high end. */
  range: (lo: number, hi: number) => string
  /** Compact label for bars and tight cells (no ≈, no ″). */
  bar: (water: number) => string
  /** "snow" or "water", for labels like "in of snow". */
  noun: string
}

export const STORAGE_KEY = "snowcast-unit"

export const UnitContext = createContext<{ unit: Unit; setUnit: (u: Unit) => void; slr: [number, number] }>({
  unit: "snow", setUnit: () => {}, slr: [10, 15],
})

export function useUnit() {
  return useContext(UnitContext)
}

export function makeFmt(unit: Unit, slr: [number, number]): Fmt {
  const mid = (slr[0] + slr[1]) / 2
  if (unit === "water") {
    return {
      unit, noun: "water",
      amt: (w) => `${w.toFixed(2)}″`,
      range: (lo, hi) => `${lo.toFixed(2)}–${hi.toFixed(2)}″`,
      bar: (w) => (w < 0.005 ? "0" : w.toFixed(2)),
    }
  }
  return {
    unit, noun: "snow",
    amt: (w) => (w > 0 && w * mid < 0.5 ? "<1″" : `≈${Math.round(w * mid)}″`),
    range: (lo, hi) => {
      const a = Math.round(lo * slr[0]), b = Math.round(hi * slr[1])
      return a === b ? `≈${a}″` : `${a}–${b}″`
    },
    bar: (w) => (w > 0 && w * mid < 0.5 ? "T" : String(Math.round(w * mid))),
  }
}

/** Formatting for the unit the reader picked. */
export function useFmt(): Fmt {
  const { unit, slr } = useUnit()
  return useMemo(() => makeFmt(unit, slr), [unit, slr])
}

/** A water threshold (e.g. 1″) said in the current unit: "10–15″+" (of snow) or "1″+" (of water). */
export function thresholdLabel(fmt: Fmt, water: number, slr: [number, number]) {
  if (fmt.unit === "water") return `${water}″+`
  const lo = Math.max(1, Math.round(water * slr[0])), hi = Math.max(1, Math.round(water * slr[1]))
  return lo === hi ? `${lo}″+` : `${lo}–${hi}″+`
}
