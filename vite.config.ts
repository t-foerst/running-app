import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  build: { chunkSizeWarningLimit: 900 },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // main.tsx registriert nur im Browser, nicht in der Android-App
      // Neue Versionen sofort übernehmen statt zu warten, bis alle Fenster zu sind (siehe fresh.ts)
      workbox: { skipWaiting: true, clientsClaim: true, importScripts: ['push-sw.js'], globPatterns: ['**/*.{js,css,html,woff2,png,svg}'] },
      manifest: {
        name: 'Laufchallenge',
        short_name: 'Laufchallenge',
        description: 'Läufe, Statistiken und Abzeichen für unsere Laufgruppe',
        lang: 'de',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        theme_color: '#c8371f',
        background_color: '#f3f5f4',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
