// Emails for a confirmed consultation (J-16): the client gets the booking, the expert gets the
// new booking. Both name the date, time and length, so neither has to open the app to plan.
import {naira, sendUserEmail} from "./email.js";

export interface ConsultationBookedEmail {
  userId: string;
  expertId: string;
  requestId: string;
  clientName: string;
  expertName: string;
  hours: number;
  sessionType: string;
  /** YYYY-MM-DD, as chosen at booking. */
  preferredDate: string;
  /** HH:mm (WAT), as chosen at booking. */
  preferredTime: string;
  totalAmount: number;
  /** The meeting address, for an in-person session. */
  address?: string;
}

/**
 * "Monday, 24 November 2026 at 10:00 (WAT)".
 * @param {string} date YYYY-MM-DD.
 * @param {string} time HH:mm.
 * @return {string} The readable date and time, or what was given if it can't be read.
 */
export function bookingWhen(date: string, time: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  if (!date || Number.isNaN(d.getTime())) return [date, time].filter(Boolean).join(" ") || "To be confirmed";
  const day = d.toLocaleDateString("en-NG", {weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC"});
  return time ? `${day} at ${time} (WAT)` : day;
}

/**
 * Email both sides of a confirmed consultation. Queued; never throws.
 * @param {ConsultationBookedEmail} b The booking.
 */
export async function emailConsultationBooked(b: ConsultationBookedEmail): Promise<void> {
  const when = bookingWhen(b.preferredDate, b.preferredTime);
  const length = `${b.hours} hour${b.hours === 1 ? "" : "s"}`;
  const online = b.sessionType === "online";
  const where: Array<[string, string]> = online ? [["Where", "Video call in the EazyBuka app"]] :
    [["Where", b.address ? `In person: ${b.address}` : "In person"]];
  await sendUserEmail(b.userId, {
    subject: `Consultation confirmed: ${when}`,
    title: "Your consultation is confirmed",
    emoji: "",
    paragraphs: [
      `Your consultation with ${b.expertName} is booked. Your payment is held safely until the session is done.`,
      online ? "At the time of the session, open the booking in the app and join the video call." :
        "Your expert will come to you. Keep your phone close on the day.",
    ],
    details: [["Expert", b.expertName], ["When", when], ["Length", length], ...where, ["Paid", naira(b.totalAmount)]],
    cta: {label: "View the booking", path: `/order/consultation/${b.requestId}`, app: "user"},
  });
  await sendUserEmail(b.expertId, {
    subject: `New booking: ${when}`,
    title: "You have a new consultation booking",
    emoji: "",
    paragraphs: [
      `${b.clientName || "A client"} has booked and paid for a consultation with you. Please be ready at the time below.`,
      online ? "Join the video call from the booking in your EazyBuka app." : "This is an in-person session at the client's address.",
    ],
    details: [["Client", b.clientName || "Client"], ["When", when], ["Length", length], ...where],
    cta: {label: "View the booking", path: "/field-experts/consultations", app: "provider"},
  });
}
