import { Activity, ArrowRight, CloudSnow, Lock, RotateCcw, Sigma, SlidersHorizontal, type LucideIcon } from "lucide-react"
import { Fragment } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { fmtDay } from "@/lib/format"
import { cn } from "@/lib/utils"
import { isOk, type Payload } from "@/types"

type Step = { icon: LucideIcon; title: string; body: string; example?: string; phase: 0 | 1 | 2 }

const PHASES = [
  { label: "Thursday morning", tone: "bg-[var(--s1)]" },
  { label: "Friday to Thursday", tone: "bg-[var(--s3)]" },
  { label: "The Friday after", tone: "bg-[var(--s4)]" },
]

/** The forecast's life as a left-to-right flow, filled with this week's numbers for one resort. */
export function HowDiagram({ d, resort }: { d: Payload; resort: string }) {
  const F = d.forecast
  const r = F.resorts.find((x) => x.resort === resort) ?? F.resorts[0]
  const raw = Object.values(r.models_in).filter((v): v is number => v !== null)
  const ok = isOk(r)
  const steps: Step[] = [
    {
      icon: CloudSnow, title: "Six weather models", phase: 0,
      body: "NBM, GFS, ECMWF IFS and AIFS, GEM and ICON forecast the week's precipitation at the station.",
      example: raw.length ? `${r.name}: ${Math.min(...raw).toFixed(1)}–${Math.max(...raw).toFixed(1)} in` : undefined,
    },
    {
      icon: SlidersHorizontal, title: "Average them", phase: 0,
      body: "The models are combined, and how much they disagree is kept as a signal of uncertainty.",
      example: ok ? `Average ${r.ens_mean.toFixed(1)} in` : undefined,
    },
    {
      icon: Sigma, title: "Correct and add a range", phase: 0,
      body: "EMOS scales for each resort's known bias (models run dry at Alta and Snowbird) and fits a spread, wider when models disagree.",
      example: ok ? `Likely ${r.q50.toFixed(1)} in, 80%: ${r.q10.toFixed(1)}–${r.q90.toFixed(1)}` : undefined,
    },
    {
      icon: Lock, title: "Freeze and publish", phase: 0,
      body: "Saved once and never edited, so the record can't be improved after the fact.",
      example: `Issued ${fmtDay(F.issued)}`,
    },
    {
      icon: Activity, title: "Grade against SNOTEL", phase: 2,
      body: "The snow pillow's measured water for the week is compared with the frozen forecast.",
      example: `This week graded ${fmtDay(nextDay(F.week_end))}`,
    },
  ]

  return (
    <Card>
      <CardHeader>
        <CardTitle>How a forecast is made</CardTitle>
        <CardDescription>
          One week's forecast from start to finish, with this week's numbers for {r.name}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
          {PHASES.map((p) => (
            <span key={p.label} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-full", p.tone)} />{p.label}</span>
          ))}
        </div>

        <ol className="flex flex-col items-stretch gap-2 lg:flex-row lg:items-stretch">
          {steps.map((s, i) => (
            <Fragment key={s.title}>
              {i === 4 && <WeekNode d={d} />}
              {i === 4 && <Arrow />}
              <li className="relative flex flex-1 flex-col gap-2 rounded-xl border bg-card p-3.5 lg:min-w-0">
                <span className={cn("absolute inset-x-3.5 top-0 h-0.5 rounded-full", PHASES[s.phase].tone)} />
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-primary"><s.icon className="size-4" /></span>
                  <span className="text-sm font-medium leading-tight">{s.title}</span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{s.body}</p>
                {s.example && (
                  <span className="mt-auto w-fit rounded-md bg-muted px-2 py-1 text-xs font-medium tabular-nums">{s.example}</span>
                )}
              </li>
              {i < steps.length - 1 && <Arrow />}
            </Fragment>
          ))}
        </ol>

        <div className="flex items-start gap-2.5 rounded-xl border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">
          <RotateCcw className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            <span className="font-medium text-foreground">The loop.</span> Every graded week joins the training data, so
            the correction and the range are refit on all scored weeks before the next Thursday's forecast. Meanwhile the
            page refreshes every morning with the latest SNOTEL readings and a new outlook for the next 7 days, which the front page shows.
          </span>
        </div>
      </CardContent>
    </Card>
  )
}

function WeekNode({ d }: { d: Payload }) {
  const F = d.forecast
  return (
    <li className="relative flex flex-col justify-center gap-1 rounded-xl border border-dashed bg-muted/40 p-3.5 lg:w-36 lg:shrink-0">
      <span className="absolute inset-x-3.5 top-0 h-0.5 rounded-full bg-[var(--s3)]" />
      <span className="text-sm font-medium">The week happens</span>
      <span className="text-xs leading-relaxed text-muted-foreground">
        {fmtDay(F.week_start)} – {fmtDay(F.week_end)}. Stations record the snow each day.
      </span>
    </li>
  )
}

function Arrow() {
  return (
    <li aria-hidden className="grid place-items-center text-muted-foreground/60">
      <ArrowRight className="size-4 rotate-90 lg:rotate-0" />
    </li>
  )
}

function nextDay(iso: string) {
  const [y, m, day] = iso.split("-").map(Number)
  const t = new Date(Date.UTC(y, m - 1, day + 1))
  return t.toISOString().slice(0, 10)
}
