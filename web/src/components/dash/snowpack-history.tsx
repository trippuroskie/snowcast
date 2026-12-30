import { ChevronDown } from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmtShort } from "@/lib/format"
import { cn } from "@/lib/utils"
import { comparableWinters } from "@/lib/winters"
import { isOk, type Forecast, type Payload, type Resort, type StationPack } from "@/types"
import { InfoTip } from "./info-tip"

const SEASON_DAYS = 304 // Oct 1 to Jul 31
const MONTH_TICKS = [0, 31, 61, 92, 123, 151, 182, 212, 243, 273]

const wyLabel = (y: number) => `${y - 1}-${String(y).slice(2)}`
const dayDate = (day: number) => new Date(2000, 9, 1 + day)
const fmtSeasonDay = (day: number) => dayDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric" })
const at = (s: (number | null)[] | undefined, day: number) => s?.[day] ?? null
const peakOf = (s: (number | null)[] | undefined) => Math.max(0, ...((s ?? []).filter((v) => v !== null) as number[]))
// Past winters, newest first. Seven distinct hues after this winter's blue.
const PAST_COLORS = ["var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "#8b5cf6", "#06b6d4", "var(--s6)", "#a16207", "#f43f5e", "#64748b"]
const TOP_N = 5
const PHONE_ROWS = 5 // leaderboard rows on phones before "Show top 10"

/** Day of the water year (Oct 1 = 0) for an ISO date. */
function seasonDay(iso: string, wy: number) {
  const [y, m, d] = iso.split("-").map(Number)
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(wy - 1, 9, 1)) / 86_400_000)
}

type Zoom = "season" | "month" | "week"
type Measure = "swe" | "depth"

/**
 * This winter's snowpack against past winters and the 20-winter normal, with the latest outlook's
 * range drawn on, plus a ranking of winters on today's date. Lives on the Historical tab.
 */
export function SnowpackHistory({ d, resort }: { d: Payload; resort: string }) {
  const pack = d.snowpack.resorts[resort]
  // The daily outlook when there is one; otherwise the frozen weekly forecast.
  const src = d.outlook ?? d.forecast
  const fc = src.resorts.find((r) => r.resort === resort)
  return <SeasonChart key={resort} d={d} pack={pack} src={src} fc={fc} />
}

