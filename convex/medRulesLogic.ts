// Pure medication-safety rules (no database), shared by the server and its tests.

/** A correction to an already-charted dose must say why, in at least this many characters. */
export const MIN_CORRECTION_REASON = 10;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Why no dose can be charted on this order for this day, or null if it can.
 * An order is stopped when it is discontinued, has not started yet, or has passed its end date.
 */
export function orderStoppedOn(
  med: { name: string; isActive: boolean; startDate?: string; endDate?: string },
  date: string,
): string | null {
  if (!med.isActive) return `${med.name} is discontinued. Doses can't be charted on a stopped order.`;
  if (!DAY.test(date)) return null;
  if (med.startDate && DAY.test(med.startDate) && date < med.startDate) {
    return `${med.name} doesn't start until ${med.startDate}.`;
  }
  if (med.endDate && DAY.test(med.endDate) && date > med.endDate) {
    return `${med.name} ended on ${med.endDate}. Doses can't be charted on a stopped order.`;
  }
  return null;
}
