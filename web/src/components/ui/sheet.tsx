import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"

/** A dialog that slides up from the bottom on phones and sits centred on wider screens. */
function Sheet(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="sheet" {...props} />
}

/**
 * Swipe down to close on touch screens. The drag starts only when the sheet is
 * scrolled to the top, so scrolling long content still works.
 */
function useSwipeToClose(close: () => void) {
  const [node, setNode] = React.useState<HTMLDivElement | null>(null)
  React.useEffect(() => {
    if (!node) return
    let startY = 0, dy = 0, lastY = 0, lastT = 0, speed = 0, dragging = false, tracking = false
    const reset = () => {
      node.style.transition = "transform 200ms ease-out"
      node.style.transform = ""
    }
    const onStart = (e: TouchEvent) => {
      if (window.matchMedia("(min-width: 640px)").matches || e.touches.length !== 1) return
      tracking = true
      dragging = false
      startY = lastY = e.touches[0].clientY
      lastT = e.timeStamp
      dy = speed = 0
    }
    const onMove = (e: TouchEvent) => {
      if (!tracking) return
      const y = e.touches[0].clientY
      dy = y - startY
      // Finger speed in px per ms, smoothed, for flick detection.
      speed = 0.6 * ((y - lastY) / Math.max(1, e.timeStamp - lastT)) + 0.4 * speed
      lastY = y
      lastT = e.timeStamp
      if (!dragging) {
        // Begin a drag only on a downward pull while the content is at its top.
        if (dy > 6 && node.scrollTop <= 0) dragging = true
        else if (Math.abs(dy) > 6) { tracking = false; return }
        else return
      }
      e.preventDefault()
      node.style.transition = "none"
      node.style.transform = `translateY(${Math.max(0, dy)}px)`
    }
    const onEnd = (e: TouchEvent) => {
      if (!tracking) return
      tracking = false
      if (!dragging) return
      dragging = false
      const stale = e.timeStamp - lastT > 100 // finger paused before lifting
      if (dy > Math.min(120, node.offsetHeight * 0.25) || (dy > 30 && !stale && speed > 0.4)) {
        node.style.transition = "transform 180ms ease-in"
        node.style.transform = `translateY(${node.offsetHeight}px)`
        window.setTimeout(close, 170)
      } else reset()
    }
    node.addEventListener("touchstart", onStart, { passive: true })
    node.addEventListener("touchmove", onMove, { passive: false })
    node.addEventListener("touchend", onEnd)
    node.addEventListener("touchcancel", reset)
    return () => {
      node.removeEventListener("touchstart", onStart)
      node.removeEventListener("touchmove", onMove)
      node.removeEventListener("touchend", onEnd)
      node.removeEventListener("touchcancel", reset)
    }
  }, [node, close])
  return setNode
}

function SheetContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  const closeRef = React.useRef<HTMLButtonElement>(null)
  const close = React.useCallback(() => closeRef.current?.click(), [])
  const swipeRef = useSwipeToClose(close)
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        ref={swipeRef}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 grid max-h-[85vh] gap-4 overflow-y-auto overscroll-contain rounded-t-2xl border bg-card p-5 pb-7 text-card-foreground shadow-lg outline-none",
          "sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl",
          className,
        )}
        {...props}
      >
        <span aria-hidden="true" className="mx-auto -mt-2 h-1 w-10 rounded-full bg-border sm:hidden" />
        {children}
        <DialogPrimitive.Close ref={closeRef} className="absolute right-3 top-3 grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          <X className="size-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

const SheetTitle = DialogPrimitive.Title
const SheetDescription = DialogPrimitive.Description

export { Sheet, SheetContent, SheetDescription, SheetTitle }
