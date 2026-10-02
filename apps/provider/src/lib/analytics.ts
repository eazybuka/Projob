import { getAnalytics, logEvent } from 'firebase/analytics';
import { firebaseApp } from '@/config/firebase';

let analytics: ReturnType<typeof getAnalytics> | null = null;

function getAnalyticsInstance() {
  if (!analytics) {
    try {
      analytics = getAnalytics(firebaseApp);
    } catch (error) {
      console.warn('Failed to initialize analytics:', error);
      return null;
    }
  }
  return analytics;
}

export function logAnalyticsEvent(
  eventName: string,
  eventParams?: Record<string, any>
) {
  try {
    const analyticsInstance = getAnalyticsInstance();
    if (analyticsInstance) {
      logEvent(analyticsInstance, eventName, eventParams);
    }
  } catch (error) {
    console.warn('Failed to log analytics event:', error);
  }
}
