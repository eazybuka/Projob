import { useState, useEffect, useCallback, useRef } from "react"
import { notify } from "@/components/ui/sonner"

export interface NetworkStatus {
    isOnline: boolean
    wasOffline: boolean
    isChecking: boolean
    checkConnection: () => Promise<boolean>
}

export function useNetworkStatus(): NetworkStatus {
    const [isOnline, setIsOnline] = useState<boolean>(() => {
        return typeof navigator !== "undefined" ? navigator.onLine : true
    })
    const [wasOffline, setWasOffline] = useState<boolean>(false)
    const [isChecking, setIsChecking] = useState<boolean>(false)
    const hasInitialized = useRef<boolean>(false)

    // Ping check with fallback to confirm real connectivity
    const checkConnection = useCallback(async (): Promise<boolean> => {
        setIsChecking(true)
        try {
            // Ping with cache busting and a fast timeout
            const controller = new AbortController()
            const timeoutId = setTimeout(() => controller.abort(), 3500)
            
            await fetch(`https://www.google.com/favicon.ico?_cb=${Date.now()}`, {
                method: "HEAD",
                mode: "no-cors",
                cache: "no-store",
                signal: controller.signal,
            })
            clearTimeout(timeoutId)
            
            setIsOnline(true)
            setIsChecking(false)
            return true
        } catch {
            // If ping fails, check navigator.onLine
            const online = typeof navigator !== "undefined" ? navigator.onLine : false
            setIsOnline(online)
            setIsChecking(false)
            return online
        }
    }, [])

    useEffect(() => {
        const handleOnline = () => {
            setIsOnline(true)
            if (hasInitialized.current) {
                notify.success(
                    "Back Online",
                    "Your internet connection has been restored. Data is now syncing."
                )
            }
        }

        const handleOffline = () => {
            setIsOnline(false)
            setWasOffline(true)
            if (hasInitialized.current) {
                notify.error(
                    "You are offline",
                    "Connection lost. Some live updates and actions may be delayed."
                )
            }
        }

        window.addEventListener("online", handleOnline)
        window.addEventListener("offline", handleOffline)

        hasInitialized.current = true

        return () => {
            window.removeEventListener("online", handleOnline)
            window.removeEventListener("offline", handleOffline)
        }
    }, [])

    return {
        isOnline,
        wasOffline,
        isChecking,
        checkConnection,
    }
}
