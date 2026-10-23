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
      registerType: 'prompt',
      injectRegister: null, // we call registerSW() ourselves in main.tsx
      includeAssets: [
        'icons/apple-touch-icon.png',
        'icons/favicon-64x64.png',
      ],
      manifest: {
        id: '/',
        name: 'EazyBuka Provider',
        short_name: 'EazyBuka Provider',
        description: 'EazyBuka for service providers — manage bookings, events, courses and payouts.',
        theme_color: '#233047',
        background_color: '#FAFAFA',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
        orientation: 'any',
        start_url: '/',
        scope: '/',
        categories: ['business', 'productivity', 'utilities'],
        prefer_related_applications: false,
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
        shortcuts: [
          {
            name: 'Active Bookings',
            short_name: 'Bookings',
            description: 'View and manage client bookings',
            url: '/bookings',
            icons: [{ src: '/icons/pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'My Courses',
            short_name: 'Courses',
            description: 'Manage enrolled courses and students',
            url: '/courses',
            icons: [{ src: '/icons/pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'Events',
            short_name: 'Events',
            description: 'Manage ticketed events and attendees',
            url: '/events',
            icons: [{ src: '/icons/pwa-192x192.png', sizes: '192x192' }],
          },
          {
            name: 'Earnings & Payouts',
            short_name: 'Earnings',
            description: 'Check earnings and payout balance',
            url: '/wallet',
            icons: [{ src: '/icons/pwa-192x192.png', sizes: '192x192' }],
          },
        ],
      },
      injectManifest: {
        // Precache the built app shell + static assets.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // iPhone launch screens aren't precached: iOS fetches its one size
        // itself when the app is added to the home screen.
        globIgnores: ['splash/**'],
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
