import { Mountain } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, type Ref } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmtDay, fmtShort, pct } from "@/lib/format"
import { useFmt, type Fmt } from "@/lib/units"
import { cn } from "@/lib/utils"
import { isOk, type Forecast, type OkResort, type Payload } from "@/types"
import { InfoTip } from "./info-tip"
import { ReplayTimeline } from "./track-charts"
import { SnowpackHistory } from "./snowpack-history"

/*
 * One page for the picked resort: season snowfall, snow summary (scroll back through measured
 * days, then the forecast), this winter's snowpack, Snowiest, and the week-by-week track record.
 * Everything is measured as snow water at the resort's SNOTEL station. "Snow" figures are that
 * water times the snow-to-liquid ratio, so they are estimates and are marked with ≈.
 */

const BIG_DAY = 0.5 // in of water, about 6″ of snow: drawn in orange
const WET_DAY = 0.02 // in of water: a model counts as "snowing" at or above this

const pad = (n: number) => String(n).padStart(2, "0")
const wyLabel = (y: number) => `${y - 1}-${String(y).slice(2)}`
const dateOf = (day: number, wy: number) => new Date(wy - 1, 9, 1 + day)
const isoOf = (day: number, wy: number) => {
  const d = dateOf(day, wy)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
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
    // QC'd daily new water from the site build (swe_new_in): full precision, spikes removed.
    const newWater = now ? pack.new ?? [] : []
    // Full season-to-date, so the snow summary can scroll back through measured days.
    const past: Day[] = now
      ? Array.from({ length: now.day + 1 }, (_, day) => ({
          date: isoOf(day, cur), water: newWater[day] ?? null, kind: "obs" as const,
        }))
      : []
    const ahead = forecastDays(src, resort, now?.date ?? "")
    return { cur, pack, now, newWater, past, ...ahead }
  }, [d, resort])
}

type RD = ReturnType<typeof useResortData>

/* ------------------------------------------------------------------------------ the page */

