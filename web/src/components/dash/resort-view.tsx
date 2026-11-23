import { ArrowRight, CheckCircle2, Mountain, TriangleAlert } from "lucide-react"
import { useEffect, useMemo, useRef, type ReactNode } from "react"
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmtDay, fmtShort, MODEL_NAMES, pct } from "@/lib/format"
import { thresholdLabel, useFmt, useUnit, type Fmt } from "@/lib/units"
import { cn } from "@/lib/utils"
import { isOk, type Forecast, type OkResort, type Payload, type StationPack } from "@/types"
import { InfoTip } from "./info-tip"
import { RangeBar } from "./range-bar"

/*
 * A resort page laid out like a mountain-weather app: one resort, three views.
 *   Current     what the station has measured lately (a snow report)
 *   Forecast    the past two weeks and the days ahead on one strip, then day by day and by model
 *   Historical  this winter against past winters, and how Snowcast's forecasts did here
 * Everything is measured as snow water at the resort's SNOTEL station. "Snow" figures are that
 * water times the snow-to-liquid ratio, so they are estimates and are marked with ≈.
 */

export type ResortSubview = "current" | "forecast" | "historical"
const SUBVIEWS: { value: ResortSubview; label: string }[] = [
  { value: "current", label: "Current" },
  { value: "forecast", label: "Forecast" },
  { value: "historical", label: "Historical" },
]

const SEASON_DAYS = 304 // Oct 1 to Jul 31
const MONTH_TICKS = [0, 31, 61, 92, 123, 151, 182, 212, 243, 273]
const BIG_DAY = 0.5 // in of water, about 6″ of snow: drawn in orange
const WET_DAY = 0.02 // in of water: a model counts as "snowing" at or above this

