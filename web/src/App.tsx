import {
  ArrowLeft, CalendarDays, CheckCircle2, Gauge, History, Lock, Moon, Snowflake, Sun, Target,
  TrendingDown, TriangleAlert, type LucideIcon,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Kpi } from "@/components/dash/kpi"
import { RangeBar, RangeLegend } from "@/components/dash/range-bar"
import { ResortTable } from "@/components/dash/resort-table"
import { HowDiagram } from "@/components/dash/how-diagram"
import { InfoTip } from "@/components/dash/info-tip"
import { ModelOutlook } from "@/components/dash/model-outlook"
import { ResortGrid } from "@/components/dash/resort-grid"
import { ResortView } from "@/components/dash/resort-view"
import { SnowpackHistory } from "@/components/dash/snowpack-history"
import { ForecastVsObserved, Leaderboard, ReplayTimeline, ResortErrors } from "@/components/dash/track-charts"
import { loadPayload } from "@/lib/data"
import { UnitProvider } from "@/lib/unit-provider"
import { UnitToggle } from "@/components/dash/unit-toggle"
import { fmtDay, pct } from "@/lib/format"
import { isOk, type Payload } from "@/types"

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"))
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark)
    try { localStorage.setItem("snowcast-theme", dark ? "dark" : "light") } catch { /* private mode */ }
  }, [dark])
  return [dark, () => setDark((d) => !d)] as const
}

export default function App() {
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { loadPayload().then(setData).catch((e) => setError(String(e.message ?? e))) }, [])
  if (error) return <div className="p-8 text-sm text-destructive">{error}</div>
  if (!data) return <div className="p-8 text-sm text-muted-foreground">Loading…</div>
  return <TooltipProvider><UnitProvider slr={data.forecast.slr_range}><Dashboard d={data} /></UnitProvider></TooltipProvider>
}

type Tab = "current" | "forecast" | "historical" | "how"
const VIEWS = ["current", "forecast", "historical"] as const
// Links from before the three tabs land on the tab that now holds that content.
const LEGACY: Record<string, Tab> = { overview: "current", week: "forecast", snowpack: "historical", record: "historical" }

function tabFromHash(hashTab: string, hashView: string | undefined): Tab {
  if (hashTab === "resort") return VIEWS.find((v) => v === hashView) ?? "current"
  if (hashTab === "how" || VIEWS.some((v) => v === hashTab)) return hashTab as Tab
  return LEGACY[hashTab] ?? "current"
}

