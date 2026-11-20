import { Info } from "lucide-react"
import type { ReactNode } from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

/** Secondary explanation tucked behind an (i): opens on click or tap, so it works on phones too. */
export function InfoTip({ children, label = "More information", className }: {
  children: ReactNode; label?: string; className?: string
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label}
                className={cn("inline-grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring", className)}>
          <Info className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="grid gap-2 text-xs leading-relaxed text-muted-foreground [&_strong]:font-medium [&_strong]:text-foreground">
        {children}
      </PopoverContent>
    </Popover>
  )
}
