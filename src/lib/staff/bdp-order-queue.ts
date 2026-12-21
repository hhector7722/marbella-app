type Active = { status: string } | null | undefined;

export function bdpOrderQueueBlock(
  queueMultiple: boolean | undefined, active: Active, tableActive: Active,
): 'reconciliation' | 'table' | 'executor' | null {
  if (active?.status === 'uncertain') return 'reconciliation';
  if (!queueMultiple) return active ? 'executor' : null;
  return tableActive ? 'table' : null;
}
