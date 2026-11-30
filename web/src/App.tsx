import { ArrowLeft, Moon, Snowflake, Sun } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { TooltipProvider } from "@/components/ui/tooltip"
import { HowDiagram } from "@/components/dash/how-diagram"
import { Freshness } from "@/components/dash/freshness"
import { InfoTip } from "@/components/dash/info-tip"
import { ResortView } from "@/components/dash/resort-view"
import { loadPayload } from "@/lib/data"
import { SectionCollapseProvider, useExpandAll } from "@/lib/section-collapse"
import { UnitProvider } from "@/lib/unit-provider"
import { UnitToggle } from "@/components/dash/unit-toggle"
import { fmtDay } from "@/lib/format"
import type { Payload } from "@/types"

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
  return (
    <TooltipProvider>
      <UnitProvider slr={data.forecast.slr_range}>
        <SectionCollapseProvider><Dashboard d={data} /></SectionCollapseProvider>
      </UnitProvider>
    </TooltipProvider>
  )
}

// Old tab and six-tab hashes all land on the single page (or How).
const PAGE_ALIASES = new Set(["current", "forecast", "historical", "overview", "week", "snowpack", "record", "resort"])

function parseHash(hash: string, resorts: { resort: string }[], fallback: string) {
  const parts = hash.slice(1).split("/").filter(Boolean)
  const how = parts[0] === "how"
  const maybe = how ? parts[1] : PAGE_ALIASES.has(parts[0]) ? parts[1] : parts[0]
  const resort = resorts.some((r) => r.resort === maybe) ? maybe! : fallback
  return { how, resort }
}

function syncHash(how: boolean, resort: string) {
  window.history.replaceState(null, "", how ? "#how" : `#${resort}`)
}

function Dashboard({ d }: { d: Payload }) {
  const expandAll = useExpandAll()
  const [dark, toggle] = useTheme()
  const F = d.forecast
  const fallback = F.resorts.some((r) => r.resort === "brighton") ? "brighton" : F.resorts[0].resort
  const initial = parseHash(location.hash, F.resorts, fallback)
  const [selected, setSelectedState] = useState(initial.resort)
  const [how, setHow] = useState(initial.how)

  // Rewrite an old-style link (#forecast/brighton, #overview, #resort/alta/forecast…) once.
  useEffect(() => { syncHash(how, selected) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const go = (nextHow: boolean, resort = selected) => {
    setHow(nextHow)
    setSelectedState(resort)
    syncHash(nextHow, resort)
    if (nextHow !== how) window.scrollTo({ top: 0 })
  }
  const setSelected = (r: string) => go(how, r)

  return (
    // viewport-fit=cover lets the page run under the notch and home indicator, so every edge
    // takes its safe-area inset: sides on the root, top on the sticky header, bottom on the footer.
    <div className="min-h-screen overflow-x-clip pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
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
        <Freshness d={d} />
        {how ? (
          <div className="grid gap-4">
            <div>
              <Button variant="ghost" size="sm" className="-ml-2" onClick={() => go(false)}>
                <ArrowLeft /> Back
              </Button>
            </div>
            <HowTab d={d} resort={selected} />
          </div>
        ) : (
          <ResortView d={d} resort={selected} onResort={setSelected} />
        )}
      </main>

      <footer className="border-t">
        <div className="mx-auto max-w-7xl px-4 py-6 text-xs leading-relaxed text-muted-foreground">
          Weather data by <a className="underline" href="https://open-meteo.com/">Open-Meteo.com</a> (CC BY 4.0) ·
          ECMWF IFS and AIFS © ECMWF, CC BY 4.0 · NOAA NCEP (GFS, NBM), Environment and Climate Change Canada (GEM),
          DWD (ICON) · Snow observations: USDA NRCS SNOTEL.
          Page built {d.built}. ·{" "}
          <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => go(true)}>
            How Snowcast works
          </button>
          {" · "}
          <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={expandAll}>
            Expand all
          </button>
        </div>
      </footer>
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