const pad = (n: number) => String(n).padStart(2, "0")
const wyLabel = (y: number) => `${y - 1}-${String(y).slice(2)}`
const dateOf = (day: number, wy: number) => new Date(wy - 1, 9, 1 + day)
const isoOf = (day: number, wy: number) => {
  const d = dateOf(day, wy)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const fmtSeasonDay = (day: number) => dateOf(day, 2001).toLocaleDateString("en-US", { month: "short", day: "numeric" })
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`
const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** New water on each day of a winter: the rise on the snow pillow, never below zero (melt). */
function dailyNew(series: (number | null)[] | undefined, upTo: number) {
  const out: (number | null)[] = []
  for (let day = 0; day <= upTo; day++) {
    const v = series?.[day] ?? null
    const prev = day > 0 ? series?.[day - 1] ?? null : 0
    out.push(v === null || prev === null ? null : Math.max(0, +(v - prev).toFixed(2)))
  }
  return out
}
const sum = (xs: (number | null)[]) => xs.reduce<number>((s, v) => s + (v ?? 0), 0)

/* -------------------------------------------------------------------- data for a resort */

/** obs: measured. fc: corrected forecast (days 1-7). raw: plain model average (days 8-15). */
type Day = {
  date: string; water: number | null; kind: "obs" | "fc" | "raw"
  lo?: number; hi?: number; chance?: number; n?: number; models?: Record<string, number | null>
}

/**
 * The days ahead. The weekly forecast (EMOS) corrects the raw models' total; each day gets a
 * share of that corrected total in proportion to the models' mean for the day. The low and high
 * are the driest and wettest model, scaled the same way.
 *
 * Days after the corrected week (an outlook runs to 15 days) can't be corrected: the archive the
 * correction is learned from stops at day 7. They are the models' plain average and spread.
 */
function forecastDays(src: Forecast, resort: string, after: string): { days: Day[]; fc?: OkResort; scale: number } {
  const r = src.resorts.find((x) => x.resort === resort)
  if (!r || !isOk(r) || !r.daily) return { days: [], scale: 1 }
  const { dates, models } = r.daily
  const keys = Object.keys(models)
  const per = dates.map((_, i) => keys.map((k) => models[k][i]).filter((v): v is number => v !== null))
  const mean = per.map((vs) => (vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : 0))
  const weekMean = dates.reduce((s, dt, i) => s + (dt >= src.week_start && dt <= src.week_end ? mean[i] : 0), 0)
  const scale = weekMean > 0.01 ? r.q50 / weekMean : 1
  const days: Day[] = dates.map((date, i) => ({ date, i }))
    .filter(({ date, i }) => date > after && per[i].length > 0)
    .map(({ date, i }) => {
      const k = date > src.week_end ? 1 : scale
      return {
        date,
        kind: date > src.week_end ? "raw" as const : "fc" as const,
        water: +(mean[i] * k).toFixed(2),
        lo: Math.min(...per[i]) * k,
        hi: Math.max(...per[i]) * k,
        chance: per[i].filter((v) => v >= WET_DAY).length / per[i].length,
        n: per[i].length,
        models: Object.fromEntries(keys.map((m) => [m, models[m][i]])),
      }
    })
  return { days, fc: r, scale }
}

function useResortData(d: Payload, resort: string) {
  return useMemo(() => {
    const cur = d.snowpack.current
    const pack = d.snowpack.resorts[resort]
    const now = pack.now
    const src = d.outlook ?? d.forecast
    const newWater = now ? dailyNew(pack.swe[String(cur)], now.day) : []
    const past: Day[] = now
      ? Array.from({ length: 16 }, (_, i) => now.day - 15 + i).filter((day) => day >= 0)
          .map((day) => ({ date: isoOf(day, cur), water: newWater[day] ?? null, kind: "obs" as const }))
      : []
    const ahead = forecastDays(src, resort, now?.date ?? "")
    return { cur, pack, now, src, newWater, past, ...ahead }
  }, [d, resort])
}
type RD = ReturnType<typeof useResortData>

/* ------------------------------------------------------------------------------ the page */

export function ResortView({ d, resort, onResort, view, onView }: {
  d: Payload; resort: string; onResort: (k: string) => void; view: ResortSubview; onView: (v: ResortSubview) => void
}) {
  const rd = useResortData(d, resort)
  const fmt = useFmt()
  const { pack, now } = rd

  return (
    <div className="grid gap-4">
      <ToggleGroup type="single" variant="outline" value={resort} onValueChange={(v) => v && onResort(v)}
                   className="-mx-4 w-auto flex-nowrap justify-start overflow-x-auto px-4 sm:mx-0 sm:w-fit sm:flex-wrap sm:overflow-visible sm:px-0" aria-label="Resort">
        {d.forecast.resorts.map((r) => (
          <ToggleGroupItem key={r.resort} value={r.resort} className="shrink-0 px-3 sm:px-4">{r.name}</ToggleGroupItem>
        ))}
      </ToggleGroup>

      {/* Header: the resort, its station, then the three views as underlined tabs. */}
      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 px-4 pt-4 sm:px-6 sm:pt-5">
          <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Mountain className="size-6" />
          </div>
          <div className="min-w-0 leading-tight">
            <h2 className="text-2xl font-semibold tracking-tight">{pack.name}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Utah · {pack.station} SNOTEL{pack.proxy ? " (nearby proxy)" : ""} · {pack.elev_ft.toLocaleString()} ft
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <InfoTip label="About these numbers">
              <p>Snowcast measures new snow as <strong>water</strong> at the resort's SNOTEL station: the rise on its snow pillow.</p>
              <p><strong>Snow</strong> figures are that water times {d.forecast.slr_range[0]}–{d.forecast.slr_range[1]} in of snow per inch of water (≈{(d.forecast.slr_range[0] + d.forecast.slr_range[1]) / 2} for a single number), so they are estimates.</p>
            </InfoTip>
          </div>
        </div>
        <nav aria-label="Resort views" className="mt-3 flex gap-1 overflow-x-auto border-t px-2 sm:px-4">
          {SUBVIEWS.map((v) => (
            <button key={v.value} type="button" onClick={() => onView(v.value)} aria-current={view === v.value ? "page" : undefined}
                    className={cn("relative shrink-0 px-3 py-3 text-sm font-medium transition-colors",
                      view === v.value ? "text-primary" : "text-muted-foreground hover:text-foreground")}>
              {v.label}
              {view === v.value && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />}
            </button>
          ))}
        </nav>
      </Card>

      {!now ? (
        <Card><CardContent className="text-sm text-muted-foreground">No recent reading from {pack.station} SNOTEL.</CardContent></Card>
      ) : view === "current" ? (
        <CurrentView d={d} rd={rd} fmt={fmt} onView={onView} />
      ) : view === "forecast" ? (
        <ForecastView d={d} rd={rd} fmt={fmt} resort={resort} />
      ) : (
        <HistoricalView d={d} rd={rd} fmt={fmt} resort={resort} />
      )}
    </div>
  )
}

/* ------------------------------------------------------------------------------ Current */

function CurrentView({ d, rd, fmt, onView }: { d: Payload; rd: RD; fmt: Fmt; onView: (v: ResortSubview) => void }) {
  const { pack, now, newWater, past, days, src } = rd
  if (!now) return null
  const last5 = sum(newWater.slice(-5))
  const season = sum(newWater)
  const next1 = days[0]
  const next5 = sum(days.slice(0, 5).map((x) => x.water))
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1">
            Recent snow
            <InfoTip label="About recent snow">
              <p>New water on the {pack.station} snow pillow, from the daily SNOTEL reading. A day the pillow drops (melt or settling) counts as zero.</p>
            </InfoTip>
          </CardTitle>
          <CardDescription>Reported {fmtDay(now.date)} by {pack.station} SNOTEL</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-y-5 sm:grid-cols-4 sm:divide-x">
            <BigStat label="Last 24 hours" value={fmt.amt(newWater[now.day] ?? 0)} hero />
            <BigStat label="Last 5 days" value={fmt.amt(last5)} accent={last5 >= BIG_DAY} />
            <BigStat label="Snow depth" value={now.depth != null ? `${now.depth}″` : "–"} sub="on the ground at the station" />
            <BigStat label="Season so far" value={fmt.amt(season)} sub={`since Oct 1 · ${now.swe.toFixed(1)}″ water in the pack`} />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Snowfall history</CardTitle>
            <CardDescription>Last 7 days{fmt.unit === "snow" ? ", ≈ inches of snow" : ", inches of water"}</CardDescription>
            <CardAction className="text-right">
              <div className="text-2xl font-semibold tabular-nums text-viz-2">{fmt.amt(sum(past.slice(-7).map((x) => x.water)))}</div>
            </CardAction>
          </CardHeader>
          <CardContent><DayBars days={past.slice(-7)} fmt={fmt} tall /></CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Coming up</CardTitle>
            <CardDescription>{src === d.outlook ? `From the ${fmtShort(src.issued)} model runs` : `Weekly forecast issued ${fmtShort(src.issued)}`}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid grid-cols-2 divide-x">
              <BigStat label={next1 ? `Next day · ${fmtShort(next1.date)}` : "Next day"} value={next1?.water != null ? fmt.amt(next1.water) : "–"}
                       sub={next1?.chance !== undefined ? `${pct(next1.chance)} of models show snow` : undefined} />
              <BigStat label="Next 5 days" value={days.length ? fmt.amt(next5) : "–"} accent={next5 >= BIG_DAY} />
            </div>
            <button type="button" onClick={() => onView("forecast")}
                    className="flex items-center justify-center gap-1.5 rounded-lg border bg-muted/40 py-2 text-sm font-medium text-primary hover:bg-muted">
              Full forecast <ArrowRight className="size-4" />
            </button>
          </CardContent>
        </Card>
      </div>

      <SnowpackCard pack={pack} cur={rd.cur} />
    </>
  )
}

function SnowpackCard({ pack, cur }: { pack: StationPack; cur: number }) {
  const now = pack.now!
  const N = pack.normals
  const data = useMemo(() => {
    const thisYear = pack.swe[String(cur)]
    return Array.from({ length: SEASON_DAYS }, (_, day) => ({
      day,
      cur: day <= now.day ? thisYear?.[day] ?? null : null,
      median: N?.p50[day] ?? null,
      band: N && N.p10[day] != null && N.p90[day] != null ? [N.p10[day], N.p90[day]] as [number, number] : null,
    }))
  }, [pack, cur, now.day, N])
  const config: ChartConfig = {
    cur: { label: `${wyLabel(cur)}`, color: "var(--s1)" },
    median: { label: "Median", color: "var(--foreground)" },
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          Snowpack
          <InfoTip label="About snowpack">
            <p>Snow water stored on the {pack.station} pillow, Oct 1 to Jul 31.</p>
            {N && <p>The band covers the middle 80% of the {N.years} winters {N.first - 1}–{String(N.last).slice(2)}{N.station && N.station !== pack.station ? ` at ${N.station}` : ""}; the dotted line is their median.</p>}
          </InfoTip>
        </CardTitle>
        <CardDescription>
          {now.pct_median != null
            ? <><span className="text-lg font-semibold text-primary">{pct(now.pct_median)}</span> of median for {fmtShort(now.date)}</>
            : "Too little history for a median"}
          {now.percentile != null && <> · {ordinal(Math.round(now.percentile * 100))} percentile</>}
          {now.median_peak != null && now.median_peak_day != null && <> · median peak {now.median_peak.toFixed(1)}″ around {fmtSeasonDay(now.median_peak_day)}</>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="aspect-auto h-[220px] w-full sm:h-[260px]">
          <ComposedChart data={data} margin={{ left: -8, right: 12, top: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" type="number" domain={[0, SEASON_DAYS - 1]} ticks={MONTH_TICKS} tickLine={false} axisLine={false} fontSize={11}
                   tickFormatter={(v) => dateOf(v, 2001).toLocaleDateString("en-US", { month: "short" })} />
            <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${v}″`} />
            <ChartTooltip cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
                          content={({ payload }) => {
                            const p = payload?.[0]?.payload as (typeof data)[number] | undefined
                            if (!p) return null
                            return (
                              <div className="grid gap-0.5 rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md tabular-nums">
                                <span className="font-medium">{fmtSeasonDay(p.day)}</span>
                                {p.cur != null && <span>This winter <b>{p.cur.toFixed(1)}″</b></span>}
                                {p.median != null && <span className="text-muted-foreground">Median {p.median.toFixed(1)}″</span>}
                                {p.band && <span className="text-muted-foreground">80% of winters {p.band[0].toFixed(1)}–{p.band[1].toFixed(1)}″</span>}
                              </div>
                            )
                          }} />
            {N && <Area dataKey="band" stroke="none" fill="var(--normal-50)" fillOpacity={0.6} isAnimationActive={false} />}
            {N && <Line dataKey="median" stroke="var(--foreground)" strokeDasharray="1.5 3" strokeLinecap="round" strokeWidth={2} dot={false} isAnimationActive={false} />}
            <Line dataKey="cur" stroke="var(--s1)" strokeWidth={3} dot={false} isAnimationActive={false} />
            <ReferenceLine x={now.day} stroke="var(--muted-foreground)" strokeDasharray="2 3" />
          </ComposedChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}

