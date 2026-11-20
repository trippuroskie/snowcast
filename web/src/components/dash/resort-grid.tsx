import {
  flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState,
} from "@tanstack/react-table"
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import { useMemo, useState } from "react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { isOk, type Forecast, type Payload } from "@/types"
import { RangeBar } from "./range-bar"

/** num: right-aligned number; w: column width; wide: hidden on narrow screens. */
type Meta = { num?: boolean; w?: string; wide?: boolean }

type Row = {
  key: string
  name: string
  station: string
  elev: number
  swe: number | null
  last: number | null
  pctMedian: number | null
  q: { q10: number; q25: number; q50: number; q75: number; q90: number } | null
}

const num = (v: number | null, digits = 1) => (v === null ? <span className="text-muted-foreground">–</span> : (
  <>{v.toFixed(digits)}<span className="ml-0.5 text-xs text-muted-foreground">in</span></>
))

/** One row per resort: snowpack now, last winter on the same date, share of median, next 7 days. */
/** `src` supplies the forecast column: the daily outlook or the frozen weekly forecast. */
export function ResortGrid({ d, src, selected, onSelect }: { d: Payload; src: Forecast; selected: string; onSelect: (k: string) => void }) {
  const cur = d.snowpack.current
  const rows = useMemo<Row[]>(() => src.resorts.map((r) => {
    const p = d.snowpack.resorts[r.resort]
    const now = p?.now ?? null
    return {
      key: r.resort, name: r.name, station: p?.station ?? r.station, elev: p?.elev_ft ?? r.elev_ft,
      swe: now?.swe ?? null,
      last: now ? p.swe[String(cur - 1)]?.[now.day] ?? null : null,
      pctMedian: now?.pct_median ?? null,
      q: isOk(r) ? { q10: r.q10, q25: r.q25, q50: r.q50, q75: r.q75, q90: r.q90 } : null,
    }
  }), [d, src, cur])
  const max = Math.max(1, ...rows.map((r) => r.q?.q90 ?? 0)) * 1.05

  const columns = useMemo<ColumnDef<Row>[]>(() => [
    {
      accessorKey: "name", header: "Resort",
      cell: ({ row: { original: r } }) => (
        <span className="font-medium" title={`${r.station} SNOTEL · ${r.elev.toLocaleString()} ft`}>{r.name}</span>
      ),
    },
    { accessorKey: "swe", header: "Snowpack", meta: { num: true, w: "sm:w-28" }, sortUndefined: "last", cell: ({ getValue }) => num(getValue() as number | null) },
    { accessorKey: "last", header: "Last winter", meta: { num: true, w: "w-28", wide: true }, cell: ({ getValue }) => num(getValue() as number | null) },
    {
      accessorKey: "pctMedian", header: "Of median", meta: { num: true, w: "w-36", wide: true },
      sortingFn: (a, b) => (a.original.pctMedian ?? -1) - (b.original.pctMedian ?? -1),
      cell: ({ getValue }) => {
        const v = getValue() as number | null
        if (v === null) return <span className="text-muted-foreground" title="Station record too short">–</span>
        return (
          <div className="ml-auto flex w-28 items-center justify-end gap-2">
            <div className="relative h-1.5 w-14 rounded-full bg-muted" aria-hidden>
              <div className={cn("absolute inset-y-0 left-0 rounded-full", v >= 1 ? "bg-viz-1" : "bg-viz-2")}
                   style={{ width: `${Math.min(100, (v / 2) * 100)}%` }} />
              <div className="absolute -inset-y-0.5 left-1/2 w-px bg-foreground/50" />
            </div>
            <span className="w-10 text-right">{Math.round(v * 100)}%</span>
          </div>
        )
      },
    },
    {
      id: "next", header: src === d.outlook ? "Next 7 days" : "This week", accessorFn: (r) => r.q?.q50 ?? null, meta: { num: true, w: "sm:w-60" },
      sortingFn: (a, b) => (a.original.q?.q50 ?? -1) - (b.original.q?.q50 ?? -1),
      cell: ({ row: { original: r } }) => r.q ? (
        <div className="ml-auto flex items-center justify-end gap-3">
          <RangeBar q={r.q} max={max} className="hidden w-24 sm:block" />
          <div className="w-14 text-right leading-tight" title={`80% range ${r.q.q10.toFixed(1)}–${r.q.q90.toFixed(1)} in`}>
            <div>{num(r.q.q50)}</div>
            {/* The bar is hidden on phones, so show the range as text there. */}
            <div className="text-xs text-muted-foreground sm:hidden">{r.q.q10.toFixed(1)}–{r.q.q90.toFixed(1)}</div>
          </div>
        </div>
      ) : <span className="text-muted-foreground">–</span>,
    },
  ], [max, src, d.outlook])

  const [sorting, setSorting] = useState<SortingState>([])
  const table = useReactTable({
    data: rows, columns, state: { sorting }, onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  })

  return (
    <Table className="tabular-nums">
      <TableHeader>
        {table.getHeaderGroups().map((g) => (
          <TableRow key={g.id} className="hover:bg-transparent">
            {g.headers.map((h) => {
              const { num: isNum, w, wide } = (h.column.columnDef.meta ?? {}) as Meta
              const dir = h.column.getIsSorted()
              const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown
              return (
                <TableHead key={h.id} className={cn("h-9 text-xs", isNum && "text-right", w, wide && "hidden md:table-cell")}>
                  <button type="button" onClick={h.column.getToggleSortingHandler()}
                          className={cn("inline-flex items-center gap-1 hover:text-foreground", isNum && "flex-row-reverse")}>
                    {flexRender(h.column.columnDef.header, h.getContext())}
                    <Icon className={cn("size-3", !dir && "opacity-40")} />
                  </button>
                </TableHead>
              )
            })}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => (
          <TableRow key={row.id} data-state={row.original.key === selected ? "selected" : undefined}
                    onClick={() => onSelect(row.original.key)} className="cursor-pointer">
            {row.getVisibleCells().map((c) => {
              const { num: isNum, wide } = (c.column.columnDef.meta ?? {}) as Meta
              return <TableCell key={c.id} className={cn("py-2.5", isNum && "text-right", wide && "hidden md:table-cell")}>{flexRender(c.column.columnDef.cell, c.getContext())}</TableCell>
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
