import { useEffect, useState, useCallback, useRef } from 'react';
import { logAnalyticsEvent } from '@/lib/analytics';
import {
  detectInstallPlatform,
  isIOSPlatform,
  isStandalone,
  type InstallPlatform,
} from '@/lib/install-platform';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface UseInstallPromptReturn {
  open: boolean;
  platform: InstallPlatform;
  /** Chromium handed us a native install prompt, so one tap installs. */
  canInstallNatively: boolean;
  installed: boolean;
  /** The person turned down Chrome's install dialog this visit. */
  declined: boolean;
  install: () => Promise<'accepted' | 'dismissed'>;
  close: () => void;
}

const SNOOZE_COOKIE_NAME = 'pwa-dismiss-until';
const SNOOZE_DURATION = 14 * 24 * 60 * 60 * 1000;
const SHOWN_THIS_SESSION_KEY = 'pwa-install-shown';
// Give people a moment with the app before asking; an install prompt on first
// paint gets dismissed by reflex.
const AUTO_SHOW_DELAY = 20 * 1000;
// Never interrupt a payment return or checkout.
const QUIET_PATHS = /payment|callback|checkout/i;
const OPEN_GUIDE_EVENT = 'eazybuka:open-install-guide';

// `beforeinstallprompt` can fire before React mounts, so it is captured at
// module load and shared with every hook instance.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let appInstalled = false;
let declinedThisVisit = false;
const subscribers = new Set<() => void>();
const notify = () => subscribers.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    appInstalled = true;
    logAnalyticsEvent('pwa_install_success', { platform: detectInstallPlatform() });
    notify();
  });
}

/** Open the install sheet from anywhere, e.g. an "Install app" menu item. */
export function openInstallGuide(source: string) {
  window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT, { detail: { source } }));
}

/** Show the browser's own install dialog. Each prompt works once. */
async function runInstallPrompt(source: string): Promise<'accepted' | 'dismissed'> {
  const promptEvent = deferredPrompt;
  if (!promptEvent) return 'dismissed';
  const platform = detectInstallPlatform();
  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    logAnalyticsEvent(outcome === 'accepted' ? 'pwa_install_accepted' : 'pwa_install_dismissed', { platform, source });
    if (outcome === 'dismissed') declinedThisVisit = true;
    return outcome;
  } catch (error) {
    console.error('Install prompt error:', error);
    return 'dismissed';
  } finally {
    // Chrome sends a fresh prompt later if it still allows one.
    deferredPrompt = null;
    notify();
  }
}

/**
 * One-tap install where the browser allows it (Chrome/Edge on Android and
 * desktop); everywhere else, open the step-by-step guide instead.
 * @returns What happened: the dialog's answer, or "guide" when the guide opened.
 */
export async function installOrOpenGuide(source: string): Promise<'accepted' | 'dismissed' | 'guide'> {
  if (deferredPrompt) return runInstallPrompt(source);
  openInstallGuide(source);
  return 'guide';
}

function getCookie(name: string): string | null {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop()?.split(';').shift() || null;
  return null;
}

function setCookie(name: string, value: string, ms: number) {
  const date = new Date(Date.now() + ms);
  document.cookie = `${name}=${value};expires=${date.toUTCString()};path=/`;
}

function isSnoozed(): boolean {
  const until = getCookie(SNOOZE_COOKIE_NAME);
  return until !== null && Date.now() < parseInt(until, 10);
}

function wasShownThisSession(): boolean {
  try {
    return sessionStorage.getItem(SHOWN_THIS_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function markShownThisSession() {
  try {
    sessionStorage.setItem(SHOWN_THIS_SESSION_KEY, '1');
  } catch {
    // Private mode: the snooze cookie still limits how often it shows.
  }
}

export function useInstallPrompt(): UseInstallPromptReturn {
  const [platform] = useState<InstallPlatform>(detectInstallPlatform);
  const [hasPrompt, setHasPrompt] = useState(deferredPrompt !== null);
  const [installed, setInstalled] = useState(() => appInstalled || isStandalone());
  const [open, setOpen] = useState(false);
  const [delayPassed, setDelayPassed] = useState(false);
  const [declined, setDeclined] = useState(declinedThisVisit);
  // Whether the sheet on screen was opened by us rather than by the user, so
  // only closing an unrequested prompt snoozes it.
  const autoOpenedRef = useRef(false);

  useEffect(() => {
    const sync = () => {
      setHasPrompt(deferredPrompt !== null);
      setDeclined(declinedThisVisit);
      if (appInstalled) {
        setInstalled(true);
        setOpen(false);
      }
    };
    subscribers.add(sync);
    sync();
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDelayPassed(true), AUTO_SHOW_DELAY);
    return () => clearTimeout(timer);
  }, []);

  // iOS never sends an install event, so it gets the guide on the same timer;
  // Android/desktop wait until Chrome says the app is installable.
  useEffect(() => {
    if (!delayPassed || open || installed) return;
    if (!hasPrompt && !isIOSPlatform(platform)) return;
    if (isSnoozed() || wasShownThisSession() || QUIET_PATHS.test(window.location.pathname)) return;

    autoOpenedRef.current = true;
    markShownThisSession();
    setOpen(true);
    logAnalyticsEvent('pwa_install_prompt_shown', { platform, source: 'auto' });
  }, [delayPassed, hasPrompt, installed, open, platform]);

  useEffect(() => {
    const handleOpen = (e: Event) => {
      autoOpenedRef.current = false;
      setOpen(true);
      logAnalyticsEvent('pwa_install_prompt_shown', {
        platform,
        source: (e as CustomEvent<{ source?: string }>).detail?.source ?? 'manual',
      });
    };
    window.addEventListener(OPEN_GUIDE_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_GUIDE_EVENT, handleOpen);
  }, [platform]);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed'> => {
    const outcome = await runInstallPrompt('sheet');
    if (outcome === 'accepted') setOpen(false);
    return outcome;
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    if (autoOpenedRef.current) {
      setCookie(SNOOZE_COOKIE_NAME, String(Date.now() + SNOOZE_DURATION), SNOOZE_DURATION);
      autoOpenedRef.current = false;
    }
    logAnalyticsEvent('pwa_install_dismissed', { platform });
  }, [platform]);

  return {
    open,
    platform,
    canInstallNatively: hasPrompt,
    installed,
    declined,
    install,
    close,
  };
}
