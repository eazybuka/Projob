import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from "@/context/auth-context.tsx"
import { AppErrorBoundary, GlobalErrorListener } from "@/components/error/error-boundary.tsx"

// Register the combined PWA + FCM service worker (src/sw.ts). vite-plugin-pwa
// is configured with injectRegister:null, so we register it ourselves here.
// autoUpdate strategy: the SW calls skipWaiting()/clients.claim(), so a new
// version takes over on the next load without a manual prompt.
registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <GlobalErrorListener />
      <AuthProvider>
        <App />
      </AuthProvider>
    </AppErrorBoundary>
  </StrictMode>,
)

