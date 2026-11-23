import { useEffect, useMemo, useState, type ReactNode } from "react"
import { STORAGE_KEY, UnitContext, type Unit } from "./units"

/** Holds the reader's Snow / Water choice for the whole page, remembered between visits. */
export function UnitProvider({ slr, children }: { slr: [number, number]; children: ReactNode }) {
  const [unit, setUnit] = useState<Unit>(() => {
    try { return localStorage.getItem(STORAGE_KEY) === "water" ? "water" : "snow" } catch { return "snow" }
  })
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, unit) } catch { /* private mode */ }
  }, [unit])
  const value = useMemo(() => ({ unit, setUnit, slr }), [unit, slr])
  return <UnitContext.Provider value={value}>{children}</UnitContext.Provider>
}