/* ----------------------------------------------------------------------------- Forecast */

function ForecastView({ d, rd, fmt, resort }: { d: Payload; rd: RD; fmt: Fmt; resort: string }) {
  const { past, days, fc, src, now, scale } = rd
  const weekly = d.forecast.resorts.find((r) => r.resort === resort)
  return (
    <>
      <SnowSummary past={past} days={days} fmt={fmt} lastDate={now?.date} />
      <div className="grid items-start gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="flex items-center gap-1">
              Daily forecast
              <InfoTip label="About the daily forecast">
                <p>Each day's amount is a share of the corrected forecast total ({fc ? fmt.amt(fc.q50) : "–"} for {fmtShort(src.week_start)}–{fmtShort(src.week_end)}), split by what the raw models show for that day.</p>
                <p>The raw models run dry in the Wasatch, so their amounts are scaled by {scale.toFixed(2)}× here. The range runs from the driest to the wettest model.</p>
                <p><strong>Chance</strong> is the share of models with at least {WET_DAY.toFixed(2)}″ of water that day.</p>
              </InfoTip>
            </CardTitle>
            <CardDescription>{src === d.outlook ? `From the ${fmtDay(src.issued)} model runs` : `Issued ${fmtDay(src.issued)}`}</CardDescription>
          </CardHeader>
          <CardContent className="px-2 sm:px-6"><DailyTable days={days} fmt={fmt} /></CardContent>
        </Card>
        <div className="grid gap-4 lg:col-span-5">
          {fc && <WeekCard fc={fc} src={src} fmt={fmt} />}
          {fc && <ModelsCard fc={fc} fmt={fmt} />}
          {weekly && isOk(weekly) && src === d.outlook && (
            <p className="px-1 text-xs leading-relaxed text-muted-foreground">
              The graded weekly forecast, frozen {fmtDay(d.forecast.issued)} for {fmtShort(d.forecast.week_start)}–{fmtShort(d.forecast.week_end)}, was {fmt.amt(weekly.q50)} (80% range {fmt.range(weekly.q10, weekly.q90)}).
            </p>
          )}
        </div>
      </div>
    </>
  )
}

