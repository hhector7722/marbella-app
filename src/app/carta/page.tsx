import { createClient } from '@/utils/supabase/server'
import { canEditCartaMenu } from '@/lib/carta-permissions'
import { PublicCarta, type PublicMenuRow } from '@/components/public/PublicCarta'
import { isCartaDualRacionColumnError } from '@/lib/carta-dual-racion'
import { CARTA_NATIVE_VARIANTS_COLUMNS, type CartaNativeVariant } from '@/lib/carta-native-variants'
import {
  resolveMenuCategoryCoverById,
  resolveMenuCategoryCoverForPublicCarta,
  splitMenuCategoryCovers,
} from '@/lib/carta-category-covers'
import {
  buildMenuCategoryCatalogFromItems,
  mergeMenuCategoryCatalogs,
} from '@/lib/carta-plato-marbella'
import {
  CARTA_PUBLIC_MENU_COLUMNS,
  CARTA_PUBLIC_MENU_COLUMNS_BASE,
  CARTA_PUBLIC_MENU_COLUMNS_WITH_SCALE,
  CARTA_PUBLIC_MENU_COLUMNS_WITH_LIGHTBOX,
  isCartaPhotoScaleColumnError,
} from '@/lib/carta-menu-select'

export const dynamic = 'force-dynamic'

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

export default async function PublicCartaPage({
  searchParams,
}: {
  searchParams: Promise<{ embed?: string; web_controls?: string }>
}) {
  const { embed, web_controls } = await searchParams
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  let cartaEditHref: string | null = null
  let backHref: string | null = null
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle()
    const role = (profile?.role ?? null) as string | null
    backHref = role === 'manager' || role === 'admin' ? '/dashboard' : '/staff/dashboard'
    if (role === 'manager' || role === 'admin') {
      cartaEditHref = '/dashboard/carta'
    } else if (canEditCartaMenu(role)) {
      cartaEditHref = '/staff/carta'
    }
  }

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
    return (
      <main className="min-h-screen bg-white px-5 py-8">
        <div className="mx-auto w-full max-w-3xl rounded-2xl border border-red-200/80 bg-red-50/90 p-5 shadow-none">
          <p className="text-sm font-black uppercase tracking-widest text-red-800">No se pudo cargar la carta</p>
          <p className="mt-2 font-mono text-xs text-red-700">{error.message}</p>
        </div>
      </main>
    )
  }

  const menuRows = (data ?? []) as unknown as PublicMenuRow[]
  const nativeRes = await supabase.from('bdp_native_recipe_variants')
    .select(CARTA_NATIVE_VARIANTS_COLUMNS).eq('published', true)
  if (nativeRes.error) console.error('Native catalogue variants:', nativeRes.error.message)
  const nativeVariants = (nativeRes.data ?? []) as unknown as CartaNativeVariant[]
  const catalogFromDb = menuCategories.map((c) => ({
    id: c.id,
    name: c.name,
    parent_id: c.parent_id,
    sort_order: c.sort_order,
    slug: c.slug ?? null,
  }))
  const catalogFromItems = buildMenuCategoryCatalogFromItems(menuRows)
  const menuCatalog = mergeMenuCategoryCatalogs(catalogFromDb, catalogFromItems)

  let categoryCoverById: Record<string, string | null> = {}
  let categoryCoverScaleById: Record<string, 's' | 'm' | 'l'> = {}
  try {
    let resolved: Record<string, { url: string | null; scale: 's' | 'm' | 'l' }>
    if (user) {
      resolved = await resolveMenuCategoryCoverById(
        supabase,
        menuCategories.map((c) => ({
          id: c.id,
          cover_articulo_id: c.cover_articulo_id ?? null,
          cover_photo_url: c.cover_photo_url ?? null,
          cover_photo_scale: c.cover_photo_scale ?? null,
        }))
      )
    } else {
      resolved = resolveMenuCategoryCoverForPublicCarta(
        menuCategories.map((c) => ({
          id: c.id,
          cover_articulo_id: c.cover_articulo_id ?? null,
          cover_photo_url: c.cover_photo_url ?? null,
          cover_photo_scale: c.cover_photo_scale ?? null,
        })),
        menuRows
      )
    }
    const split = splitMenuCategoryCovers(resolved)
    categoryCoverById = split.categoryCoverById
    categoryCoverScaleById = split.categoryCoverScaleById
  } catch (e) {
    console.error('resolveMenuCategoryCover (carta):', e)
    const fallback = resolveMenuCategoryCoverForPublicCarta(
      menuCategories.map((c) => ({
        id: c.id,
        cover_articulo_id: c.cover_articulo_id ?? null,
        cover_photo_url: c.cover_photo_url ?? null,
        cover_photo_scale: c.cover_photo_scale ?? null,
      })),
      menuRows
    )
    const split = splitMenuCategoryCovers(fallback)
    categoryCoverById = split.categoryCoverById
    categoryCoverScaleById = split.categoryCoverScaleById
  }

  return (
    <PublicCarta
      items={menuRows}
      nativeVariants={nativeVariants}
      menuCategories={menuCatalog}
      categoryCoverById={categoryCoverById}
      categoryCoverScaleById={categoryCoverScaleById}
      backHref={backHref}
      cartaEditHref={cartaEditHref}
      catalogDisplay
      webControls={embed === '1' && web_controls === '1'}
    />
  )
}