export function ResortView({ d, resort, onResort }: {
  d: Payload; resort: string; onResort: (k: string) => void
}) {
  const rd = useResortData(d, resort)
  const fmt = useFmt()
  const { pack, now, past, days, cur, newWater } = rd
  const names = useMemo(
    () => Object.fromEntries(d.forecast.resorts.map((r) => [r.resort, r.name])),
    [d.forecast.resorts],
  )

  return (
    <div className="grid gap-4">
      <ToggleGroup type="single" variant="outline" value={resort} onValueChange={(v) => v && onResort(v)}
                   className="-mx-4 w-auto flex-nowrap justify-start overflow-x-auto px-4 sm:mx-0 sm:w-fit sm:flex-wrap sm:overflow-visible sm:px-0" aria-label="Resort">
        {d.forecast.resorts.map((r) => (
          <ToggleGroupItem key={r.resort} value={r.resort} className="shrink-0 px-3 sm:px-4">{r.name}</ToggleGroupItem>
        ))}
      </ToggleGroup>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 px-4 py-4 sm:px-6 sm:py-5">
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
      </Card>

      {!now ? (
        <Card><CardContent className="text-sm text-muted-foreground">No recent reading from {pack.station} SNOTEL.</CardContent></Card>
      ) : (
        <>
          <SeasonSnowfall pack={pack} now={now} cur={cur} newWater={newWater} fmt={fmt} />
          <SnowSummary past={past} days={days} fmt={fmt} />
          <SnowpackHistory d={d} resort={resort} />
          <Card collapseId="historical-week-by-week">
            <CardHeader>
              <CardTitle>Week by week</CardTitle>
              <CardDescription>Each week's forecast range against what fell, from the two replayed winters.</CardDescription>
            </CardHeader>
            <CardContent>
              <ReplayTimeline history={d.history} names={names} resort={resort} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

/* --------------------------------------------------------------------------- Snow summary */

function groupsOf5(days: Day[], dir: "prev" | "next"): { label: string; days: Day[] }[] {
  const out: { label: string; days: Day[] }[] = []
  if (dir === "next") {
    for (let i = 0; i < days.length; i += 5) {
      out.push({ label: `Next ${i + 1}–${Math.min(days.length, i + 5)} days`, days: days.slice(i, i + 5) })
    }
    return out
  }
  for (let end = days.length, n = 1; end > 0; end -= 5, n += 5) {
    const start = Math.max(0, end - 5)
    out.unshift({ label: `Prev ${n}–${n + (end - start) - 1} days`, days: days.slice(start, end) })
  }
  return out
}

/** Measured season-to-date on the left, forecast on the right. Opens scrolled to the forecast. */
function SnowSummary({ past, days, fmt }: { past: Day[]; days: Day[]; fmt: Fmt }) {
  const prev = groupsOf5(past, "prev")
  const ahead = groupsOf5(days, "next")
  const max = Math.max(BIG_DAY, ...past.map((x) => x.water ?? 0), ...days.map((x) => x.water ?? 0))
  const strip = useRef<HTMLDivElement>(null)
  const start = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const s = strip.current, m = start.current
    if (!s || !m) return
    const align = () => {
      if (s.scrollWidth <= s.clientWidth) return
      const left = m.getBoundingClientRect().left - s.getBoundingClientRect().left + s.scrollLeft
      s.scrollLeft = Math.max(0, left - 16)
    }
    align()
    const id = requestAnimationFrame(align)
    return () => cancelAnimationFrame(id)
  }, [past, days])

  return (
    <Card collapseId="forecast-snow-summary" className="gap-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          Snow summary
          <InfoTip label="About the snow summary">
            <p>Scroll left for measured days from the SNOTEL pillow (solid bars; orange days have about {fmt.unit === "snow" ? `${Math.round(BIG_DAY * 12.5)}″ of snow` : `${BIG_DAY}″ of water`} or more). Days ahead are the forecast (faded). The strip starts on the forecast.</p>
            <p>Dashed grey days are past the 7-day corrected forecast: the plain average of the weather models that reach that far, not corrected or graded.</p>
          </InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-0 sm:px-6">
        <div ref={strip}
             className="flex items-stretch gap-5 overflow-x-auto overscroll-x-contain px-3 pb-1 snap-x snap-proximity sm:px-0">
          {prev.map((g) => <Group key={g.label} {...g} fmt={fmt} max={max} />)}
          {ahead.map((g, i) => (
            <Group key={g.label} {...g} fmt={fmt} max={max} startRef={i === 0 ? start : undefined} />
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function Group({ label, days, fmt, max, startRef }: {
  label: string; days: Day[]; fmt: Fmt; max: number; startRef?: Ref<HTMLDivElement>
}) {
  const total = sum(days.map((x) => x.water))
  const raw = days.filter((x) => x.kind === "raw").length
  const allRaw = raw > 0 && raw === days.length
  return (
    <div ref={startRef} className="flex shrink-0 snap-start flex-col gap-1">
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

function DayBars({ days, fmt, max }: { days: Day[]; fmt: Fmt; max: number }) {
  const top = Math.max(BIG_DAY, max)
  return (
    <div className="flex items-end gap-1">
      {days.map((x) => {
        const dt = new Date(`${x.date}T12:00:00`)
        const weekend = dt.getDay() === 0 || dt.getDay() === 6
        const w = x.water ?? 0
        const raw = x.kind === "raw"
        const big = w >= BIG_DAY && !raw
        const what = x.kind === "fc" ? " (forecast)" : raw ? ` (raw models, ${x.n} of 6)` : " (measured)"
        return (
          <div key={x.date} className="flex w-7 flex-col items-center gap-1"
               title={`${fmtDay(x.date)}: ${x.water === null ? "no reading" : fmt.amt(w)}${what}`}>
            <span className={cn("text-[11px] tabular-nums", big ? "font-semibold text-viz-2" : "text-muted-foreground")}>
              {x.water === null ? "–" : fmt.bar(w)}
            </span>
            <div className="flex h-14 w-full items-end">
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

/* --------------------------------------------------------------------------- Season snowfall */

function SeasonSnowfall({ pack, now, cur, newWater, fmt }: {
  pack: RD["pack"]; now: NonNullable<RD["now"]>; cur: number; newWater: (number | null)[]; fmt: Fmt
}) {
  const winters = useMemo(() => Object.entries(pack.new_to_date ?? {})
    .map(([y, v]) => ({ y: Number(y), v })), [pack])
  const season = sum(newWater)
  const med = median(winters.map((w) => w.v))
  const ranked = [...winters, { y: cur, v: season }].sort((a, b) => b.v - a.v)
  const rank = ranked.findIndex((r) => r.y === cur) + 1

  return (
    <Card collapseId="historical-season-snowfall">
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
  )
}
