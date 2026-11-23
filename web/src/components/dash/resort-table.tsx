import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { inches, pct } from "@/lib/format"
import { thresholdLabel, useFmt, useUnit } from "@/lib/units"
import { cn } from "@/lib/utils"
import { isOk, type Resort } from "@/types"
import { RangeBar } from "./range-bar"

export function ResortTable({ resorts, selected, onSelect, max }: {
  resorts: Resort[]; selected: string; onSelect: (k: string) => void; max: number
}) {
  const fmt = useFmt()
  const { slr } = useUnit()
  return (
    <Table className="max-sm:[&_tr[data-state=selected]>*:first-child]:bg-accent">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Resort</TableHead>
          <TableHead className="text-right">Most likely</TableHead>
          <TableHead className="w-[34%] max-sm:min-w-36">80% range</TableHead>
          <TableHead className="text-right">{thresholdLabel(fmt, 1, slr)} {fmt.noun}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {resorts.map((r) => (
          <TableRow
            key={r.resort}
            data-state={r.resort === selected ? "selected" : undefined}
            className="cursor-pointer data-[state=selected]:bg-accent"
            onClick={() => onSelect(r.resort)}
          >
            <TableCell className="py-2.5">
              <div className="flex items-center gap-2">
                <span className={cn("size-2 rounded-full", r.resort === selected ? "bg-viz-1" : "bg-viz-muted")} />
                <div>
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">{r.station}{r.proxy ? " (proxy)" : ""}</div>
                </div>
              </div>
            </TableCell>
            {isOk(r) ? (
              <>
                <TableCell className="text-right">
                  {fmt.unit === "snow" ? (
                    <>
                      <div className="font-mono font-semibold tabular">{r.snow_in[0]}–{r.snow_in[1]}″</div>
                      <div className="text-xs text-muted-foreground tabular">{inches(r.q50, 2)} water</div>
                    </>
                  ) : (
                    <>
                      <div className="font-mono font-semibold tabular">{inches(r.q50)}</div>
                      <div className="text-xs text-muted-foreground tabular">≈{r.snow_in[0]}–{r.snow_in[1]}″ snow</div>
                    </>
                  )}
                </TableCell>
                <TableCell>
                  <RangeBar q={r} max={max} />
                  <div className="mt-1 text-center font-mono text-[11px] text-muted-foreground tabular">
                    {fmt.range(r.q10, r.q90)}
                  </div>
                </TableCell>
                <TableCell className="text-right font-mono tabular">{pct(r.p_over_1)}</TableCell>
              </>
            ) : (
              <TableCell colSpan={3} className="text-sm whitespace-normal text-muted-foreground">{r.reason}</TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
