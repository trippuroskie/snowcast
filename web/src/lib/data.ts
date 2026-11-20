import type { Payload } from "@/types"

// The built page carries its data inline; `pnpm dev` fetches what `snowcast site` last wrote.
export async function loadPayload(): Promise<Payload> {
  const el = document.getElementById("snowcast-data")
  const text = el?.textContent?.trim() ?? ""
  if (text && !text.startsWith("__SNOWCAST")) return JSON.parse(text)
  const res = await fetch("/data.json")
  if (!res.ok) throw new Error("No data: run `uv run snowcast site` first.")
  return res.json()
}
