import { AlertTriangle, Clock } from "lucide-react"
import { useEffect, useState } from "react"
import { fmtShort } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { Payload } from "@/types"
import { InfoTip } from "./info-tip"

/*
 * A small banner saying how fresh the page is: when it was last built, when the daily job runs
 * next, how far the snow-station readings go, and when the next graded forecast is issued.
 * Times are shown in Mountain Time, where the resorts are.
 */

const TZ = "America/Denver"
const STALE_HOURS = 30 // a day plus slack for GitHub's late cron starts

const fmtWhen = (d: Date) =>
  d.toLocaleString("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" })
const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" })
const weekdayMT = (d: Date) =>
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" }))

function ago(ms: number) {
  const min = Math.max(0, Math.round(ms / 60000))
  if (min < 1) return "just now"
  if (min < 60) return `${min} min ago`
  const hr = Math.round(min / 60)
  if (hr < 48) return `${hr} hr ago`
  return `${Math.round(hr / 24)} days ago`
}

function until(ms: number) {
  const min = Math.max(0, Math.round(ms / 60000))
  if (min < 60) return `in ${min} min`
  return `in ${Math.round(min / 60)} hr`
}

/** The next daily run after `now`, and the next one that also issues the graded forecast. */
function nextRuns(now: Date, dailyUtc: string, forecastWeekday: number) {
  const [h, m] = dailyUtc.split(":").map(Number)
  const slot = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, m))
  if (slot <= now) slot.setUTCDate(slot.getUTCDate() + 1)
  const forecast = new Date(slot)
  // ISO weekday (1 = Mon … 7 = Sun) to JS (0 = Sun).
  const target = forecastWeekday % 7
  while (weekdayMT(forecast) !== target) forecast.setUTCDate(forecast.getUTCDate() + 1)
  return { next: slot, forecast }
}

function useNow(everyMs = 60_000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), everyMs)
    return () => clearInterval(id)
  }, [everyMs])
  return now
}

export function Freshness({ d }: { d: Payload }) {
  const now = useNow()
  // Older pages only carry a date; treat it as the morning run.
  const built = new Date(d.built_at ?? `${d.built}T12:30:00Z`)
  const age = now.getTime() - built.getTime()
  const stale = age > STALE_HOURS * 3600_000
  const { next, forecast } = nextRuns(now, d.schedule?.daily_utc ?? "12:30", d.schedule?.forecast_weekday ?? 4)
  // Readings are only as current as the station furthest behind; name any that lag the newest.
  const stations = Object.values(d.snowpack.resorts).map((r) => ({ name: r.name, date: r.now?.date ?? null }))
  const dates = stations.map((s) => s.date).filter((x): x is string => !!x).sort()
  const newest = dates[dates.length - 1]
  const obsThrough = dates[0] // oldest station; a station with no reading is listed under `behind`
  const behind = newest ? stations.filter((s) => s.date !== newest) : []
  const runTime = next.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" })

  return (
    <div
      role="status"
      className={cn(
        "mb-4 flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs leading-relaxed",
        stale
          ? "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
          : "bg-muted/40 text-muted-foreground",
      )}
    >
      {stale
        ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        : <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
      <div className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-0.5">
        <span>
          <span className="font-medium text-foreground">Updated {ago(age)}</span>{" "}
          <span className="whitespace-nowrap">({stale ? `${fmtDate(built)}, ${built.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" })}` : fmtWhen(built)} MT)</span>
        </span>
        <span className="whitespace-nowrap">
          Next update ~{fmtWhen(next)} MT <span className="opacity-80">({until(next.getTime() - now.getTime())})</span>
        </span>
        {newest && (
          <span className="hidden whitespace-nowrap sm:inline">
            Snow readings through {fmtShort(obsThrough)}
            {behind.length > 0 && <> ({behind.length} station{behind.length > 1 ? "s" : ""} behind)</>}
          </span>
        )}
        <span className="hidden whitespace-nowrap sm:inline">Next graded forecast {fmtDate(forecast)}</span>
        {stale && (
          <span className="basis-full font-medium">
            This page is older than usual; the daily update may have failed. Check NWS and UAC for current conditions.
          </span>
        )}
      </div>
      <InfoTip label="How fresh is this data?">
        <p>
          {newest && <><strong>Snow readings through {fmtShort(obsThrough)}.</strong>{" "}</>}
          <strong>Next graded forecast {fmtDate(forecast)}.</strong>
        </p>
        {behind.length > 0 && (
          <p>Newest reading is {fmtShort(newest)}. Behind:{" "}
            {behind.map((s) => `${s.name} (${s.date ? fmtShort(s.date) : "no recent reading"})`).join(", ")}.</p>
        )}
        <p>The page rebuilds once a day, around {runTime} Mountain Time. Each run pulls the latest
          weather-model forecasts and the newest SNOTEL snow-station readings.</p>
        <p>SNOTEL readings are end-of-day, so the newest measured day is usually yesterday.</p>
        <p>The graded weekly forecast is issued and frozen on Thursdays; the daily outlook between
          Thursdays uses each morning's model runs. Scheduled runs can start a little late.</p>
      </InfoTip>
    </div>
  )
}
