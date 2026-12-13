export const HABITUAL_CAPABILITY = '[habitual-directory-v1]'
export function habitualProductionEnabled(flag: string | undefined, target: string | undefined) {
  return flag === '1' || (flag === undefined && target === 'production')
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function habitualRequestKey(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

export function parseHabitualPreparation(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const p = value as Record<string, unknown>
  if (Object.keys(p).some(key => !['requestKey', 'code', 'pager'].includes(key))) return null
  if (typeof p.code !== 'number' || !Number.isSafeInteger(p.code) || p.code < 1 || p.code > 499 || !habitualRequestKey(p.requestKey)) return null
  if (p.pager !== null && (typeof p.pager !== 'number' || !Number.isSafeInteger(p.pager) || p.pager < 1 || p.pager > 40)) return null
  return { requestKey: p.requestKey, code:p.code, pager: p.pager as number | null }
}

export function habitualDesktopReady(state: {ready?: boolean; checked_at?: string; detail?: string | null} | null, now: number) {
  const age = now - Date.parse(state?.checked_at ?? '')
  return state?.ready === true && age >= -5000 && age < 15000 &&
    state.detail?.split(/\s+/).includes(HABITUAL_CAPABILITY) === true
}
