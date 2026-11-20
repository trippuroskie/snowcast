import fs from "node:fs"
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { viteSingleFile } from "vite-plugin-singlefile"

// In dev, serve the payload `snowcast site` writes, so the app runs against real data.
const devData = (): Plugin => ({
  name: "snowcast-dev-data",
  configureServer(server) {
    server.middlewares.use("/data.json", (_req, res) => {
      res.setHeader("Content-Type", "application/json")
      res.end(fs.readFileSync(path.resolve(__dirname, "../site/data.json")))
    })
  },
})

// The build is one self-contained HTML file. It lands in the Python package as the page
// template; `snowcast site` fills in the __SNOWCAST_DATA__ placeholder.
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile(), devData()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  build: {
    outDir: path.resolve(__dirname, "../src/snowcast/templates"),
    emptyOutDir: false,
    chunkSizeWarningLimit: 4000,
  },
})
