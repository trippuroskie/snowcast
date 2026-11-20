import { useMemo, useState } from "react"
import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, Scatter, ScatterChart,
  XAxis, YAxis, ZAxis,
} from "recharts"
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmtDay, fmtShort, inches } from "@/lib/format"
import type { HistoryRow, Payload } from "@/types"
import { RangeLegend } from "./range-bar"

function Tip({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="grid gap-0.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md">
      <div className="font-medium">{title}</div>
      {lines.map((l) => <div key={l} className="text-muted-foreground tabular">{l}</div>)}
    </div>
  )
}

/* ---------- leaderboard: one series, Snowcast's method emphasised */
export function Leaderboard({ rows }: { rows: Payload["leaderboard"] }) {
  const config = { crps: { label: "Average error" } } satisfies ChartConfig
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height: rows.length * 30 + 30 }}>
      <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 44, top: 0, bottom: 0 }} barCategoryGap={4}>
        <XAxis type="number" hide domain={[0, "dataMax"]} />
        <YAxis type="category" dataKey="method" width={172} tickLine={false} axisLine={false} fontSize={12} />
        <ChartTooltip cursor={{ fill: "var(--muted)" }} content={({ active, payload }) => active && payload?.length
          ? <Tip title={payload[0].payload.method}
                 lines={[`${payload[0].payload.crps.toFixed(3)}″ average error`, `${payload[0].payload.n} resort-weeks`]} />
          : null} />
        <Bar dataKey="crps" isAnimationActive={false} radius={[0, 4, 4, 0]} maxBarSize={18}
             label={{ position: "right", fontSize: 11, fill: "var(--muted-foreground)", formatter: (v: unknown) => Number(v).toFixed(2) }}>
          {rows.map((r) => <Cell key={r.key} fill={r.key === "emos" ? "var(--viz-1)" : "var(--viz-muted)"} />)}
        </Bar>
      </BarChart>
    </ChartContainer>
  )
}

/* ---------- per resort: Snowcast vs NBM on the same weeks */
export function ResortErrors({ rows }: { rows: Payload["by_resort"] }) {
  const config = {
    emos: { label: "Snowcast (EMOS)", color: "var(--viz-1)" },
    ncep_nbm_conus: { label: "NWS NBM", color: "var(--viz-muted)" },
  } satisfies ChartConfig
  return (
    <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
      <BarChart data={rows} margin={{ left: -12, right: 4, top: 8, bottom: 0 }} barGap={2}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={11} interval={0} />
        <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${v}″`} />
        <ChartTooltip cursor={{ fill: "var(--muted)" }} content={({ active, payload }) => active && payload?.length
          ? <Tip title={payload[0].payload.name} lines={[
              `Snowcast ${payload[0].payload.emos.toFixed(3)}″`,
              `NBM ${payload[0].payload.ncep_nbm_conus?.toFixed(3)}″`,
              `${payload[0].payload.weeks} weeks`]} />
          : null} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="emos" isAnimationActive={false} fill="var(--color-emos)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="ncep_nbm_conus" isAnimationActive={false} fill="var(--color-ncep_nbm_conus)" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ChartContainer>
  )
}

/* ---------- replay timeline: weekly range band with what actually fell */
export function ReplayTimeline({ history, names }: { history: HistoryRow[]; names: Record<string, string> }) {
  const seasons = useMemo(() => [...new Set(history.map((h) => h.season))].filter(
    (s) => history.filter((h) => h.season === s).length > 20), [history])
  const [resort, setResort] = useState("alta")
  const [season, setSeason] = useState(seasons[seasons.length - 1] ?? "")
  const data = history.filter((h) => h.resort === resort && h.season === season).map((h) => ({
    ...h, band: [h.q10, h.q90], mid: [h.q25, h.q75], inside: h.obs >= h.q10 && h.obs <= h.q90,
  }))
  const hits = data.filter((d) => d.inside).length
  const config = {
    band: { label: "80% range", color: "var(--band-80)" },
    mid: { label: "middle half", color: "var(--band-50)" },
    q50: { label: "most likely", color: "var(--foreground)" },
    obs: { label: "fell", color: "var(--viz-1)" },
  } satisfies ChartConfig
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" className="flex-wrap" value={resort} onValueChange={(v) => v && setResort(v)}>
          {Object.entries(names).map(([k, n]) => <ToggleGroupItem key={k} value={k} className="px-2.5">{n}</ToggleGroupItem>)}
        </ToggleGroup>
        <ToggleGroup type="single" variant="outline" size="sm" value={season} onValueChange={(v) => v && setSeason(v)}>
          {seasons.map((s) => <ToggleGroupItem key={s} value={s} className="px-2.5">{s}</ToggleGroupItem>)}
        </ToggleGroup>
        <span className="ml-auto text-xs text-muted-foreground tabular">
          {hits} of {data.length} weeks inside the 80% range
        </span>
      </div>
      <ChartContainer config={config} className="aspect-auto h-[300px] w-full">
        <ComposedChart data={data} margin={{ left: -12, right: 8, top: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="issue" tickFormatter={fmtShort} tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${v}″`} />
          <ChartTooltip cursor={{ stroke: "var(--border)" }} content={({ active, payload }) => {
            const d = active && payload?.length ? payload[0].payload : null
            return d ? <Tip title={`Week from ${fmtDay(d.issue)}`} lines={[
              `Forecast ${d.q50.toFixed(2)}″ (80%: ${d.q10.toFixed(2)}–${d.q90.toFixed(2)}″)`,
              `Fell ${d.obs.toFixed(2)}″ · ${d.inside ? "inside range" : "outside range"}`]} /> : null
          }} />
          <Area type="monotone" dataKey="band" stroke="none" fill="var(--color-band)" fillOpacity={0.9} isAnimationActive={false} />
          <Area type="monotone" dataKey="mid" stroke="none" fill="var(--color-mid)" fillOpacity={0.9} isAnimationActive={false} />
          <Line type="monotone" dataKey="q50" stroke="var(--color-q50)" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="obs" stroke="none" isAnimationActive={false} activeDot={false}
                dot={(p: { cx?: number; cy?: number; payload?: { inside: boolean }; index?: number }) => (
                  <circle key={p.index} cx={p.cx} cy={p.cy} r={4.5} stroke="var(--card)" strokeWidth={2}
                          fill={p.payload?.inside ? "var(--viz-1)" : "var(--viz-2)"} />
                )} />
        </ComposedChart>
      </ChartContainer>
      <RangeLegend withObs />
    </div>
  )
}