function SeasonChart({ d, pack, src, fc }: { d: Payload; pack: StationPack; src: Forecast; fc?: Resort }) {
  const [zoom, setZoom] = useState<Zoom>("season")
  // Snow water (what's forecast and graded) or snow depth (what's on the ground).
  const [measure, setMeasure] = useState<Measure>("swe")
  const cur = d.snowpack.current
  const prev = cur - 1
  const series = measure === "swe" ? pack.swe : pack.depth
  // The normal (median, mean and shaded ranges) is computed for snow water only.
  const N = measure === "swe" ? pack.normals : null
  const now = pack.now
  const thisYear = series[String(cur)]

  // Past winters to compare: complete winters in the last 20. Default: last winter plus the
  // five with the biggest peak snowpack.
  const pickable = useMemo(() => comparableWinters(pack, cur), [pack, cur])
  const topN = useMemo(() => [...pickable].sort((a, b) => peakOf(pack.swe[String(b)]) - peakOf(pack.swe[String(a)]))
    .slice(0, TOP_N), [pickable, pack])
  const [picked, setPicked] = useState<number[]>(() => [...new Set([...(pickable.includes(prev) ? [prev] : []), ...topN])])
  const shown = [...picked].sort((a, b) => b - a)
  const colorOf = (y: number) => PAST_COLORS[shown.indexOf(y) % PAST_COLORS.length]
  const toggle = (y: number) => setPicked((p) => (p.includes(y) ? p.filter((x) => x !== y) : [...p, y]))

  // The forecast adds the week's new water (no melt) to the snowpack as it stood when the week
  // began: the reading on the issue day, or the latest one before it if SNOTEL hadn't reported.
  // Mid-week, the observed line can then be read against the range without double counting.
  const proj = useMemo(() => {
    if (measure !== "swe" || !now || !fc || !isOk(fc) || !thisYear) return null
    const end = seasonDay(src.week_end, cur)
    const issue = seasonDay(src.week_start, cur) - 1
    let start = Math.min(issue, now.day)
    while (start > 0 && thisYear[start] == null) start--
    const base = thisYear[start]
    if (base == null || end <= start) return null
    return { start, end, base, q10: fc.q10, q50: fc.q50, q90: fc.q90 }
  }, [measure, now, fc, thisYear, src.week_start, src.week_end, cur])

  // Month: six weeks back, three ahead. Week: the forecast week with a few days either side.
  const [lo, hi] = zoom === "season" || !now ? [0, SEASON_DAYS - 1]
    : zoom === "month" ? [Math.max(0, now.day - 45), Math.min(SEASON_DAYS - 1, (proj?.end ?? now.day) + 21)]
    : [Math.max(0, (proj?.start ?? now.day - 7) - 4), Math.min(SEASON_DAYS - 1, (proj?.end ?? now.day + 7) + 2)]
  const [hover, setHover] = useState<number | null>(null)
  const onPoint = (e: { isTooltipActive?: boolean; activeTooltipIndex?: unknown }) => {
    const i = Number(e.activeTooltipIndex)
    if (e.isTooltipActive && Number.isInteger(i)) setHover(i)
  }

  const data = useMemo(() => {
    const rows = []
    for (let day = lo; day <= hi; day++) {
      const row: Record<string, number | null | [number, number]> = {
        day,
        cur: at(thisYear, day),
        ...Object.fromEntries(shown.map((y) => [`y${y}`, at(series[String(y)], day)])),
        median: at(N?.p50, day),
        mean: at(N?.mean, day),
      }
      // Shaded normal ranges: the middle 80% and middle 50% of the 20 winters.
      const p10 = at(N?.p10, day), p90 = at(N?.p90, day), p25 = at(N?.p25, day), p75 = at(N?.p75, day)
      if (p10 !== null && p90 !== null) row.b80 = [p10, p90]
      if (p25 !== null && p75 !== null) row.b50 = [p25, p75]
      if (proj && day >= proj.start && day <= proj.end) {
        const f = (day - proj.start) / (proj.end - proj.start)
        row.fc = proj.base + f * proj.q50
        row.fcBand = [proj.base + f * proj.q10, proj.base + f * proj.q90]
      }
      rows.push(row)
    }
    return rows
  }, [lo, hi, thisYear, shown, series, N, proj])

  // Zoomed to a week the lines sit close together, so fit the y axis to what's visible.
  const yDomain = useMemo<[number, number] | undefined>(() => {
    if (zoom !== "week") return undefined
    const vals = data.flatMap((r) => Object.entries(r).filter(([k]) => k !== "day")
      .flatMap(([, v]) => (Array.isArray(v) ? v : typeof v === "number" ? [v] : [])))
    if (!vals.length) return undefined
    return [Math.max(0, Math.floor(Math.min(...vals) - 0.5)), Math.ceil(Math.max(...vals) + 0.5)]
  }, [zoom, data])

  // The readout shows the hovered (or tapped) day, else the latest reading.
  const readout = (hover !== null ? data[hover] : undefined) ?? data.find((r) => r.day === now?.day) ?? data[data.length - 1]
  // Until a day is picked, the forecast entry shows where the week ends up.
  const fcEnd = hover === null && proj ? data.find((r) => r.day === proj.end) : undefined

  const config: ChartConfig = {
    cur: { label: `${wyLabel(cur)} (this winter)`, color: "var(--s1)" },
    ...Object.fromEntries(shown.map((y) => [`y${y}`, { label: wyLabel(y), color: colorOf(y) }])),
    median: { label: "20-yr median", color: "var(--foreground)" },
    mean: { label: "20-yr mean", color: "var(--muted-foreground)" },
    fc: { label: "Forecast", color: "var(--s1)" },
  }
  // Week: a tick every other day, landing on the latest reading.
  const measurePicker = (
    <ToggleGroup type="single" variant="outline" size="sm" value={measure} className="w-full sm:w-auto"
                 onValueChange={(v) => { if (v) { setMeasure(v as Measure); setHover(null) } }} aria-label="Measure">
      <ToggleGroupItem value="swe" className="flex-1 px-3">Snow water</ToggleGroupItem>
      <ToggleGroupItem value="depth" className="flex-1 px-3">Snow depth</ToggleGroupItem>
    </ToggleGroup>
  )
  const zoomPicker = (
    <ToggleGroup type="single" variant="outline" size="sm" value={zoom} className="w-full sm:w-auto"
                 onValueChange={(v) => { if (v) { setZoom(v as Zoom); setHover(null) } }}>
      <ToggleGroupItem value="season" className="flex-1 px-3">Season</ToggleGroupItem>
      <ToggleGroupItem value="month" className="flex-1 px-3">Month</ToggleGroupItem>
      <ToggleGroupItem value="week" className="flex-1 px-3">Week</ToggleGroupItem>
    </ToggleGroup>
  )
  const ticks = zoom === "season" ? MONTH_TICKS
    : zoom === "week" && now ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((x) => (x - now.day) % 2 === 0)
    : undefined
  const normalLabel = N ? `${N.first - 1}–${String(N.last).slice(2)}` : ""

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
    <Card collapseId="historical-snowpack" className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          {pack.name} snowpack
          <InfoTip label="About this chart">
            <p>{pack.station} SNOTEL{pack.proxy ? " (proxy for the resort)" : ""}, {pack.elev_ft.toLocaleString()} ft. Snow water, Oct 1 to Jul 31.</p>
            {N ? <p>Median and mean of the {N.years} winters {normalLabel}{N.station && N.station !== pack.station ? ` at ${N.station} SNOTEL` : ""}.</p>
               : <p>This station's record is too short for a 20-year normal.</p>}
            {pack.borrowed && <p>{pack.station} only reports from {wyLabel(Math.max(...pack.borrowed.years) + 1)}, so earlier winters are from {pack.borrowed.station} SNOTEL nearby (within about 5% where both report).</p>}
            <p>The forecast range adds the week's new water to the snowpack, assuming no melt. ★ marks the {TOP_N} biggest winters by peak.</p>
          </InfoTip>
        </CardTitle>
        <CardAction className="hidden gap-2 sm:flex sm:flex-col sm:items-end xl:flex-row">{measurePicker}{zoomPicker}</CardAction>
      </CardHeader>
      <CardContent className="grid gap-3">
        {/* Phones: the zoom gets its own full-width row so it never runs off screen. */}
        <div className="grid gap-2 sm:hidden">{measurePicker}{zoomPicker}</div>
        {/* On phones the readout names each colour, so the legend is left out. */}
        <div className="hidden flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground sm:flex">
          <Key swatch={<span className="h-1 w-4 rounded-full bg-[var(--s1)]" />} label={`${wyLabel(cur)} (this winter)`} strong />
          {proj && <Key swatch={<span className="h-2.5 w-4 rounded-sm border border-dashed border-[var(--s1)] bg-[var(--s1)]/20" />} label={src === d.outlook ? "Next 7 days (80% range)" : "This week's forecast (80% range)"} />}
          {N && <Key swatch={<span className="w-4 border-t-2 border-dotted border-foreground" />} label={`Median ${normalLabel}`} />}
          {N && <Key swatch={<span className="w-4 border-t-2 border-dashed border-muted-foreground" />} label={`Mean ${normalLabel}`} />}
          {N && <Key swatch={<span className="h-2.5 w-4 rounded-sm bg-[var(--normal-50)]" />} label="Middle 50% of winters" />}
          {N && <Key swatch={<span className="h-2.5 w-4 rounded-sm bg-[var(--normal-90)]" />} label="Middle 80%" />}
          {measure === "depth" && <span>Snow on the ground, in inches. The normal range is shown for snow water only.</span>}
        </div>
        <WinterPicker years={pickable} picked={picked} prev={prev} topN={topN} colorOf={colorOf}
                      peak={(y) => peakOf(pack.swe[String(y)])} onToggle={toggle} onSet={setPicked} />
        {readout && <Readout row={readout} fcRow={fcEnd} cur={cur} shown={shown} colorOf={colorOf} />}
        <ChartContainer config={config} className="aspect-auto h-[320px] w-full sm:h-[400px]">
          <ComposedChart data={data} margin={{ left: -8, right: 16, top: 8, bottom: 0 }}
                         onMouseMove={onPoint} onTouchMove={onPoint} onClick={onPoint} onMouseLeave={() => setHover(null)}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" type="number" domain={[lo, hi]} ticks={ticks}
                   tickFormatter={(v) => zoom === "season"
                     ? dayDate(v).toLocaleDateString("en-US", { month: "short" }) : fmtSeasonDay(v)}
                   tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
            <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${v} in`}
                   domain={yDomain ?? [0, "auto"]} allowDataOverflow={!!yDomain} />
            {/* Values go in the readout above the chart, so only the cursor line is drawn here. */}
            <ChartTooltip cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }} content={() => null} />
            {N && <Area dataKey="b80" stroke="none" fill="var(--normal-90)" fillOpacity={1} isAnimationActive={false} />}
            {N && <Area dataKey="b50" stroke="none" fill="var(--normal-50)" fillOpacity={1} isAnimationActive={false} />}
            {proj && <Area dataKey="fcBand" stroke="none" fill="var(--s1)" fillOpacity={0.18} isAnimationActive={false} connectNulls={false} />}
            {N && <Line dataKey="mean" stroke="var(--muted-foreground)" strokeDasharray="6 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />}
            {N && <Line dataKey="median" stroke="var(--foreground)" strokeDasharray="1.5 3" strokeLinecap="round" strokeWidth={2} dot={false} isAnimationActive={false} />}
            {shown.map((y) => (
              <Line key={y} dataKey={`y${y}`} stroke={colorOf(y)} strokeWidth={y === prev ? 2 : 1.5} strokeOpacity={0.9}
                    dot={false} isAnimationActive={false} />
            ))}
            <Line dataKey="cur" stroke="var(--s1)" strokeWidth={3} dot={false} isAnimationActive={false} />
            {proj && <Line dataKey="fc" stroke="var(--s1)" strokeWidth={2.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />}
            {now && <ReferenceLine x={now.day} stroke="var(--muted-foreground)" strokeDasharray="2 3"
                                   label={{ value: fmtShort(now.date), position: "insideTopRight", fontSize: 11, fill: "var(--muted-foreground)" }} />}
          </ComposedChart>
        </ChartContainer>
      </CardContent>
    </Card>
    <DateLeaderboard pack={pack} cur={cur} years={pickable} picked={picked} colorOf={colorOf} onToggle={toggle} />
    </div>
  )
}

/** Winters ranked by snowpack on today's date: the top 10, plus this winter if it's lower. */
function DateLeaderboard({ pack, cur, years, picked, colorOf, onToggle }: {
  pack: StationPack; cur: number; years: number[]; picked: number[]
  colorOf: (y: number) => string; onToggle: (y: number) => void
}) {
  const [all, setAll] = useState(false)
  const now = pack.now
  if (!now) return null
  // Each past winter is read on the same calendar date (so leap years line up after Feb 29);
  // this winter uses the latest reading, which exists even before its series is long enough to export.
  const [, mm, dd] = now.date.split("-").map(Number)
  const sameDate = (y: number) => seasonDay(`${mm >= 10 ? y - 1 : y}-${mm}-${dd}`, y)
  const ranked = [cur, ...years]
    .map((y) => ({ y, v: y === cur ? now.swe : at(pack.swe[String(y)], sameDate(y)) }))
    .filter((r): r is { y: number; v: number } => r.v !== null)
    .sort((a, b) => b.v - a.v)
  const mine = ranked.findIndex((r) => r.y === cur)
  const top = ranked.slice(0, 10)
  const rows = mine >= 10 ? [...top, ranked[mine]] : top
  const max = Math.max(0.1, ranked[0]?.v ?? 0)
  return (
    <Card collapseId="historical-snowiest" className="gap-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          <span>Snow on the ground, <span className="whitespace-nowrap">{fmtShort(now.date)}</span></span>
          <InfoTip label="About this ranking">
            <p>Snow water sitting on the ground on {fmtShort(now.date)} in each of the last {years.length} winters at {pack.station}{pack.borrowed ? ` (earlier winters from ${pack.borrowed.station})` : ""}, plus this winter.</p>
            <p>This is what's left after melt and settling, so it can rank differently from the season total at the top of the page, which adds up everything that fell since Oct 1.</p>
            <p>Click a winter to show or hide it on the chart.</p>
          </InfoTip>
        </CardTitle>
        {mine >= 0 && (
          <CardDescription>
            Snow water on the ground · this winter ranks <span className="font-semibold text-foreground tabular-nums">#{mine + 1}</span> of {ranked.length}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="grid gap-0.5 px-3">
        {rows.map((r) => {
          const rank = ranked.indexOf(r) + 1
          const isCur = r.y === cur
          const on = isCur || picked.includes(r.y)
          return (
            <button key={r.y} type="button" disabled={isCur} onClick={() => onToggle(r.y)}
                    className={cn(rank > PHONE_ROWS && !isCur && !all && "max-sm:hidden", "grid grid-cols-[1.5rem_4.25rem_1fr_3rem] items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm tabular-nums transition-colors",
                      isCur ? "bg-primary/10 font-medium" : "hover:bg-muted/60",
                      rank > 10 && "mt-1 border-t border-dashed pt-2")}>
              <span className="text-xs text-muted-foreground">{rank}</span>
              <span className="flex items-center gap-1.5">
                <span className={cn("size-2 shrink-0 rounded-full", !on && "border border-muted-foreground/50")}
                      style={on ? { background: isCur ? "var(--s1)" : colorOf(r.y) } : undefined} />
                {wyLabel(r.y).replace(/^20/, "")}
              </span>
              <span className="h-1.5 rounded-full bg-muted">
                <span className="block h-full rounded-full" style={{ width: `${(r.v / max) * 100}%`, background: isCur ? "var(--s1)" : "var(--muted-foreground)", opacity: isCur ? 1 : 0.45 }} />
              </span>
              <span className="text-right">{r.v.toFixed(1)}<span className="ml-0.5 text-xs text-muted-foreground">in</span></span>
            </button>
          )
        })}
        {ranked.length > PHONE_ROWS && (
          <button type="button" onClick={() => setAll((a) => !a)}
                  className="mt-1 rounded-md py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground sm:hidden">
            {all ? "Show fewer" : `Show top ${Math.min(10, ranked.length)}`}
          </button>
        )}
      </CardContent>
    </Card>
  )
}

function WinterPicker({ years, picked, prev, topN, colorOf, peak, onToggle, onSet }: {
  years: number[]; picked: number[]; prev: number; topN: number[]; colorOf: (y: number) => string
  peak: (y: number) => number; onToggle: (y: number) => void; onSet: (ys: number[]) => void
}) {
  const [open, setOpen] = useState(false)
  if (!years.length) return null
  const preset = (label: string, ys: number[]) => {
    const on = ys.length === picked.length && ys.every((y) => picked.includes(y))
    return (
      <button type="button" onClick={() => onSet(ys)}
              className={cn("rounded-md px-2 py-0.5 hover:text-foreground", on && "bg-muted text-foreground")}>{label}</button>
    )
  }
  return (
    <>
    {/* Phones: collapsed behind one button until needed. */}
    <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
            className="flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs sm:hidden">
      <span className="font-medium">Compare winters</span>
      <span className="flex -space-x-0.5">
        {picked.slice(0, 8).map((y) => <span key={y} className="size-2 rounded-full ring-1 ring-card" style={{ background: colorOf(y) }} />)}
      </span>
      <span className="text-muted-foreground tabular-nums">{picked.length}</span>
      <ChevronDown className={cn("ml-auto size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
    </button>
    <div className={cn("gap-2 rounded-lg border bg-muted/20 p-2.5 sm:grid", open ? "grid" : "hidden")}>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-muted-foreground">
        <span className="mr-1 font-medium text-foreground">Compare</span>
        {preset(`Top ${TOP_N}`, [...new Set([...(years.includes(prev) ? [prev] : []), ...topN])])}
        {preset("Last 10", years.slice(0, 10))}
        {preset(`All ${years.length}`, years)}
        {preset("None", [])}
      </div>
      {/* One scrolling row on phones, wrapped on wider screens. */}
      <div className="-mx-2.5 flex gap-1.5 overflow-x-auto px-2.5 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        {years.map((y) => {
          const on = picked.includes(y)
          return (
            <button key={y} type="button" onClick={() => onToggle(y)} aria-pressed={on}
                    title={`Peak ${peak(y).toFixed(1)} in of snow water${topN.includes(y) ? ` · top ${TOP_N}` : ""}`}
                    className={cn("flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors",
                      on ? "border-transparent bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
              <span className={cn("size-2 rounded-full", !on && "border border-muted-foreground/50")}
                    style={on ? { background: colorOf(y) } : undefined} />
              {wyLabel(y)}
              {topN.includes(y) && <span className="text-[10px] text-muted-foreground">★</span>}
            </button>
          )
        })}
      </div>
    </div>
    </>
  )
}

function Key({ swatch, label, strong }: { swatch: ReactNode; label: string; strong?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      {swatch}
      <span className={strong ? "font-medium text-foreground" : ""}>{label}</span>
    </span>
  )
}

type Row = Record<string, number | null | [number, number]>

/** The values for one day, above the chart rather than over it, so the lines stay visible. */
function Readout({ row, fcRow, cur, shown, colorOf }: {
  row: Row; fcRow?: Row; cur: number; shown: number[]; colorOf: (y: number) => string
}) {
  const f = fcRow ?? row
  const band = f.fcBand as [number, number] | undefined
  return (
    <div className="flex min-h-12 flex-wrap items-baseline gap-x-3.5 gap-y-1 rounded-lg bg-muted/50 px-3 py-2 text-xs tabular-nums">
      <span className="w-full font-medium sm:w-auto">{fmtSeasonDay(row.day as number)}</span>
      <Val color="var(--s1)" label="This winter" value={row.cur as number | null} strong />
      {typeof f.fc === "number" && (
        <Val color="var(--s1)" label={fcRow ? `Forecast ${fmtSeasonDay(fcRow.day as number)}` : "Forecast"} value={f.fc} dashed
             extra={band ? `${band[0].toFixed(1)}–${band[1].toFixed(1)}` : undefined} />
      )}
      <Val color="var(--foreground)" label="Median" value={row.median as number | null} />
      <Val color="var(--muted-foreground)" label="Mean" value={row.mean as number | null} />
      {shown.filter((y) => y !== cur).map((y) => (
        <Val key={y} color={colorOf(y)} label={wyLabel(y).replace(/^20/, "")} value={row[`y${y}`] as number | null} />
      ))}
    </div>
  )
}

function Val({ color, label, value, extra, strong, dashed }: {
  color: string; label: string; value: number | null; extra?: string; strong?: boolean; dashed?: boolean
}) {
  return (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
      <span className={cn("size-2 shrink-0 self-center rounded-full", dashed && "border border-dashed bg-transparent")}
            style={dashed ? { borderColor: color } : { background: color }} />
      <span className="text-muted-foreground">{label}</span>
      <span className={strong ? "font-semibold" : "font-medium"}>{value === null ? "–" : `${value.toFixed(1)} in`}</span>
      {extra && <span className="text-muted-foreground">({extra})</span>}
    </span>
  )
}
