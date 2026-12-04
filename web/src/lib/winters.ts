import type { StationPack } from "@/types"

/** How many past winters the snowpack cards compare against. */
export const PICKABLE_YEARS = 20

/**
 * Past winters (water years, newest first) with a near-complete snowpack record, from the last
 * PICKABLE_YEARS. Season snowfall and the date ranking both rank against this one list, so their
 * ranks are out of the same winters.
 */
export function comparableWinters(pack: StationPack, cur: number): number[] {
  return Object.keys(pack.swe).map(Number)
    .filter((y) => y < cur && y >= cur - PICKABLE_YEARS && pack.swe[String(y)].filter((v) => v !== null).length > 300)
    .sort((a, b) => b - a)
}
