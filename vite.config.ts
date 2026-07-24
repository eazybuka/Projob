import path from "path"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // We ship our own service worker (src/sw.ts) so it can handle both
      // Workbox precaching and Firebase Cloud Messaging background push.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: null, // we call registerSW() ourselves in main.tsx
      includeAssets: [
        'icons/apple-touch-icon.png',
        'icons/favicon-64x64.png',
      ],
      manifest: {
        name: 'EasyBuka Provider',
        short_name: 'EB Provider',
        description: 'EasyBuka for service providers — manage bookings, events, courses and payouts.',
        // Navy, deliberately different from the yellow (#FFDB58) client app so
        // the two installed icons are easy to tell apart on a home screen.
        theme_color: '#233047',
        background_color: '#233047',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icons/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      injectManifest: {
        // Precache the built app shell + static assets.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // The provider bundle is ~2.4 MB, which is over Workbox's 2 MiB
        // default — without this the main chunk is silently left unprecached
        // (and the build warns), so the app would not work offline.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
      devOptions: {
        // Serve the SW in `vite dev` too, so FCM push keeps working
        // locally. type:'module' is required because sw.ts uses imports.
        enabled: true,
        type: 'module',
        navigateFallback: 'index.html',
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
