import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from "@/context/auth-context.tsx"
import { AppErrorBoundary, GlobalErrorListener } from "@/components/error/error-boundary.tsx"

// Register the PWA service worker (also powers FCM background push).
// autoUpdate: silently activate new versions on the next load.
registerSW({ immediate: true });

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

