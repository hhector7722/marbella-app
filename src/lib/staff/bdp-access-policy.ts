export const BDP_CLOCK_IN_MESSAGE = 'Debes fichar la entrada de hoy para realizar operaciones en Bdp.'
export const BDP_CLOCK_OUT_MESSAGE = 'Ya has fichado la salida. Bdp está en modo consulta.'
export const BDP_ACCESS_ERROR_MESSAGE = 'No se ha podido comprobar tu fichaje. Solo puedes consultar Bdp.'

export type BdpAccessReason = 'clock-in' | 'clock-out' | 'unavailable'
export function bdpAccessReason(owner: boolean, log: { clock_out: string | null } | null): BdpAccessReason | null {
  if (owner) return null
  if (!log) return 'clock-in'
  return log.clock_out ? 'clock-out' : null
}
/** Inspect is a read-only TPV snapshot, even though its transport uses POST. */
export function canBdpOperation(reason: BdpAccessReason | null, operation: unknown): boolean {
  return reason === null || operation === 'inspect'
}
export function bdpAccessMessage(reason: BdpAccessReason): string {
  return reason === 'clock-in' ? BDP_CLOCK_IN_MESSAGE :
    reason === 'clock-out' ? BDP_CLOCK_OUT_MESSAGE : BDP_ACCESS_ERROR_MESSAGE
}

/** These are navigation results, not permission to read the floorplan. */
export function bdpEntryAfterFailedAuth(hasSessionHint: boolean, retryable: boolean): 'retry' | 'login' {
  return hasSessionHint || retryable ? 'retry' : 'login'
}
