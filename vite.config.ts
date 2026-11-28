import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { vcardRouteHandler, vcardRouteMatch } from './src/lib/vcard-route';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const BASE = '/cardscan/';
const IVORY = '#F7F3EA';

export default defineConfig({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(`${pkg.version}+${new Date().toISOString().slice(0, 10)}`),
  },
  build: {
    target: ['safari16', 'es2022'],
    sourcemap: false,
  },
  plugins: [
    react(),
    {
      // Le librerie contengono URL solo testuali (messaggi d'errore, metadati, default CDN
      // che l'app sovrascrive con percorsi locali): li rimuoviamo dal bundle per garantire
      // che nessuna richiesta possa partire verso domini esterni.
      name: 'strip-external-urls',
      apply: 'build',
      renderChunk(code) {
        return { code: code.replace(/https?:\/\/(?!www\.w3\.org\/)[^\s"'`)<>\\${}]+/g, ''), map: null };
      },
    },
    VitePWA({
      strategies: 'generateSW',
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'icons/icon.svg'],
      manifest: {
        name: 'CardScan',
        short_name: 'CardScan',
        description: 'Scansiona biglietti da visita ed esportali nei Contatti, senza digitare.',
        lang: 'it',
        dir: 'ltr',
        start_url: './',
        scope: './',
        id: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: IVORY,
        theme_color: IVORY,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}', 'tesseract/**/*'],
        // Il valore predefinito (2 MB) escluderebbe in silenzio i file OCR
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        // la route vCard non deve finire nel fallback di navigazione
        navigateFallbackDenylist: [/\/vcard\//],
        // risposta generata nel service worker dal parametro d (nessuna rete, nessun IndexedDB)
        runtimeCaching: [{ urlPattern: vcardRouteMatch, handler: vcardRouteHandler }],
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
      },
    }),
  ],
});
