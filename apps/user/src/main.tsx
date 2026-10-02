import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from "@/context/auth-context.tsx"
import { AppErrorBoundary, GlobalErrorListener } from "@/components/error/error-boundary.tsx"

// Service worker registration and update flow is fully managed by usePwaUpdate hook in App.tsx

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