/** The signature strip: two weeks back, the latest day in the middle, the days ahead. */
function SnowSummary({ past, days, fmt, lastDate }: { past: Day[]; days: Day[]; fmt: Fmt; lastDate?: string }) {
  const latest = past[past.length - 1]
  const back = past.slice(0, -1)
  // Group the past into fives counted back from the latest day (oldest first), and the future into fives.
  const groups: { label: string; days: Day[] }[] = []
  for (let end = back.length, n = 1; end > 0; end -= 5, n += 5) {
    groups.unshift({ label: `Prev ${n}–${n + 4} days`, days: back.slice(Math.max(0, end - 5), end) })
  }
  const ahead: { label: string; days: Day[] }[] = []
  for (let i = 0; i < days.length; i += 5) ahead.push({ label: `Next ${i + 1}–${Math.min(days.length, i + 5)} days`, days: days.slice(i, i + 5) })
  const max = Math.max(BIG_DAY, ...[...past, ...days].map((x) => x.water ?? 0))
  // On narrow screens the strip scrolls; start it centred on the latest day.
  const strip = useRef<HTMLDivElement>(null)
  const middle = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const s = strip.current, m = middle.current
    if (s && m && s.scrollWidth > s.clientWidth) s.scrollLeft = m.offsetLeft - s.offsetLeft - (s.clientWidth - m.clientWidth) / 2
  }, [])

  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          Snow summary
          <InfoTip label="About the snow summary">
            <p>Measured days come from the SNOTEL pillow; days ahead are the forecast (faded). Orange days have about {fmt.unit === "snow" ? `${Math.round(BIG_DAY * 12.5)}″ of snow` : `${BIG_DAY}″ of water`} or more.</p>
            <p>Dashed grey days are past the 7-day corrected forecast: the plain average of the weather models that reach that far, not corrected or graded.</p>
          </InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-0 sm:px-6">
        <div ref={strip} className="flex items-stretch gap-3 overflow-x-auto px-4 pb-1 sm:px-0 xl:justify-center">
          {groups.map((g) => <Group key={g.label} {...g} fmt={fmt} max={max} />)}
          {latest && (
            <div ref={middle} className="flex w-28 shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-foreground px-3 py-3 text-background">
              <span className="text-xs font-medium opacity-80">Last 24 hours</span>
              <span className="text-4xl font-semibold tracking-tight tabular-nums">{fmt.amt(latest.water ?? 0).replace("≈", "")}</span>
              <span className="text-center text-[11px] leading-tight opacity-70">{lastDate ? fmtShort(lastDate) : ""}<br />measured</span>
            </div>
          )}
          {ahead.map((g) => <Group key={g.label} {...g} fmt={fmt} max={max} />)}
        </div>
      </CardContent>
    </Card>
  )
}

