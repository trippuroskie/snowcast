/* eslint-disable react-refresh/only-export-components -- hook + provider share one context */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react"

const STORAGE_KEY = "snowcast:collapsed-sections:v1"

type Ctx = {
  isCollapsed: (id: string) => boolean
  toggle: (id: string) => void
  expandAll: () => void
}

const SectionCollapseContext = createContext<Ctx | null>(null)

function read(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === "string")) : new Set()
  } catch {
    return new Set()
  }
}

function write(ids: Set<string>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]))
  } catch { /* private mode or full storage */ }
}

export function SectionCollapseProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(read)
  const isCollapsed = useCallback((id: string) => collapsed.has(id), [collapsed])
  const toggle = useCallback((id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      write(next)
      return next
    })
  }, [])
  const expandAll = useCallback(() => {
    write(new Set())
    setCollapsed(new Set())
  }, [])
  const value = useMemo(() => ({ isCollapsed, toggle, expandAll }), [isCollapsed, toggle, expandAll])
  return <SectionCollapseContext.Provider value={value}>{children}</SectionCollapseContext.Provider>
}

export function useSectionCollapse(id: string | undefined) {
  const ctx = useContext(SectionCollapseContext)
  if (!id || !ctx) return { enabled: false as const, collapsed: false, toggle: () => undefined }
  return { enabled: true as const, collapsed: ctx.isCollapsed(id), toggle: () => ctx.toggle(id) }
}

export function useExpandAll() {
  return useContext(SectionCollapseContext)?.expandAll ?? (() => undefined)
}
