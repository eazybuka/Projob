import type { Booking } from "../../interfaces/interfaces";

const RESOLVED_SERVICE_STATUSES = [
  'completed',
  'approved',
  'cancelled_client_no_show',
  'cancelled_provider_no_show',
  'cancelled_by_client',
  'cancelled',
  'refunded',
  'disputed',
] as const;

export const isServiceResolved = (status: string | undefined): boolean => {
  if (!status) return false;
  return RESOLVED_SERVICE_STATUSES.includes(status as any);
};

export const getResolutionMessage = (booking: Booking | undefined): string | null => {
  if (!booking || !isServiceResolved(booking.status)) return null;

  const resolutionMap: Record<string, string> = {
    completed: 'Service completed',
    approved: 'Order approved',
    cancelled_client_no_show: 'Cancelled - client no-show',
    cancelled_provider_no_show: 'Cancelled - provider no-show',
    cancelled_by_client: 'Cancelled by client',
    cancelled: 'Cancelled',
    refunded: 'Refunded',
    disputed: 'Dispute in progress',
  };

  return resolutionMap[booking.status] || `Service ${booking.status}`;
};