function Group({ label, days, fmt, max }: { label: string; days: Day[]; fmt: Fmt; max: number }) {
  const total = sum(days.map((x) => x.water))
  const raw = days.filter((x) => x.kind === "raw").length
  const allRaw = raw > 0 && raw === days.length
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <div className="text-center text-xs font-medium text-muted-foreground">
        {label}
        {raw > 0 && <span className="ml-1 rounded bg-muted px-1 py-px text-[10px] font-normal">{allRaw ? "raw models" : "partly raw"}</span>}
      </div>
      <div className={cn("relative text-center text-lg font-semibold tabular-nums",
        allRaw ? "text-muted-foreground" : total >= BIG_DAY ? "text-viz-2" : "text-foreground")}>
        <span className="relative z-10 bg-card px-1.5">{fmt.amt(total).replace("≈", "")}</span>
        <span className="absolute inset-x-0 top-1/2 border-t" />
      </div>
      <DayBars days={days} fmt={fmt} max={max} />
    </div>
  )
}

function DayBars({ days, fmt, max, tall }: { days: Day[]; fmt: Fmt; max?: number; tall?: boolean }) {
  const top = max ?? Math.max(BIG_DAY, ...days.map((x) => x.water ?? 0))
  return (
    <div className={cn("flex items-end", tall ? "justify-between gap-2" : "gap-1")}>
      {days.map((x) => {
        const dt = new Date(`${x.date}T12:00:00`)
        const weekend = dt.getDay() === 0 || dt.getDay() === 6
        const w = x.water ?? 0
        const raw = x.kind === "raw"
        const big = w >= BIG_DAY && !raw
        const what = x.kind === "fc" ? " (forecast)" : raw ? ` (raw models, ${x.n} of 6)` : ""
        return (
          <div key={x.date} className={cn("flex flex-col items-center gap-1", tall ? "flex-1" : "w-7")}
               title={`${fmtDay(x.date)}: ${x.water === null ? "no reading" : fmt.amt(w)}${what}`}>
            <span className={cn("text-[11px] tabular-nums", big ? "font-semibold text-viz-2" : "text-muted-foreground")}>
              {x.water === null ? "–" : fmt.bar(w)}
            </span>
            <div className={cn("flex w-full items-end", tall ? "h-28" : "h-14")}>
              <div className={cn("w-full rounded-t-sm",
                     raw ? "border border-b-0 border-dashed border-muted-foreground/70 bg-muted-foreground/15"
                       : big ? "bg-viz-2" : "bg-viz-1",
                     x.kind === "fc" && "opacity-60")}
                   style={{ height: w > 0 ? `${Math.max(4, (w / top) * 100)}%` : 2, opacity: w > 0 ? undefined : 0.25 }} />
            </div>
            <span className={cn("text-[11px] leading-none", weekend ? "font-semibold" : "text-muted-foreground")}>
              {dt.toLocaleDateString("en-US", { weekday: "narrow" })}
            </span>
            <span className={cn("text-[11px] leading-none tabular-nums", weekend ? "font-semibold" : "text-muted-foreground")}>{dt.getDate()}</span>
          </div>
        )
      })}
    </div>
  )
}

