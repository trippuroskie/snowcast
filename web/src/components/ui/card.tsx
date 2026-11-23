import { ChevronDown } from "lucide-react"
import * as React from "react"
import { useSectionCollapse } from "@/lib/section-collapse"
import { cn } from "@/lib/utils"

const CardCollapseContext = React.createContext<{
  id: string
  collapsed: boolean
  toggle: () => void
} | null>(null)

function Card({
  className,
  size = "default",
  collapseId,
  ...props
}: React.ComponentProps<"div"> & { size?: "default" | "sm"; collapseId?: string }) {
  const { enabled, collapsed, toggle } = useSectionCollapse(collapseId)
  const collapse = enabled && collapseId ? { id: collapseId, collapsed, toggle } : null
  return (
    <CardCollapseContext.Provider value={collapse}>
      <div
        id={collapseId ? `section-${collapseId}` : undefined}
        data-slot="card"
        data-size={size}
        data-collapsed={collapse?.collapsed ? "true" : undefined}
        className={cn(
          "group/card flex flex-col gap-(--card-spacing) overflow-hidden rounded-xl bg-card py-(--card-spacing) text-sm text-card-foreground ring-1 ring-foreground/10 [--card-spacing:--spacing(4)] has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:[--card-spacing:--spacing(3)] data-[size=sm]:has-data-[slot=card-footer]:pb-0 *:[img:first-child]:rounded-t-xl *:[img:last-child]:rounded-b-xl",
          collapse?.collapsed && "gap-0 py-0",
          className
        )}
        {...props}
      />
    </CardCollapseContext.Provider>
  )
}

function isCardTitle(child: React.ReactNode) {
  return React.isValidElement(child) && child.type === CardTitle
}

function CardHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  const c = React.useContext(CardCollapseContext)
  const body = c?.collapsed ? React.Children.toArray(children).filter(isCardTitle) : children
  return (
    <div
      data-slot="card-header"
      className={cn(
        "group/card-header @container/card-header grid auto-rows-min items-start gap-1 rounded-t-xl px-(--card-spacing) has-data-[slot=card-description]:grid-rows-[auto_auto] [.border-b]:pb-(--card-spacing)",
        // Without a collapse control, actions go in a second column on wider screens.
        !c && "sm:has-data-[slot=card-action]:grid-cols-[1fr_auto]",
        // With a collapse control: title | chevron, and on sm an actions column in the middle.
        c && "grid-cols-[minmax(0,1fr)_auto] items-center",
        c && !c.collapsed && "sm:has-data-[slot=card-action]:grid-cols-[minmax(0,1fr)_auto_auto]",
        className
      )}
      {...props}
    >
      {body}
      {c && (
        <button
          type="button"
          data-slot="card-collapse"
          aria-expanded={!c.collapsed}
          aria-controls={`section-${c.id}`}
          aria-label={c.collapsed ? "Expand section" : "Collapse section"}
          onClick={c.toggle}
          className="col-end-[-1] row-start-1 grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ChevronDown className={cn("size-5 transition-transform", c.collapsed && "-rotate-90")} />
        </button>
      )}
    </div>
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn(
        "font-heading text-base leading-snug font-medium group-data-[size=sm]/card:text-sm",
        className
      )}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  const c = React.useContext(CardCollapseContext)
  if (c?.collapsed) return null
  return (
    <div
      data-slot="card-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  const c = React.useContext(CardCollapseContext)
  if (c?.collapsed) return null
  return (
    <div
      data-slot="card-action"
      className={cn(
        // Phones: the action drops below the title and description instead of squeezing them into a narrow column.
        "max-sm:order-last max-sm:mt-2 max-sm:justify-self-start sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:self-start sm:justify-self-end",
        c && "max-sm:col-span-2",
        className
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  const c = React.useContext(CardCollapseContext)
  if (c?.collapsed) return null
  return (
    <div
      data-slot="card-content"
      className={cn("px-(--card-spacing)", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  const c = React.useContext(CardCollapseContext)
  if (c?.collapsed) return null
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "flex items-center rounded-b-xl border-t bg-muted/50 p-(--card-spacing)",
        className
      )}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
