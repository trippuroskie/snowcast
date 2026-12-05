import { ChevronDown } from "lucide-react"
import { useState } from "react"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { leanText, sourceOf } from "@/lib/models"
import { cn } from "@/lib/utils"

/** Per forecast, at one resort over the chosen winters: average of said minus fell, and average miss (CRPS). */
export type Stat = { lean: number | null; miss: number | null; n: number }

/** The card that slides up when a forecast's name is tapped. */
export function ModelSheet({ method, stat, ours, where, onClose }: {
  method: string | null; stat?: Stat; ours?: Stat; where: string; onClose: () => void
}) {
  const s = method ? sourceOf(method) : null
  const isOurs = method === "emos"
  return (
    <Sheet open={!!s} onOpenChange={(o) => { if (!o) onClose() }}>
      {s && (
        <SheetContent>
          <div className="flex items-center gap-3 pr-8">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg text-xs font-bold"
                  style={{ background: isOurs ? s.color : `color-mix(in oklab, ${s.color} 24%, transparent)`, color: isOurs ? "var(--primary-foreground)" : undefined }}>
              {s.short}
            </span>
            <div className="grid gap-0.5">
              <SheetTitle className="text-lg font-semibold leading-tight">{s.name}</SheetTitle>
              <span className="text-xs text-muted-foreground">{[s.full, s.who].filter(Boolean).join(" · ")}</span>
            </div>
          </div>
          <SheetDescription className="text-[15px] leading-relaxed text-foreground">{s.line}</SheetDescription>
          <dl className="grid grid-cols-3 gap-2">
            <Fact label="How it works" value={s.kind} />
            <Fact label="Square size" value={s.grid ?? (isOurs ? "Each pillow" : "–")} />
            <Fact label="Gives a range" value={s.range ? "Yes" : "No"} />
          </dl>
          {stat && stat.n > 0 && (
            <div className="grid gap-1.5 border-t pt-3 text-sm">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">At {where}</span>
              {stat.lean !== null && <span>Leans: {leanText(stat.lean)}</span>}
              {stat.miss !== null && (
                <span className="tabular">
                  Average miss <strong>{stat.miss.toFixed(2)}″</strong>
                  {!isOurs && ours?.miss != null && <> · Snowcast <strong className="text-primary">{ours.miss.toFixed(2)}″</strong></>}
                </span>
              )}
            </div>
          )}
        </SheetContent>
      )}
    </Sheet>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5 rounded-lg bg-muted px-2.5 py-2">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="text-sm font-semibold">{value}</dd>
    </div>
  )
}

// Coarsest squares first, so the lean lines up with how much of the mountain each model sees.
const BY_GRID = ["ecmwf_ifs025", "ecmwf_aifs025_single", "gfs_seamless", "gem_seamless", "ncep_nbm_conus", "emos"]