function DailyTable({ days, fmt }: { days: Day[]; fmt: Fmt }) {
  if (!days.length) return <p className="text-sm text-muted-foreground">No daily forecast available.</p>
  const max = Math.max(BIG_DAY, ...days.map((x) => x.hi ?? x.water ?? 0))
  return (
    <div className="grid">
      <div className="grid grid-cols-[3.25rem_3rem_1fr] items-center gap-3 border-b px-2 pb-2 text-xs font-medium text-muted-foreground">
        <span>Day</span><span className="text-right">Chance</span><span>{fmt.unit === "snow" ? "Snowfall (≈)" : "New water"}</span>
      </div>
      {days.map((x, i) => {
        const dt = new Date(`${x.date}T12:00:00`)
        const w = x.water ?? 0
        const raw = x.kind === "raw"
        const big = w >= BIG_DAY && !raw
        const firstRaw = raw && days[i - 1]?.kind !== "raw"
        return (
          <div key={x.date} className="contents">
            {firstRaw && (
              <div className="flex items-center gap-1.5 border-b border-dashed bg-muted/40 px-2 py-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">From {fmtShort(x.date)}: raw models only</span>
                <span>· not corrected or graded</span>
                <InfoTip label="About raw model days">
                  <p>Snowcast's correction is learned from an archive of past forecasts that stops at 7 days ahead, so it can't be applied, or checked, beyond that.</p>
                  <p>These days show the plain average of the models that reach that far (fewer each day: only GFS by the last day) and their spread. In the Wasatch the raw models have usually run dry.</p>
                  <p>Snowcast saves these days every morning, so once a season's worth has been checked against the snow stations they can be corrected and graded too.</p>
                </InfoTip>
              </div>
            )}
            <div className={cn("grid grid-cols-[3.25rem_3rem_1fr] items-center gap-3 border-b px-2 py-2.5 last:border-0", raw ? "text-muted-foreground" : "even:bg-muted/30")}>
              <span className="leading-tight">
                <span className="block text-sm">{dt.toLocaleDateString("en-US", { weekday: "short" })}</span>
                <span className="block text-base font-semibold tabular-nums">{dt.getDate()}</span>
              </span>
              <span className="text-right text-sm leading-tight tabular-nums text-muted-foreground">
                {x.chance !== undefined ? pct(x.chance) : "–"}
                {raw && <span className="block text-[10px]">{x.n} model{x.n === 1 ? "" : "s"}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="relative h-7 flex-1">
                  {/* model spread behind, the day's amount in front */}
                  <span className="absolute inset-y-1.5 rounded-sm bg-muted" style={{ left: `${((x.lo ?? 0) / max) * 100}%`, width: `${Math.max(0.5, (((x.hi ?? 0) - (x.lo ?? 0)) / max) * 100)}%` }} />
                  <span className={cn("absolute inset-y-0 left-0 rounded-sm",
                          raw ? "border border-dashed border-muted-foreground/70 bg-muted-foreground/15" : big ? "bg-viz-2" : "bg-viz-1")}
                        style={{ width: w > 0 ? `${Math.max(1.5, (w / max) * 100)}%` : 2 }} />
                </span>
                <span className={cn("w-16 shrink-0 text-sm font-semibold tabular-nums", raw ? "text-muted-foreground" : big ? "text-viz-2" : "text-primary")}>
                  {w < 0.005 ? "0″" : x.n === 1 ? fmt.amt(w) : fmt.range(x.lo ?? w, x.hi ?? w)}
                </span>
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function WeekCard({ fc, src, fmt }: { fc: OkResort; src: Forecast; fmt: Fmt }) {
  const { slr } = useUnit()
  const max = Math.max(1, fc.q90) * 1.1
  const odds = [
    { label: thresholdLabel(fmt, 0.1, slr), p: fc.p_over_0_1 },
    { label: thresholdLabel(fmt, 0.5, slr), p: fc.p_over_0_5 },
    { label: thresholdLabel(fmt, 1, slr), p: fc.p_over_1 },
    { label: thresholdLabel(fmt, 2, slr), p: fc.p_over_2 },
  ]
  return (
    <Card>
      <CardHeader>
        <CardTitle>{fmtShort(src.week_start)} – {fmtShort(src.week_end)} total</CardTitle>
        <CardDescription>Snowcast's corrected forecast for the 7 days</CardDescription>
        <CardAction className="text-right">
          <div className="text-3xl font-semibold tracking-tight tabular-nums text-primary">{fmt.amt(fc.q50).replace("≈", "")}</div>
          <div className="text-xs text-muted-foreground">most likely</div>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-1.5">
          <RangeBar q={fc} max={max} />
          <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
            <span>80% range {fmt.range(fc.q10, fc.q90)}</span>
            <span>models alone {fmt.amt(fc.ens_mean)}</span>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {odds.map((o) => (
            <div key={o.label} className="rounded-lg bg-muted/50 px-2 py-2 text-center">
              <div className="text-base font-semibold tabular-nums">{pct(o.p)}</div>
              <div className="text-[11px] text-muted-foreground">chance of {o.label}{fmt.unit === "water" ? " water" : ""}</div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

/** Each raw model's 7-day total beside Snowcast's corrected number, like a model-comparison panel. */
function ModelsCard({ fc, fmt }: { fc: OkResort; fmt: Fmt }) {
  const rows = Object.entries(fc.models_in).filter((e): e is [string, number] => e[1] !== null)
    .map(([k, v]) => ({ key: k, name: MODEL_NAMES[k] ?? k, v })).sort((a, b) => b.v - a.v)
  const max = Math.max(fc.q50, fc.q90, ...rows.map((r) => r.v)) * 1.05
  const line = (name: ReactNode, v: number, strong?: boolean) => (
    <div className={cn("grid grid-cols-[6.5rem_1fr_3.5rem] items-center gap-2 py-1 text-sm", strong && "font-semibold")}>
      <span className="truncate">{name}</span>
      <span className="h-2 rounded-full bg-muted">
        <span className={cn("block h-full rounded-full", strong ? "bg-primary" : "bg-muted-foreground/50")} style={{ width: `${(v / max) * 100}%` }} />
      </span>
      <span className="text-right tabular-nums">{fmt.amt(v).replace("≈", "")}</span>
    </div>
  )
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          Model comparison
          <InfoTip label="About the models">
            <p>Each weather model's raw total for the 7 days at the station. Snowcast corrects them for how they have run here in past winters.</p>
          </InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid">
        {line(<span className="text-primary">Snowcast</span>, fc.q50, true)}
        <div className="my-1 border-t" />
        {rows.map((r) => <div key={r.key}>{line(r.name, r.v)}</div>)}
      </CardContent>
    </Card>
  )
}

/* --------------------------------------------------------------------------- Historical */

function HistoricalView({ d, rd, fmt, resort }: { d: Payload; rd: RD; fmt: Fmt; resort: string }) {
  const { pack, now, cur, newWater } = rd
  // Season-to-date new water in every winter, read on the same day of the season.
  const winters = useMemo(() => {
    if (!now) return []
    return Object.keys(pack.swe).map(Number).filter((y) => y !== cur).map((y) => {
      const s = dailyNew(pack.swe[String(y)], now.day)
      return { y, v: s.filter((v) => v !== null).length > now.day * 0.8 ? sum(s) : null }
    }).filter((r): r is { y: number; v: number } => r.v !== null)
  }, [pack, cur, now])
  if (!now) return null
  const season = sum(newWater)
  const med = median(winters.map((w) => w.v))
  const ranked = [...winters, { y: cur, v: season }].sort((a, b) => b.v - a.v)
  const rank = ranked.findIndex((r) => r.y === cur) + 1
  const recentWinters = [...ranked].sort((a, b) => b.y - a.y).slice(0, 11).reverse()
  const maxW = Math.max(0.1, ...recentWinters.map((r) => r.v))

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-1">
              Season snowfall
              <InfoTip label="About season snowfall">
                <p>Total new water on the pillow from Oct 1 to {fmtShort(now.date)}, compared with the same stretch of each past winter{pack.borrowed ? ` (winters before ${wyLabel(Math.max(...pack.borrowed.years) + 1)} are from ${pack.borrowed.station} SNOTEL)` : ""}.</p>
                <p>Only days the pillow rose count, so melt doesn't subtract from it.</p>
              </InfoTip>
            </CardTitle>
            <CardDescription>Oct 1 – {fmtShort(now.date)}, {wyLabel(cur)}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex items-baseline gap-3">
              <span className="text-5xl font-semibold tracking-tight tabular-nums">{fmt.amt(season).replace("≈", "")}</span>
              {med !== null && med > 0 && (
                <span className={cn("text-sm font-medium", season >= med ? "text-primary" : "text-viz-2")}>{pct(season / med)} of median</span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Ranks <span className="font-semibold text-foreground">#{rank}</span> of {ranked.length} winters on this date
              {med !== null && <> · median {fmt.amt(med)}</>}
            </p>
          </CardContent>
        </Card>
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Same date, recent winters</CardTitle>
            <CardDescription>Snowfall from Oct 1 to {fmtShort(now.date)}</CardDescription>
          </CardHeader>
          <CardContent className="flex h-44 items-end gap-1.5 sm:gap-2">
            {recentWinters.map((r) => (
              <div key={r.y} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${wyLabel(r.y)}: ${fmt.amt(r.v)}`}>
                <span className={cn("text-[11px] tabular-nums", r.y === cur ? "font-semibold text-primary" : "text-muted-foreground")}>{fmt.bar(r.v)}</span>
                <div className={cn("w-full rounded-t-sm", r.y === cur ? "bg-primary" : "bg-muted-foreground/35")} style={{ height: `${Math.max(2, (r.v / maxW) * 100)}%` }} />
                <span className={cn("text-[10px] tabular-nums", r.y === cur ? "font-semibold" : "text-muted-foreground")}>{String(r.y - 1).slice(2)}-{String(r.y).slice(2)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <SeasonBars newWater={newWater} cur={cur} fmt={fmt} slr={d.forecast.slr_range} />
      <TrackRecord d={d} resort={resort} fmt={fmt} />
    </>
  )
}

function SeasonBars({ newWater, cur, fmt, slr }: { newWater: (number | null)[]; cur: number; fmt: Fmt; slr: [number, number] }) {
  const mul = fmt.unit === "snow" ? (slr[0] + slr[1]) / 2 : 1
  const data = newWater.map((v, day) => ({ day, v: v === null ? null : +(v * mul).toFixed(2), big: (v ?? 0) >= BIG_DAY }))
  const config: ChartConfig = { v: { label: fmt.unit === "snow" ? "Snow (≈in)" : "Water (in)", color: "var(--viz-1)" } }
  const biggest = [...data].filter((r) => r.v !== null).sort((a, b) => (b.v ?? 0) - (a.v ?? 0))[0]
  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily snowfall this season</CardTitle>
        <CardDescription>
          {wyLabel(cur)}{biggest?.v ? ` · biggest day ${fmtSeasonDay(biggest.day)}, ${fmt.amt(newWater[biggest.day] ?? 0)}` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="aspect-auto h-[200px] w-full">
          <BarChart data={data} margin={{ left: -12, right: 8, top: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} minTickGap={28} tickFormatter={(v) => fmtSeasonDay(v)} />
            <YAxis tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${v}″`} />
            <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                          content={({ payload }) => {
                            const p = payload?.[0]?.payload as (typeof data)[number] | undefined
                            if (!p) return null
                            return (
                              <div className="rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md tabular-nums">
                                <span className="font-medium">{fmtSeasonDay(p.day)}</span> · {p.v === null ? "no reading" : fmt.amt(newWater[p.day] ?? 0)}
                              </div>
                            )
                          }} />
            <Bar dataKey="v" isAnimationActive={false} radius={[2, 2, 0, 0]}
                 shape={(props: unknown) => {
                   const { x, y, width, height, payload } = props as { x: number; y: number; width: number; height: number; payload: { big: boolean } }
                   return <rect x={x} y={y} width={width} height={Math.max(0, height)} rx={2} fill={payload.big ? "var(--viz-2)" : "var(--viz-1)"} />
                 }} />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}

function TrackRecord({ d, resort, fmt }: { d: Payload; resort: string; fmt: Fmt }) {
  const stats = d.by_resort.find((r) => r.resort === resort)
  const rows = d.history.filter((h) => h.resort === resort).slice(-8).reverse()
  const max = Math.max(1, ...rows.map((r) => Math.max(r.q90, r.obs))) * 1.05
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          Forecast track record here
          <InfoTip label="About the track record">
            <p>Weekly forecasts replayed on past winters (each made by a model that never saw that winter), checked against what the station measured.</p>
          </InfoTip>
        </CardTitle>
        {stats && (
          <CardDescription>
            {stats.weeks} weeks · range held {pct(stats.inside)} of the time
            {stats.ncep_nbm_conus ? ` · ${pct(1 - stats.emos / stats.ncep_nbm_conus)} less error than NWS NBM` : ""}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="grid">
        <div className="grid grid-cols-[4.5rem_1fr_4.5rem] items-center gap-3 border-b pb-2 text-xs font-medium text-muted-foreground sm:grid-cols-[6rem_1fr_6rem_6rem]">
          <span>Week of</span><span>Forecast range and result</span><span className="hidden text-right sm:block">Forecast</span><span className="text-right">Fell</span>
        </div>
        {rows.map((r) => {
          const inside = r.obs >= r.q10 && r.obs <= r.q90
          return (
            <div key={r.issue} className="grid grid-cols-[4.5rem_1fr_4.5rem] items-center gap-3 border-b py-2.5 text-sm last:border-0 sm:grid-cols-[6rem_1fr_6rem_6rem]">
              <span className="text-muted-foreground tabular-nums">{fmtShort(r.issue)} <span className="text-[10px]">’{r.issue.slice(2, 4)}</span></span>
              <RangeBar q={r} max={max} obs={r.obs} />
              <span className="hidden text-right tabular-nums sm:block">{fmt.amt(r.q50)}</span>
              <span className="flex items-center justify-end gap-1.5 tabular-nums">
                {fmt.amt(r.obs)}
                {inside
                  ? <CheckCircle2 className="size-3.5 text-viz-1" aria-label="inside range" />
                  : <TriangleAlert className="size-3.5 text-viz-2" aria-label="outside range" />}
              </span>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

/* -------------------------------------------------------------------------------- bits */

function BigStat({ label, value, sub, hero, accent }: { label: string; value: string; sub?: string; hero?: boolean; accent?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-0.5 px-2 text-center">
      <span className={cn("text-4xl font-semibold tracking-tight tabular-nums", hero && "text-primary", accent && "text-viz-2")}>{value}</span>
      <span className="text-sm font-medium">{label}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  )
}
