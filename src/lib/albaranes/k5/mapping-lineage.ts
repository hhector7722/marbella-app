import { isK5ReusableMappingVersion } from './trusted-mapping.ts'
/** A confirmed descendant retires the entire superseded chain, including
 * previously confirmed ancestors behind a proposed intermediate revision.
 * A draft with no reusable descendant does not retire anything. */
export function retiredMappingIds(versions: Array<Record<string, unknown>>): Set<string> {
  const byId = new Map(versions.map(v => [String(v.id ?? ''), v]))
  const retired = new Set<string>()
  for (const version of versions) {
    if (!isK5ReusableMappingVersion(version)) continue
    let cursor = String(version.supersedes_id ?? '')
    const seen = new Set<string>([String(version.id ?? '')])
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor)
      retired.add(cursor)
      cursor = String(byId.get(cursor)?.supersedes_id ?? '')
    }
  }
  return retired
}
