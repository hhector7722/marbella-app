'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { CartaCategoryCard, CartaCategoryGrid } from '@/components/carta/CartaCategoryGrid'
import { CartaCoversLoadingGate } from '@/components/carta/CartaCoversLoadingGate'
import { CartaLoadingOverlay } from '@/components/carta/CartaLoadingOverlay'
import {
  collectCartaProductPhotoUrls,
  collectPlatoMarbellaPhotoUrls,
} from '@/lib/carta-modal-images'
import { uniqueCartaCoverUrls, useCartaImagesPreloaded } from '@/lib/carta-cover-preload'
import { CartaLangPicker } from '@/components/carta/CartaLangPicker'
import { CartaSubcategoryPickerButton } from '@/components/carta/CartaSubcategoryPickerButton'
import { CartaSubcategoryPickerGrid } from '@/components/carta/CartaSubcategoryPickerGrid'
import { CartaSubcategoryPickerModalShell } from '@/components/carta/CartaSubcategoryPickerModalShell'
import { CartaStaffMenuProductCard } from '@/components/carta/CartaStaffMenuProductCard'
import { EventEncargoViewOrderButton } from '@/components/eventos/EventEncargoCartFooter'
import { CartaWholeRowScroller } from '@/components/carta/CartaWholeRowScroller'
import { StaffCartaModalEditToggle } from '@/components/carta/StaffCartaModalEditToggle'
import { CartaActiveToggleButton } from '@/components/carta/CartaActiveToggleButton'
import { subsWithVisibleProducts } from '@/lib/event-encargo-config'
import { type EventEncargoEditControl, type EventOrderCartaControl } from '@/lib/event-order-carta'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { useTrackModalApply } from '@/hooks/useTrackModalApply'
import { namedEntitySummary } from '@/lib/usage/modal-apply'
import { ChevronLeft, GripVertical, Pencil, X } from 'lucide-react'
import {
    type CartaLang,
    DEFAULT_CARTA_LANG,
    getCartaChildCategoryLabel,
    getCartaDisplayName,
    getCartaParentCategoryLabel,
    getCartaSubcategoryPickerLabel,
    tPublicUi,
} from '@/lib/carta-menu-i18n'
import { postCartaNavigation } from '@/lib/carta-iframe-bridge'
import { mergeEnteroMedioForCartaDisplay } from '@/lib/carta-medio-merge'
import { applyNativeCartaVariants, nativeCartaRowKey, type CartaNativeVariant } from '@/lib/carta-native-variants'
import { formatCartaPrice } from '@/lib/carta-price-display'
import { PlatoMarbellaMenuView } from '@/components/carta/PlatoMarbellaMenuView'
import { PlatoMarbellaModalSubheader } from '@/components/carta/PlatoMarbellaModalChrome'
import { PlatoMarbellaStaffGridView } from '@/components/carta/PlatoMarbellaStaffGridView'
import {
    applyPlatoMarbellaMergeIntoPlatosParentGroup,
    bucketMenuRowForPlatoMarbella,
    formatPlatoMarbellaMenuPrice,
    groupPlatoMarbellaItems,
    platoMarbellaRowsForReorderSection,
    platoMarbellaCategoryIdFromCatalog,
    platoMarbellaSlotsForLang,
    platosParentCategoryIdForPlatoMarbella,
    PLATO_MARBELLA_SLOTS,
    type MenuCategoryCatalogEntry,
    type PlatoMarbellaReorderSection,
    type PlatoMarbellaSlot,
} from '@/lib/carta-plato-marbella'
import { tPlatoMarbellaUi } from '@/lib/carta-menu-i18n'
import {
    type CartaPhotoScale,
    type CartaProductGridRowDensity,
    cartaProductGridRowDensity,
    chunkCartaProductGridRows,
    getCartaCategoryGridLayoutClass,
    getCartaProductGridRowCellClass,
    getCartaProductGridRowClass,
    getCartaProductGridRowFrameStyle,
    isCartaDrinksSection,
} from '@/lib/carta-product-photo'

export type DigitalMenuRow = {
    articulo_id: number
    bdp_native_proportion?: number
    articulo_nombre: string
    /** Solo modo edición: si el producto está oculto en carta (`digital_menu_overrides.is_hidden`). */
    editor_is_hidden?: boolean
    carta_nombre: string
    carta_nombre_es: string | null
    carta_nombre_ca: string | null
    carta_nombre_en: string | null
    departamento_id: number | null
    departamento_nombre: string | null
    category_id: string | null
    category_parent_id: string | null
    category_parent_name: string | null
    category_parent_name_es?: string | null
    category_parent_name_ca?: string | null
    category_parent_name_en?: string | null
    category_parent_sort_order: number | null
    category_parent_cover_photo_url: string | null
    category_child_id: string | null
    category_child_name: string | null
    category_child_name_es?: string | null
    category_child_name_ca?: string | null
    category_child_name_en?: string | null
    category_child_sort_order: number | null
    category_child_slug?: string | null
    plato_marbella_slot?: string | null
    plato_marbella_is_menu_price?: boolean | null
    plato_marbella_hide_name?: boolean | null
    recipe_id: string
    recipe_name: string
    descripcion: string | null
    precio: number | string | null
    /** Par entero/medio fusionado (solo UI): precio del artículo medio. */
    precio_medio_display?: number | string | null
    /** articulo_id del TPV medio emparejado (pedidos Entero/Medio). */
    medio_articulo_id?: number | null
    carta_dual_racion_enabled?: boolean | null
    override_precio_medio?: number | string | null
    carta_racion_entero_es?: string | null
    carta_racion_entero_ca?: string | null
    carta_racion_entero_en?: string | null
    carta_racion_medio_es?: string | null
    carta_racion_medio_ca?: string | null
    carta_racion_medio_en?: string | null
    photo_url: string | null
    lightbox_photo_url?: string | null
    carta_photo_scale?: CartaPhotoScale | string | null
    /** `digital_menu_overrides.sort_order` (orden dentro de la subcategoría en carta). */
    sort_order?: number | null
    /** Desde `map_tpv_receta.factor_porcion` vía vista carta. */
    tpv_factor_porcion?: number | null
}

type GroupedSub = {
    key: string
    title: string
    sortOrder: number
    rows: DigitalMenuRow[]
    coverPhotoUrl: string | null
    coverPhotoScale: CartaPhotoScale
}
type GroupedGroup = {
    key: string
    title: string
    /** Nombre padre en BD (español base) para orden fijo */
    parentTitleRaw: string
    sortOrder: number
    coverPhotoUrl: string | null
    coverPhotoScale: CartaPhotoScale
    _subList: GroupedSub[]
    _platoMarbellaBundleRows?: DigitalMenuRow[]
    _platoMarbellaLauncherArticuloId?: number
    _platoMarbellaHostSubKey?: string
}

function subPickerButtonLabel(sub: GroupedSub, lang: CartaLang, parentTitleRaw: string, uncategorized: string) {
    const row = sub.rows[0]
    const childRaw = (row?.category_child_name ?? '').trim()
    if (row) {
        const only = getCartaSubcategoryPickerLabel(lang, row, parentTitleRaw, childRaw).trim()
        if (only) return only
    }
    return sub.title.trim() || uncategorized
}

const DUAL_PORTION_PRICE_NOTE: Record<CartaLang, string> = {
    es: 'Disponible en ración entera o media ración. Precios: entero / medio.',
    ca: 'Disponible en ració sencera o mitja ració. Preus: sencera / mitja.',
    en: 'Available as a full or half portion. Prices: full / half.',
}

function hasDualPortionPrices(rows: DigitalMenuRow[]): boolean {
    return mergeEnteroMedioForCartaDisplay(rows).some(
        (row) =>
            Boolean(formatCartaPrice(row.precio).trim()) &&
            Boolean(formatCartaPrice(row.precio_medio_display).trim())
    )
}

const SPECIAL_SANDWICHES_FOOTER: Record<CartaLang, string> = {
    es: 'compañados con patatas chips',
    ca: 'Acompanyats amb patates xips',
    en: 'With crisps as a side.',
}

type ReorderScope = 'parents' | 'subs' | 'products' | null

function arrayMove<T>(arr: T[], from: number, to: number): T[] {
    if (from < 0 || to < 0 || from >= arr.length || to >= arr.length) return [...arr]
    const n = [...arr]
    const [item] = n.splice(from, 1)
    n.splice(to, 0, item as T)
    return n
}

function orderGroupsByKeys(groups: GroupedGroup[], keys: string[]): GroupedGroup[] {
    const m = new Map(groups.map((g) => [g.key, g] as const))
    const out: GroupedGroup[] = []
    const seen = new Set<string>()
    for (const k of keys) {
        const g = m.get(k)
        if (g) {
            out.push(g)
            seen.add(k)
        }
    }
    for (const g of groups) {
        if (!seen.has(g.key)) out.push(g)
    }
    return out
}

function orderSubListByKeys(subs: GroupedSub[], keys: string[]): GroupedSub[] {
    const m = new Map(subs.map((s) => [s.key, s] as const))
    const out: GroupedSub[] = []
    const seen = new Set<string>()
    for (const k of keys) {
        const s = m.get(k)
        if (s) {
            out.push({ ...s, rows: [...s.rows] })
            seen.add(k)
        }
    }
    for (const s of subs) {
        if (!seen.has(s.key)) out.push({ ...s, rows: [...s.rows] })
    }
    return out
}

function orderRowsByArticuloIds(rows: DigitalMenuRow[], ids: number[]): DigitalMenuRow[] {
    const m = new Map(rows.map((r) => [r.articulo_id, r] as const))
    const out: DigitalMenuRow[] = []
    const seen = new Set<number>()
    for (const id of ids) {
        const r = m.get(id)
        if (r) {
            out.push(r)
            seen.add(id)
        }
    }
    for (const r of rows) {
        if (!seen.has(r.articulo_id)) out.push(r)
    }
    return out
}

