import type { SupabaseClient } from '@supabase/supabase-js'
import type { PublicMenuRow } from '@/components/public/PublicCarta'
import { isCartaDualRacionColumnError } from '@/lib/carta-dual-racion'
import {
  resolveMenuCategoryCoverForPublicCarta,
  splitMenuCategoryCovers,
} from '@/lib/carta-category-covers'
import {
  buildMenuCategoryCatalogFromItems,
  mergeMenuCategoryCatalogs,
  type MenuCategoryCatalogEntry,
} from '@/lib/carta-plato-marbella'
import {
  CARTA_PUBLIC_MENU_COLUMNS,
  CARTA_PUBLIC_MENU_COLUMNS_BASE,
  CARTA_PUBLIC_MENU_COLUMNS_WITH_SCALE,
  CARTA_PUBLIC_MENU_COLUMNS_WITH_LIGHTBOX,
  isCartaPhotoScaleColumnError,
} from '@/lib/carta-menu-select'
import { CARTA_NATIVE_VARIANTS_COLUMNS, applyNativeCartaVariants, type CartaNativeVariant } from '@/lib/carta-native-variants'
import { eventOrderProductId } from '@/lib/event-order-carta'
import { isEventProductEnabled } from '@/lib/event-encargo-config'
import type { CartaPhotoScale } from '@/lib/carta-product-photo'

type CartaMenuCategoryRow = {
  id: string
  name: string
  parent_id: string | null
  sort_order: number | null
  slug: string | null
  cover_articulo_id: number | null
  cover_photo_url: string | null
  cover_photo_scale: string | null
}

export type EventCartaMenuPayload = {
  items: PublicMenuRow[]
  menuCategories: MenuCategoryCatalogEntry[]
  categoryCoverById: Record<string, string | null>
  categoryCoverScaleById: Record<string, CartaPhotoScale>
}

export async function loadEventCartaMenu(
  supabase: SupabaseClient,
  enabledProductIds: string[],
  includeNativeVariants = false
): Promise<{ ok: true; data: EventCartaMenuPayload } | { ok: false; message: string }> {
  const enabledSet = new Set(
    enabledProductIds.map((id) => String(id ?? '').trim()).filter(Boolean)
  )
  const filterByEnabled = enabledSet.size > 0

  let menuCategories: CartaMenuCategoryRow[] = []
  {
    const full = await supabase
      .from('categories')
      .select('id, name, parent_id, sort_order, slug, cover_articulo_id, cover_photo_url, cover_photo_scale')
      .eq('scope', 'menu')
      .order('sort_order', { ascending: true })
    if (!full.error && full.data) {
      menuCategories = full.data as CartaMenuCategoryRow[]
    } else {
      const leg = await supabase
        .from('categories')
        .select('id, name, parent_id, sort_order, slug, cover_articulo_id')
        .eq('scope', 'menu')
        .order('sort_order', { ascending: true })
      menuCategories = (leg.data ?? []).map((c) => ({
        ...c,
        cover_articulo_id: c.cover_articulo_id ?? null,
        cover_photo_url: null,
        cover_photo_scale: null,
      })) as CartaMenuCategoryRow[]
    }
  }

  const menuOrder = (cols: string) =>
    supabase
      .from('v_public_menu_items')
      .select(cols)
      .order('category_parent_sort_order', { ascending: true, nullsFirst: false })
      .order('category_parent_name', { ascending: true, nullsFirst: false })
      .order('category_child_sort_order', { ascending: true, nullsFirst: false })
      .order('category_child_name', { ascending: true, nullsFirst: false })
      .order('sort_order', { ascending: true, nullsFirst: false })
      .order('carta_nombre', { ascending: true })

  // Igual que /carta: cargar la fotografía alternativa al ampliar el producto.
  let { data, error } = await menuOrder(CARTA_PUBLIC_MENU_COLUMNS_WITH_LIGHTBOX)
  if (error && /lightbox_photo_url/i.test(error.message)) {
    ;({ data, error } = await menuOrder(CARTA_PUBLIC_MENU_COLUMNS_WITH_SCALE))
  }
  if (error && isCartaPhotoScaleColumnError(error.message)) {
    ;({ data, error } = await menuOrder(CARTA_PUBLIC_MENU_COLUMNS))
  }
  if (error && isCartaDualRacionColumnError(error.message)) {
    ;({ data, error } = await menuOrder(CARTA_PUBLIC_MENU_COLUMNS_BASE))
  }
  if (error) {
    return { ok: false, message: `Error cargando carta: ${error.message}` }
  }

  let allRows = (data ?? []) as unknown as PublicMenuRow[]
  if (includeNativeVariants) {
    const native = await supabase.from('bdp_native_recipe_variants').select(CARTA_NATIVE_VARIANTS_COLUMNS).eq('published',true)
    if(native.error) return { ok:false, message:'No se pudieron cargar las preparaciones BDP de la carta.' }
    allRows = applyNativeCartaVariants(allRows,(native.data??[]) as unknown as CartaNativeVariant[])
  }
  const items = filterByEnabled
    ? allRows.filter((row) => isEventProductEnabled(eventOrderProductId(row.articulo_id,row.bdp_native_proportion),Array.from(enabledSet)))
    : allRows
  if (items.length === 0) {
    return { ok: false, message: 'No hay productos en la carta para este encargo.' }
  }

  const catalogFromDb = menuCategories.map((c) => ({
    id: c.id,
    name: c.name,
    parent_id: c.parent_id,
    sort_order: c.sort_order,
    slug: c.slug ?? null,
  }))
  const catalogFromItems = buildMenuCategoryCatalogFromItems(items)
  const menuCatalog = mergeMenuCategoryCatalogs(catalogFromDb, catalogFromItems)

  const resolved = resolveMenuCategoryCoverForPublicCarta(
    menuCategories.map((c) => ({
      id: c.id,
      cover_articulo_id: c.cover_articulo_id ?? null,
      cover_photo_url: c.cover_photo_url ?? null,
      cover_photo_scale: c.cover_photo_scale ?? null,
    })),
    items
  )
  const split = splitMenuCategoryCovers(resolved)

  return {
    ok: true,
    data: {
      items,
      menuCategories: menuCatalog,
      categoryCoverById: split.categoryCoverById,
      categoryCoverScaleById: split.categoryCoverScaleById,
    },
  }
}
