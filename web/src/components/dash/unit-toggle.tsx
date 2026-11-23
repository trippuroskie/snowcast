import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useUnit, type Unit } from "@/lib/units"
import { InfoTip } from "./info-tip"

/** Snow / Water for every new-snow amount on the page. */
export function UnitToggle() {
  const { unit, setUnit, slr } = useUnit()
  return (
    <div className="flex items-center">
      <ToggleGroup type="single" variant="outline" size="sm" value={unit} onValueChange={(v) => v && setUnit(v as Unit)}
                   aria-label="Show new snow as">
        <ToggleGroupItem value="snow" className="px-2.5 text-xs">Snow</ToggleGroupItem>
        <ToggleGroupItem value="water" className="px-2.5 text-xs">Water</ToggleGroupItem>
      </ToggleGroup>
      <InfoTip label="About snow and water">
        <p>Snowcast forecasts new snow as <strong>water</strong>: what the resort's SNOTEL snow pillow weighs. That's also what every forecast is graded on.</p>
        <p><strong>Snow</strong> amounts are that water times {slr[0]}–{slr[1]} inches of snow per inch of water (≈{(slr[0] + slr[1]) / 2} for a single number), so they're estimates and marked ≈. Real storms run lighter or heavier.</p>
        <p>Snowpack (snow already on the ground) and the track record are always in water, because settled snow is much denser than fresh snow.</p>
      </InfoTip>
    </div>
  )
}