function applyReorderDrafts(
    base: GroupedGroup[],
    scope: ReorderScope,
    openKey: string | null,
    activeSubKey: string | null,
    parentKeysDraft: string[] | null,
    subKeysDraft: string[] | null,
    productIdsDraft: number[] | null
): GroupedGroup[] {
    if (!scope) return base
    if (scope === 'parents' && parentKeysDraft?.length) {
        return orderGroupsByKeys(base, parentKeysDraft)
    }
    if (scope === 'subs' && openKey && subKeysDraft?.length) {
        return base.map((g) => {
            if (g.key !== openKey) return g
            return { ...g, _subList: orderSubListByKeys(g._subList, subKeysDraft) }
        })
    }
    if (scope === 'products' && openKey && activeSubKey && productIdsDraft?.length) {
        return base.map((g) => {
            if (g.key !== openKey) return g
            return {
                ...g,
                _subList: g._subList.map((s) => {
                    if (s.key !== activeSubKey) return s
                    return { ...s, rows: orderRowsByArticuloIds(s.rows, productIdsDraft) }
                }),
            }
        })
    }
    return base
}


function isUuidLike(s: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s)
}

function EncargoCategoryLimitField({
    label,
    value,
    onChange,
}: {
    label: string
    value?: number
    onChange: (max: number | null) => void
}) {
    const display = value != null && value > 0 ? String(value) : ''
    return (
        <div className="flex w-full min-w-0 shrink-0 flex-col gap-1 sm:max-w-[200px]">
            <label className="text-[10px] font-black uppercase tracking-wide text-zinc-600">{label}</label>
            <input
                type="number"
                min={1}
                max={9999}
                value={display}
                placeholder="Sin límite"
                onChange={(e) => {
                    const raw = e.target.value.trim()
                    if (!raw) {
                        onChange(null)
                        return
                    }
                    const n = Number(raw)
                    if (!Number.isFinite(n) || n < 1) onChange(null)
                    else onChange(Math.floor(n))
                }}
                className="min-h-12 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm font-semibold text-zinc-900 outline-none focus-visible:ring-2 focus-visible:ring-[#36606F]/25"
            />
        </div>
    )
}

