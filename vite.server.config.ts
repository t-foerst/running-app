import { defineConfig } from 'vite'

// Baut server/notify.ts samt der mit der App geteilten Logik zu einer Datei
export default defineConfig({
  publicDir: false,
  build: { ssr: 'server/notify.ts', outDir: 'dist-server', emptyOutDir: true },
})
