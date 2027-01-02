import type { DigitalMenuRow } from '../components/staff/MenuAccordion'

export const CARTA_NATIVE_VARIANTS_COLUMNS =
  'articulo_id,native_proportion,recipe_id,native_label,price_carta,title_es,title_ca,title_en,legacy_articulo_id,photo_url,visible_on_carta'

export type CartaNativeVariant = {
  articulo_id: number
  native_proportion: number
  recipe_id: string
  native_label: string
  price_carta: number | string
  title_es: string
  title_ca: string
  title_en: string
  legacy_articulo_id: number | null
  photo_url: string | null
  visible_on_carta?: boolean
}

/** Native preparations retain the real PLU and their independent proportion. */
export function applyNativeCartaVariants<T extends {
  articulo_id: number; recipe_id?: string | null; editor_is_hidden?: boolean;
  photo_url?: string | null; lightbox_photo_url?: string | null
}>(rows: T[], variants: CartaNativeVariant[]): T[] {
  const groups = new Map<number, CartaNativeVariant[]>()
  for (const variant of variants) {
    if (!Number.isSafeInteger(variant.articulo_id) || !Number.isInteger(variant.native_proportion)
        || variant.native_proportion < 1 || variant.native_proportion > 9
        || !variant.recipe_id || !variant.title_es || !(Number(variant.price_carta) > 0)) continue
    groups.set(variant.articulo_id, [...(groups.get(variant.articulo_id) ?? []), variant])
  }
  const replacements = new Map<number, T[]>()
  const replaced = new Set<number>()
  for (const [plu, choices] of groups) {
    const base = rows.find(row => row.articulo_id === plu && !row.editor_is_hidden)
    if (choices.length < 2 || !choices.some(v => v.native_proportion === 1) || (base && !choices.some(v => v.native_proportion === 1 && v.recipe_id === base.recipe_id))
      || new Set(choices.map(v => v.native_proportion)).size !== choices.length) continue
    const aliases = choices.filter(v => v.legacy_articulo_id != null)
    // Never hide an unrelated item if a legacy mapping has been changed.
    if (aliases.some(v => rows.some(r => r.articulo_id === v.legacy_articulo_id && r.recipe_id !== v.recipe_id))) continue
    if (!base) {
      for(const v of aliases) if(rows.some(r=>r.articulo_id===v.legacy_articulo_id&&r.recipe_id===v.recipe_id))replaced.add(v.legacy_articulo_id!)
      continue
    }
    const expanded = choices.filter(v => v.visible_on_carta !== false).sort((a,b) => a.native_proportion-b.native_proportion).map(v => {
      const legacy = rows.find(row => row.articulo_id === v.legacy_articulo_id && row.recipe_id === v.recipe_id)
      const photoSource = v.native_proportion === 1 ? base : legacy
      return {
        ...base,
        articulo_id: plu,
        bdp_native_proportion: v.native_proportion,
        articulo_nombre: v.native_label,
        carta_nombre: v.title_es,
        carta_nombre_es: v.title_es,
        carta_nombre_ca: v.title_ca,
        carta_nombre_en: v.title_en,
        recipe_id: v.recipe_id,
        recipe_name: v.title_es,
        descripcion: null,
        precio: Number(v.price_carta),
        photo_url: v.photo_url ?? photoSource?.photo_url ?? null,
        lightbox_photo_url: v.photo_url ? null : photoSource?.lightbox_photo_url ?? null,
        carta_dual_racion_enabled: false,
        override_precio_medio: null,
        precio_medio_display: null,
        medio_articulo_id: null,
        tpv_factor_porcion: 1,
      }
    })
    replacements.set(plu, expanded)
    for (const v of aliases) replaced.add(v.legacy_articulo_id!)
  }
  return rows.flatMap(row => replacements.get(row.articulo_id) ?? (replaced.has(row.articulo_id) ? [] : [row]))
}

export function nativeCartaRowKey(row: Pick<DigitalMenuRow, 'articulo_id'|'bdp_native_proportion'>): string {
  return row.bdp_native_proportion == null ? String(row.articulo_id) : row.articulo_id+':'+row.bdp_native_proportion
}
