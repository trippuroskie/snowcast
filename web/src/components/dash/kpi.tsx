import type { ReactNode } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { InfoTip } from "./info-tip"

/** A stat tile: label, value and unit. Any explanation sits behind the (i). */
export function Kpi({ label, value, unit, note, icon }: {
  label: string; value: ReactNode; unit?: string; note?: ReactNode; icon?: ReactNode
}) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="flex flex-col gap-1 p-4">
        <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <span>{label}</span>
          {note && <InfoTip label={`About ${label}`}>{note}</InfoTip>}
          <span className="ml-auto text-muted-foreground/70 [&_svg]:size-4">{icon}</span>
        </div>
        <div className="flex items-baseline gap-1">
          <span className="text-3xl font-semibold tracking-tight tabular-nums">{value}</span>
          {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
        </div>
      </CardContent>
    </Card>
  )
}
