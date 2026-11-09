/**
 * Works out how this browser installs the app, so the install sheet can show
 * the right steps. Only Chromium (Android, desktop) offers a one-tap install via
 * `beforeinstallprompt`; everywhere else people follow manual steps.
 */
export type InstallPlatform =
  /** Safari on iPhone/iPad: Share → Add to Home Screen. */
  | 'ios-safari'
  /** Chrome, Edge, Firefox… on iOS 16.4+: same steps, from their own Share button. */
  | 'ios-browser'
  /** Instagram, Facebook, TikTok… built-in browsers: can't install, open in Safari first. */
  | 'ios-in-app'
  | 'android'
  | 'desktop';

const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Twitter|TikTok|musical_ly|Snapchat|LinkedInApp|Pinterest|GSA\//i;
const OTHER_IOS_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//;

export function isIPad(): boolean {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports itself as a Mac; touch support gives it away.
  return /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function detectInstallPlatform(): InstallPlatform {
  const ua = navigator.userAgent;

  if (/iPhone|iPod/.test(ua) || isIPad()) {
    if (IN_APP_BROWSER.test(ua)) return 'ios-in-app';
    if (OTHER_IOS_BROWSER.test(ua)) return 'ios-browser';
    // Plain WKWebViews (most in-app browsers) drop the "Safari/" token.
    if (!/Safari\//.test(ua)) return 'ios-in-app';
    return 'ios-safari';
  }
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export function isIOSPlatform(platform: InstallPlatform): boolean {
  return platform === 'ios-safari' || platform === 'ios-browser' || platform === 'ios-in-app';
}

/**
 * Safari's major version. iOS 26 froze the OS version in the user agent, so
 * `Version/NN` is the only reliable signal for the iOS 26 Safari layout, where
 * Share moved under the "•••" button.
 */
export function safariMajorVersion(): number | null {
  const match = navigator.userAgent.match(/Version\/(\d+)/);
  return match ? parseInt(match[1], 10) : null;
}

/** True when running as the installed app rather than in a browser tab. */
export function isStandalone(): boolean {
  // iOS Safari's non-standard flag for a Home Screen launch.
  if ((window.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  return ['standalone', 'window-controls-overlay', 'fullscreen', 'minimal-ui'].some(
    (mode) => window.matchMedia(`(display-mode: ${mode})`).matches
  );
}
