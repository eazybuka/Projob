export type NotificationType =
  | 'service_available'
  | 'service_matched'
  | 'provider_accepted'
  | 'provider_rejected'
  | 'service_in_progress'
  | 'service_completed'
  | 'consultation_available'
  | 'consultation_matched'
  | 'expert_accepted'
  | 'expert_rejected'
  | 'consultation_in_progress'
  | 'consultation_completed'
  | 'event_booking_confirmed'
  | 'event_reminder'
  | 'payment_completed'
  | 'refund_processed'
  | 'message_received'
  | 'rating_reminder'
  | 'course_available'
  | 'course_progress';

export interface NotificationLinkOptions {
  type: NotificationType;
  data?: Record<string, any>;
}

export function buildNotificationLink(options: NotificationLinkOptions): string | null {
  const { type, data = {} } = options;

  switch (type) {
    case 'service_available':
    case 'service_matched':
      if (data?.requestId) {
        return `/services/match-result/${data.requestId}`;
      }
      return '/services';

    case 'provider_accepted':
    case 'provider_rejected':
    case 'service_in_progress':
    case 'service_completed':
      if (data?.orderId) {
        return `/order/${data.orderId}`;
      }
      return '/order';

    case 'consultation_available':
    case 'consultation_matched':
      if (data?.requestId) {
        return `/field-experts/match-result/${data.requestId}`;
      }
      return '/field-experts';

    case 'expert_accepted':
    case 'expert_rejected':
    case 'consultation_in_progress':
    case 'consultation_completed':
      if (data?.orderId) {
        return `/order/consultation/${data.orderId}`;
      }
      return '/order';

    case 'event_booking_confirmed':
    case 'event_reminder':
      if (data?.eventId) {
        return `/events/${data.eventId}`;
      }
      return '/events';

    case 'payment_completed':
    case 'refund_processed':
      return '/wallet';

    case 'message_received':
      if (data?.conversationId) {
        return `/messages?conversationId=${data.conversationId}`;
      }
      return '/messages';

    case 'rating_reminder':
      if (data?.orderId) {
        return `/order/${data.orderId}`;
      }
      return '/order';

    case 'course_available':
    case 'course_progress':
      if (data?.courseId) {
        return `/courses/${data.courseId}`;
      }
      return '/courses';

    default:
      return '/dashboard';
  }
}

export function isValidLink(link: string | null): boolean {
  return link !== null && link.length > 0;
}