/* ---------- every replayed week: forecast median against what fell */
export function ForecastVsObserved({ history }: { history: HistoryRow[] }) {
  const pts = history.map((h) => ({ ...h, inside: h.obs >= h.q10 && h.obs <= h.q90 }))
  const top = Math.ceil(Math.max(...pts.map((p) => Math.max(p.q50, p.obs))))
  const config = {
    inside: { label: "Inside 80% range", color: "var(--viz-1)" },
    outside: { label: "Outside", color: "var(--viz-2)" },
  } satisfies ChartConfig
  return (
    <ChartContainer config={config} className="aspect-square max-h-[320px] w-full">
      <ScatterChart margin={{ left: -12, right: 8, top: 8, bottom: 8 }}>
        <CartesianGrid />
        <XAxis type="number" dataKey="q50" name="Forecast" domain={[0, top]} tickLine={false} axisLine={false}
               fontSize={11} tickFormatter={(v) => `${v}″`}
               label={{ value: "Forecast (most likely)", position: "insideBottom", offset: -4, fontSize: 11, fill: "var(--muted-foreground)" }} />
        <YAxis type="number" dataKey="obs" name="Fell" domain={[0, top]} tickLine={false} axisLine={false}
               fontSize={11} tickFormatter={(v) => `${v}″`} />
        <ZAxis range={[36, 36]} />
        <ReferenceLine segment={[{ x: 0, y: 0 }, { x: top, y: top }]} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
        <ChartTooltip cursor={false} content={({ active, payload }) => {
          const d = active && payload?.length ? (payload[0].payload as HistoryRow) : null
          return d ? <Tip title={`${d.resort} · ${fmtDay(d.issue)}`}
                          lines={[`Forecast ${inches(d.q50, 2)}`, `Fell ${inches(d.obs, 2)}`]} /> : null
        }} />
        <ChartLegend content={<ChartLegendContent />} />
        <Scatter name="inside" data={pts.filter((p) => p.inside)} fill="var(--color-inside)" fillOpacity={0.75}
                 stroke="var(--card)" isAnimationActive={false} />
        <Scatter name="outside" data={pts.filter((p) => !p.inside)} fill="var(--color-outside)" fillOpacity={0.85}
                 stroke="var(--card)" isAnimationActive={false} />
      </ScatterChart>
    </ChartContainer>
  )
}