/** Why the raw models come up short in the Wasatch, and what Snowcast does about it. Folded by default. */
export function WhyDifferent({ methods, stats, where, onPick }: {
  methods: string[]; stats: Stat[]; where: string; onPick: (method: string) => void
}) {
  const [open, setOpen] = useState(false)
  const rows = BY_GRID.map((key) => ({ key, k: methods.indexOf(key) }))
    .filter((r) => r.k >= 0 && stats[r.k]?.lean != null)
    .map((r) => ({ ...r, s: sourceOf(r.key), lean: stats[r.k].lean as number }))
  const raw = rows.filter((r) => r.key !== "emos")
  const short = raw.filter((r) => r.lean <= -0.1).length
  const teaser = !raw.length ? "How the forecasts differ, and what Snowcast does about it."
    : short > raw.length / 2 ? `Most models say too little at ${where}. Snowcast corrects for it.`
    : `At ${where} the models lean less. Snowcast still corrects them and adds a range.`
  const scale = Math.max(0.5, ...rows.map((r) => Math.abs(r.lean)))

  return (
    <div className="grid gap-4 rounded-xl bg-muted/50 p-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
              className="flex min-h-11 items-center justify-between gap-3 text-left focus-visible:outline-2 focus-visible:outline-ring">
        <span className="grid gap-0.5">
          <span className="font-medium">Why Snowcast is different</span>
          <span className="text-sm text-muted-foreground">{teaser}</span>
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="grid gap-5 text-sm leading-relaxed md:grid-cols-2">
          <figure className="grid content-start gap-3">
            <figcaption className="font-medium">What a model "sees" of the mountains</figcaption>
            <Mountain />
            <ul className="grid gap-1.5 text-xs">
              <GridKey color="var(--chart-5)" size="25 km squares" who="ECMWF IFS and AIFS" note="one low block" />
              <GridKey color="var(--s4)" size="13 km" who="GFS" note="a few steps" />
              <GridKey color="var(--s3)" size="2.5 km" who="NBM, GEM's first days" note="close to the real ridge" />
            </ul>
            <p>
              Snow piles up where air is forced up a steep slope. A model that thinks the mountain is lower and gentler
              squeezes out less, so the coarsest models tend to come up short, most of all at Alta and Snowbird.
            </p>
          </figure>

          <div className="grid content-start gap-5">
            {rows.length > 0 && (
              <div className="grid gap-2">
                <div className="grid gap-0.5">
                  <span className="font-medium">How far each one leans at {where}</span>
                  <span className="text-xs text-muted-foreground">Average of what it said minus what fell, inches of water a week, both winters. Tap a name for more.</span>
                </div>
                {rows.map((r) => {
                  const w = Math.min(50, (Math.abs(r.lean) / scale) * 50)
                  return (
                    <div key={r.key} className="grid grid-cols-[6.5rem_1fr_3.25rem] items-center gap-2">
                      <button type="button" onClick={() => onPick(r.key)}
                              className={cn("grid min-h-9 text-left leading-tight underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring", r.key === "emos" && "font-semibold text-primary")}>
                        {r.s.name}<span className="text-[11px] font-normal text-muted-foreground">{r.s.grid ?? "corrected"}</span>
                      </button>
                      <div className="relative h-3" aria-hidden="true">
                        <span className="absolute inset-y-[-3px] left-1/2 w-px bg-muted-foreground/50" />
                        <span className="absolute inset-y-0 rounded" style={{ background: r.s.color, ...(r.lean < 0 ? { right: "50%" } : { left: "50%" }), width: `${Math.max(w, 1)}%` }} />
                      </div>
                      <span className={cn("text-right tabular", r.key === "emos" && "font-semibold")}>{r.lean > 0 ? "+" : ""}{r.lean.toFixed(2)}″</span>
                    </div>
                  )
                })}
                <div className="grid grid-cols-[6.5rem_1fr_3.25rem] gap-2 text-[11px] text-muted-foreground">
                  <span /><span className="flex justify-between"><span>too little</span><span>too much</span></span><span />
                </div>
              </div>
            )}

            <ol className="grid gap-3">
              <Step n={1} title="Listens to all of them.">No single model wins every week, so it starts from what they say together.</Step>
              <Step n={2} title="Corrects each resort's lean.">It learned from past SNOTEL weeks how far the models run short or long at each resort, and scales them to match.</Step>
              <Step n={3} title="Gives a range, not one number.">Wider when the models disagree, so you can tell a sure storm from a maybe.</Step>
            </ol>
          </div>
        </div>
      )}
    </div>
  )
}

function GridKey({ color, size, who, note }: { color: string; size: string; who: string; note: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className="h-0.5 w-5 shrink-0 rounded" style={{ background: color }} />
      <span><strong className="font-medium">{size}</strong> ({who}): {note}</span>
    </li>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: string }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">{n}</span>
      <span><strong className="font-medium">{title}</strong> {children}</span>
    </li>
  )
}

/** A sketch, not a survey: one ridge profile drawn at three grid sizes. */
function Mountain() {
  return (
    <svg viewBox="0 0 340 190" role="img" className="h-auto w-full max-w-md"
         aria-label="Sketch of a mountain ridge. On 25 km squares it becomes one low block, on 13 km squares a few steps, and on 2.5 km squares it follows the peaks closely.">
      <path d="M0 170 L30 160 L60 140 L85 95 L105 70 L120 40 L135 62 L150 30 L170 58 L190 45 L210 80 L235 110 L260 128 L290 150 L340 165 L340 180 L0 180 Z"
            fill="var(--muted)" stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeWidth={1.5} />
      <path d="M0 166 H22 V152 H45 V128 H68 V92 H90 V68 H112 V46 H135 V42 H158 V52 H180 V56 H202 V86 H225 V112 H248 V128 H270 V146 H292 V158 H340"
            fill="none" stroke="var(--s3)" strokeWidth={2} />
      <path d="M0 162 H57 V120 H113 V70 H170 V74 H227 V118 H283 V156 H340" fill="none" stroke="var(--s4)" strokeWidth={2} />
      <path d="M0 150 H113 V100 H227 V150 H340" fill="none" stroke="var(--chart-5)" strokeWidth={2.5} />
      <text x="4" y="188" fontSize="9" fill="var(--muted-foreground)">Valley</text>
      <text x="336" y="188" fontSize="9" fill="var(--muted-foreground)" textAnchor="end">Back side</text>
      <text x="150" y="22" fontSize="9" fill="var(--muted-foreground)" textAnchor="middle">Sketch, not to scale</text>
    </svg>
  )
}
