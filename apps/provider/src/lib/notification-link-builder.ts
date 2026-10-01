export type NotificationType =
  | 'consultation_request_incoming'
  | 'service_request_incoming'
  | 'consultation_accepted'
  | 'service_accepted'
  | 'consultation_completed'
  | 'service_completed'
  | 'payment_received'
  | 'message_received'
  | 'rating_received'
  | 'dispute_raised';

export interface NotificationLinkOptions {
  type: NotificationType;
  data?: Record<string, any>;
}

export function buildNotificationLink(options: NotificationLinkOptions): string | null {
  const { type, data = {} } = options;

  switch (type) {
    case 'consultation_request_incoming':
      return '/field-experts/consultations?tab=incoming';

    case 'service_request_incoming':
      return '/bookings';

    case 'consultation_accepted':
      if (data?.consultationId) {
        return `/field-experts/consultation-details/${data.consultationId}`;
      }
      return '/field-experts/consultations?tab=active';

    case 'service_accepted':
      if (data?.bookingId) {
        return `/bookings/services/${data.bookingId}`;
      }
      return '/bookings';

    case 'consultation_completed':
      if (data?.consultationId) {
        return `/field-experts/consultation-details/${data.consultationId}`;
      }
      return '/field-experts/consultations?tab=completed';

    case 'service_completed':
      if (data?.bookingId) {
        return `/bookings/services/${data.bookingId}`;
      }
      return '/bookings';

    case 'payment_received':
      return '/wallet';

    case 'message_received':
      if (data?.conversationId) {
        return `/messages?conversationId=${data.conversationId}`;
      }
      return '/messages';

    case 'rating_received':
      if (data?.bookingId) {
        return `/bookings/services/${data.bookingId}`;
      }
      if (data?.consultationId) {
        return `/field-experts/consultation-details/${data.consultationId}`;
      }
      return '/dashboard';

    case 'dispute_raised':
      if (data?.bookingId) {
        return `/bookings/services/${data.bookingId}`;
      }
      return '/bookings';

    default:
      return '/dashboard';
  }
}

export function isValidLink(link: string | null): boolean {
  return link !== null && link.length > 0;
}
