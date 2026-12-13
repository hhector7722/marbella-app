export type BdpCustomerDirectoryEntry = {
  code: number
  name: string
  habitual: boolean
  inactive: boolean
}

export function bdpCustomerTable(code: number): number | null {
  return Number.isSafeInteger(code) && code >= 1 && code <= 499 ? 500 + code : null
}
export function bdpDirectoryFresh(capturedAt: string | undefined, now: number): boolean {
  const age = now - Date.parse(capturedAt ?? '')
  return age >= -15_000 && age < 45 * 60_000
}

export function parseBdpCustomerDirectory(value: unknown): BdpCustomerDirectoryEntry[] | null {
  if (!Array.isArray(value) || !value.length || value.length > 500) return null
  const codes = new Set<number>()
  const entries: BdpCustomerDirectoryEntry[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        Object.keys(entry).sort().join(',') !== 'code,habitual,inactive,name') return null
    const {code, name, habitual, inactive} = entry as Record<string, unknown>
    if (typeof code !== 'number' || !Number.isSafeInteger(code) || code < 0 || code > 999999 || codes.has(code) ||
        typeof name !== 'string' || name.trim() !== name || name.length < 1 || name.length > 180 ||
        /[\u0000-\u001f\u007f]/.test(name) ||
        typeof habitual !== 'boolean' || typeof inactive !== 'boolean') return null
    codes.add(code)
    entries.push({code, name, habitual, inactive})
  }
  return entries
}

export function canPrepareDirectoryCustomer(entry: BdpCustomerDirectoryEntry): boolean {
  return !entry.inactive && bdpCustomerTable(entry.code) !== null
}
