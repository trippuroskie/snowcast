import { Bar, BarChart, Cell, ReferenceArea, ReferenceLine, XAxis, YAxis } from "recharts"
import { Badge } from "@/components/ui/badge"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { inches, MODEL_NAMES, pct } from "@/lib/format"
import type { OkResort } from "@/types"
import { thresholdLabel, useFmt, useUnit } from "@/lib/units"
import { RangeBar, RangeLegend } from "./range-bar"

const CHANCES = [
  { key: "p_over_0_1", label: "Any snow", water: 0.1 },
  { key: "p_over_0_5", label: "A decent week", water: 0.5 },
  { key: "p_over_1", label: "A good week", water: 1 },
  { key: "p_over_2", label: "A big week", water: 2 },
] as const

export function ResortDetail({ r, max }: { r: OkResort; max: number }) {
  const fmt = useFmt()
  const { slr } = useUnit()
  const snow = fmt.unit === "snow"
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs text-muted-foreground">Most likely 7-day total</div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-4xl font-semibold tracking-tight tabular">{snow ? `${r.snow_in[0]}–${r.snow_in[1]}` : r.q50.toFixed(2)}</span>
            <span className="text-sm text-muted-foreground">{snow ? "in. of new snow (estimate)" : "in. of water"}</span>
          </div>
          <div className="text-sm text-muted-foreground">
            {snow
              ? <>from <span className="font-medium text-foreground">{r.q50.toFixed(2)} in.</span> of water, the amount that's forecast and graded</>
              : <>≈ <span className="font-medium text-foreground">{r.snow_in[0]}–{r.snow_in[1]} in.</span> of new snow</>}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary">{r.station} station</Badge>
          <Badge variant="secondary">{r.elev_ft.toLocaleString()} ft</Badge>
          {r.proxy && <Badge variant="outline">proxy: same canyon</Badge>}
        </div>
      </div>

      <div className="grid gap-2">
        <RangeBar q={r} max={max} className="h-4" />
        <div className="flex justify-between font-mono text-xs text-muted-foreground tabular">
          <span>0</span>
          <span>80% range {fmt.range(r.q10, r.q90)}{snow ? " of snow" : ""}</span>
          <span>{snow ? fmt.amt(max).replace("≈", "") : `${max.toFixed(1)}″`}</span>
        </div>
        <RangeLegend />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <h4 className="mb-3 text-sm font-medium">Chance the week reaches…</h4>
          <div className="grid gap-2.5">
            {CHANCES.map((c) => (
              <div key={c.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
                <div className="text-sm">{c.label} <span className="text-xs text-muted-foreground">{thresholdLabel(fmt, c.water, slr)} {fmt.noun}</span></div>
                <div className="font-mono text-sm font-medium tabular">{pct(r[c.key])}</div>
                <div className="col-span-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-viz-1" style={{ width: `${r[c.key] * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <ModelInputs r={r} max={max} />
      </div>
    </div>
  )
}

const config = { total: { label: "Raw model total", color: "var(--viz-muted)" } } satisfies ChartConfig

function ModelInputs({ r, max }: { r: OkResort; max: number }) {
  const rows = Object.entries(r.models_in).map(([k, v]) => ({ model: MODEL_NAMES[k] ?? k, total: v }))
  const xmax = Math.max(max, ...rows.map((d) => d.total ?? 0))
  return (
    <div>
      <h4 className="text-sm font-medium">Raw models vs Snowcast</h4>
      <p className="mb-2 text-xs text-muted-foreground">
        Bars are each model's raw 7-day total, in inches of water. The band and line are Snowcast's corrected range and median.
      </p>
      <ChartContainer config={config} className="aspect-auto h-[210px] w-full">
        <BarChart data={rows} layout="vertical" margin={{ left: 4, right: 12, top: 20, bottom: 0 }} barCategoryGap={5}>
          <ReferenceArea x1={r.q10} x2={r.q90} fill="var(--band-80)" fillOpacity={0.45} />
          <XAxis type="number" domain={[0, Math.ceil(xmax * 2) / 2]} tickLine={false} axisLine={false}
                 tickFormatter={(v) => `${v}″`} fontSize={11} />
          <YAxis type="category" dataKey="model" width={84} tickLine={false} axisLine={false} fontSize={11} />
          <ChartTooltip
            cursor={false}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <div className="rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md">
                  <div className="font-medium">{payload[0].payload.model}</div>
                  <div className="text-muted-foreground">
                    {payload[0].payload.total === null ? "no 7-day forecast" : `raw total ${inches(payload[0].payload.total, 2)}`}
                  </div>
                </div>
              ) : null}
          />
          <Bar dataKey="total" isAnimationActive={false} radius={[0, 4, 4, 0]} maxBarSize={14}>
            {rows.map((d) => <Cell key={d.model} fill="var(--color-total)" />)}
          </Bar>
          <ReferenceLine x={r.q50} stroke="var(--foreground)" strokeWidth={2}
                         label={{ value: `Snowcast ${r.q50.toFixed(1)}″`, position: "top", fontSize: 11, fill: "var(--foreground)" }} />
        </BarChart>
      </ChartContainer>
    </div>
  )
}
