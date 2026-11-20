import { CalendarRange, ChevronDown, Download, History, MapPin } from "lucide-react"
import { useMemo, useState } from "react"
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, XAxis, YAxis,
} from "recharts"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmtDay, fmtShort, MODEL_NAMES, pct } from "@/lib/format"
import { cn } from "@/lib/utils"
import { isOk, type Payload, type StationPack } from "@/types"
import { Kpi } from "./kpi"

const MODELS = ["ncep_nbm_conus", "gfs_seamless", "ecmwf_ifs025", "ecmwf_aifs025_single", "gem_seamless", "icon_seamless"]
const MODEL_COLOR: Record<string, string> = Object.fromEntries(MODELS.map((m, i) => [m, `var(--s${i + 1})`]))
const YEAR_COLORS = ["var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"]
const MAX_COMPARE = 4
const SEASON_DAYS = 304 // Oct 1 to Jul 31
const MONTH_TICKS = [0, 31, 61, 92, 123, 151, 182, 212, 243, 273]

const pad = (n: number) => String(n).padStart(2, "0")
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const wyLabel = (y: number | string) => `${Number(y) - 1}-${String(y).slice(2)}`
const dayDate = (day: number, wy = 2001) => new Date(wy - 1, 9, 1 + day)
const fmtSeasonDay = (day: number) => dayDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric" })
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] ?? "th"}`
const f1 = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v.toFixed(1))

type Range = "14" | "30" | "season"
type Measure = "pack" | "new"

export function SnowpackView({ d, resort, onResort }: { d: Payload; resort: string; onResort: (k: string) => void }) {
  const [range, setRange] = useState<Range>("14")
  const [compareBy, setCompareBy] = useState<Record<string, string[]>>({})
  const pack = d.snowpack.resorts[resort]
  const years = useMemo(() => Object.keys(pack.swe).map(Number).filter((y) => y !== d.snowpack.current)
    .sort((a, b) => b - a), [pack, d.snowpack.current])
  const compare = compareBy[resort] ?? defaultCompare(pack, years)
  const setCompare = (ys: string[]) => setCompareBy((c) => ({ ...c, [resort]: ys }))

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2">
        <Select value={resort} onValueChange={onResort}>
          <SelectTrigger className="w-[230px]" aria-label="Resort">
            <MapPin className="text-muted-foreground" /><SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(d.snowpack.resorts).map(([k, r]) => (
              <SelectItem key={k} value={k}>{r.name} · {r.elev_ft.toLocaleString()} ft</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={range} onValueChange={(v) => setRange(v as Range)}>
          <SelectTrigger className="w-[220px]" aria-label="Date range">
            <CalendarRange className="text-muted-foreground" /><SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="14">14 days + week ahead</SelectItem>
            <SelectItem value="30">30 days + week ahead</SelectItem>
            <SelectItem value="season">Season + week ahead</SelectItem>
          </SelectContent>
        </Select>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="gap-2">
              <History className="text-muted-foreground" />
              Compare winters{compare.length ? ` (${compare.length})` : ""}
              <ChevronDown className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[320px] w-56 overflow-y-auto">
            <DropdownMenuLabel>Past winters (up to {MAX_COMPARE})</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {years.map((y) => {
              const key = String(y)
              const on = compare.includes(key)
              return (
                <DropdownMenuCheckboxItem
                  key={key}
                  checked={on}
                  disabled={!on && compare.length >= MAX_COMPARE}
                  onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(c) => setCompare(c ? [...compare, key] : compare.filter((x) => x !== key))}
                >
                  {wyLabel(y)}
                  <span className="ml-auto font-mono text-xs text-muted-foreground tabular">
                    peak {f1(Math.max(...(pack.swe[key].filter((v) => v !== null) as number[])))}″
                  </span>
                </DropdownMenuCheckboxItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="ml-auto px-2 text-xs text-muted-foreground">
          {pack.station} SNOTEL{pack.proxy ? " (proxy for the resort)" : ""} · {pack.elev_ft.toLocaleString()} ft
        </span>
      </div>

      <Outlook d={d} resort={resort} pack={pack} range={range} />
      <Season d={d} pack={pack} compare={compare} />
    </div>
  )
}

function defaultCompare(pack: StationPack, years: number[]): string[] {
  const peak = (y: number) => Math.max(0, ...(pack.swe[String(y)].filter((v) => v !== null) as number[]))
  const complete = years.filter((y) => pack.swe[String(y)].filter((v) => v !== null).length > 300)
  if (!complete.length) return years.slice(0, 2).map(String)
  const byPeak = [...complete].sort((a, b) => peak(b) - peak(a))
  return [...new Set([complete[0], byPeak[0], byPeak[byPeak.length - 1]])].map(String)
}

/* ---------------------------------------------------------------- outlook: observed + projected */

function useOutlook(d: Payload, resort: string, pack: StationPack, range: Range) {
  return useMemo(() => {
    const F = d.forecast
    const r = F.resorts.find((x) => x.resort === resort)
    const now = pack.now
    const cur = pack.swe[String(d.snowpack.current)] ?? []
    if (!now || !r?.daily) return null
    const fdates = r.daily.dates.filter((x) => x > now.date)
    const first = range === "season" ? 0 : Math.max(0, now.day - Number(range))
    const rows: Record<string, number | string | null>[] = []
    for (let day = first; day <= now.day; day++) {
      const date = iso(dayDate(day, d.snowpack.current))
      const prev = day > 0 ? cur[day - 1] : null
      const v = cur[day]
      rows.push({ date, obs: v, obsNew: v !== null && prev !== null ? Math.max(0, +(v - prev).toFixed(2)) : null })
    }
    // Each model's raw daily water stacked on the last station reading (no melt, no correction).
    const cum: Record<string, number | null> = Object.fromEntries(MODELS.map((m) => [m, now.swe]))
    const last = rows[rows.length - 1]
    for (const m of MODELS) if (r.daily.models[m]) last[m] = now.swe
    for (const date of fdates) {
      const i = r.daily.dates.indexOf(date)
      const row: Record<string, number | string | null> = { date }
      for (const m of MODELS) {
        const v = r.daily.models[m]?.[i]
        if (v === undefined) continue
        cum[m] = v === null || cum[m] === null ? null : +(cum[m]! + v).toFixed(2)
        row[m] = cum[m]
        row[`${m}_new`] = v
      }
      rows.push(row)
    }
    // Snowcast's corrected week range, added to the snowpack expected at the start of the week.
    let band = null
    if (isOk(r)) {
      const gap = r.daily.dates.filter((x) => x > now.date && x < F.week_start)
      const lead = MODELS.map((m) => gap.reduce<number | null>((s, x) => {
        const v = r.daily!.models[m]?.[r.daily!.dates.indexOf(x)]
        return s === null || v === null || v === undefined ? null : s + v
      }, 0)).filter((v): v is number => v !== null).sort((a, b) => a - b)
      const start = now.swe + (lead.length ? lead[Math.floor(lead.length / 2)] : 0)
      band = { x: F.week_end, lo: start + r.q10, mid: start + r.q50, hi: start + r.q90, start }
    }
    return { rows, fdates, now, r, band, models: MODELS.filter((m) => r.daily!.models[m]) }
  }, [d, resort, pack, range])
}

function Outlook({ d, resort, pack, range }: { d: Payload; resort: string; pack: StationPack; range: Range }) {
  const o = useOutlook(d, resort, pack, range)
  const [hidden, setHidden] = useState<string[]>([])
  const [measure, setMeasure] = useState<Measure>("pack")
  if (!o) {
    return <Card><CardContent className="text-sm text-muted-foreground">No current station reading or model guidance for {pack.name}.</CardContent></Card>
  }
  const shown = o.models.filter((m) => !hidden.includes(m))
  const config: ChartConfig = {
    obs: { label: "Observed", color: "var(--foreground)" },
    ...Object.fromEntries(MODELS.map((m) => [m, { label: MODEL_NAMES[m], color: MODEL_COLOR[m] }])),
  }
  const issued = d.forecast.issued
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Snowpack outlook</CardTitle>
          <CardDescription>
            Snow water on the {pack.station} pillow, then each model's raw forecast stacked on the last reading ({fmtShort(o.now.date)}).
          </CardDescription>
          <CardAction>
            <ToggleGroup type="single" variant="outline" size="sm" value={measure} onValueChange={(v) => v && setMeasure(v as Measure)}>
              <ToggleGroupItem value="pack" className="px-3">Snowpack</ToggleGroupItem>
              <ToggleGroupItem value="new" className="px-3">New water</ToggleGroupItem>
            </ToggleGroup>
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-1.5">
            <LegendChip color="var(--foreground)" label="Observed" on locked />
            {o.models.map((m) => (
              <LegendChip key={m} color={MODEL_COLOR[m]} label={MODEL_NAMES[m]} on={!hidden.includes(m)}
                          onToggle={() => setHidden((h) => h.includes(m) ? h.filter((x) => x !== m) : [...h, m])} />
            ))}
            {measure === "pack" && o.band && (
              <span className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs">
                <span className="h-3 w-1.5 rounded-sm bg-band-50" />Snowcast 80% range
              </span>
            )}
          </div>
          <ChartContainer config={config} className="aspect-auto h-[340px] w-full">
            {measure === "pack" ? (
              <ComposedChart data={o.rows} margin={{ left: -8, right: 16, top: 18, bottom: 0 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="date" tickFormatter={fmtShort} tickLine={false} axisLine={false} fontSize={11} minTickGap={18} />
                <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${v}″`}
                       domain={[0, (max: number) => Math.ceil(Math.max(max, o.band?.hi ?? 0) + 0.5)]} />
                <ChartTooltip cursor={{ stroke: "var(--border)" }} content={<OutlookTip models={shown} band={o.band} />} />
                <ReferenceLine x={issued} stroke="var(--muted-foreground)" strokeDasharray="4 4"
                               label={{ value: `Issued · ${fmtShort(issued)}`, position: "top", fontSize: 11, fill: "var(--muted-foreground)" }} />
                <Line dataKey="obs" type="stepAfter" stroke="var(--color-obs)" strokeWidth={2.5} dot={false} isAnimationActive={false} connectNulls />
                {shown.map((m) => (
                  <Line key={m} dataKey={m} type="stepAfter" stroke={`var(--color-${m})`} strokeWidth={2} dot={false} isAnimationActive={false} />
                ))}
                {o.band && (
                  <>
                    <ReferenceLine segment={[{ x: o.band.x, y: o.band.lo }, { x: o.band.x, y: o.band.hi }]}
                                   stroke="var(--band-50)" strokeWidth={10} strokeLinecap="round" />
                    <ReferenceDot x={o.band.x} y={o.band.mid} r={5} fill="var(--foreground)" stroke="var(--card)" strokeWidth={2} />
                  </>
                )}
              </ComposedChart>
            ) : (
              <BarChart data={o.rows} margin={{ left: -8, right: 16, top: 18, bottom: 0 }} barGap={1}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="date" tickFormatter={fmtShort} tickLine={false} axisLine={false} fontSize={11} minTickGap={18} />
                <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${v}″`} />
                <ChartTooltip cursor={{ fill: "var(--muted)" }} content={<OutlookTip models={shown} suffix="_new" />} />
                <ReferenceLine x={issued} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
                <Bar dataKey="obsNew" fill="var(--color-obs)" radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                {shown.map((m) => (
                  <Bar key={m} dataKey={`${m}_new`} fill={`var(--color-${m})`} radius={[3, 3, 0, 0]} maxBarSize={8} isAnimationActive={false} />
                ))}
              </BarChart>
            )}
          </ChartContainer>
        </CardContent>
        <CardFooter className="text-xs leading-relaxed text-muted-foreground">
          Model lines are raw forecasts before Snowcast's correction and assume no melt or settling.
          {o.band && ` The bar on ${fmtShort(o.band.x)} is Snowcast's corrected 80% range for the week, added to the snowpack expected on ${fmtShort(d.forecast.week_start)}.`}
        </CardFooter>
      </Card>
      <ComparisonTable o={o} shown={shown} measure={measure} setMeasure={setMeasure} pack={pack} />
    </>
  )
}

