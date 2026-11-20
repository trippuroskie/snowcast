import { cn } from "@/lib/utils"

type Q = { q10: number; q25: number; q50: number; q75: number; q90: number }

/** The forecast range on a shared 0..max scale: 80% band, middle half, most-likely tick. */
export function RangeBar({ q, max, obs, className }: { q: Q; max: number; obs?: number; className?: string }) {
  const x = (v: number) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`
  const w = (a: number, b: number) => `${Math.max(0.8, ((b - a) / max) * 100)}%`
  const inside = obs === undefined || (obs >= q.q10 && obs <= q.q90)
  return (
    <div
      className={cn("relative h-3 w-full rounded-full bg-muted", className)}
      role="img"
      aria-label={`80% range ${q.q10.toFixed(1)} to ${q.q90.toFixed(1)} inches of water, most likely ${q.q50.toFixed(1)}`}
    >
      <div className="absolute inset-y-0 rounded-full bg-band-80" style={{ left: x(q.q10), width: w(q.q10, q.q90) }} />
      <div className="absolute inset-y-[3px] rounded-full bg-band-50" style={{ left: x(q.q25), width: w(q.q25, q.q75) }} />
      <div
        className="absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded-full bg-foreground"
        style={{ left: x(q.q50) }}
      />
      {obs !== undefined && (
        <div
          className={cn(
            "absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card",
            inside ? "bg-viz-1" : "bg-viz-2",
          )}
          style={{ left: x(obs) }}
        />
      )}
    </div>
  )
}

export function RangeLegend({ withObs = false }: { withObs?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-5 rounded-full bg-band-80" />80% range</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-5 rounded-full bg-band-50" />middle half</span>
      <span className="flex items-center gap-1.5"><span className="h-3 w-[3px] rounded-full bg-foreground" />most likely</span>
      {withObs && (
        <>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-viz-1" />fell, inside range</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-viz-2" />fell, outside</span>
        </>
      )}
    </div>
  )
}
