import path from "path"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
    server: {
        host: "127.0.0.1",
    },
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
                name: 'EazyBuka',
                short_name: 'EazyBuka',
                description: 'EazyBuka - book nearby services, field experts, courses and events.',
                theme_color: '#FFDB58',
                background_color: '#FAFAFA',
                display: 'standalone',
                display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
                orientation: 'any',
                start_url: '/',
                scope: '/',
                categories: ['lifestyle', 'business', 'utilities'],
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
                        name: 'Nearby Services',
                        short_name: 'Services',
                        description: 'Browse and book nearby services',
                        url: '/services',
                        icons: [{ src: '/icons/pwa-192x192.png', sizes: '192x192' }],
                    },
                    {
                        name: 'Field Experts',
                        short_name: 'Experts',
                        description: 'Consult verified field experts',
                        url: '/field-experts',
                        icons: [{ src: '/icons/pwa-192x192.png', sizes: '192x192' }],
                    },
                    {
                        name: 'My Bookings',
                        short_name: 'Bookings',
                        description: 'View active and past bookings',
                        url: '/bookings',
                        icons: [{ src: '/icons/pwa-192x192.png', sizes: '192x192' }],
                    },
                    {
                        name: 'My Wallet',
                        short_name: 'Wallet',
                        description: 'Manage payments and balance',
                        url: '/wallet',
                        icons: [{ src: '/icons/pwa-192x192.png', sizes: '192x192' }],
                    },
                ],
            },
            injectManifest: {
                // Precache the built app shell + static assets.
                globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
                // Don't precache the large hero banner (3.9 MB) — it would bloat
                // the install and exceeds the default 2 MiB cache limit. It still
                // loads normally over the network. iPhone launch screens are
                // skipped too: iOS fetches its one size itself when the app is
                // added to the home screen, so precaching all 12 is ~700 KB wasted.
                globIgnores: ['**/Banner.svg', 'splash/**'],
                maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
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
