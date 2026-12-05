import { ChevronDown, Info } from "lucide-react"
import { Fragment, useCallback, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fmtShort } from "@/lib/format"
import { sourceOf, type Source } from "@/lib/models"
import { cn } from "@/lib/utils"
import type { HistoryRow, Matchups } from "@/types"
import { InfoTip } from "./info-tip"
import { ModelSheet, WhyDifferent, type Stat } from "./model-explainer"
import { ReplayTimeline } from "./track-charts"

/*
 * Who called it best: every replayed resort-week, labelled with the forecast that came closest
 * (lowest CRPS). When the top two are within CLOSE in. of water it's a close call, so dry weeks
 * where everyone said zero don't hand out random wins. Beside the win counts sits each resort's
 * average miss, because a single model often lands closest by luck and then misses badly.
 * Graded in snow water like the rest of the track record.
 */

const CLOSE = 0.05 // in. of water between the top two forecasts
const FIRST_WEEKS = 10 // weeks shown before "Show all"

const CLOSE_COLOR = "var(--muted)"

const SHORT_RESORT: Record<string, string> = {
  alta: "Alta", snowbird: "Bird", brighton: "Brtn", solitude: "Sol.", park_city: "PC",
}

type Week = Matchups["rows"][number]

/** Index into `methods` of the closest forecast, or -1 for a close call. */
function winnerOf(crps: (number | null)[]): number {
  const s = crps.map((v, k) => [k, v] as const).filter((x): x is readonly [number, number] => x[1] !== null)
    .sort((a, b) => a[1] - b[1])
  if (!s.length) return -1
  return s.length > 1 && s[1][1] - s[0][1] < CLOSE ? -1 : s[0][0]
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** How we did: who came closest each week, then (folded) our range against what fell. */
export function HowWeDid({ m, history, names, resort }: {
  m: Matchups; history: HistoryRow[]; names: Record<string, string>; resort: string
}) {
  const seasons = useMemo(() => [...new Set(m.rows.map((r) => r.season))]
    .filter((s) => m.rows.filter((r) => r.season === s).length > 20).sort(), [m])
  const [season, setSeason] = useState(seasons[seasons.length - 1] ?? "all")
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [ranges, setRanges] = useState(false)
  const resorts = Object.keys(names)
  const rows = useMemo(() => m.rows.filter((r) => season === "all" || r.season === season), [m, season])

  const summary = useMemo(() => resorts.map((key) => {
    const rs = rows.filter((r) => r.resort === key)
    const wins = new Map<number, number>()
    rs.forEach((r) => { const w = winnerOf(r.crps); wins.set(w, (wins.get(w) ?? 0) + 1) })
    const avg = m.methods.map((_, k) => mean(rs.map((r) => r.crps[k]).filter((v): v is number => v !== null)))
    let best: { k: number; v: number } | null = null
    avg.forEach((v, k) => { if (k > 0 && v !== null && (!best || v < best.v)) best = { k, v } })
    return { key, n: rs.length, wins, ours: avg[0], best: best as { k: number; v: number } | null }
  }), [rows, resorts, m.methods])

  const byKey = useMemo(() => new Map(rows.map((r) => [`${r.resort}|${r.issue}`, r])), [rows])
  const issues = useMemo(() => [...new Set(rows.map((r) => r.issue))].sort().reverse(), [rows])
  const shown = all ? issues : issues.slice(0, FIRST_WEEKS)
  const mine = history.filter((h) => h.resort === resort && (season === "all" || h.season === season))
  const inside = mine.filter((h) => h.obs >= h.q10 && h.obs <= h.q90).length
  const rangeLine = mine.length
    ? `${inside} of ${mine.length} weeks landed inside our 80% range`
    : "No replayed weeks for this resort"
  const src = (k: number) => sourceOf(m.methods[k])
  const [about, setAbout] = useState<string | null>(null)
  const pick = (method: string) => setAbout(method)
  // How each forecast leaned and missed at this resort over the chosen winters.
  const statsOf = useCallback((pool: Week[]): Stat[] => {
    const rs = pool.filter((r) => r.resort === resort)
    return m.methods.map((_, k) => {
      const both = rs.filter((r) => r.point[k] !== null && r.crps[k] !== null)
      return {
        n: both.length,
        lean: mean(both.map((r) => (r.point[k] as number) - r.obs)),
        miss: mean(both.map((r) => r.crps[k] as number)),
      }
    })
  }, [resort, m.methods])
  const stats = useMemo(() => statsOf(rows), [statsOf, rows])
  // The explainer is about each model's steady lean, so it always uses every replayed week.
  const statsAll = useMemo(() => statsOf(m.rows), [statsOf, m.rows])
  const where = `${names[resort] ?? resort}, ${season === "all" ? "both winters" : season}`

  return (
    <Card collapseId="historical-how-we-did">
      <CardHeader>
        <CardTitle className="flex items-center gap-1">
          How we did
          <InfoTip label="About how we did">
            <p>The two winters replayed week by week as if Snowcast had been running, graded against SNOTEL in inches of snow water.</p>
            <p>Each square is one resort in one week of the replayed winters, labelled with the forecast that came closest to what SNOTEL measured (lowest CRPS, in inches of water).</p>
            <p>When the top two were within {CLOSE} in. of water it's a close call (≈), so dry weeks where everyone said zero don't count as wins.</p>
            <p><strong>Count the wins, but judge by the average miss.</strong> One of six models often lands closest by luck in a given week, then misses badly the next. Snowcast is rarely the single closest but almost never far off.</p>
          </InfoTip>
        </CardTitle>
        <CardDescription>Every week of the replayed winters, against what SNOTEL measured.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <ToggleGroup type="single" variant="outline" size="sm" className="flex-wrap" value={season}
                     onValueChange={(v) => { if (v) { setSeason(v); setOpen(null); setAll(false) } }} aria-label="Season">
          {seasons.map((s) => <ToggleGroupItem key={s} value={s} className="px-2.5">{s}</ToggleGroupItem>)}
          <ToggleGroupItem value="all" className="px-2.5">All</ToggleGroupItem>
        </ToggleGroup>

        <WhyDifferent methods={m.methods} stats={statsAll} where={names[resort] ?? resort} onPick={pick} />

        <div className="grid gap-0.5">
          <h3 className="font-medium">Who called it best</h3>
          <p className="text-sm text-muted-foreground">Which forecast came closest each week. Tap a square for the numbers, or a name to learn about it.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {summary.map((s) => {
            const top = [...s.wins.entries()].filter(([k]) => k > 0).sort((a, b) => b[1] - a[1])[0]
            const order = [...m.methods.keys(), -1].filter((k) => s.wins.get(k))
            return (
              <div key={s.key} className={cn("grid gap-1.5 rounded-lg p-2.5", s.key === resort && "bg-primary/5 ring-1 ring-primary/30")}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{names[s.key]}</span>
                  <span className="text-xs text-muted-foreground tabular">
                    ours won {s.wins.get(0) ?? 0} of {s.n}{top ? ` · ${src(top[0]).short} ${top[1]}` : ""}
                  </span>
                </div>
                <div className="flex h-3 gap-px overflow-hidden rounded" role="img"
                     aria-label={order.map((k) => `${k < 0 ? "close calls" : src(k).name} ${s.wins.get(k)}`).join(", ")}>
                  {order.map((k) => (
                    <span key={k} title={`${k < 0 ? "Close calls" : src(k).name}: ${s.wins.get(k)} weeks`}
                          style={{ width: `${(100 * (s.wins.get(k) ?? 0)) / s.n}%`, background: k < 0 ? CLOSE_COLOR : src(k).color }} />
                  ))}
                </div>
                <div className="flex justify-between gap-2 rounded-md bg-muted/60 px-2 py-1 text-xs tabular">
                  <span className="font-medium text-primary">Avg miss: ours {s.ours?.toFixed(2) ?? "–"}″</span>
                  <span className="text-muted-foreground">{s.best ? `best other: ${src(s.best.k).short} ${s.best.v.toFixed(2)}″` : ""}</span>
                </div>
              </div>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {m.methods.map((key, k) => (
            <button key={key} type="button" onClick={() => pick(key)} aria-haspopup="dialog"
                    className="flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
              <span className="size-2.5 rounded-sm" style={{ background: src(k).color }} />{src(k).name}
              <Info aria-hidden="true" className="size-3 text-muted-foreground" />
            </button>
          ))}
          <span className="flex items-center gap-1.5 px-1 text-muted-foreground"><span className="size-2.5 rounded-sm" style={{ background: CLOSE_COLOR }} />Close call (≈)</span>
        </div>

        <div className="grid gap-1">
          <div className="grid grid-cols-[3.5rem_repeat(5,minmax(0,1fr))] gap-1 bg-card py-1 text-center text-xs font-medium">
            <span className="text-left font-normal text-muted-foreground">Week of</span>
            {resorts.map((k) => (
              <span key={k} className={cn(k === resort ? "text-primary" : "text-muted-foreground")}>
                <span className="sm:hidden">{SHORT_RESORT[k] ?? names[k]}</span>
                <span className="hidden sm:inline">{names[k]}</span>
              </span>
            ))}
          </div>
          {shown.map((iso) => {
            const detail = resorts.map((k) => byKey.get(`${k}|${iso}`)).find((r) => r && open === `${r.resort}|${iso}`)
            return (
              <Fragment key={iso}>
                <div className="grid grid-cols-[3.5rem_repeat(5,minmax(0,1fr))] items-center gap-1">
                  <span className="text-xs text-muted-foreground tabular">{fmtShort(iso)}</span>
                  {resorts.map((k) => {
                    const r = byKey.get(`${k}|${iso}`)
                    if (!r) return <span key={k} className="h-11 rounded-md border border-dashed" />
                    const w = winnerOf(r.crps)
                    const id = `${k}|${iso}`
                    const isOpen = open === id
                    const ours = w === 0
                    return (
                      <button key={k} type="button" aria-expanded={isOpen}
                              aria-label={`${names[k]}, week of ${fmtShort(iso)}: ${w < 0 ? "close call" : `${src(w).name} closest`}`}
                              onClick={() => setOpen(isOpen ? null : id)}
                              className={cn("h-11 rounded-md text-xs font-semibold transition-shadow focus-visible:outline-2 focus-visible:outline-ring",
                                ours ? "bg-primary text-primary-foreground" : w < 0 ? "bg-muted text-muted-foreground" : "text-foreground",
                                isOpen && "ring-2 ring-foreground ring-offset-1 ring-offset-card")}
                              style={!ours && w >= 0 ? { background: `color-mix(in oklab, ${src(w).color} 24%, transparent)` } : undefined}>
                        {w < 0 ? "≈" : src(w).short}
                      </button>
                    )
                  })}
                </div>
                {detail && <WeekDetail r={detail} m={m} name={names[detail.resort]} src={src} onPick={pick} />}
              </Fragment>
            )
          })}
          {issues.length > FIRST_WEEKS && (
            <Button variant="outline" className="mt-2 h-11" onClick={() => setAll((a) => !a)}>
              {all ? "Show fewer weeks" : `Show all ${issues.length} weeks`}
            </Button>
          )}
        </div>

        <div className="grid gap-3 border-t pt-4">
          <button type="button" aria-expanded={ranges} onClick={() => setRanges((r) => !r)}
                  className="flex min-h-11 items-center justify-between gap-3 text-left focus-visible:outline-2 focus-visible:outline-ring">
            <span className="grid gap-0.5">
              <span className="font-medium">Our range each week · {names[resort]}</span>
              <span className="text-sm text-muted-foreground tabular">{rangeLine}</span>
            </span>
            <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", ranges && "rotate-180")} />
          </button>
          {ranges && (season === "all" ? seasons : [season]).map((s) => (
            <div key={s} className="grid gap-1">
              {season === "all" && <span className="text-xs font-medium text-muted-foreground">{s}</span>}
              <ReplayTimeline history={history} names={names} resort={resort} season={s} />
            </div>
          ))}
        </div>
      </CardContent>
      <ModelSheet method={about} where={where} onClose={() => setAbout(null)}
                  stat={about ? stats[m.methods.indexOf(about)] : undefined} ours={stats[0]} />
    </Card>
  )
}

function WeekDetail({ r, m, name, src, onPick }: {
  r: Week; m: Matchups; name: string; src: (k: number) => Source; onPick: (method: string) => void
}) {
  const list = m.methods.map((_, k) => ({ k, said: r.point[k], miss: r.crps[k] }))
    .filter((x): x is { k: number; said: number; miss: number } => x.said !== null && x.miss !== null)
    .sort((a, b) => a.miss - b.miss)
  return (
    <div className="mb-1 grid gap-1.5 rounded-lg border bg-muted/40 p-3 text-sm [&>*]:max-w-md">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{name} · week of {fmtShort(r.issue)}</span>
        <span>Fell <strong className="tabular">{r.obs.toFixed(2)}″</strong></span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] text-xs text-muted-foreground">
        <span>Forecast</span><span className="text-right">said</span><span className="text-right">missed by</span>
      </div>
      {list.map((x) => (
        <div key={x.k} className={cn("grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] tabular", x.k === 0 && "font-semibold text-primary")}>
          <button type="button" onClick={() => onPick(m.methods[x.k])} aria-haspopup="dialog"
                  className="flex items-center gap-1.5 text-left underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
            <span className="size-2 rounded-sm" style={{ background: src(x.k).color }} />{src(x.k).name}
          </button>
          <span className="text-right">{x.said.toFixed(2)}″</span>
          <span className="text-right">{x.miss.toFixed(2)}″</span>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Inches of snow water. Snowcast's 80% range was {r.q10.toFixed(2)}–{r.q90.toFixed(2)}″; a range is scored with CRPS, so its miss can be above zero even when the snow lands inside it.
      </p>
    </div>
  )
}