function Dashboard({ d }: { d: Payload }) {
  const [dark, toggle] = useTheme()
  const F = d.forecast
  // The URL hash holds the view: #tab/resort, so any view can be shared.
  const [hashTab, hashResort, hashView] = location.hash.slice(1).split("/")
  const [selected, setSelectedState] = useState(() =>
    F.resorts.some((r) => r.resort === hashResort)
      ? hashResort
      : F.resorts.some((r) => r.resort === "brighton") ? "brighton" : F.resorts[0].resort)
  const names = useMemo(() => Object.fromEntries(F.resorts.map((r) => [r.resort, r.name])), [F.resorts])
  const [tab, setTab] = useState<Tab>(() => tabFromHash(hashTab, hashView))
  const syncHash = (t: string, r: string) => window.history.replaceState(null, "", `#${t}/${r}`)
  // Rewrite an old-style link (#overview, #resort/alta/forecast…) to the new form once.
  useEffect(() => { syncHash(tab, selected) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const changeTab = (t: string) => { setTab(t as Tab); syncHash(t, selected); window.scrollTo({ top: 0 }) }
  const setSelected = (r: string) => { setSelectedState(r); syncHash(tab, r) }
  // The daily outlook when there is one; otherwise the frozen weekly forecast.
  const src = d.outlook ?? F
  const srcMax = Math.max(1, ...src.resorts.filter(isOk).map((r) => r.q90)) * 1.08

  return (
    // viewport-fit=cover lets the page run under the notch and home indicator, so every edge
    // takes its safe-area inset: sides on the root, top on the sticky header, bottom on the tab bar.
    <div className="min-h-screen overflow-x-clip pr-[env(safe-area-inset-right)] pb-[calc(4rem+env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] sm:pb-[env(safe-area-inset-bottom)]">
      <header className="sticky top-0 z-20 border-b bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Snowflake className="size-4.5" />
            </div>
            <div className="leading-tight">
              <div className="font-semibold tracking-tight">Snowcast</div>
              <div className="hidden text-xs text-muted-foreground sm:block">Wasatch weekly snow</div>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
            <span className="hidden sm:inline">Not an official forecast</span>
            <InfoTip label="About this site">
              <p><strong>Not an avalanche or official forecast.</strong> Use{" "}
                <a className="underline underline-offset-2" href="https://www.weather.gov/slc/">NWS Salt Lake City</a> and the{" "}
                <a className="underline underline-offset-2" href="https://utahavalanchecenter.org/">Utah Avalanche Center</a>.</p>
              <p>Snowcast forecasts new snow water at each resort's SNOTEL station. The graded weekly forecast was issued {fmtDay(F.issued)} for {fmtDay(F.week_start)} – {fmtDay(F.week_end)}.</p>
            </InfoTip>
          </div>
          <UnitToggle />
          <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle dark mode">
            {dark ? <Sun /> : <Moon />}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        <Tabs value={tab} onValueChange={changeTab} className="gap-6">
          {/* Wider screens: tabs at the top. Phones use the bar at the bottom instead. */}
          <div className="hidden flex-wrap items-center justify-between gap-3 sm:flex">
            <TabsList className="max-w-full justify-start overflow-x-auto overflow-y-hidden">
              {TABS.map((t) => <TabsTrigger key={t.value} value={t.value} className="px-4">{t.label}</TabsTrigger>)}
            </TabsList>
          </div>

          {tab === "how" ? (
            <TabsContent value="how" className="grid gap-4">
              <div>
                <Button variant="ghost" size="sm" className="-ml-2" onClick={() => changeTab("current")}>
                  <ArrowLeft /> Back
                </Button>
              </div>
              <HowTab d={d} resort={selected} />
            </TabsContent>
          ) : (
            <ResortView d={d} resort={selected} onResort={setSelected} view={tab} onView={changeTab}>
              {tab === "current" && (
                <Card className="gap-2 pb-2">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-1">
                      All resorts
                      <InfoTip label="About this table">
                        <p>Snowpack is snow water at each resort's SNOTEL station, with the same date last winter.</p>
                        <p><strong>{d.outlook ? "Next 7 days" : "This week"}</strong>: most likely new snow; the bar shows the 80% range.</p>
                      </InfoTip>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="px-2 sm:px-4"><ResortGrid d={d} src={src} selected={selected} onSelect={setSelected} /></CardContent>
                </Card>
              )}
              {tab === "forecast" && (
                <>
                  <Card>
                    <CardHeader>
                      <CardTitle>All resorts · {src === d.outlook ? "next 7 days" : "this week"}</CardTitle>
                      <CardDescription>
                        {fmtDay(src.week_start)} – {fmtDay(src.week_end)}. Forecast and graded as water at each SNOTEL station; snow is an estimate.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-3">
                      <ResortTable resorts={src.resorts} selected={selected} onSelect={setSelected} max={srcMax} />
                      <RangeLegend />
                    </CardContent>
                  </Card>
                  <ModelOutlook d={d} resort={selected} />
                </>
              )}
              {tab === "historical" && (
                <>
                  <SnowpackHistory d={d} resort={selected} />
                  <h2 className="mt-4 text-lg font-semibold tracking-tight">All resorts · how the forecasts have done</h2>
                  <RecordTab d={d} names={names} />
                </>
              )}
            </ResortView>
          )}
        </Tabs>
      </main>

      <BottomNav tab={tab} onTab={changeTab} />

      <footer className="border-t">
        <div className="mx-auto max-w-7xl px-4 py-6 text-xs leading-relaxed text-muted-foreground">
          Weather data by <a className="underline" href="https://open-meteo.com/">Open-Meteo.com</a> (CC BY 4.0) ·
          ECMWF IFS and AIFS © ECMWF, CC BY 4.0 · NOAA NCEP (GFS, NBM), Environment and Climate Change Canada (GEM),
          DWD (ICON) · Snow observations: USDA NRCS SNOTEL.
          Page built {d.built}. ·{" "}
          <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => changeTab("how")}>
            How Snowcast works
          </button>
        </div>
      </footer>
    </div>
  )
}

function RecordTab({ d, names }: { d: Payload; names: Record<string, string> }) {
  const em = d.leaderboard.find((r) => r.key === "emos")
  const nbm = d.leaderboard.find((r) => r.key === "ncep_nbm_conus")
  const C = d.calibration
  const issues = [...new Set(d.history.map((h) => h.issue))].slice(-4)
  const recent = d.history.filter((h) => issues.includes(h.issue)).reverse()
  const named = d.history.map((h) => ({ ...h, resort: names[h.resort] ?? h.resort }))
  return (
    <>
      <p className="text-sm text-muted-foreground">
        The track record is in <strong className="font-medium text-foreground">inches of water</strong>, whatever the Snow / Water setting:
        it's what the snow stations measure, so forecasts and results are compared like for like.
      </p>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Average weekly error" icon={<Gauge />} value={em ? `${em.crps.toFixed(2)}″` : "–"} unit="water"
             note="CRPS per resort-week; lower is better" />
        <Kpi label="Less error than NWS NBM" icon={<TrendingDown />} value={em && nbm ? pct(1 - em.crps / nbm.crps) : "–"}
             note={`Same ${em?.n ?? ""} resort-weeks`} />
        <Kpi label="Range held" icon={<Target />} value={pct(C.inside)} note={`Promised ${pct(C.promised)} over ${C.weeks} weeks`} />
        <Kpi label="Published & graded" icon={<Lock />} value={d.published.length} unit="resort-weeks"
             note={d.published.length ? "Frozen Thursday forecasts" : "First grades after this week ends"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Every method, replayed</CardTitle>
            <CardDescription>Average weekly error on winters each method hadn't seen. Snowcast ships EMOS.</CardDescription>
          </CardHeader>
          <CardContent><Leaderboard rows={d.leaderboard} /></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>By resort</CardTitle>
            <CardDescription>Snowcast against the National Weather Service's NBM, same weeks.</CardDescription>
          </CardHeader>
          <CardContent><ResortErrors rows={d.by_resort} /></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Week by week</CardTitle>
          <CardDescription>
            The forecast range for every replayed week, and what the snow station measured. About 8 dots in 10 should land in the light band.
          </CardDescription>
        </CardHeader>
        <CardContent><ReplayTimeline history={d.history} names={names} /></CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Forecast vs what fell</CardTitle>
            <CardDescription>All {d.history.length} replayed resort-weeks. Dots on the dashed line were exactly right.</CardDescription>
          </CardHeader>
          <CardContent><ForecastVsObserved history={named} /></CardContent>
        </Card>
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Latest weeks</CardTitle>
            <CardDescription>Published forecasts are graded once their week ends; replayed weeks fill in until then.</CardDescription>
            <CardAction><Badge variant="secondary">{d.published.length} published</Badge></CardAction>
          </CardHeader>
          <CardContent className="grid gap-3">
            <WeeksTable rows={d.published.length ? d.published : recent.map((h) => ({ ...h, resort: names[h.resort] }))} />
            <RangeLegend withObs />
          </CardContent>
        </Card>
      </div>
    </>
  )
}

function WeeksTable({ rows }: { rows: { issue: string; resort: string; q10: number; q50: number; q90: number; obs: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.q90, r.obs))) * 1.05
  return (
    <div className="max-h-[360px] overflow-auto">
      <Table>
        <TableHeader className="sticky top-0 bg-card">
          <TableRow className="hover:bg-transparent">
            <TableHead>Week of</TableHead>
            <TableHead>Resort</TableHead>
            <TableHead className="text-right">Forecast</TableHead>
            <TableHead className="w-[32%] max-sm:min-w-36">Range and result</TableHead>
            <TableHead className="text-right">Fell</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const inside = r.obs >= r.q10 && r.obs <= r.q90
            return (
              <TableRow key={r.issue + r.resort}>
                <TableCell className="text-muted-foreground">{fmtDay(r.issue)}</TableCell>
                <TableCell className="font-medium">{r.resort}</TableCell>
                <TableCell className="text-right font-mono tabular">{r.q50.toFixed(2)}</TableCell>
                <TableCell>
                  <RangeBar q={{ ...r, q25: r.q50, q75: r.q50 }} max={max} obs={r.obs} />
                </TableCell>
                <TableCell className="text-right">
                  <span className="font-mono tabular">{r.obs.toFixed(2)}</span>
                  {inside
                    ? <CheckCircle2 className="ml-1.5 inline size-3.5 text-viz-1" aria-label="inside range" />
                    : <TriangleAlert className="ml-1.5 inline size-3.5 text-viz-2" aria-label="outside range" />}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

const TERMS = [
  ["Snow water (SWE)", "How much water the new snow holds if melted. Ten to fifteen inches of fresh Wasatch snow is about one inch of water."],
  ["SNOTEL", "Automated USDA snow stations. A pillow weighs the snowpack every day; the rise is the new snow's water."],
  ["80% range", "The forecast says 8 weeks in 10 should land between these two numbers. The track record checks that it does."],
  ["CRPS (average error)", "How far off a range forecast was, in inches of water. It rewards being close and being honestly confident."],
  ["Replayed winters", "Each past winter was forecast by a model trained only on the other winters, so it never saw the answer."],
  ["NBM", "The National Weather Service's National Blend of Models, the baseline Snowcast has to beat."],
]

function HowTab({ d, resort }: { d: Payload; resort: string }) {
  return (
    <>
      <HowDiagram d={d} resort={resort} />
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader><CardTitle>Words on this page</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {TERMS.map(([t, def]) => (
                <div key={t}>
                  <dt className="text-sm font-medium">{t}</dt>
                  <dd className="text-sm leading-relaxed text-muted-foreground">{def}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card className="lg:col-span-4">
          <CardHeader><CardTitle>Limits</CardTitle></CardHeader>
          <CardContent className="grid gap-3 text-sm leading-relaxed text-muted-foreground">
            <p>Forecasts are for the snow station, not the whole mountain. Snow can vary a lot over short distances in the Wasatch.</p>
            <p>Solitude is graded at Mill-D North, a station in the same canyon rather than on the hill.</p>
            <p>The track record covers {d.calibration.weeks} replayed resort-weeks from two winters. That's enough to beat NBM reliably, not to judge rare big storms.</p>
          </CardContent>
        </Card>
      </div>
    </>
  )
}

const TABS: { value: Tab; label: string; icon: LucideIcon }[] = [
  { value: "current", label: "Current", icon: Snowflake },
  { value: "forecast", label: "Forecast", icon: CalendarDays },
  { value: "historical", label: "Historical", icon: History },
]

/** Phones: a fixed tab bar along the bottom, like a native app. */
function BottomNav({ tab, onTab }: { tab: string; onTab: (t: string) => void }) {
  return (
    <nav aria-label="Sections"
         className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur sm:hidden">
      <div className="grid grid-cols-3">
        {TABS.map((t) => {
          const on = t.value === tab
          return (
            <button key={t.value} type="button" onClick={() => onTab(t.value)} aria-current={on ? "page" : undefined}
                    className={cn("flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                      on ? "text-primary" : "text-muted-foreground active:text-foreground")}>
              <span className={cn("grid h-7 w-12 place-items-center rounded-full transition-colors", on && "bg-primary/15")}>
                <t.icon className="size-5" strokeWidth={on ? 2.25 : 1.75} />
              </span>
              {t.label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
