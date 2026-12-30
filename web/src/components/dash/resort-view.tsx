import { Mountain } from "lucide-react"
import { Fragment, useLayoutEffect, useMemo, useRef, type Ref } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmtDay, fmtShort, pct } from "@/lib/format"
import { useFmt, type Fmt } from "@/lib/units"
import { cn } from "@/lib/utils"
import { comparableWinters } from "@/lib/winters"
import { isOk, type Forecast, type OkResort, type Payload } from "@/types"
import { InfoTip } from "./info-tip"
import { ReplayTimeline } from "./track-charts"
import { SnowpackHistory } from "./snowpack-history"
import { HowWeDid } from "./how-we-did"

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
          <SeasonSnowfall resort={resort} pack={pack} now={now} cur={cur} newWater={newWater} fmt={fmt} />
          <SnowSummary past={past} days={days} fmt={fmt} />
          <SnowpackHistory d={d} resort={resort} />
          {d.matchups ? <HowWeDid m={d.matchups} history={d.history} names={names} resort={resort} /> : (
          <Card collapseId="historical-week-by-week">
            <CardHeader>
              <CardTitle>Week by week</CardTitle>
              <CardDescription>Each week's forecast range against what fell, from the two replayed winters.</CardDescription>
            </CardHeader>
            <CardContent>
              <ReplayTimeline history={d.history} names={names} resort={resort} />
            </CardContent>
          </Card>
          )}
        </>
      )}
    </div>
  )
}


const RESORT_TZ = "America/Denver"

/** Calendar date at the Wasatch resorts (YYYY-MM-DD). */
function todayISO(now = new Date()) {
  return now.toLocaleDateString("en-CA", { timeZone: RESORT_TZ })
}

