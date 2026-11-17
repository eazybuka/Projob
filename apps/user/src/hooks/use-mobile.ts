import * as React from "react"

const MOBILE_BREAKPOINT = 768

export function useIsMobile() {
  // Measured on the first render, not after it: starting from "not mobile" drew the desktop
  // layout (with the sidebar) for one frame on every phone, then snapped to the phone layout,
  // moving the whole page (layout shift ~0.1, PERF-01).
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(() =>
    typeof window === "undefined" ? undefined : window.innerWidth < MOBILE_BREAKPOINT
  )

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    }
    mql.addEventListener("change", onChange)
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return !!isMobile
}
