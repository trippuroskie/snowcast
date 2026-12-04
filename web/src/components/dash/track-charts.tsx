import { useEffect, useMemo, useState } from "react"
import { Area, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmtDay, fmtShort } from "@/lib/format"
import type { HistoryRow } from "@/types"
import { RangeLegend } from "./range-bar"

function Tip({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="grid gap-0.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md">
      <div className="font-medium">{title}</div>
      {lines.map((l) => <div key={l} className="text-muted-foreground tabular">{l}</div>)}
    </div>
  )
}

/* ---------- replay timeline: weekly range band with what actually fell */
/** With `season` set, the parent owns both resort and season and the pickers are hidden. */
export function ReplayTimeline({ history, names, resort: selected, season: fixedSeason }: {
  history: HistoryRow[]; names: Record<string, string>; resort?: string; season?: string
}) {
  const seasons = useMemo(() => [...new Set(history.map((h) => h.season))].filter(
    (s) => history.filter((h) => h.season === s).length > 20), [history])
  const fallback = selected && names[selected] ? selected : (Object.keys(names)[0] ?? "alta")
  const [resort, setResort] = useState(fallback)
  const [pickedSeason, setSeason] = useState(seasons[seasons.length - 1] ?? "")
  const season = fixedSeason ?? pickedSeason
  useEffect(() => { setResort(fallback) }, [fallback])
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
      {!fixedSeason && (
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
      )}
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
