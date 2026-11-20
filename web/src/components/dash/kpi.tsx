import type { ReactNode } from "react"
import { Card, CardContent } from "@/components/ui/card"

export function Kpi({ label, value, unit, note, icon }: {
  label: string; value: ReactNode; unit?: string; note?: ReactNode; icon?: ReactNode
}) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="flex flex-col gap-1 p-4">
        <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
          <span>{label}</span>
          <span className="text-muted-foreground/70 [&_svg]:size-4">{icon}</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono text-2xl font-semibold tracking-tight tabular">{value}</span>
          {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
        </div>
        {note && <div className="text-xs leading-snug text-muted-foreground">{note}</div>}
      </CardContent>
    </Card>
  )
}