const monthOf = (iso: string) => iso.slice(0, 7)
const monthLabel = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short" })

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
  const today = todayISO()
  // Split at today (not at the last SNOTEL reading), so the strip opens with today first.
  const all = [...past, ...days]
  const before = all.filter((x) => x.date < today)
  const from = all.filter((x) => x.date >= today)
  const prev = groupsOf5(before, "prev")
  const ahead = groupsOf5(from, "next")
  const groups = [...prev, ...ahead]
  const max = Math.max(BIG_DAY, ...all.map((x) => x.water ?? 0))
  const strip = useRef<HTMLDivElement>(null)
  const start = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const s = strip.current, m = start.current
    if (!s || !m) return
    const align = () => {
      if (s.scrollWidth <= s.clientWidth) return
      const left = m.getBoundingClientRect().left - s.getBoundingClientRect().left + s.scrollLeft
      s.scrollLeft = Math.max(0, left - 12)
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
            <p>Scroll left for measured days from the SNOTEL pillow (solid bars; orange days have about {fmt.unit === "snow" ? `${Math.round(BIG_DAY * 12.5)}″ of snow` : `${BIG_DAY}″ of water`} or more). Days ahead are the forecast (faded). The strip starts on today.</p>
            <p>Dashed grey days are past the 7-day corrected forecast: the plain average of the weather models that reach that far, not corrected or graded.</p>
          </InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-0 sm:px-6">
        <div ref={strip}
             className="flex items-stretch gap-5 overflow-x-auto overscroll-x-contain scroll-px-3 px-3 pb-1 snap-x snap-proximity sm:scroll-px-0 sm:px-0">
          {groups.map((g, i) => {
            const prevDate = i === 0 ? null : groups[i - 1].days[groups[i - 1].days.length - 1]?.date
            const leadingMonth = !prevDate || monthOf(prevDate) !== monthOf(g.days[0].date)
            return (
              <Group key={g.label} {...g} fmt={fmt} max={max} today={today}
                     leadingMonth={leadingMonth} stripStart={i === 0}
                     startRef={i === (ahead.length ? prev.length : groups.length - 1) ? start : undefined} />
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function Group({ label, days, fmt, max, today, leadingMonth, stripStart, startRef }: {
  label: string; days: Day[]; fmt: Fmt; max: number; today: string
  leadingMonth: boolean; stripStart?: boolean; startRef?: Ref<HTMLDivElement>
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
      <DayBars days={days} fmt={fmt} max={max} today={today} leadingMonth={leadingMonth} stripStart={stripStart} />
    </div>
  )
}

/** Thin month mark: a short name at the top and, except at the strip start, a vertical rule. */
function MonthMark({ label, edge }: { label: string; edge?: boolean }) {
  return (
    <div className="flex w-5 shrink-0 self-stretch flex-col items-center" aria-label={label}>
      <span className="text-[10px] font-medium leading-none text-muted-foreground">{label}</span>
      <span className={cn("mt-1 w-px flex-1", edge ? "bg-transparent" : "bg-border")} />
    </div>
  )
}

function DayBars({ days, fmt, max, today, leadingMonth, stripStart }: {
  days: Day[]; fmt: Fmt; max: number; today: string; leadingMonth: boolean; stripStart?: boolean
}) {
  const top = Math.max(BIG_DAY, max)
  return (
    <div className="flex items-end gap-1">
      {days.map((x, i) => {
        const dt = new Date(`${x.date}T12:00:00`)
        const weekend = dt.getDay() === 0 || dt.getDay() === 6
        const w = x.water ?? 0
        const raw = x.kind === "raw"
        const big = w >= BIG_DAY && !raw
        const isToday = x.date === today
        const showMonth = i === 0 ? leadingMonth : monthOf(x.date) !== monthOf(days[i - 1].date)
        const what = x.kind === "fc" ? " (forecast)" : raw ? ` (raw models, ${x.n} of 6)` : " (measured)"
        return (
          <Fragment key={x.date}>
            {showMonth && <MonthMark label={monthLabel(x.date)} edge={stripStart && i === 0} />}
            <div className={cn("flex w-7 flex-col items-center gap-1 rounded-md",
                           isToday && "w-8 bg-primary/10 py-0.5 ring-1 ring-inset ring-primary/35")}
                 title={`${isToday ? "Today · " : ""}${fmtDay(x.date)}: ${x.water === null ? "no reading" : fmt.amt(w)}${what}`}>
              <span className={cn("text-[11px] tabular-nums",
                big ? "font-semibold text-viz-2" : "text-muted-foreground")}>
                {x.water === null ? "–" : fmt.bar(w)}
              </span>
              <div className="flex h-14 w-full items-end px-0.5">
                <div className={cn("w-full rounded-t-sm",
                       raw ? "border border-b-0 border-dashed border-muted-foreground/70 bg-muted-foreground/15"
                         : big ? "bg-viz-2" : "bg-viz-1",
                       x.kind === "fc" && "opacity-60")}
                     style={{ height: w > 0 ? `${Math.max(4, (w / top) * 100)}%` : 2, opacity: w > 0 ? undefined : 0.25 }} />
              </div>
              {isToday ? (
                <span className="text-[9px] font-semibold leading-none text-primary">Today</span>
              ) : (
                <span className={cn("text-[11px] leading-none", weekend ? "font-semibold" : "text-muted-foreground")}>
                  {dt.toLocaleDateString("en-US", { weekday: "narrow" })}
                </span>
              )}
              <span className={cn("text-[11px] leading-none tabular-nums",
                isToday ? "font-semibold text-primary" : weekend ? "font-semibold" : "text-muted-foreground")}>
                {dt.getDate()}
              </span>
            </div>
          </Fragment>
        )
      })}
    </div>
  )
}

/* --------------------------------------------------------------------------- Season snowfall */

/** Resorts whose own season total usually runs above our estimate, with their stake's elevation as
 * listed by Ski Utah (Dec 2026). Brighton's was higher in 13 of the 14 winters 2012-13 to 2025-26. */
const HIGHER_STAKE_FT: Record<string, number> = { brighton: 9500 }

function SeasonSnowfall({ resort, pack, now, cur, newWater, fmt }: {
  resort: string; pack: RD["pack"]; now: NonNullable<RD["now"]>; cur: number; newWater: (number | null)[]; fmt: Fmt
}) {
  // Same winters as the snow-on-the-ground ranking, so both ranks are out of the same number.
  const winters = useMemo(() => {
    const same = new Set(comparableWinters(pack, cur))
    return Object.entries(pack.new_to_date ?? {}).map(([y, v]) => ({ y: Number(y), v })).filter((w) => same.has(w.y))
  }, [pack, cur])
  const season = sum(newWater)
  const stakeFt = HIGHER_STAKE_FT[resort]
  const med = median(winters.map((w) => w.v))
  const ranked = [...winters, { y: cur, v: season }].sort((a, b) => b.v - a.v)
  const rank = ranked.findIndex((r) => r.y === cur) + 1

  return (
    <Card collapseId="historical-season-snowfall">
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          {fmt.unit === "snow" ? "Estimated snowfall" : "New snow water"} at the SNOTEL station
          <InfoTip label="About this season total">
            <p>Total new water on the pillow from Oct 1 to {fmtShort(now.date)}, compared with the same stretch of each of the last {winters.length} winters{pack.borrowed ? ` (winters before ${wyLabel(Math.max(...pack.borrowed.years) + 1)} are from ${pack.borrowed.station} SNOTEL)` : ""}.</p>
            <p>Only days the pillow rose count, so melt doesn't subtract from it. That's why it can rank differently from Snow on the ground, which is what's left today.</p>
          </InfoTip>
        </CardTitle>
        <CardDescription>Oct 1 – {fmtShort(now.date)}, {wyLabel(cur)} · {pack.station}, {pack.elev_ft.toLocaleString()} ft</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex items-baseline gap-3">
          <span className="text-5xl font-semibold tracking-tight tabular-nums">{fmt.amt(season)}</span>
          {med !== null && med > 0 && (
            <span className={cn("text-sm font-medium", season >= med ? "text-primary" : "text-viz-2")}>{pct(season / med)} of median</span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Ranks <span className="font-semibold text-foreground">#{rank}</span> of {ranked.length} winters by snow that fell
          {med !== null && <> · median {fmt.amt(med)}</>}
        </p>
        {stakeFt !== undefined && (
          <p className="text-xs text-muted-foreground">
            {pack.name}&apos;s own snowfall total usually runs higher. Its snow stake is listed at {stakeFt.toLocaleString()} ft; this station is at {pack.elev_ft.toLocaleString()} ft.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
