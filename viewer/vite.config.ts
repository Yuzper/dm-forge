import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'

const dir = dirname(fileURLToPath(import.meta.url))

// The player-facing viewer: a standalone web app (no Electron, no window.api)
// that the portal server serves. Built output is bundled into DM-Forge as a
// resource and uploaded to the portal on every push. `base: './'` keeps asset
// paths relative, so it works wherever the server mounts it.
export default defineConfig({
  root: dir,
  base: './',
  plugins: [react()],
  server: { port: 5177, strictPort: true },
  build: {
    outDir: resolve(dir, '../dist-viewer'),
    emptyOutDir: true,
  },
})
