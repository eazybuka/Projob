import { useEffect, useState, useCallback } from 'react';
import { logAnalyticsEvent } from '@/lib/analytics';

type InstallPromptState = 'idle' | 'ready' | 'installing' | 'installed' | 'dismissed';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface UseInstallPromptReturn {
  state: InstallPromptState;
  canPrompt: boolean;
  prompt: () => Promise<'accepted' | 'dismissed'>;
  dismiss: () => void;
  dismiss30Days: () => void;
  open: boolean;
  isIOS: boolean;
}

const DISMISS_COOKIE_NAME = 'pwa-dismiss-until';
const DISMISS_DURATION = 30 * 24 * 60 * 60 * 1000;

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

function detectIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
}

export function useInstallPrompt(): UseInstallPromptReturn {
  const [state, setState] = useState<InstallPromptState>('idle');
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const isIOS = detectIOS();

  const isDismissed = useCallback(() => {
    const dismissUntil = getCookie(DISMISS_COOKIE_NAME);
    if (!dismissUntil) return false;
    return Date.now() < parseInt(dismissUntil, 10);
  }, []);

  const canPrompt = deferredPrompt !== null && !isDismissed() && !isIOS;

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setState('ready');

      if (!isDismissed()) {
        setOpen(true);
        logAnalyticsEvent('pwa_install_prompt_shown', {
          timestamp: new Date().toISOString(),
        });
      }
    };

    const handleAppInstalled = () => {
      setState('installed');
      setDeferredPrompt(null);
      setOpen(false);
      logAnalyticsEvent('pwa_install_success', {
        timestamp: new Date().toISOString(),
      });
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [isDismissed]);

  const prompt = useCallback(async (): Promise<'accepted' | 'dismissed'> => {
    if (!deferredPrompt) {
      return 'dismissed';
    }

    setState('installing');
    logAnalyticsEvent('pwa_install_prompted', {
      timestamp: new Date().toISOString(),
    });

    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;

      if (outcome === 'accepted') {
        logAnalyticsEvent('pwa_install_accepted', {
          timestamp: new Date().toISOString(),
        });
        setState('installed');
      } else {
        logAnalyticsEvent('pwa_install_dismissed', {
          timestamp: new Date().toISOString(),
        });
        setState('ready');
      }

      setDeferredPrompt(null);
      setOpen(false);
      return outcome;
    } catch (error) {
      console.error('Install prompt error:', error);
      return 'dismissed';
    }
  }, [deferredPrompt]);

  const dismiss = useCallback(() => {
    setOpen(false);
    logAnalyticsEvent('pwa_install_dismissed', {
      timestamp: new Date().toISOString(),
    });
  }, []);

  const dismiss30Days = useCallback(() => {
    const until = Date.now() + DISMISS_DURATION;
    setCookie(DISMISS_COOKIE_NAME, until.toString(), DISMISS_DURATION);
    setOpen(false);
    logAnalyticsEvent('pwa_install_dismissed_30days', {
      timestamp: new Date().toISOString(),
    });
  }, []);

  return {
    state,
    canPrompt,
    prompt,
    dismiss,
    dismiss30Days,
    open,
    isIOS,
  };
}
