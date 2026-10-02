import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from "@/context/auth-context.tsx"
import { AppErrorBoundary, GlobalErrorListener } from "@/components/error/error-boundary.tsx"

// Register the combined PWA + FCM service worker (src/sw.ts). vite-plugin-pwa
// is configured with injectRegister:null, so we register it ourselves here.
// immediate: false prevents auto-update; our usePwaUpdate hook manages updates manually
registerSW({ immediate: false })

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

