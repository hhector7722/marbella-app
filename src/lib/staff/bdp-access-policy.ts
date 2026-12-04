export const BDP_CLOCK_IN_MESSAGE = 'Debes fichar la entrada de hoy para poder acceder a Bdp.'
export const BDP_WEEKEND_MESSAGE = 'Bdp solo está disponible de lunes a viernes.'
export const BDP_CLOCK_OUT_MESSAGE = 'Ya has fichado la salida. Bdp no está disponible.'
export const BDP_ACCESS_ERROR_MESSAGE = 'No se ha podido comprobar tu fichaje. Inténtalo de nuevo.'

export type BdpAccessReason = 'clock-in' | 'clock-out' | 'weekend' | 'unavailable'
export function isBdpWeekday(now: Date): boolean {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', weekday: 'short' }).format(now)
  return day !== 'Sat' && day !== 'Sun'
}
export function bdpAccessReason(now: Date, owner: boolean, log: { clock_out: string | null } | null): BdpAccessReason | null {
  if (owner) return null
  if (!isBdpWeekday(now)) return 'weekend'
  if (!log) return 'clock-in'
  return log.clock_out ? 'clock-out' : null
}
export function bdpAccessMessage(reason: BdpAccessReason): string {
  return reason === 'clock-in' ? BDP_CLOCK_IN_MESSAGE :
    reason === 'clock-out' ? BDP_CLOCK_OUT_MESSAGE :
    reason === 'weekend' ? BDP_WEEKEND_MESSAGE : BDP_ACCESS_ERROR_MESSAGE
}
