import * as maplibregl from "maplibre-gl"
import { useEffect, useRef, useState } from "react"
import type { Resort } from "@/types"

const usgs = (name: string) =>
  `https://basemap.nationalmap.gov/arcgis/rest/services/${name}/MapServer/tile/{z}/{y}/{x}`

/** USGS shaded relief + topo (public domain). One circle per snow station, sized by the median. */
export function ResortMap({ resorts, selected, onSelect, dark }: {
  resorts: Resort[]; selected: string; onSelect: (key: string) => void; dark: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const pins = useRef<Record<string, HTMLButtonElement>>({})
  const select = useRef(onSelect)
  select.current = onSelect
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!box.current) return
    let m: maplibregl.Map
    try {
      m = new maplibregl.Map({
      container: box.current,
      style: {
        version: 8,
        sources: {
          relief: { type: "raster", tiles: [usgs("USGSShadedReliefOnly")], tileSize: 256, maxzoom: 16,
                    attribution: "USGS The National Map" },
          topo: { type: "raster", tiles: [usgs("USGSTopo")], tileSize: 256, maxzoom: 16 },
        },
        layers: [
          { id: "relief", type: "raster", source: "relief" },
          { id: "topo", type: "raster", source: "topo", paint: { "raster-opacity": 0.5 } },
        ],
      },
      bounds: [[-111.72, 40.535], [-111.47, 40.685]],
      fitBoundsOptions: { padding: 36 },
      cooperativeGestures: true,
      attributionControl: { compact: true },
      })
    } catch {
      setFailed(true) // no WebGL: the rest of the page still works
      return
    }
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right")
    m.addControl(new maplibregl.ScaleControl({ unit: "imperial" }), "bottom-left")
    const max = Math.max(1, ...resorts.map((r) => r.q50 ?? 0))
    for (const r of resorts) {
      const size = r.ok ? 44 + 26 * Math.min(1, (r.q50 ?? 0) / max) : 40
      const el = document.createElement("button")
      el.type = "button"
      el.setAttribute("aria-label", `${r.name}: ${r.ok ? `${r.q50?.toFixed(1)} inches of water` : "no forecast"}`)
      el.className = "snow-pin"
      el.style.width = el.style.height = `${size}px`
      el.innerHTML = `<span class="snow-pin-v">${r.ok ? r.q50!.toFixed(1) : "–"}</span>`
      const label = document.createElement("span")
      label.className = "snow-pin-label"
      label.textContent = r.name
      el.appendChild(label)
      el.addEventListener("click", (e) => { e.stopPropagation(); select.current(r.resort) })
      pins.current[r.resort] = el
      new maplibregl.Marker({ element: el }).setLngLat([r.lon, r.lat]).addTo(m)
    }
    map.current = m
    return () => { m.remove(); map.current = null; pins.current = {} }
  }, [resorts])

  useEffect(() => {
    for (const [k, el] of Object.entries(pins.current)) el.dataset.active = String(k === selected)
  }, [selected, resorts])

  useEffect(() => {
    const m = map.current
    if (!m) return
    const apply = () => {
      m.setPaintProperty("relief", "raster-brightness-max", dark ? 0.62 : 1)
      m.setPaintProperty("topo", "raster-brightness-max", dark ? 0.55 : 1)
      m.setPaintProperty("topo", "raster-saturation", dark ? -0.6 : 0)
    }
    if (m.isStyleLoaded()) apply()
    else m.once("load", apply)
  }, [dark, resorts])

  if (failed) {
    return (
      <div className="grid h-full min-h-[360px] place-items-center bg-muted p-6 text-center text-sm text-muted-foreground">
        The terrain map needs WebGL, which this browser has turned off.
      </div>
    )
  }
  return (
    <div
      ref={box}
      className="h-full min-h-[360px] w-full"
      role="region"
      aria-label="Terrain map of the central Wasatch with this week's most likely water total at each snow station"
    />
  )
}