function LegendChip({ color, label, on, onToggle, locked }: {
  color: string; label: string; on: boolean; onToggle?: () => void; locked?: boolean
}) {
  return (
    <button
      type="button"
      disabled={locked}
      aria-pressed={on}
      onClick={onToggle}
      className={cn("flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors",
        on ? "bg-card" : "bg-transparent text-muted-foreground", !locked && "hover:bg-accent")}
    >
      <span className="grid size-3.5 place-items-center rounded-[4px] border-2" style={{ borderColor: color, background: on ? color : "transparent" }}>
        {on && <svg viewBox="0 0 12 12" className="size-2.5 text-background"><path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </span>
      {label}
    </button>
  )
}

type TipProps = {
  active?: boolean
  payload?: readonly { payload?: Record<string, number | string | null> }[]
  models: string[]
  suffix?: string
  band?: { x: string; lo: number; mid: number; hi: number } | null
}

function OutlookTip({ active, payload, models, suffix = "", band }: TipProps) {
  const row = active && payload?.length ? payload[0].payload : null
  if (!row) return null
  const obs = row[suffix ? "obsNew" : "obs"]
  const vals = models.map((m) => ({ m, v: row[`${m}${suffix}`] as number | null | undefined }))
    .filter((x) => x.v !== undefined && x.v !== null).sort((a, b) => (b.v as number) - (a.v as number))
  return (
    <div className="grid min-w-[170px] gap-1 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="font-medium">{fmtDay(String(row.date))}</div>
      {obs !== null && obs !== undefined && (
        <Row color="var(--foreground)" label={suffix ? "Observed new" : "Observed"} value={Number(obs)} />
      )}
      {vals.map(({ m, v }) => <Row key={m} color={MODEL_COLOR[m]} label={MODEL_NAMES[m]} value={v as number} />)}
      {band && row.date === band.x && (
        <div className="mt-1 border-t pt-1 text-muted-foreground">
          Snowcast: {band.mid.toFixed(1)}″ (80%: {band.lo.toFixed(1)}–{band.hi.toFixed(1)}″)
        </div>
      )}
    </div>
  )
}

function Row({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="size-2 rounded-full" style={{ background: color }} />
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto pl-3 font-mono tabular">{value.toFixed(2)}″</span>
    </div>
  )
}

function ComparisonTable({ o, shown, measure, setMeasure, pack }: {
  o: NonNullable<ReturnType<typeof useOutlook>>; shown: string[]; measure: Measure
  setMeasure: (m: Measure) => void; pack: StationPack
}) {
  const rows = o.rows.filter((r) => o.fdates.includes(String(r.date)))
  const val = (r: Record<string, number | string | null>, m: string) =>
    (measure === "pack" ? r[m] : r[`${m}_new`]) as number | null | undefined
  const spread = (r: Record<string, number | string | null>) => {
    const v = shown.map((m) => val(r, m)).filter((x): x is number => x !== null && x !== undefined)
    return v.length > 1 ? Math.max(...v) - Math.min(...v) : null
  }
  const download = () => {
    const head = ["date", ...shown.map((m) => MODEL_NAMES[m]), "spread"]
    const body = rows.map((r) => [r.date, ...shown.map((m) => val(r, m) ?? ""), spread(r)?.toFixed(2) ?? ""])
    const csv = [head, ...body].map((l) => l.join(",")).join("\n")
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }))
    a.download = `snowcast-${pack.name.toLowerCase().replace(/\s+/g, "-")}-${measure === "pack" ? "snowpack" : "new-water"}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Forecast comparison</CardTitle>
        <CardDescription>
          {measure === "pack" ? "Projected snowpack (in. of water) by model." : "New water per day (in.) by model."} Spread is the gap between the highest and lowest model.
        </CardDescription>
        <CardAction className="flex flex-wrap gap-2">
          <ToggleGroup type="single" variant="outline" size="sm" value={measure} onValueChange={(v) => v && setMeasure(v as Measure)}>
            <ToggleGroupItem value="pack" className="px-3">Snowpack</ToggleGroupItem>
            <ToggleGroupItem value="new" className="px-3">New water</ToggleGroupItem>
          </ToggleGroup>
          <Button variant="outline" size="sm" onClick={download}><Download />CSV</Button>
        </CardAction>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Date</TableHead>
              {shown.map((m) => (
                <TableHead key={m} className="text-right">
                  <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: MODEL_COLOR[m] }} />{MODEL_NAMES[m]}</span>
                </TableHead>
              ))}
              <TableHead className="text-right">Spread</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const s = spread(r)
              return (
                <TableRow key={String(r.date)}>
                  <TableCell className="whitespace-nowrap">{fmtDay(String(r.date))}</TableCell>
                  {shown.map((m) => {
                    const v = val(r, m)
                    return <TableCell key={m} className="text-right font-mono tabular">{v === null || v === undefined ? "–" : v.toFixed(2)}</TableCell>
                  })}
                  <TableCell className="text-right font-mono font-medium tabular">{s === null ? "–" : s.toFixed(2)}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

/* ---------------------------------------------------------------- season vs past winters */

function Season({ d, pack, compare }: { d: Payload; pack: StationPack; compare: string[] }) {
  const [measure, setMeasure] = useState<"swe" | "depth">("swe")
  const cur = String(d.snowpack.current)
  const src = measure === "swe" ? pack.swe : pack.depth
  const N = measure === "swe" ? pack.normals : null
  const lines = [cur, ...compare].filter((y) => src[y])
  const data = useMemo(() => Array.from({ length: SEASON_DAYS }, (_, day) => {
    const row: Record<string, number | null | [number, number]> = { day }
    for (const y of lines) row[`y${y}`] = src[y][day] ?? null
    if (N) {
      const p = (k: "p10" | "p25" | "p50" | "p75" | "p90") => N[k][day]
      if (p("p10") !== null && p("p90") !== null) row.b90 = [p("p10")!, p("p90")!]
      if (p("p25") !== null && p("p75") !== null) row.b50 = [p("p25")!, p("p75")!]
      row.median = p("p50")
    }
    return row
  }), [lines, src, N])
  const config: ChartConfig = {
    [`y${cur}`]: { label: wyLabel(cur), color: "var(--s1)" },
    ...Object.fromEntries(compare.map((y, i) => [`y${y}`, { label: wyLabel(y), color: YEAR_COLORS[i] }])),
    median: { label: "Median", color: "var(--foreground)" },
  }
  const now = pack.now
  const unit = measure === "swe" ? "water" : "depth"
  const reading = now ? (measure === "swe" ? now.swe : now.depth) : null
  return (
    <Card>
      <CardHeader>
        <CardTitle>This winter vs past winters</CardTitle>
        <CardDescription>
          {pack.station} SNOTEL, Oct 1 to Jul 31.{" "}
          {N ? `Shaded: the middle 50% and 80% of the ${N.years} winters ${N.first - 1}–${N.last}${N.station && N.station !== pack.station ? ` at ${N.station} SNOTEL` : ""}.`
             : measure === "swe" ? "This station's record is too short for a normal range." : "Normal ranges are shown for snow water only."}
          {pack.borrowed && ` Winters before ${wyLabel(Math.max(...pack.borrowed.years) + 1)} are from ${pack.borrowed.station} SNOTEL nearby; ${pack.station} only reports from then.`}
        </CardDescription>
        <CardAction>
          <ToggleGroup type="single" variant="outline" size="sm" value={measure} onValueChange={(v) => v && setMeasure(v as "swe" | "depth")}>
            <ToggleGroupItem value="swe" className="px-3">Snow water</ToggleGroupItem>
            <ToggleGroupItem value="depth" className="px-3">Snow depth</ToggleGroupItem>
          </ToggleGroup>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label={`Snowpack ${now ? fmtShort(now.date) : ""}`}
               value={reading != null ? `${reading.toFixed(1)}″` : "–"} unit={reading != null ? unit : undefined}
               note={reading == null ? "No reading from the station" : measure === "swe" && now?.depth != null ? `${now.depth}″ of snow on the ground` : "Latest station reading"} />
          <Kpi label="Share of median" value={now?.pct_median != null ? pct(now.pct_median) : "–"}
               note={N ? `For ${now ? fmtShort(now.date) : "today"}, snow water` : "Record too short"} />
          <Kpi label="Rank" value={now?.percentile != null ? ordinal(Math.round(now.percentile * 100)) : "–"} unit={now?.percentile != null ? "percentile" : undefined}
               note={N ? `Among ${N.years} winters on this date` : "Record too short"} />
          <Kpi label="Median peak" value={now?.median_peak != null ? `${now.median_peak.toFixed(1)}″` : "–"} unit="water"
               note={now?.median_peak_day != null ? `Usually around ${fmtSeasonDay(now.median_peak_day)}` : "Record too short"} />
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {lines.map((y, i) => (
            <span key={y} className="flex items-center gap-1.5">
              <span className={cn("w-4 rounded-full", i === 0 ? "h-1" : "h-0.5")} style={{ background: i === 0 ? "var(--s1)" : YEAR_COLORS[i - 1] }} />
              <span className={i === 0 ? "font-medium text-foreground" : ""}>{wyLabel(y)}{i === 0 ? " (this winter)" : ""}</span>
            </span>
          ))}
          {N && (
            <>
              <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-foreground" />median</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm" style={{ background: "var(--normal-50)" }} />middle 50%</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm" style={{ background: "var(--normal-90)" }} />middle 80%</span>
            </>
          )}
        </div>
        <ChartContainer config={config} className="aspect-auto h-[380px] w-full">
          <ComposedChart data={data} margin={{ left: -8, right: 16, top: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" type="number" domain={[0, SEASON_DAYS - 1]} ticks={MONTH_TICKS}
                   tickFormatter={(v) => dayDate(v).toLocaleDateString("en-US", { month: "short" })}
                   tickLine={false} axisLine={false} fontSize={11} />
            <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${v}″`} />
            <ChartTooltip cursor={{ stroke: "var(--border)" }} content={({ active, payload }) => {
              const row = active && payload?.length ? (payload[0].payload as Record<string, number | null>) : null
              if (!row) return null
              return (
                <div className="grid min-w-[160px] gap-1 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
                  <div className="font-medium">{fmtSeasonDay(row.day!)}</div>
                  {lines.map((y, i) => row[`y${y}`] !== null && row[`y${y}`] !== undefined && (
                    <Row key={y} color={i === 0 ? "var(--s1)" : YEAR_COLORS[i - 1]} label={wyLabel(y)} value={row[`y${y}`]!} />
                  ))}
                  {row.median !== null && row.median !== undefined && <Row color="var(--muted-foreground)" label="Median" value={row.median} />}
                </div>
              )
            }} />
            {N && <Area dataKey="b90" stroke="none" fill="var(--normal-90)" fillOpacity={1} isAnimationActive={false} />}
            {N && <Area dataKey="b50" stroke="none" fill="var(--normal-50)" fillOpacity={1} isAnimationActive={false} />}
            {N && <Line dataKey="median" stroke="var(--foreground)" strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
            {compare.filter((y) => src[y]).map((y, i) => (
              <Line key={y} dataKey={`y${y}`} stroke={YEAR_COLORS[i]} strokeWidth={1.75} dot={false} isAnimationActive={false} />
            ))}
            <Line dataKey={`y${cur}`} stroke="var(--s1)" strokeWidth={3} dot={false} isAnimationActive={false} />
            {now && <ReferenceLine x={now.day} stroke="var(--muted-foreground)" strokeDasharray="2 3"
                                   label={{ value: fmtShort(now.date), position: "insideTopRight", fontSize: 11, fill: "var(--muted-foreground)" }} />}
          </ComposedChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}
