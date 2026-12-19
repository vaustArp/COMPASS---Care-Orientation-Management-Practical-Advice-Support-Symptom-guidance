import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'compass-icon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'assets/compass-hero.jpg',
        'assets/compass-logo-icon.png',
        'assets/compass-logo-light.png',
        'icons/pain.svg',
        'icons/breath.svg',
        'icons/nausea.svg',
        'icons/calm-mind.svg',
        'icons/fever.svg',
        'icons/voice-triage.svg',
        'icons/journal-chart.svg',
        'icons/doctor-brief.svg',
        'icons/pill-clock.svg',
        'clinical/content_manifest.json',
        'clinical/decision_trees.json',
        'clinical/fact_checks.json',
      ],
      manifest: {
        id: '/',
        start_url: '/',
        scope: '/',
        name: 'COMPASS — Pendamping Paliatif Rumah',
        short_name: 'COMPASS',
        description:
          'Aplikasi smartphone pendamping perawatan paliatif kanker di rumah untuk iOS & Android.',
        theme_color: '#0B6E99',
        background_color: '#FBF6EE',
        display: 'standalone',
        orientation: 'portrait',
        lang: 'id-ID',
        categories: ['medical', 'health', 'lifestyle'],
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/compass-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,json,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /\/api\/(?:triage|fact-check)/,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/clinical\/.*\.json$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'compass-clinical-static-v3',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'compass-google-fonts-v1',
              expiration: {
                maxEntries: 15,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
          if (id.includes('node_modules/dexie')) return 'vendor-dexie';
          if (id.includes('node_modules/react')) return 'vendor-react';
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
});