export function MenuAccordion({
    items,
    lang: controlledLang,
    onLangChange,
    hideLangPicker = false,
    editMode = false,
    onEditParentCategory,
    onEditChildCategory,
    onEditProduct,
    onToggleProductActive,
    productToggleBusyId,
    onPersistParentCategoryOrder,
    onPersistChildCategoryOrder,
    onPersistProductOrder,
    platoMarbellaCategoryId,
    onPlatoMarbellaSlotChange,
    platoMarbellaSlotSavingId,
    onPlatoMarbellaHideNameChange,
    platoMarbellaHideNameBusyId,
    menuCategories,
    showEmptyMenuChildCategories = false,
    categoryCoverById = {},
    categoryCoverScaleById = {},
    homeCompact = false,
    catalogDisplay = false,
    nativeVariants,
    eventOrder,
    eventEncargoEdit,
}: {
    items: DigitalMenuRow[]
    lang?: CartaLang
    onLangChange?: (next: CartaLang) => void
    hideLangPicker?: boolean
    editMode?: boolean
    onEditParentCategory?: (parentCategoryId: string) => void
    onEditChildCategory?: (childCategoryId: string) => void
    onEditProduct?: (articuloId: number) => void
    onToggleProductActive?: (articuloId: number) => void
    productToggleBusyId?: number | null
    onPersistParentCategoryOrder?: (orderedParentKeys: string[]) => boolean | Promise<boolean>
    onPersistChildCategoryOrder?: (parentKey: string, orderedChildKeys: string[]) => boolean | Promise<boolean>
    onPersistProductOrder?: (parentKey: string, subKey: string, orderedArticuloIds: number[]) => boolean | Promise<boolean>
    platoMarbellaCategoryId?: string | null
    onPlatoMarbellaSlotChange?: (
        articuloId: number,
        slot: PlatoMarbellaSlot | null,
        isMenuPrice: boolean
    ) => void | Promise<void>
    platoMarbellaSlotSavingId?: number | null
    onPlatoMarbellaHideNameChange?: (articuloId: number, hideName: boolean) => void | Promise<void>
    platoMarbellaHideNameBusyId?: number | null
    /** Catálogo menu (scope=menu) para pestañas vacías y reagrupar Plato Marbella. */
    menuCategories?: MenuCategoryCatalogEntry[]
    showEmptyMenuChildCategories?: boolean
    categoryCoverById?: Record<string, string | null>
    categoryCoverScaleById?: Record<string, CartaPhotoScale>
    /** Home staff/carta: grid más compacto sin scroll */
    homeCompact?: boolean
    /** Presentación de la carta pública, también para pedidos con selección de productos. */
    catalogDisplay?: boolean
    /** Read-only catalogue projection; never use for ordering or editing. */
    nativeVariants?: CartaNativeVariant[]
    /** Pedido por evento: misma carta con +/− por producto */
    eventOrder?: EventOrderCartaControl
    /** Configuración del encargo (productos/categorías/límites). */
    eventEncargoEdit?: EventEncargoEditControl
}) {
    const [internalLang, setInternalLang] = useState<CartaLang>(DEFAULT_CARTA_LANG)
    const controlled = controlledLang !== undefined && onLangChange !== undefined
    const lang = controlled ? controlledLang : internalLang
    const setLang = controlled ? onLangChange : setInternalLang

    const [openKey, setOpenKey] = useState<string | null>(null)
    const [modalEditActive, setModalEditActive] = useState(false)

    const trackMenuSection = useTrackModalApply('menu-accordion-section', 'Sección carta')
    const trackSubcategoryPick = useTrackModalApply('carta-subcategory-picker', 'Elegir subcategoría')

    useEffect(() => {
        setModalEditActive(false)
    }, [openKey])

    const encargoEditActive = Boolean(eventEncargoEdit?.active)
    const showHiddenProducts = editMode || modalEditActive || encargoEditActive
    const visibleItems = useMemo(() => {
        if (showHiddenProducts) return eventEncargoEdit ? items : items.filter(row=>!nativeVariants?.some(v=>v.legacy_articulo_id===row.articulo_id))
        const visible = items.filter(row => !row.editor_is_hidden)
        // The legacy edit/order paths still require a unique PLU. Never send variants there.
        return catalogDisplay && !eventOrder && !eventEncargoEdit && nativeVariants?.length
            ? applyNativeCartaVariants(visible, nativeVariants)
            : visible
    }, [items, showHiddenProducts, catalogDisplay, eventOrder, eventEncargoEdit, nativeVariants])

    const grouped = useMemo(() => {
        type Group = {
            key: string
            title: string
            parentTitleRaw: string
            sortOrder: number
            coverPhotoUrl: string | null
            coverPhotoScale: CartaPhotoScale
            subs: Map<string, { title: string; sortOrder: number; rows: DigitalMenuRow[] }>
        }

        const catalog = menuCategories ?? []
        const pmCategoryId =
            platoMarbellaCategoryId ?? platoMarbellaCategoryIdFromCatalog(catalog)

        const groups = new Map<string, Group>()
        for (const raw of visibleItems) {
            const row = bucketMenuRowForPlatoMarbella(raw, pmCategoryId, catalog)
            const parentTitleRaw = (row.category_parent_name?.trim() || 'Sin categoría').trim()
            const parentTitle = getCartaParentCategoryLabel(lang, row, tPublicUi(lang).uncategorized)
            const parentSort = row.category_parent_sort_order ?? 9999
            const parentKey = row.category_parent_id ?? `__no_parent__:${parentTitleRaw}`

            const childTitleRaw = row.category_child_name?.trim() || ''
            const childSort = row.category_child_sort_order ?? 9999
            const childKey = row.category_child_id ?? `__no_child__:${childTitleRaw}`

            const g = groups.get(parentKey) ?? {
                key: parentKey,
                title: parentTitle,
                parentTitleRaw,
                sortOrder: parentSort,
                coverPhotoUrl: null as string | null,
                coverPhotoScale: categoryCoverScaleById[parentKey] ?? 'm',
                subs: new Map(),
            }
            const cov =
                row.category_parent_cover_photo_url?.trim() ||
                categoryCoverById[parentKey]?.trim() ||
                null
            if (cov) g.coverPhotoUrl = cov
            if (categoryCoverScaleById[parentKey]) {
                g.coverPhotoScale = categoryCoverScaleById[parentKey]
            }

            const subTitle = getCartaChildCategoryLabel(lang, row, parentTitleRaw, childTitleRaw)

            const sg =
                g.subs.get(childKey) ?? {
                    title: subTitle,
                    sortOrder: childSort,
                    rows: [] as DigitalMenuRow[],
                }
            sg.rows.push(row)
            g.subs.set(childKey, sg)

            groups.set(parentKey, g)
        }

        const groupList = Array.from(groups.values()).sort((a, b) => {
            if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
            return a.parentTitleRaw.localeCompare(b.parentTitleRaw, 'es', { sensitivity: 'base' })
        })

        for (const g of groupList) {
            if (showEmptyMenuChildCategories && catalog.length) {
                for (const cat of catalog) {
                    if (cat.parent_id !== g.key || g.subs.has(cat.id)) continue
                    if (cat.id === pmCategoryId) continue
                    const childTitleRaw = cat.name.trim()
                    g.subs.set(cat.id, {
                        title: childTitleRaw,
                        sortOrder: cat.sort_order ?? 9999,
                        rows: [],
                    })
                }
            }

            applyPlatoMarbellaMergeIntoPlatosParentGroup(g, pmCategoryId, catalog)

            const subList = Array.from(g.subs.entries())
                .map(([k, v]) => ({ key: k, ...v }))
                .sort((a, b) => {
                    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
                    return a.title.localeCompare(b.title, 'es', { sensitivity: 'base' })
                })

            for (const s of subList) {
                s.rows.sort((a, b) => {
                    const sa = a.sort_order ?? 9999
                    const sb = b.sort_order ?? 9999
                    if (sa !== sb) return sa - sb
                    return getCartaDisplayName(a, lang).localeCompare(getCartaDisplayName(b, lang), 'es', {
                        sensitivity: 'base',
                    })
                })
            }

            const subsForDisplay = showEmptyMenuChildCategories
                ? subList
                : subList.filter((s) => s.rows.length > 0)

            ;(g as any)._subList = subsForDisplay.map((s) => ({
                ...s,
                title: s.title,
                coverPhotoUrl: categoryCoverById[s.key] ?? null,
                coverPhotoScale: categoryCoverScaleById[s.key] ?? 'm',
            }))
        }

        const withSubs = groupList.filter((g) => {
            const subs = (g as unknown as GroupedGroup)._subList
            return Array.isArray(subs) && subs.length > 0
        })
        return withSubs as unknown as GroupedGroup[]
    }, [
        visibleItems,
        lang,
        menuCategories,
        platoMarbellaCategoryId,
        showEmptyMenuChildCategories,
        categoryCoverById,
        categoryCoverScaleById,
    ])

    const groupedRef = useRef<GroupedGroup[]>([])
    groupedRef.current = grouped as GroupedGroup[]

    const [selectedSubKeyByGroup, setSelectedSubKeyByGroup] = useState<Record<string, string>>({})

    const [reorderScope, setReorderScope] = useState<ReorderScope>(null)
    const [parentKeysDraft, setParentKeysDraft] = useState<string[] | null>(null)
    const [subKeysDraft, setSubKeysDraft] = useState<string[] | null>(null)
    const [productIdsDraft, setProductIdsDraft] = useState<number[] | null>(null)
    const [reorderPick, setReorderPick] = useState<string | null>(null)
    const [committingReorder, setCommittingReorder] = useState(false)
    const [platoMarbellaReorderSection, setPlatoMarbellaReorderSection] =
        useState<PlatoMarbellaReorderSection>('entrante')
    const [platoMarbellaDetailOpen, setPlatoMarbellaDetailOpen] = useState(false)
    const [pendingPlateBuilderGroup, setPendingPlateBuilderGroup] = useState<string | null>(null)
    const lastPlateBuilderRequest = useRef(0)
    const [reorderPlatoMarbellaBundle, setReorderPlatoMarbellaBundle] = useState(false)

    const pmCategoryIdResolved =
        platoMarbellaCategoryId ?? platoMarbellaCategoryIdFromCatalog(menuCategories ?? [])

    const openGroupBase = useMemo(
        () => (openKey ? (grouped as GroupedGroup[]).find((g) => g.key === openKey) ?? null : null),
        [grouped, openKey]
    )

    const activeSubKeyForOpen = useMemo(() => {
        if (!openGroupBase) return null
        if (openGroupBase._subList.length <= 1) return openGroupBase._subList[0]?.key ?? null
        return selectedSubKeyByGroup[openGroupBase.key] || openGroupBase._subList[0]?.key || null
    }, [openGroupBase, selectedSubKeyByGroup])

    const displayGrouped = useMemo(
        () =>
            applyReorderDrafts(
                grouped as GroupedGroup[],
                reorderScope,
                openKey,
                activeSubKeyForOpen,
                parentKeysDraft,
                subKeysDraft,
                productIdsDraft
            ),
        [grouped, reorderScope, openKey, activeSubKeyForOpen, parentKeysDraft, subKeysDraft, productIdsDraft]
    )

    const openGroup = useMemo(
        () => (openKey ? displayGrouped.find((g) => g.key === openKey) ?? null : null),
        [displayGrouped, openKey]
    )

    /** Sub visible en el modal (para «Reordenar platos»): vacío si hay pestañas y ninguna elegida. */
    const modalProductSub = useMemo(() => {
        if (!openGroup) return null
        const list =
            openGroup._subList.length > 1
                ? openGroup._subList.filter((s) => s.key === selectedSubKeyByGroup[openGroup.key])
                : openGroup._subList
        return list[0] ?? null
    }, [openGroup, selectedSubKeyByGroup])

    const openHasMultipleSubs = (openGroup?._subList.length ?? 0) > 1
    const openSelectedSubKey = openGroup ? selectedSubKeyByGroup[openGroup.key] : undefined
    const openVisibleSubs = openGroup ? subsWithVisibleProducts(openGroup._subList) : []
    const openShowSubPicker =
        openHasMultipleSubs &&
        openVisibleSubs.length > 1 &&
        !openSelectedSubKey &&
        reorderScope !== 'subs'
    const openShowSubTabs =
        openHasMultipleSubs && (Boolean(openSelectedSubKey) || reorderScope === 'subs')
    const isSpecialSandwichesModal = !openShowSubPicker &&
        !reorderScope &&
        !platoMarbellaDetailOpen &&
        Boolean(
            modalProductSub &&
            (modalProductSub.rows.some((row) => row.category_child_slug === 'bocadillos-especiales') ||
                menuCategories?.some(
                    (category) =>
                        category.id === modalProductSub.key &&
                        category.slug === 'bocadillos-especiales'
                ))
        )

    const canModalEdit = Boolean(onEditProduct)
    const modalEditMode = editMode || modalEditActive || encargoEditActive
    const encargoToggleProduct = encargoEditActive ? eventEncargoEdit?.onToggleProduct : undefined
    const effectiveToggleProduct = encargoToggleProduct ?? onToggleProductActive

    const modalEditToggle =
        canModalEdit && openGroup && !openShowSubPicker ? (
            <StaffCartaModalEditToggle
                active={modalEditActive}
                onClick={() => setModalEditActive((v) => !v)}
            />
        ) : null

    const homeCategoryGroups = useMemo(() => {
        const groups = displayGrouped as GroupedGroup[]
        if (encargoEditActive) {
            return groups.filter((g) => g._subList.some((sub) => sub.rows.length > 0))
        }
        return groups.filter((g) => subsWithVisibleProducts(g._subList).length > 0)
    }, [displayGrouped, encargoEditActive])

    const homeCategoryGridLayoutClass = useMemo(
        () => getCartaCategoryGridLayoutClass(homeCategoryGroups.length),
        [homeCategoryGroups.length]
    )

    const eventOrderGaplessGrid = Boolean(eventOrder?.tapToAdd && !encargoEditActive)
    const pageWholeProductRows = catalogDisplay && !eventEncargoEdit && !reorderScope

    const homeCategoryCoverUrls = useMemo(
        () => homeCategoryGroups.map((g) => g.coverPhotoUrl),
        [homeCategoryGroups]
    )

    const platoBundleRows = openGroup?._platoMarbellaBundleRows ?? null
    const platoLauncherArticuloId = openGroup?._platoMarbellaLauncherArticuloId
    const hasPlatoMarbellaBundle = (platoBundleRows?.length ?? 0) > 0
    const platoMarbellaGrouped = useMemo(
        () => (platoBundleRows ? groupPlatoMarbellaItems(platoBundleRows) : null),
        [platoBundleRows]
    )
    const platoGridMenuPrice = platoMarbellaGrouped?.menuPrice ?? null
    const platoLauncherTitle = tPlatoMarbellaUi(lang).menuModalTitle
    const platoLauncherPriceLabel =
        platoGridMenuPrice != null ? formatPlatoMarbellaMenuPrice(platoGridMenuPrice) : undefined
    const platosParentId = platosParentCategoryIdForPlatoMarbella(menuCategories ?? [])
    const isOpenPlatosParent = Boolean(openGroup && platosParentId && openGroup.key === platosParentId)

    useEffect(() => {
        if (!openKey) setPlatoMarbellaDetailOpen(false)
    }, [openKey])

    useEffect(() => {
        setPlatoMarbellaDetailOpen(false)
    }, [openSelectedSubKey])

    useEffect(() => {
        if (!homeCompact) return
        const isCategoriesRoot =
            openKey === null &&
            !openShowSubPicker &&
            !platoMarbellaDetailOpen &&
            reorderScope === null
        postCartaNavigation(window.location.pathname, isCategoriesRoot)
    }, [
        homeCompact,
        openKey,
        openShowSubPicker,
        platoMarbellaDetailOpen,
        reorderScope,
    ])

    // «+» desde Ver pedido: vuelve al configurador, nunca suma un plato sin opciones.
    useEffect(() => {
        const request = eventOrder?.platoBuilderRequest ?? 0
        if (!request || lastPlateBuilderRequest.current === request) return
        lastPlateBuilderRequest.current = request
        const group = (grouped as GroupedGroup[]).find(
            (g) => (g._platoMarbellaBundleRows?.length ?? 0) > 0
                && g._platoMarbellaLauncherArticuloId != null
        )
        if (!group) return
        setOpenKey(group.key)
        const visible = subsWithVisibleProducts(group._subList)
        if (visible.length) {
            setSelectedSubKeyByGroup((prev) => ({ ...prev, [group.key]: visible[0].key }))
        }
        setPendingPlateBuilderGroup(group.key)
    }, [eventOrder?.platoBuilderRequest, grouped])

    useEffect(() => {
        if (!pendingPlateBuilderGroup ||
            pendingPlateBuilderGroup !== openGroup?.key ||
            openShowSubPicker) return
        setPlatoMarbellaDetailOpen(true)
        setPendingPlateBuilderGroup(null)
    }, [pendingPlateBuilderGroup, openGroup?.key, openShowSubPicker])

    const openPlatoMarbella = Boolean(
        platoMarbellaDetailOpen && hasPlatoMarbellaBundle && !openShowSubPicker
    )

    const openModalImageUrls = useMemo(() => {
        if (!openGroup) return []
        if (openShowSubPicker) {
            return uniqueCartaCoverUrls(openGroup._subList.map((s) => s.coverPhotoUrl))
        }
        if (openPlatoMarbella && platoBundleRows && platoBundleRows.length > 0) {
            return collectPlatoMarbellaPhotoUrls(platoBundleRows)
        }
        const subs =
            openHasMultipleSubs && openSelectedSubKey
                ? openGroup._subList.filter((s) => s.key === openSelectedSubKey)
                : openGroup._subList
        return collectCartaProductPhotoUrls(subs.flatMap((s) => s.rows))
    }, [
        openGroup,
        openShowSubPicker,
        openPlatoMarbella,
        platoBundleRows,
        openHasMultipleSubs,
        openSelectedSubKey,
    ])

    // Imagen y geometría completas antes de revelar la carta: evita ver
    // el contenedor blanco, el salto de tamaño y las filas reacomodándose.
    const homeImagesReady = useCartaImagesPreloaded(
        catalogDisplay ? uniqueCartaCoverUrls(homeCategoryCoverUrls) : []
    )
    const modalImagesReady = useCartaImagesPreloaded(
        catalogDisplay && openGroup ? openModalImageUrls : []
    )
    const modalVisualKey = [openKey ?? '', openSelectedSubKey ?? '', openPlatoMarbella ? 'plato' : 'grid', lang].join(':')
    const [preparedModal, setPreparedModal] = useState<string | null>(null)
    useEffect(() => {
        if (!catalogDisplay || !openGroup || !modalImagesReady) return
        let frameTwo = 0
        const frameOne = requestAnimationFrame(() => {
            frameTwo = requestAnimationFrame(() => setPreparedModal(modalVisualKey))
        })
        return () => {
            cancelAnimationFrame(frameOne)
            cancelAnimationFrame(frameTwo)
        }
    }, [catalogDisplay, openGroup, modalImagesReady, modalVisualKey])
    const modalReady = !catalogDisplay || (modalImagesReady && preparedModal === modalVisualKey)
    const catalogShowingLoader =
        catalogDisplay && (!homeImagesReady || (openGroup != null && !modalReady))

    const openPlatoMenuPrice = useMemo(() => {
        if (!openPlatoMarbella || !platoBundleRows) return null
        return groupPlatoMarbellaItems(platoBundleRows).menuPrice
    }, [openPlatoMarbella, platoBundleRows])

    const showPlatoModalChrome =
        openPlatoMarbella && !openShowSubPicker && reorderScope !== 'products'

    useEffect(() => {
        if (reorderScope === 'parents') {
            setOpenKey(null)
        }
    }, [reorderScope])

    const handleParentReorderTap = useCallback(
        (groupKey: string) => {
            if (!parentKeysDraft || !isUuidLike(groupKey)) return
            if (!reorderPick) {
                setReorderPick(groupKey)
                return
            }
            if (reorderPick === groupKey) {
                setReorderPick(null)
                return
            }
            const from = parentKeysDraft.indexOf(reorderPick)
            const to = parentKeysDraft.indexOf(groupKey)
            if (from < 0 || to < 0) {
                setReorderPick(null)
                return
            }
            setParentKeysDraft(arrayMove(parentKeysDraft, from, to))
            setReorderPick(null)
        },
        [parentKeysDraft, reorderPick]
    )

    const handleSubReorderTap = useCallback(
        (subKey: string) => {
            if (!subKeysDraft || !isUuidLike(subKey)) return
            if (!reorderPick) {
                setReorderPick(subKey)
                return
            }
            if (reorderPick === subKey) {
                setReorderPick(null)
                return
            }
            const from = subKeysDraft.indexOf(reorderPick)
            const to = subKeysDraft.indexOf(subKey)
            if (from < 0 || to < 0) {
                setReorderPick(null)
                return
            }
            setSubKeysDraft(arrayMove(subKeysDraft, from, to))
            setReorderPick(null)
        },
        [subKeysDraft, reorderPick]
    )

    const handleProductReorderTap = useCallback(
        (articuloId: number) => {
            if (!productIdsDraft) return
            const idStr = String(articuloId)
            if (!reorderPick) {
                setReorderPick(idStr)
                return
            }
            if (reorderPick === idStr) {
                setReorderPick(null)
                return
            }
            const from = productIdsDraft.indexOf(Number(reorderPick))
            const to = productIdsDraft.indexOf(articuloId)
            if (from < 0 || to < 0) {
                setReorderPick(null)
                return
            }
            setProductIdsDraft(arrayMove(productIdsDraft, from, to))
            setReorderPick(null)
        },
        [productIdsDraft, reorderPick]
    )

    const cancelReorder = useCallback(() => {
        setReorderScope(null)
        setParentKeysDraft(null)
        setSubKeysDraft(null)
        setProductIdsDraft(null)
        setReorderPick(null)
        setPlatoMarbellaReorderSection('entrante')
        setReorderPlatoMarbellaBundle(false)
    }, [])

    const startSubProductReorder = useCallback((subRows: DigitalMenuRow[]) => {
        setReorderPlatoMarbellaBundle(false)
        setPlatoMarbellaDetailOpen(false)
        setReorderPick(null)
        setProductIdsDraft(subRows.map((r) => r.articulo_id))
        setReorderScope('products')
    }, [])

    const startPlatoMarbellaProductReorder = useCallback(
        (subRows: DigitalMenuRow[], section: PlatoMarbellaReorderSection = 'entrante') => {
            setReorderPlatoMarbellaBundle(true)
            setPlatoMarbellaDetailOpen(true)
            setPlatoMarbellaReorderSection(section)
            setProductIdsDraft(
                platoMarbellaRowsForReorderSection(subRows, section).map((r) => r.articulo_id)
            )
            setReorderPick(null)
            setReorderScope('products')
        },
        []
    )

    const commitReorder = useCallback(async () => {
        if (!reorderScope || committingReorder) return
        setCommittingReorder(true)
        try {
            let ok = true
            if (reorderScope === 'parents' && parentKeysDraft && onPersistParentCategoryOrder) {
                ok = await onPersistParentCategoryOrder(parentKeysDraft)
            } else if (reorderScope === 'subs' && openKey && subKeysDraft && onPersistChildCategoryOrder) {
                ok = await onPersistChildCategoryOrder(openKey, subKeysDraft)
            } else if (
                reorderScope === 'products' &&
                openKey &&
                productIdsDraft &&
                onPersistProductOrder
            ) {
                const subKey = reorderPlatoMarbellaBundle
                    ? pmCategoryIdResolved
                    : activeSubKeyForOpen ?? openGroup?._platoMarbellaHostSubKey ?? null
                if (subKey) {
                    ok = await onPersistProductOrder(openKey, subKey, productIdsDraft)
                }
            }
            if (ok) {
                cancelReorder()
            }
        } finally {
            setCommittingReorder(false)
        }
    }, [
        reorderScope,
        committingReorder,
        parentKeysDraft,
        subKeysDraft,
        productIdsDraft,
        openKey,
        activeSubKeyForOpen,
        onPersistParentCategoryOrder,
        onPersistChildCategoryOrder,
        onPersistProductOrder,
        cancelReorder,
        reorderPlatoMarbellaBundle,
        pmCategoryIdResolved,
        openGroup?._platoMarbellaHostSubKey,
    ])

    if (items.length === 0) {
        return (
            <div className="rounded-xl bg-white p-6 text-center">
                <p className="text-sm font-medium text-zinc-500">No hay platos en carta con mapeo TPV todavía.</p>
            </div>
        )
    }

    const headerToggle = (groupKey: string) => {
        if (openKey !== groupKey) {
            const group = groupedRef.current.find((g) => g.key === groupKey);
            if (group) trackMenuSection(namedEntitySummary(group.title));
        }
        setOpenKey((prev) => {
            if (prev === groupKey) {
                setSelectedSubKeyByGroup((p) => {
                    const n = { ...p }
                    delete n[groupKey]
                    return n
                })
                return null
            }
            const group = groupedRef.current.find((g) => g.key === groupKey)
            if (group && group._subList.length > 1) {
                const visible = subsWithVisibleProducts(group._subList)
                if (visible.length === 1 || (catalogDisplay && !eventEncargoEdit && visible.length > 1)) {
                    // La carta navegable entra directamente en la primera subcategoría.
                    setSelectedSubKeyByGroup((p) => ({ ...p, [groupKey]: visible[0].key }))
                } else {
                    setSelectedSubKeyByGroup((p) => {
                        const n = { ...p }
                        delete n[groupKey]
                        return n
                    })
                }
            }
            return groupKey
        })
    }

    const encargoParentIsActive = useCallback(
        (group: GroupedGroup) => {
            if (!eventEncargoEdit) return true
            for (const sub of group._subList) {
                for (const row of sub.rows) {
                    if (eventEncargoEdit.enabledProductIds.has(nativeCartaRowKey(row))) return true
                }
            }
            return false
        },
        [eventEncargoEdit]
    )

    const encargoSubIsActive = useCallback(
        (sub: GroupedSub) => {
            if (!eventEncargoEdit) return true
            return sub.rows.some((row) => eventEncargoEdit.enabledProductIds.has(nativeCartaRowKey(row)))
        },
        [eventEncargoEdit]
    )

    const encargoCategoryToggleOverlay = (
        active: boolean,
        busy: boolean,
        onToggle: (e: MouseEvent) => void
    ) => (
        <span className="absolute right-0 top-0 z-20 sm:right-0.5 sm:top-0.5">
            <CartaActiveToggleButton active={active} busy={busy} onClick={onToggle} />
        </span>
    )

    const homeGridCentered = hideLangPicker && homeCompact && !reorderScope

    const gridBlock = (
        <CartaCoversLoadingGate
            urls={homeCategoryCoverUrls}
            preloaded={catalogDisplay && homeImagesReady}
            className={cn(
                'w-full min-h-0 flex-1',
                !hideLangPicker && 'mt-4 sm:mt-5'
            )}
        >
            <div
                className={cn(
                    'min-h-0 w-full flex-1',
                    homeGridCentered
                        ? 'flex flex-col justify-center overflow-y-auto overscroll-contain custom-scrollbar'
                        : 'flex flex-col'
                )}
            >
                <CartaCategoryGrid
                    compact={homeCompact}
                    layoutClassName={homeCategoryGridLayoutClass}
                    className={cn(
                        'w-full shrink-0',
                        hideLangPicker && !homeGridCentered && 'min-h-0 flex-1 pt-0',
                        !hideLangPicker && 'mt-0'
                    )}
                >
                    {homeCategoryGroups.map((group) => {
                        const isOpen = openKey === group.key

                        if (reorderScope === 'parents') {
                            return (
                                <CartaCategoryCard
                                    key={group.key}
                                    title={group.title}
                                    coverPhotoUrl={group.coverPhotoUrl}
                                    coverPhotoScale={group.coverPhotoScale}
                                    nativeImg
                                    highlighted={reorderPick === group.key && isUuidLike(group.key)}
                                    disabled={!isUuidLike(group.key)}
                                    onClick={() => handleParentReorderTap(group.key)}
                                />
                            )
                        }

                        return (
                            <div key={group.key} className="flex min-w-0 w-full items-stretch">
                                {editMode && onPersistParentCategoryOrder && !reorderScope ? (
                                    <button
                                        type="button"
                                        className="flex w-10 shrink-0 touch-manipulation items-center justify-center self-stretch bg-zinc-50/80 text-[#36606F] active:bg-zinc-100 sm:w-11"
                                        aria-label="Cambiar posición de secciones"
                                        title="Cambiar posición de secciones"
                                        onClick={(e) => {
                                            e.preventDefault()
                                            e.stopPropagation()
                                            setOpenKey(null)
                                            setReorderPick(null)
                                            setParentKeysDraft(groupedRef.current.map((g) => g.key))
                                            setReorderScope('parents')
                                        }}
                                    >
                                        <GripVertical className="h-5 w-5" strokeWidth={2.5} />
                                    </button>
                                ) : null}
                                <CartaCategoryCard
                                    className="min-w-0 flex-1"
                                    compact={homeCompact}
                                    title={group.title}
                                    coverPhotoUrl={group.coverPhotoUrl}
                                    coverPhotoScale={group.coverPhotoScale}
                                    nativeImg
                                    ariaExpanded={isOpen}
                                    onClick={() => headerToggle(group.key)}
                                    overlay={
                                        encargoEditActive && eventEncargoEdit ? (
                                            encargoCategoryToggleOverlay(
                                                encargoParentIsActive(group),
                                                false,
                                                (e) => {
                                                    e.preventDefault()
                                                    e.stopPropagation()
                                                    eventEncargoEdit.onToggleParentCategory(group.key)
                                                }
                                            )
                                        ) : editMode && isUuidLike(group.key) && onEditParentCategory ? (
                                            <Button
                                                type="button"
                                                variant="tertiary"
                                                instance={`menu-accordion-editar-categoria-${group.key}`}
                                                onClick={(e) => {
                                                    e.preventDefault()
                                                    e.stopPropagation()
                                                    onEditParentCategory(group.key)
                                                }}
                                                aria-label="Editar categoría"
                                                icon={<Pencil className="h-5 w-5" strokeWidth={2.5} />}
                                                className="absolute right-0 top-0 z-20"
                                            />
                                        ) : null
                                    }
                                />
                            </div>
                        )
                    })}
                </CartaCategoryGrid>
            </div>
        </CartaCoversLoadingGate>
    )
    return (
        <div className={hideLangPicker ? 'flex min-h-0 flex-1 flex-col' : 'space-y-6'}>
            {!hideLangPicker ? (
                <div className="w-full pt-1">
                    <CartaLangPicker lang={lang} onChange={setLang} />
                </div>
            ) : null}

            {reorderScope ? (
                <div className="flex shrink-0 flex-col gap-2 rounded-xl bg-amber-50 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <span className="flex min-w-0 items-start gap-2 text-[11px] font-black uppercase leading-snug tracking-wide text-amber-950 sm:items-center">
                        <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-amber-800 sm:mt-0" aria-hidden />
                        <span className="min-w-0">
                            {reorderScope === 'parents' &&
                                '1) Pulsa la sección a mover. 2) Pulsa la posición destino (el resto se corre). 3) Guardar orden.'}
                            {reorderScope === 'subs' &&
                                '1) Pulsa la pestaña a mover. 2) Pulsa la posición destino. 3) Guardar orden.'}
                            {reorderScope === 'products' &&
                                '1) Pulsa el plato a mover. 2) Pulsa el destino (otra tarjeta). 3) Guardar orden.'}
                        </span>
                    </span>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            instance="menu-accordion-reorder-cancelar"
                            onClick={cancelReorder}
                            disabled={committingReorder}
                        >
                            Cancelar
                        </Button>
                        <Button
                            type="button"
                            variant="primary"
                            instance="menu-accordion-reorder-guardar"
                            onClick={() => void commitReorder()}
                            disabled={committingReorder}
                            loading={committingReorder}
                            loadingLabel="Guardar orden"
                        >
                            Guardar orden
                        </Button>
                    </div>
                </div>
            ) : null}

            <div className={cn('min-h-0 flex-1', hideLangPicker && 'flex flex-col')}>
                {gridBlock}
            </div>

            <Modal
                open={openGroup != null}
                onClose={() => setOpenKey(null)}
                title={openGroup?.title ?? ''}
                variant="amplify"
                layer="base"
                instance="menu-accordion-section"
                hideHeader
                scrollContent={false}
                containerClassName={cn(
                    openPlatoMarbella && 'p-2 sm:p-2.5',
                    catalogDisplay && (modalReady ? 'carta-catalog-modal-ready' : 'carta-catalog-modal-preparing')
                )}
                ariaLabel={openGroup?.title ?? 'Sección carta'}
                footer={
                    eventOrder?.openCart && !eventEncargoEdit && !reorderScope ? (
                        <div data-pedido-section-footer className="flex w-full items-center justify-center">
                            <EventEncargoViewOrderButton
                                instance="menu-accordion-ver-pedido"
                                units={eventOrder.totalUnits ?? 0}
                                onClick={eventOrder.openCart}
                            />
                        </div>
                    ) : undefined
                }
            >
                    {openGroup == null ? null : openShowSubPicker ? (
                        <CartaSubcategoryPickerModalShell
                            title={openGroup.title}
                            onClose={() => setOpenKey(null)}
                        >
                            <CartaCoversLoadingGate
                                urls={openModalImageUrls}
                                preloaded={catalogDisplay && modalImagesReady}
                                fitContent
                                className="bg-white px-2.5 py-2 sm:px-3 sm:py-2.5"
                            >
                                <CartaSubcategoryPickerGrid count={openGroup._subList.length}>
                                    {openGroup._subList.map((sub) => (
                                        <CartaSubcategoryPickerButton
                                            key={sub.key}
                                            variant="grid"
                                            label={subPickerButtonLabel(
                                                sub,
                                                lang,
                                                openGroup.parentTitleRaw,
                                                tPublicUi(lang).uncategorized
                                            )}
                                            coverPhotoUrl={sub.coverPhotoUrl}
                                            coverPhotoScale={sub.coverPhotoScale}
                                            onClick={() => {
                                                trackSubcategoryPick(
                                                    subPickerButtonLabel(
                                                        sub,
                                                        lang,
                                                        openGroup.parentTitleRaw,
                                                        tPublicUi(lang).uncategorized
                                                    ),
                                                    { groupKey: openGroup.key, subKey: sub.key }
                                                );
                                                setSelectedSubKeyByGroup((p) => ({
                                                    ...p,
                                                    [openGroup.key]: sub.key,
                                                }));
                                            }}
                                            overlay={
                                                encargoEditActive && eventEncargoEdit
                                                    ? encargoCategoryToggleOverlay(
                                                          encargoSubIsActive(sub),
                                                          false,
                                                          (e) => {
                                                              e.preventDefault()
                                                              e.stopPropagation()
                                                              eventEncargoEdit.onToggleSubCategory(
                                                                  openGroup.key,
                                                                  sub.key
                                                              )
                                                          }
                                                      )
                                                    : undefined
                                            }
                                        />
                                    ))}
                                </CartaSubcategoryPickerGrid>
                            </CartaCoversLoadingGate>
                        </CartaSubcategoryPickerModalShell>
                    ) : (
                    <div
                        className={cn(
                            'relative z-10 flex w-full max-w-lg flex-col overflow-hidden rounded-[22px] bg-white animate-in zoom-in-95 duration-200 sm:max-w-xl',
                            showPlatoModalChrome
                                ? 'carta-plato-modal-shell min-h-0'
                                : 'carta-modal-shell-max min-h-0',
                            catalogDisplay && !openPlatoMarbella && 'carta-browse-modal',
                            catalogDisplay && !openPlatoMarbella && !modalEditMode && 'carta-browse-modal-compact',
                            catalogDisplay && openPlatoMarbella && 'carta-plato-modal-compact'
                        )}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {openPlatoMarbella && !openShowSubTabs ? (
                            <div className="flex w-full shrink-0 items-center gap-1 bg-white px-3 py-2.5 sm:px-3.5 sm:py-3">
                                <button
                                    type="button"
                                    className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl text-[#36606F] active:bg-zinc-100"
                                    aria-label={tPlatoMarbellaUi(lang).backToPlatos}
                                    onClick={() => setPlatoMarbellaDetailOpen(false)}
                                >
                                    <ChevronLeft className="h-6 w-6 sm:h-7 sm:w-7" strokeWidth={2.5} />
                                </button>

                                <div className="min-w-0 flex-1">
                                    <div className="flex min-w-0 items-baseline justify-center gap-2">
                                        <p className="min-w-0 max-w-[70%] truncate text-center text-[11px] font-black uppercase leading-tight tracking-wide text-[#36606F] sm:text-xs">
                                            {platoLauncherTitle}
                                        </p>
                                        {platoLauncherPriceLabel ? (
                                            <p className="shrink-0 text-[13px] font-black tabular-nums leading-none text-[#36606F] sm:text-[15px]">
                                                {platoLauncherPriceLabel}
                                            </p>
                                        ) : null}
                                    </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-0.5">
                                    {modalEditToggle}
                                    {catalogDisplay && !eventEncargoEdit ? null : (
                                        <button
                                            type="button"
                                            className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl text-[#36606F] active:bg-zinc-100"
                                            aria-label="Cerrar"
                                            onClick={() => setOpenKey(null)}
                                        >
                                            <X className="h-5 w-5 sm:h-6 sm:w-6" strokeWidth={2.5} />
                                        </button>
                                    )}
                                </div>
                            </div>
                        ) : (
                        <div
                            className={cn(
                                'flex shrink-0 bg-white px-2 sm:px-3',
                                showPlatoModalChrome && openShowSubTabs
                                    ? 'flex-col gap-0 py-1 sm:py-1.5'
                                    : openShowSubTabs
                                      ? 'flex-col gap-1 py-2 sm:gap-1.5 sm:py-2.5'
                                      : 'items-center gap-1.5 py-2 sm:gap-2 sm:py-2.5'
                            )}
                        >
                            {openShowSubTabs && catalogDisplay && !eventEncargoEdit && !reorderScope ? (
                                <div className="flex min-w-0 items-center justify-between gap-1.5">
                                    <div className="flex min-w-0 flex-1 items-center gap-1">
                                        <button
                                            type="button"
                                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white active:bg-white/10"
                                            aria-label="Volver a las categorías"
                                            onClick={() => setOpenKey(null)}
                                        >
                                            <ChevronLeft className="h-6 w-6" strokeWidth={2.5} />
                                        </button>
                                        <h2 className="truncate text-sm font-black uppercase tracking-wide text-white">
                                            {openGroup.title}
                                        </h2>
                                    </div>
                                    {modalEditToggle}
                                </div>
                            ) : openShowSubTabs ? (
                                <div className="flex min-w-0 items-center justify-between gap-1.5">
                                    {modalEditMode &&
                                    !reorderScope &&
                                    ((onPersistChildCategoryOrder && openGroup._subList.length > 1) ||
                                        (onPersistProductOrder &&
                                            modalProductSub &&
                                            modalProductSub.rows.length > 0)) ? (
                                        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-start gap-1 sm:gap-1.5">
                                            {onPersistChildCategoryOrder && openGroup._subList.length > 1 ? (
                                                <button
                                                    type="button"
                                                    className="min-h-[48px] shrink-0 border-0 bg-transparent px-2 py-1 text-[10px] font-black uppercase leading-tight tracking-wide text-[#36606F] shadow-none outline-none ring-0 active:opacity-70 sm:px-2.5 sm:text-[11px]"
                                                    onClick={() => {
                                                        setReorderPick(null)
                                                        setSubKeysDraft(openGroup._subList.map((s) => s.key))
                                                        setReorderScope('subs')
                                                    }}
                                                >
                                                    Reordenar pestañas
                                                </button>
                                            ) : null}
                                            {onPersistProductOrder &&
                                            modalProductSub &&
                                            modalProductSub.rows.length > 0 ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        className="min-h-[48px] shrink-0 border-0 bg-transparent px-2 py-1 text-[10px] font-black uppercase leading-tight tracking-wide text-[#36606F] shadow-none outline-none ring-0 active:opacity-70 sm:px-2.5 sm:text-[11px]"
                                                        onClick={() =>
                                                            startSubProductReorder(modalProductSub.rows)
                                                        }
                                                    >
                                                        {tPlatoMarbellaUi(lang).staffReorderPlatos}
                                                    </button>
                                                    {hasPlatoMarbellaBundle && platoBundleRows ? (
                                                        <button
                                                            type="button"
                                                            className="min-h-[48px] shrink-0 border-0 bg-transparent px-2 py-1 text-[10px] font-black uppercase leading-tight tracking-wide text-[#36606F] shadow-none outline-none ring-0 active:opacity-70 sm:px-2.5 sm:text-[11px]"
                                                            onClick={() =>
                                                                startPlatoMarbellaProductReorder(
                                                                    platoBundleRows,
                                                                    'entrante'
                                                                )
                                                            }
                                                        >
                                                            {tPlatoMarbellaUi(lang).staffOrganizeMarbellaMenu}
                                                        </button>
                                                    ) : null}
                                                </>
                                            ) : null}
                                        </div>
                                    ) : (
                                        <span className="min-w-0 flex-1" aria-hidden />
                                    )}
                                    <div className="flex shrink-0 items-center gap-0.5">
                                        {modalEditToggle}
                                        <button
                                            type="button"
                                            className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl text-[#36606F] active:bg-zinc-100"
                                            aria-label="Cerrar"
                                            onClick={() => setOpenKey(null)}
                                        >
                                            <X className="h-5 w-5 sm:h-6 sm:w-6" strokeWidth={2.5} />
                                        </button>
                                    </div>
                                </div>
                            ) : null}
                            {openShowSubTabs ? (
                                <div className={cn(
                                    'flex min-w-0',
                                    catalogDisplay && !eventEncargoEdit
                                        ? 'carta-catalog-subtabs overflow-visible'
                                        : 'overflow-x-auto pb-0.5'
                                )} aria-label={catalogDisplay ? 'Cambiar subcategoría' : undefined}>
                                    <div className="flex w-full min-w-0 flex-nowrap gap-1 sm:gap-1.5">
                                        {openGroup._subList.map((sub) => {
                                            const isActive = openSelectedSubKey === sub.key
                                            const picked =
                                                reorderScope === 'subs' &&
                                                reorderPick === sub.key &&
                                                isUuidLike(sub.key)
                                            if (reorderScope === 'subs') {
                                                return (
                                                    <div
                                                        key={sub.key}
                                                        className="relative min-w-0 flex-1 basis-0"
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSubReorderTap(sub.key)}
                                                            className={cn(
                                                                'flex min-h-[48px] w-full min-w-0 flex-col items-center justify-center rounded-lg px-0.5 py-1.5 text-center text-[10px] font-black uppercase leading-tight tracking-wide sm:rounded-xl sm:px-1.5 sm:py-2 sm:text-[11px]',
                                                                'border-0 bg-transparent shadow-none',
                                                                isActive
                                                                    ? 'text-[#36606F]'
                                                                    : 'text-[#36606F]/60 active:opacity-80',
                                                                picked && 'bg-amber-100/90'
                                                            )}
                                                        >
                                                            <span className="line-clamp-3 min-w-0">
                                                                {subPickerButtonLabel(
                                                                    sub,
                                                                    lang,
                                                                    openGroup.parentTitleRaw,
                                                                    tPublicUi(lang).uncategorized
                                                                )}
                                                            </span>
                                                        </button>
                                                    </div>
                                                )
                                            }
                                            return (
                                                <CartaSubcategoryPickerButton
                                                    key={sub.key}
                                                    variant="label"
                                                    label={subPickerButtonLabel(
                                                        sub,
                                                        lang,
                                                        openGroup.parentTitleRaw,
                                                        tPublicUi(lang).uncategorized
                                                    )}
                                                    isActive={isActive}
                                                    className={
                                                        modalEditMode &&
                                                        onEditChildCategory &&
                                                        isUuidLike(sub.key)
                                                            ? 'pr-5 sm:pr-6'
                                                            : undefined
                                                    }
                                                    onClick={() =>
                                                        setSelectedSubKeyByGroup((p) => ({
                                                            ...p,
                                                            [openGroup.key]: sub.key,
                                                        }))
                                                    }
                                                    overlay={
                                                        encargoEditActive && eventEncargoEdit ? (
                                                            <span className="absolute right-0 top-1/2 z-10 -translate-y-1/2">
                                                                <CartaActiveToggleButton
                                                                    active={encargoSubIsActive(sub)}
                                                                    onClick={(e) => {
                                                                        e.preventDefault()
                                                                        e.stopPropagation()
                                                                        eventEncargoEdit.onToggleSubCategory(
                                                                            openGroup.key,
                                                                            sub.key
                                                                        )
                                                                    }}
                                                                />
                                                            </span>
                                                        ) : modalEditMode &&
                                                          onEditChildCategory &&
                                                          isUuidLike(sub.key) ? (
                                                            <span
                                                                className="absolute right-0 top-1/2 z-10 flex -translate-y-1/2 items-stretch pr-0.5"
                                                                onClick={(e) => {
                                                                    e.preventDefault()
                                                                    e.stopPropagation()
                                                                }}
                                                            >
                                                                <Button
                                                                    type="button"
                                                                    variant="tertiary"
                                                                    instance={`menu-accordion-editar-subcategoria-${sub.key}`}
                                                                    onClick={() =>
                                                                        onEditChildCategory(sub.key)
                                                                    }
                                                                    aria-label="Editar subcategoría"
                                                                    icon={
                                                                        <Pencil
                                                                            className="h-4 w-4"
                                                                            strokeWidth={2.5}
                                                                        />
                                                                    }
                                                                />
                                                            </span>
                                                        ) : null
                                                    }
                                                />
                                            )
                                        })}
                                    </div>
                                </div>
                            ) : openPlatoMarbella ? (
                                <span className="min-w-0 flex-1" aria-hidden />
                            ) : (
                                <>
                                {catalogDisplay && !eventEncargoEdit ? (
                                    <button
                                        type="button"
                                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white active:bg-white/10"
                                        aria-label="Volver a las categorías"
                                        onClick={() => setOpenKey(null)}
                                    >
                                        <ChevronLeft className="h-6 w-6" strokeWidth={2.5} />
                                    </button>
                                ) : null}
                                <h2
                                    id="staff-carta-section-modal-title"
                                    className="min-w-0 flex-1 truncate text-left text-xs font-black uppercase leading-tight tracking-wide text-[#36606F] sm:text-sm"
                                >
                                    {openGroup.title}
                                </h2>
                                </>
                            )}
                            {!openShowSubTabs &&
                            encargoEditActive &&
                            eventEncargoEdit &&
                            openGroup &&
                            !reorderScope ? (
                                <EncargoCategoryLimitField
                                    label="Máx. unidades (categoría)"
                                    value={
                                        openSelectedSubKey
                                            ? eventEncargoEdit.categoryLimits.subs?.[openSelectedSubKey]
                                            : eventEncargoEdit.categoryLimits.parents?.[openGroup.key]
                                    }
                                    onChange={(n) => {
                                        if (openSelectedSubKey) {
                                            eventEncargoEdit.onSetSubLimit(openSelectedSubKey, n)
                                        } else {
                                            eventEncargoEdit.onSetParentLimit(openGroup.key, n)
                                        }
                                    }}
                                />
                            ) : null}
                            {!openShowSubTabs &&
                            modalEditMode &&
                            !encargoEditActive &&
                            !reorderScope &&
                            ((onPersistChildCategoryOrder && openGroup._subList.length > 1) ||
                                (onPersistProductOrder &&
                                    modalProductSub &&
                                    modalProductSub.rows.length > 0)) ? (
                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 sm:gap-1.5">
                                    {onPersistChildCategoryOrder && openGroup._subList.length > 1 ? (
                                        <button
                                            type="button"
                                            className="min-h-[48px] shrink-0 border-0 bg-transparent px-2 py-1 text-[10px] font-black uppercase leading-tight tracking-wide text-[#36606F] shadow-none outline-none ring-0 active:opacity-70 sm:px-2.5 sm:text-[11px]"
                                            onClick={() => {
                                                setReorderPick(null)
                                                setSubKeysDraft(openGroup._subList.map((s) => s.key))
                                                setReorderScope('subs')
                                            }}
                                        >
                                            Reordenar pestañas
                                        </button>
                                    ) : null}
                                    {onPersistProductOrder &&
                                    modalProductSub &&
                                    modalProductSub.rows.length > 0 ? (
                                        <>
                                            <button
                                                type="button"
                                                className="min-h-[48px] shrink-0 border-0 bg-transparent px-2 py-1 text-[10px] font-black uppercase leading-tight tracking-wide text-[#36606F] shadow-none outline-none ring-0 active:opacity-70 sm:px-2.5 sm:text-[11px]"
                                                onClick={() => startSubProductReorder(modalProductSub.rows)}
                                            >
                                                {tPlatoMarbellaUi(lang).staffReorderPlatos}
                                            </button>
                                            {hasPlatoMarbellaBundle && platoBundleRows ? (
                                                <button
                                                    type="button"
                                                    className="min-h-[48px] shrink-0 border-0 bg-transparent px-2 py-1 text-[10px] font-black uppercase leading-tight tracking-wide text-[#36606F] shadow-none outline-none ring-0 active:opacity-70 sm:px-2.5 sm:text-[11px]"
                                                    onClick={() =>
                                                        startPlatoMarbellaProductReorder(
                                                            platoBundleRows,
                                                            'entrante'
                                                        )
                                                    }
                                                >
                                                    {tPlatoMarbellaUi(lang).staffOrganizeMarbellaMenu}
                                                </button>
                                            ) : null}
                                        </>
                                    ) : null}
                                </div>
                            ) : null}
                            {modalEditMode &&
                            isOpenPlatosParent &&
                            hasPlatoMarbellaBundle &&
                            !openPlatoMarbella &&
                            !openShowSubPicker &&
                            !reorderScope ? (
                                <button
                                    type="button"
                                    className="min-h-[48px] shrink-0 rounded-xl border border-[#36606F]/25 bg-[#36606F]/8 px-3 py-1 text-[10px] font-black uppercase leading-tight tracking-wide text-[#36606F] active:bg-[#36606F]/15 sm:text-[11px]"
                                    onClick={() => setPlatoMarbellaDetailOpen(true)}
                                >
                                    {tPlatoMarbellaUi(lang).staffOpenConfig}
                                </button>
                            ) : null}
                            {!openShowSubTabs ? (
                                <div className="flex shrink-0 items-center gap-0.5">
                                    {modalEditToggle}
                                    {catalogDisplay && !eventEncargoEdit ? null : (
                                        <button
                                            type="button"
                                            className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl text-[#36606F] active:bg-zinc-100"
                                            aria-label="Cerrar"
                                            onClick={() => setOpenKey(null)}
                                        >
                                            <X className="h-5 w-5 sm:h-6 sm:w-6" strokeWidth={2.5} />
                                        </button>
                                    )}
                                </div>
                            ) : null}
                        </div>
                        )}

                        {catalogDisplay && isSpecialSandwichesModal ? (
                            <p className="carta-special-sandwich-note">
                                {SPECIAL_SANDWICHES_FOOTER[lang]}
                            </p>
                        ) : null}

                        {!catalogDisplay && isOpenPlatosParent && !openPlatoMarbella && !openShowSubPicker ? (
                            <div className="carta-platos-schedule shrink-0 bg-white px-3 pb-2 pt-0 text-center sm:px-3.5 sm:pb-2.5">
                                <p className="text-[10px] font-bold uppercase tracking-wide text-[#36606F]/70 sm:text-[11px]">
                                    {tPlatoMarbellaUi(lang).schedule}
                                </p>
                            </div>
                        ) : null}

                        {reorderScope === 'subs' || reorderScope === 'products' ? (
                            <div className="shrink-0 bg-amber-50 px-2 py-2 sm:px-3 sm:py-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="flex min-w-0 items-start gap-2 text-[11px] font-black uppercase leading-snug tracking-wide text-amber-950 sm:items-center">
                                        <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-amber-800 sm:mt-0" aria-hidden />
                                        <span className="min-w-0">
                                            {reorderScope === 'subs'
                                                ? '1) Pulsa la pestaña a mover. 2) Pulsa la posición destino. 3) Guardar orden.'
                                                : reorderPlatoMarbellaBundle
                                                  ? tPlatoMarbellaUi(lang).staffReorderHint
                                                  : '1) Pulsa el plato a mover. 2) Pulsa el destino (otra tarjeta). 3) Guardar orden.'}
                                        </span>
                                    </span>
                                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            instance="menu-accordion-modal-reorder-cancelar"
                                            onClick={cancelReorder}
                                            disabled={committingReorder}
                                        >
                                            Cancelar
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="primary"
                                            instance="menu-accordion-modal-reorder-guardar"
                                            onClick={() => void commitReorder()}
                                            disabled={committingReorder}
                                            loading={committingReorder}
                                            loadingLabel="Guardar orden"
                                        >
                                            Guardar orden
                                        </Button>
                                    </div>
                                    </div>
                                {reorderScope === 'products' && reorderPlatoMarbellaBundle && platoBundleRows ? (
                                    <div className="mt-2 space-y-1.5 border-t border-amber-200/80 pt-2">
                                        <p className="text-center text-[10px] font-black uppercase tracking-wide text-amber-900">
                                            {tPlatoMarbellaUi(lang).staffReorderPickSection}
                                        </p>
                                        <div className="flex flex-wrap justify-center gap-1">
                                            {PLATO_MARBELLA_SLOTS.map((slot) => (
                                                <button
                                                    key={slot}
                                                    type="button"
                                                    className={cn(
                                                        'min-h-[48px] rounded-lg px-3 text-[10px] font-black uppercase tracking-wide',
                                                        platoMarbellaReorderSection === slot
                                                            ? 'bg-[#36606F] text-white'
                                                            : 'bg-white text-[#36606F] active:bg-zinc-100'
                                                    )}
                                                    onClick={() =>
                                                        startPlatoMarbellaProductReorder(platoBundleRows, slot)
                                                    }
                                                >
                                                    {platoMarbellaSlotsForLang(lang)[slot]}
                                                </button>
                                            ))}
                                            <button
                                                type="button"
                                                className={cn(
                                                    'min-h-[48px] rounded-lg px-3 text-[10px] font-black uppercase tracking-wide',
                                                    platoMarbellaReorderSection === 'unassigned'
                                                        ? 'bg-amber-600 text-white'
                                                        : 'bg-white text-amber-900 active:bg-amber-100'
                                                )}
                                                onClick={() =>
                                                    startPlatoMarbellaProductReorder(
                                                        platoBundleRows,
                                                        'unassigned'
                                                    )
                                                }
                                            >
                                                {tPlatoMarbellaUi(lang).unassigned}
                                            </button>
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                        ) : null}

                        {modalEditMode &&
                        !reorderScope &&
                        openGroup._subList.length === 1 &&
                        onEditChildCategory &&
                        isUuidLike(openGroup._subList[0]!.key) ? (
                            <div className="flex shrink-0 items-center justify-center gap-1 bg-white px-2 py-2 sm:px-3">
                                <span className="min-w-0 max-w-[75%] truncate text-center text-[10px] font-black uppercase leading-tight tracking-wide text-[#36606F] sm:text-[11px]">
                                    {subPickerButtonLabel(
                                        openGroup._subList[0]!,
                                        lang,
                                        openGroup.parentTitleRaw,
                                        tPublicUi(lang).uncategorized
                                    )}
                                </span>
                                <Button
                                    type="button"
                                    variant="tertiary"
                                    instance={`menu-accordion-editar-subcategoria-unica-${openGroup._subList[0]!.key}`}
                                    onClick={() => onEditChildCategory(openGroup._subList[0]!.key)}
                                    aria-label="Editar subcategoría"
                                    icon={<Pencil className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.5} />}
                                    className="shrink-0"
                                />
                            </div>
                        ) : null}

                        {showPlatoModalChrome && openGroup && !openPlatoMarbella ? (
                            <PlatoMarbellaModalSubheader
                                subTitle={tPlatoMarbellaUi(lang).menuModalTitle}
                                menuPrice={openPlatoMenuPrice}
                            />
                        ) : null}

                        <CartaCoversLoadingGate
                            urls={openModalImageUrls}
                            preloaded={catalogDisplay && modalImagesReady}
                            className={cn(
                                'bg-white flex min-h-[min(50vh,320px)] flex-1 flex-col',
                                pageWholeProductRows && !openPlatoMarbella && 'carta-browse-products-host',
                                catalogDisplay && openPlatoMarbella && 'carta-plato-body-compact',
                                showPlatoModalChrome
                                    ? 'overflow-hidden px-0 pb-0 pt-0 sm:px-0'
                                    : pageWholeProductRows
                                      ? 'overflow-hidden px-2.5 pb-2 pt-2 sm:px-3 sm:pt-2.5'
                                      : 'overflow-y-auto overscroll-contain px-2.5 pb-4 pt-2 custom-scrollbar sm:px-3 sm:pb-5 sm:pt-2.5'
                            )}
                        >
                            {openPlatoMarbella && platoBundleRows ? (
                                <div className="flex min-h-0 flex-1 flex-col">
                                    {reorderScope === 'products' && reorderPlatoMarbellaBundle ? (
                                        <PlatoMarbellaStaffGridView
                                            rows={platoBundleRows}
                                            lang={lang}
                                            launcherArticuloId={platoLauncherArticuloId ?? null}
                                            reorderMode
                                            reorderSection={platoMarbellaReorderSection}
                                            reorderPick={reorderPick}
                                            onReorderTap={handleProductReorderTap}
                                            orderedIds={productIdsDraft}
                                        />
                                    ) : modalEditMode ? (
                                        <PlatoMarbellaStaffGridView
                                            rows={platoBundleRows}
                                            lang={lang}
                                            launcherArticuloId={platoLauncherArticuloId ?? null}
                                            onEditProduct={onEditProduct}
                                            onToggleProductActive={effectiveToggleProduct}
                                            productToggleBusyId={
                                                encargoEditActive
                                                    ? eventEncargoEdit?.productToggleBusyId
                                                    : productToggleBusyId
                                            }
                                            eventOrder={encargoEditActive ? undefined : eventOrder}
                                        />
                                    ) : (
                                        <PlatoMarbellaMenuView
                                            key={eventOrder?.platoBuilderRequest ?? 0}
                                            rows={platoBundleRows}
                                            lang={lang}
                                            launcherArticuloId={platoLauncherArticuloId ?? null}
                                            className="min-h-0 flex-1"
                                            eventOrder={eventOrder}
                                            onAddedToOrder={
                                                eventOrder?.onAddPlatoMarbella
                                                    ? () => setPlatoMarbellaDetailOpen(false)
                                                    : undefined
                                            }
                                        />
                                    )}
                                </div>
                            ) : (
                                <CartaWholeRowScroller
                                    enabled={Boolean(pageWholeProductRows && !openPlatoMarbella)}
                                    resetKey={[openGroup.key, openSelectedSubKey ?? "", lang].join(":")}
                                    footer={catalogDisplay && isOpenPlatosParent && !openPlatoMarbella && !openShowSubPicker ? (
                                        <div className="carta-platos-schedule shrink-0 text-center" role="note">
                                            <p className="text-[10px] font-semibold tracking-wide sm:text-[11px]">
                                                {tPlatoMarbellaUi(lang).schedule}
                                            </p>
                                        </div>
                                    ) : null}
                                >
                                <div className="space-y-3 sm:space-y-4">
                                    {(openHasMultipleSubs
                                        ? openGroup._subList.filter((s) => s.key === openSelectedSubKey)
                                        : openGroup._subList
                                    ).map((sub) => (
                                        <section key={sub.key} className="space-y-3">
                                            {!reorderScope && hasDualPortionPrices(sub.rows) ? (
                                                <p
                                                    role="note"
                                                    className="carta-dual-portion-note text-center text-[10px] font-medium leading-snug text-white/85 sm:text-[11px]"
                                                >
                                                    {DUAL_PORTION_PRICE_NOTE[lang]}
                                                </p>
                                            ) : null}
                                            {reorderScope === 'products' &&
                                            !reorderPlatoMarbellaBundle &&
                                            sub.key ===
                                                (activeSubKeyForOpen ?? openGroup._platoMarbellaHostSubKey) ? (
                                                <div className="flex flex-col gap-y-2 sm:gap-y-2.5">
                                                    {chunkCartaProductGridRows(sub.rows, 3).map((chunk, chunkIdx) => {
                                                        const rowDensity = cartaProductGridRowDensity(chunk)
                                                        const itemsInRow = chunk.length
                                                        const isDrinkRow = isCartaDrinksSection(
                                                            chunk[0]?.category_parent_name
                                                        )
                                                        const rowFrameStyle = getCartaProductGridRowFrameStyle(
                                                            chunk,
                                                            isDrinkRow
                                                        )
                                                        return (
                                                            <div
                                                                key={chunkIdx}
                                                                className={cn(
                                                                    getCartaProductGridRowClass('stretch'),
                                                                    'gap-x-2 md:gap-x-3',
                                                                    pageWholeProductRows && 'carta-product-grid-row',
                                                                    rowDensity === 'compact' && 'gap-y-0',
                                                                    rowDensity === 'cozy' && 'gap-y-1',
                                                                    rowDensity === 'normal' && 'gap-y-2.5 md:gap-y-3'
                                                                )}
                                                            >
                                                                {chunk.map((row, cellIndex) => {
                                                        const picked =
                                                            reorderPick === String(row.articulo_id)
                                                        return (
                                                            <div
                                                                key={nativeCartaRowKey(row)}
                                                                role="presentation"
                                                                className={cn(
                                                                    getCartaProductGridRowCellClass(
                                                                        cellIndex,
                                                                        itemsInRow
                                                                    ),
                                                                    'h-full cursor-pointer rounded-2xl transition-colors',
                                                                    picked && 'bg-amber-100/90'
                                                                )}
                                                                onClick={(e) => {
                                                                    if (
                                                                        (e.target as HTMLElement).closest(
                                                                            'button'
                                                                        )
                                                                    ) {
                                                                        return
                                                                    }
                                                                    handleProductReorderTap(row.articulo_id)
                                                                }}
                                                            >
                                                                <CartaStaffMenuProductCard
                                                                    row={row}
                                                                    lang={lang}
                                                                    editMode={modalEditMode}
                                                                    productReorderMode={
                                                                        reorderScope === 'products' &&
                                                                        !reorderPlatoMarbellaBundle
                                                                    }
                                                                    onEditProduct={onEditProduct}
                                                                    onToggleProductActive={effectiveToggleProduct}
                                                                    productToggleBusyId={
                                                                        encargoEditActive
                                                                            ? eventEncargoEdit?.productToggleBusyId
                                                                            : productToggleBusyId
                                                                    }
                                                                    onReorderTap={handleProductReorderTap}
                                                                    rowDensity={rowDensity}
                                                                    squareLayout={catalogDisplay && !eventEncargoEdit}
                                                                    photoFrameStyle={rowFrameStyle}
                                                                    isPlatoMarbellaLauncher={
                                                                        platoLauncherArticuloId != null &&
                                                                        row.articulo_id === platoLauncherArticuloId &&
                                                                        hasPlatoMarbellaBundle
                                                                    }
                                                                    onOpenPlatoMarbella={() =>
                                                                        setPlatoMarbellaDetailOpen(true)
                                                                    }
                                                                    platoLauncherTitle={platoLauncherTitle}
                                                                    platoLauncherPriceLabel={platoLauncherPriceLabel}
                                                                    eventOrder={
                                                                        encargoEditActive ? undefined : eventOrder
                                                                    }
                                                                    lightboxParentInstance="menu-accordion-section"
                                                                />
                                                            </div>
                                                        )
                                                    })}
                                                            </div>
                                                        )
                                                    })}
                                                </div>
                                            ) : (
                                                <div className={cn(
                                                    'flex flex-col gap-y-2 sm:gap-y-2.5',
                                                    pageWholeProductRows && 'gap-y-1.5 sm:gap-y-1.5'
                                                )}>
                                                    {chunkCartaProductGridRows(
                                                        mergeEnteroMedioForCartaDisplay(sub.rows),
                                                        3
                                                    ).map((chunk, chunkIdx) => {
                                                        const rowDensity = cartaProductGridRowDensity(chunk)
                                                        const itemsInRow = chunk.length
                                                        const isDrinkRow = isCartaDrinksSection(
                                                            chunk[0]?.category_parent_name
                                                        )
                                                        const rowFrameStyle = getCartaProductGridRowFrameStyle(
                                                            chunk,
                                                            isDrinkRow
                                                        )
                                                        return (
                                                            <div
                                                                key={chunkIdx}
                                                                className={cn(
                                                                    getCartaProductGridRowClass('stretch'),
                                                                    'gap-x-2 md:gap-x-3',
                                                                    pageWholeProductRows && 'carta-product-grid-row',
                                                                    rowDensity === 'compact' && 'gap-y-0',
                                                                    rowDensity === 'cozy' && 'gap-y-1',
                                                                    rowDensity === 'normal' && 'gap-y-2.5 md:gap-y-3'
                                                                )}
                                                            >
                                                                {chunk.map((row, cellIndex) => (
                                                        <div
                                                            key={nativeCartaRowKey(row)}
                                                            className={cn(
                                                                getCartaProductGridRowCellClass(
                                                                    cellIndex,
                                                                    itemsInRow,
                                                                    { gaplessRow: eventOrderGaplessGrid || (catalogDisplay && !eventEncargoEdit) }
                                                                ),
                                                                'h-full'
                                                            )}
                                                        >
                                                            <CartaStaffMenuProductCard
                                                                row={row}
                                                                lang={lang}
                                                                editMode={modalEditMode}
                                                                onEditProduct={onEditProduct}
                                                                onToggleProductActive={effectiveToggleProduct}
                                                                productToggleBusyId={
                                                                    encargoEditActive
                                                                        ? eventEncargoEdit?.productToggleBusyId
                                                                        : productToggleBusyId
                                                                }
                                                                rowDensity={rowDensity}
                                                                squareLayout={catalogDisplay && !eventEncargoEdit}
                                                                photoFrameStyle={rowFrameStyle}
                                                                isPlatoMarbellaLauncher={
                                                                    platoLauncherArticuloId != null &&
                                                                    row.articulo_id === platoLauncherArticuloId &&
                                                                    hasPlatoMarbellaBundle
                                                                }
                                                                onOpenPlatoMarbella={() =>
                                                                    setPlatoMarbellaDetailOpen(true)
                                                                }
                                                                platoLauncherTitle={platoLauncherTitle}
                                                                platoLauncherPriceLabel={platoLauncherPriceLabel}
                                                                eventOrder={
                                                                    encargoEditActive ? undefined : eventOrder
                                                                }
                                                                lightboxParentInstance="menu-accordion-section"
                                                            />
                                                        </div>
                                                    ))}
                                                            </div>
                                                        )
                                                    })}
                                                </div>
                                            )}
                                        </section>
                                    ))}
                                </div>
                                </CartaWholeRowScroller>
                            )}
                        </CartaCoversLoadingGate>
                        {isSpecialSandwichesModal && !catalogDisplay ? (
                            <footer className="shrink-0 border-t border-zinc-100 bg-white px-3 py-2.5 text-center text-[11px] font-medium text-zinc-600 sm:text-xs">
                                {SPECIAL_SANDWICHES_FOOTER[lang]}
                            </footer>
                        ) : null}
                        {/* Nota de horario movida al modal de "Platos". */}
                    </div>
                    )}
            </Modal>
            {catalogShowingLoader ? <CartaLoadingOverlay /> : null}
        </div>
    )
}
