// Money in the ledger is always an integer number of kobo. Naira only exist at
// the edges (prices on documents, amounts shown to people).

/**
 * Throw unless `kobo` is a positive, safe integer.
 * @param {number} kobo The amount to check.
 * @param {string} label What the amount is, for the error message.
 */
export function assertPositiveKobo(kobo: number, label = "amount"): void {
  if (!Number.isSafeInteger(kobo) || kobo <= 0) {
    throw new Error(`Ledger ${label} must be a positive whole number of kobo, got ${kobo}`);
  }
}

/**
 * Convert a naira amount to kobo, refusing anything finer than one kobo.
 * @param {number} naira The amount in naira (at most 2 decimal places).
 * @return {number} The same amount in kobo.
 */
export function nairaToKobo(naira: number): number {
  const kobo = Math.round(naira * 100);
  if (!Number.isFinite(naira) || Math.abs(kobo - naira * 100) > 1e-6) {
    throw new Error(`Cannot convert ₦${naira} to whole kobo`);
  }
  return kobo;
}

/**
 * Convert kobo to naira for display.
 * @param {number} kobo The amount in kobo.
 * @return {number} The amount in naira.
 */
export function koboToNaira(kobo: number): number {
  return kobo / 100;
}
