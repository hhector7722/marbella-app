/** Keep the text being typed separate from the monetary value being calculated. */
export function parseClosingAmountDraft(raw: string): { amount: number | undefined } | null {
  if (!/^-?\d*(?:[.,]\d{0,2})?$/.test(raw)) return null;
  if (raw === '') return { amount: 0 };
  if (!/\d/.test(raw)) return { amount: undefined };
  const amount = Number(raw.replace(',', '.'));
  return Number.isFinite(amount) ? { amount } : null;
}
