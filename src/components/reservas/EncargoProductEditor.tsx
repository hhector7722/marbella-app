'use client'

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  ShoppingBag,
  Trash2,
} from 'lucide-react'
import { QuantityStepper } from '@/components/ui/QuantityStepper'
import { toast } from 'sonner'

import {
  createStaffEventOrderAction,
  deleteEncargoStaffAction,
  updateStaffEventOrderAction,
} from '@/app/dashboard/eventos/actions'
import { eventOrderProductId, normalizeLegacyEventProductId, parsePlatoMarbellaItemNotes } from '@/lib/event-order-carta'
import { formatCartaOrderProductName } from '@/lib/carta-menu-i18n'
import type { StaffEncargoLineItem } from '@/lib/encargo-staff-helpers'
import {
  formatEncargoProductLabel,
  formatEncargoProductNote,
} from '@/lib/encargo-staff-helpers'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/EmptyState'
import { SearchField } from '@/components/ui/SearchField'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout'
import { createClient } from '@/utils/supabase/client'
import { randomId } from '@/lib/random-id'
import { CARTA_NATIVE_VARIANTS_COLUMNS, type CartaNativeVariant } from '@/lib/carta-native-variants'

export type EncargoEditorMenuProduct = {
  product_id: string
  name: string
  category: string
  parentName: string
  childName: string
  parentSort: number
  childSort: number
  price: number
  isCartaActive: boolean
}

type EditorLine = StaffEncargoLineItem & {
  lineKey: string
  name: string
}

type MenuChildGroup = {
  key: string
  label: string
  sortOrder: number
  products: EncargoEditorMenuProduct[]
}

type MenuDepartment = {
  key: string
  label: string
  sortOrder: number
  children: MenuChildGroup[]
}

const DIRECT_CHILD_KEY = '__direct__'

const EDITOR_MODAL_CLASS = cn(
  'bg-white rounded-[2rem] shadow-2xl flex flex-col overflow-hidden',
  'w-[min(36rem,calc(100vw-2rem))]',
  'h-[min(40rem,calc(100dvh-2rem))]'
)

function newLineKey() {
  return randomId()
}

function displaySubcategoryLabel(parentName: string, childName: string): string {
  const child = childName.trim()
  const parent = parentName.trim()
  if (!child) return ''
  const prefixes = parent
    ? [`${parent} - `, `${parent} · `, `${parent} – `].map((p) => p.toLowerCase())
    : []
  const lowerChild = child.toLowerCase()
  for (const prefix of prefixes) {
    if (lowerChild.startsWith(prefix)) {
      return child.slice(prefix.length).trim()
    }
  }
  if (parent && lowerChild === parent.toLowerCase()) return ''
  return child
}

function buildDepartments(products: EncargoEditorMenuProduct[]): MenuDepartment[] {
  const byParent = new Map<string, MenuDepartment>()

  for (const product of products) {
    const parentKey = product.parentName || 'Otros'
    const parentLabel = product.parentName || 'Otros'
    let dept = byParent.get(parentKey)
    if (!dept) {
      dept = {
        key: parentKey,
        label: parentLabel,
        sortOrder: product.parentSort,
        children: [],
      }
      byParent.set(parentKey, dept)
    }

    const rawChild = product.childName.trim()
    const childKey = rawChild ? rawChild : DIRECT_CHILD_KEY
    const childLabel = rawChild ? displaySubcategoryLabel(parentLabel, rawChild) : ''
    let child = dept.children.find((c) => c.key === childKey)
    if (!child) {
      child = {
        key: childKey,
        label: childLabel,
        sortOrder: product.childSort,
        products: [],
      }
      dept.children.push(child)
    }
    child.products.push(product)
  }

  return [...byParent.values()]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'es'))
    .map((dept) => ({
      ...dept,
      children: dept.children
        .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'es'))
        .map((child) => ({
          ...child,
          products: child.products.sort((a, b) => a.name.localeCompare(b.name, 'es')),
        })),
    }))
}

function namedChildren(dept: MenuDepartment): MenuChildGroup[] {
  return dept.children.filter((c) => c.key !== DIRECT_CHILD_KEY && c.label.trim())
}

function resolveDepartmentEntry(dept: MenuDepartment): { parent: string; child: string | null } {
  const named = namedChildren(dept)
  if (named.length === 1) {
    return { parent: dept.key, child: named[0].key }
  }
  if (named.length === 0) {
    const direct = dept.children.find((c) => c.key === DIRECT_CHILD_KEY) ?? dept.children[0]
    return { parent: dept.key, child: direct?.key ?? null }
  }
  return { parent: dept.key, child: null }
}

function buildQtyByProductId(lines: EditorLine[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const line of lines) {
    if (line.quantity <= 0) continue
    map.set(line.product_id, (map.get(line.product_id) ?? 0) + line.quantity)
  }
  return map
}

function childKeyForProduct(product: EncargoEditorMenuProduct): string {
  const rawChild = product.childName.trim()
  return rawChild ? rawChild : DIRECT_CHILD_KEY
}

function productMatchesChildGroup(
  product: EncargoEditorMenuProduct,
  dept: MenuDepartment,
  child: MenuChildGroup
): boolean {
  const parentKey = product.parentName || 'Otros'
  if (parentKey !== dept.key) return false
  return childKeyForProduct(product) === child.key
}

function mapEncargoMenuRow(row: Record<string, unknown>): EncargoEditorMenuProduct | null {
  const name = String(row.carta_nombre ?? '').trim()
  if (!name) return null

  const parent = String(row.category_parent_name ?? '').trim()
  const child = String(row.category_child_name ?? '').trim()
  const displayChild = child ? displaySubcategoryLabel(parent, child) : ''
  const category = [parent, displayChild].filter(Boolean).join(' · ')

  return {
    product_id: eventOrderProductId(row.articulo_id as number,row.bdp_native_proportion as number|undefined),
    name,
    category,
    parentName: parent,
    childName: child,
    parentSort: Number(row.category_parent_sort_order) || 0,
    childSort: Number(row.category_child_sort_order) || 0,
    price: Number(row.precio) || 0,
    isCartaActive: row.is_carta_active !== false,
  }
}

function BrowseNavBar({
  eyebrow,
  title,
  onBack,
}: {
  eyebrow?: string
  title?: string
  onBack?: () => void
}) {
  const hasEyebrow = Boolean(eyebrow?.trim())
  const hasTitle = Boolean(title?.trim())
  if (!onBack && !hasEyebrow && !hasTitle) return null

  return (
    <div className="flex items-center gap-2 mb-2 min-h-10 shrink-0">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="shrink-0 min-h-12 min-w-12 flex items-center justify-center text-[#36606F] hover:text-[#2d505b] active:opacity-70"
          aria-label="Volver"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={2.5} />
        </button>
      ) : (
        <span className="shrink-0 min-h-12 min-w-12" aria-hidden />
      )}
      <div className="min-w-0 flex-1">
        {hasEyebrow ? (
          <p className="text-[9px] font-black uppercase tracking-[0.14em] text-zinc-400">{eyebrow}</p>
        ) : null}
        {hasTitle ? (
          <p className="text-[13px] font-black text-zinc-900 truncate leading-tight">{title}</p>
        ) : null}
      </div>
    </div>
  )
}

function clampEncargoQty(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(999, Math.floor(n)))
}

function EncargoQtyStepper({
  quantity,
  onQuantityChange,
}: {
  quantity: number
  onQuantityChange: (qty: number) => void
  onDecrement?: () => void
  onIncrement?: () => void
}) {
  return (
    <QuantityStepper
      value={quantity}
      onChange={(n) => onQuantityChange(clampEncargoQty(n))}
      min={0}
      max={999}
      ariaLabel="Cantidad"
    />
  )
}

function ProductPickTile({
  product,
  cartQty,
  onAdd,
  onDecrement,
  onSetQuantity,
  showCategory,
}: {
  product: EncargoEditorMenuProduct
  cartQty: number
  onAdd: () => void
  onDecrement: () => void
  onSetQuantity: (qty: number) => void
  showCategory?: boolean
}) {
  return (
    <div className="flex w-full flex-col items-center gap-1">
      <span className="block w-full text-center text-[11px] font-normal leading-snug text-zinc-800 line-clamp-2 min-h-[2.4em]" title={product.name}>
        {formatCartaOrderProductName(product.name)}
      </span>
      {showCategory && product.category ? (
        <span className="block w-full truncate text-center text-[8px] font-semibold text-zinc-400">
          {product.category}
        </span>
      ) : null}

      <EncargoQtyStepper
        quantity={cartQty}
        onQuantityChange={onSetQuantity}
        onDecrement={onDecrement}
        onIncrement={onAdd}
      />
    </div>
  )
}

function ProductPickGrid({
  products,
  qtyByProductId,
  onAdd,
  onDecrement,
  onSetQuantity,
  showCategory,
}: {
  products: EncargoEditorMenuProduct[]
  qtyByProductId: Map<string, number>
  onAdd: (product: EncargoEditorMenuProduct) => void
  onDecrement: (productId: string) => void
  onSetQuantity: (productId: string, qty: number) => void
  showCategory?: boolean
}) {
  return (
    <div
      className="grid gap-x-[var(--espacio-2)] gap-y-[var(--espacio-3)]"
      style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, calc(var(--tactil-minimo) * 2 + var(--espacio-8))), 1fr))' }}
    >
      {products.map((p) => (
        <ProductPickTile
          key={p.product_id}
          product={p}
          cartQty={qtyByProductId.get(p.product_id) ?? 0}
          onAdd={() => onAdd(p)}
          onDecrement={() => onDecrement(p.product_id)}
          onSetQuantity={(qty) => onSetQuantity(p.product_id, qty)}
          showCategory={showCategory}
        />
      ))}
    </div>
  )
}

function EncargoCartModal({
  lines,
  lineCount,
  unitCount,
  onClose,
  onUpdateLine,
  onRemoveLine,
}: {
  lines: EditorLine[]
  lineCount: number
  unitCount: number
  onClose: () => void
  onUpdateLine: (lineKey: string, patch: Partial<StaffEncargoLineItem>) => void
  onRemoveLine: (lineKey: string) => void
}) {
  return (
    <Modal
      open
      onClose={onClose}
      variant="compact"
      layer="derived"
      instance="encargo-cart"
      parentInstance="encargo-product-editor"
      title={lineCount > 0 ? `${lineCount} líneas · ${unitCount} uds` : 'Vacío'}
      subtitle="Pedido actual"
      footer={
        <Button type="button" variant="tertiary" instance="encargo-product-editor-continue" onClick={onClose}>
          Continuar
        </Button>
      }
    >
      <div className="flex-1 overflow-y-auto min-h-0 py-1.5">
          {lines.length === 0 ? (
            <EmptyState instance="encargo-lines-none" variant="none" title="Sin productos aún." />
          ) : (
            <div className="divide-y divide-zinc-100">
              {lines.map((line) => {
                const productLabel = formatEncargoProductLabel(line.name ?? line.product_id, line.notes)
                const note = formatEncargoProductNote(line.name ?? '', line.notes)
                const plate = parsePlatoMarbellaItemNotes(line.notes)
                return (
                  <div key={line.lineKey} className="flex min-h-12 flex-wrap items-center gap-[var(--espacio-2)] border-b border-zinc-100 py-[var(--espacio-2)] last:border-b-0">
                    <div className="min-w-24 flex-1">
                      <p className="line-clamp-2 break-words text-[11px] font-normal leading-tight text-zinc-900" title={productLabel}>
                        {formatCartaOrderProductName(productLabel)}
                      </p>
                      {plate ? (
                        <div className="mt-1 space-y-0.5 text-[10px] leading-snug text-zinc-700">
                          <p><strong>Entrante:</strong> {plate.choices.entrante}</p>
                          <p><strong>Principal:</strong> {plate.choices.principal}</p>
                          <p><strong>Guarnición:</strong> {plate.choices.guarnicion}</p>
                          {plate.note ? <p><strong>Indicaciones:</strong> {plate.note}</p> : null}
                        </div>
                      ) : note ? (
                        <p className="text-[9px] font-medium text-zinc-500 lowercase truncate">{note}</p>
                      ) : null}
                    </div>
                    <div className="w-[calc(var(--tactil-minimo)*2+var(--espacio-8))] shrink-0">
                      {plate ? (
                        <span className="inline-flex min-h-12 w-full items-center justify-center text-sm font-bold text-zinc-700">
                          1 plato
                        </span>
                      ) : (
                      <EncargoQtyStepper
                        quantity={line.quantity}
                        onQuantityChange={(qty) => {
                          if (qty <= 0) onRemoveLine(line.lineKey)
                          else onUpdateLine(line.lineKey, { quantity: qty })
                        }}
                        onDecrement={() => {
                          if (line.quantity <= 1) onRemoveLine(line.lineKey)
                          else onUpdateLine(line.lineKey, { quantity: line.quantity - 1 })
                        }}
                        onIncrement={() =>
                          onUpdateLine(line.lineKey, { quantity: Math.min(999, line.quantity + 1) })
                        }
                      />
                      )}
                    </div>
                    {plate ? (
                      <p className="min-w-24 flex-1 text-[11px] font-medium leading-snug text-zinc-500">
                        Ingredientes registrados individualmente.
                      </p>
                    ) : (
                      <input
                        value={line.notes}
                        onChange={(e) => onUpdateLine(line.lineKey, { notes: e.target.value })}
                        placeholder="Notas"
                        className="min-h-12 min-w-24 flex-1 rounded border border-zinc-200 bg-zinc-50 px-[var(--espacio-2)] text-base font-normal"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveLine(line.lineKey)}
                      className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded text-rose-600 hover:bg-rose-50"
                      aria-label="Quitar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
    </Modal>
  )
}

export function EncargoProductEditor({
  eventId,
  eventName,
  orderId,
  initialItems,
  onClose,
  onSaved,
  onDeleted,
  asModal = true,
}: {
  eventId: string
  eventName: string
  orderId?: string | null
  initialItems: StaffEncargoLineItem[]
  onClose: () => void
  onSaved: () => void
  onDeleted?: () => void
  asModal?: boolean
}) {
  const supabase = useMemo(() => createClient(), [])
  const [isPending, startTransition] = useTransition()
  const [loadingMenu, setLoadingMenu] = useState(true)
  const [menuProducts, setMenuProducts] = useState<EncargoEditorMenuProduct[]>([])
  const [inactiveMenuProducts, setInactiveMenuProducts] = useState<EncargoEditorMenuProduct[]>([])
  const [showInactiveInView, setShowInactiveInView] = useState(false)
  const [search, setSearch] = useState('')
  const [lines, setLines] = useState<EditorLine[]>([])
  const [browseParent, setBrowseParent] = useState<string | null>(null)
  const [browseChild, setBrowseChild] = useState<string | null>(null)
  const [cartModalOpen, setCartModalOpen] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [usePavelloPrice, setUsePavelloPrice] = useState(
    () => initialItems.length > 0 && initialItems.every((item) => item.price_mode === 'pavello')
  )

  const seedKey = useMemo(
    () => ({ initialItems, eventId }),
    [initialItems, eventId]
  )
  const [prevSeedKey, setPrevSeedKey] = useState<typeof seedKey | null>(null)
  if (seedKey !== prevSeedKey) {
    setPrevSeedKey(seedKey)
    const seed: EditorLine[] = initialItems.map((it) => ({
      ...it,
      lineKey: newLineKey(),
      name: it.name?.trim() || it.product_id,
    }))
    setLines(seed)
    setBrowseParent(null)
    setBrowseChild(null)
    setSearch('')
    setShowInactiveInView(false)
    setCartModalOpen(false)
    setUsePavelloPrice(
      initialItems.length > 0 && initialItems.every((item) => item.price_mode === 'pavello')
    )
  }

  const browseSyncKey = useMemo(
    () => ({ browseParent, browseChild }),
    [browseParent, browseChild]
  )
  const [prevBrowseSyncKey, setPrevBrowseSyncKey] = useState<typeof browseSyncKey | null>(null)
  if (browseSyncKey !== prevBrowseSyncKey) {
    setPrevBrowseSyncKey(browseSyncKey)
    setShowInactiveInView(false)
  }

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoadingMenu(true)
      const { data, error } = await supabase
        .from('v_staff_encargo_menu_items')
        .select(
          'articulo_id, carta_nombre, precio, category_parent_name, category_child_name, sort_order, category_parent_sort_order, category_child_sort_order, is_carta_active'
        )
        .order('category_parent_sort_order', { ascending: true, nullsFirst: false })
        .order('category_child_sort_order', { ascending: true, nullsFirst: false })
        .order('sort_order', { ascending: true, nullsFirst: false })

      if (cancelled) return
      if (error) {
        toast.error(error.message)
        setLoadingMenu(false)
        return
      }

      const native=await supabase.from('bdp_native_recipe_variants').select(CARTA_NATIVE_VARIANTS_COLUMNS).eq('published',true)
      if(cancelled)return
      if(native.error){toast.error('No se pudieron cargar las preparaciones BDP.');setLoadingMenu(false);return}
      const variants=(native.data??[]) as unknown as CartaNativeVariant[]
      const baseRows=(data??[]) as unknown as Record<string,unknown>[]
      const legacyPlu=new Set(variants.map(v=>v.legacy_articulo_id).filter(v=>v!=null))
      const projected=baseRows.flatMap(row=>{
        const choices=variants.filter(v=>v.articulo_id===Number(row.articulo_id))
        if(choices.length) return choices.map(v=>({...row,bdp_native_proportion:v.native_proportion,carta_nombre:v.title_es,precio:v.price_carta,is_carta_active:row.is_carta_active!==false&&v.visible_on_carta!==false}))
        if(legacyPlu.has(Number(row.articulo_id)))return []
        return [row]
      })
      const active: EncargoEditorMenuProduct[] = []
      const inactive: EncargoEditorMenuProduct[] = []
      const allById = new Map<string, EncargoEditorMenuProduct>()

      for (const row of projected) {
        const product = mapEncargoMenuRow(row as Record<string, unknown>)
        if (!product) continue
        allById.set(product.product_id, product)
        if (product.isCartaActive) active.push(product)
        else inactive.push(product)
      }

      setMenuProducts(active)
      setInactiveMenuProducts(inactive)

      setLines((prev) =>
        prev.map((line) => {
          const pid=normalizeLegacyEventProductId(line.product_id,Array.from(allById.keys()))
          const found = allById.get(pid)
          return found ? { ...line, product_id:pid,name: found.name } : line
        })
      )
      setLoadingMenu(false)
    })()
    return () => {
      cancelled = true
    }
  }, [supabase])

  const departments = useMemo(() => buildDepartments(menuProducts), [menuProducts])
  const qtyByProductId = useMemo(() => buildQtyByProductId(lines), [lines])
  const productById = useMemo(() => {
    const map = new Map<string, EncargoEditorMenuProduct>()
    for (const product of [...menuProducts, ...inactiveMenuProducts]) {
      map.set(product.product_id, product)
    }
    return map
  }, [menuProducts, inactiveMenuProducts])

  const searchActive = search.trim().length >= 2

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (q.length < 2) return []
    return menuProducts
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.product_id.includes(q)
      )
      .slice(0, 24)
  }, [search, menuProducts])

  const activeDepartment = useMemo(
    () => departments.find((d) => d.key === browseParent) ?? null,
    [departments, browseParent]
  )

  const activeChildGroup = useMemo(
    () => activeDepartment?.children.find((c) => c.key === browseChild) ?? null,
    [activeDepartment, browseChild]
  )

  const inactiveInCurrentView = useMemo(() => {
    if (!activeDepartment || !activeChildGroup) return []
    return inactiveMenuProducts
      .filter((product) => productMatchesChildGroup(product, activeDepartment, activeChildGroup))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [inactiveMenuProducts, activeDepartment, activeChildGroup])

  const productsInCurrentView = useMemo(() => {
    if (!activeChildGroup) return []
    const active = activeChildGroup.products
    if (!showInactiveInView) return active
    return [...active, ...inactiveInCurrentView].sort((a, b) =>
      a.name.localeCompare(b.name, 'es')
    )
  }, [activeChildGroup, inactiveInCurrentView, showInactiveInView])

  const lineCount = lines.length
  const unitCount = useMemo(
    () => lines.reduce((sum, line) => sum + (line.quantity > 0 ? line.quantity : 0), 0),
    [lines]
  )

  const addProduct = useCallback((product: EncargoEditorMenuProduct) => {
    setLines((prev) => {
      const mergeTarget = prev.find((l) => l.product_id === product.product_id && !l.notes.trim())
      if (mergeTarget) {
        return prev.map((l) =>
          l.lineKey === mergeTarget.lineKey ? { ...l, quantity: Math.min(999, l.quantity + 1) } : l
        )
      }
      return [
        ...prev,
        {
          lineKey: newLineKey(),
          product_id: product.product_id,
          name: product.name,
          quantity: 1,
          notes: '',
        },
      ]
    })
    setSearch('')
  }, [])

  const decrementProduct = useCallback((productId: string) => {
    setLines((prev) => {
      const mergeTarget = prev.find((l) => l.product_id === productId && !l.notes.trim())
      if (mergeTarget) {
        if (mergeTarget.quantity > 1) {
          return prev.map((l) =>
            l.lineKey === mergeTarget.lineKey ? { ...l, quantity: l.quantity - 1 } : l
          )
        }
        return prev.filter((l) => l.lineKey !== mergeTarget.lineKey)
      }
      const productLines = prev.filter((l) => l.product_id === productId)
      if (productLines.length === 0) return prev
      const last = productLines[productLines.length - 1]
      if (last.quantity > 1) {
        return prev.map((l) => (l.lineKey === last.lineKey ? { ...l, quantity: l.quantity - 1 } : l))
      }
      return prev.filter((l) => l.lineKey !== last.lineKey)
    })
  }, [])

  const setProductQuantity = useCallback(
    (productId: string, rawQty: number) => {
      const quantity = clampEncargoQty(rawQty)
      setLines((prev) => {
        const mergeTarget = prev.find((l) => l.product_id === productId && !l.notes.trim())
        if (quantity === 0) {
          if (mergeTarget) return prev.filter((l) => l.lineKey !== mergeTarget.lineKey)
          return prev.filter((l) => !(l.product_id === productId && !l.notes.trim()))
        }
        if (mergeTarget) {
          return prev.map((l) =>
            l.lineKey === mergeTarget.lineKey ? { ...l, quantity } : l
          )
        }
        const product = productById.get(productId)
        if (!product) return prev
        return [
          ...prev,
          {
            lineKey: newLineKey(),
            product_id: productId,
            name: product.name,
            quantity,
            notes: '',
          },
        ]
      })
      setSearch('')
    },
    [productById]
  )

  const updateLine = useCallback((lineKey: string, patch: Partial<StaffEncargoLineItem>) => {
    setLines((prev) =>
      prev.map((l) => (l.lineKey === lineKey ? { ...l, ...patch, name: l.name } : l))
    )
  }, [])

  const removeLine = useCallback((lineKey: string) => {
    setLines((prev) => prev.filter((l) => l.lineKey !== lineKey))
  }, [])

  const goToDepartments = useCallback(() => {
    setBrowseParent(null)
    setBrowseChild(null)
  }, [])

  const goToSections = useCallback(() => {
    if (!activeDepartment) return
    setBrowseChild(null)
  }, [activeDepartment])

  const openDepartment = useCallback((dept: MenuDepartment) => {
    const next = resolveDepartmentEntry(dept)
    setBrowseParent(next.parent)
    setBrowseChild(next.child)
  }, [])

  const handleSave = useCallback(() => {
    const payload = lines
      .filter((l) => l.quantity > 0)
      .map((l) => ({
        product_id: l.product_id,
        quantity: l.quantity,
        notes: l.notes.trim() || null,
        price_mode: usePavelloPrice ? 'pavello' as const : 'standard' as const,
      }))

    if (payload.length === 0) {
      toast.error('Añade al menos un producto.')
      return
    }

    startTransition(async () => {
      const res = orderId
        ? await updateStaffEventOrderAction({ orderId, items: payload })
        : await createStaffEventOrderAction({
            eventId,
            items: payload,
            responsible_name: eventName,
          })

      if (!res.success) {
        toast.error(res.message)
        return
      }
      toast.success('Pedido guardado')
      onSaved()
    })
  }, [lines, orderId, eventId, eventName, onSaved, usePavelloPrice])

  const handleDelete = useCallback(() => {
    startTransition(async () => {
      const res = await deleteEncargoStaffAction({ eventId })
      if (!res.success) {
        toast.error(res.message)
        return
      }
      toast.success('Encargo eliminado')
      onDeleted?.()
      onClose()
    })
  }, [eventId, onClose, onDeleted])

  const handleDeleteRequest = useCallback(() => {
    setDeleteConfirmOpen(true)
  }, [])

  const subcategoryTitle =
    activeChildGroup && activeChildGroup.label.trim()
      ? activeChildGroup.label
      : activeDepartment?.label ?? 'Productos'

  const browsePanel = (() => {
    if (loadingMenu) {
      return (
        <div className="flex h-full items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#36606F]" />
        </div>
      )
    }

    if (!browseParent) {
      return (
        <div className="h-full flex flex-col min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="grid grid-cols-2 gap-2">
              {departments.map((dept) => (
                <button
                  key={dept.key}
                  type="button"
                  onClick={() => openDepartment(dept)}
                  className="min-h-[48px] rounded-xl border border-zinc-200 bg-white px-2 py-2 text-center hover:border-[#36606F]/30 active:scale-[0.98] transition-all"
                >
                  <span className="block text-[11px] font-black text-zinc-900 leading-snug line-clamp-3">
                    {dept.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )
    }

    if (!browseChild && activeDepartment && namedChildren(activeDepartment).length > 0) {
      return (
        <div className="h-full flex flex-col min-h-0">
          <BrowseNavBar title={activeDepartment.label} onBack={goToDepartments} />
          <div className="flex-1 min-h-0 overflow-y-auto">
            <ul className="flex flex-col gap-1.5">
              {namedChildren(activeDepartment).map((child) => (
                <li key={child.key}>
                  <button
                    type="button"
                    onClick={() => setBrowseChild(child.key)}
                    className="min-h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left flex items-center justify-between gap-2 hover:border-[#36606F]/20"
                  >
                    <span className="text-[12px] font-black text-zinc-800">{child.label}</span>
                    <ChevronRight className="h-4 w-4 text-zinc-300 shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )
    }

    if (activeChildGroup) {
      const showDeptAboveSub =
        activeDepartment &&
        namedChildren(activeDepartment).length > 0 &&
        activeChildGroup.label.trim().length > 0

      return (
        <div className="h-full flex flex-col min-h-0">
          <BrowseNavBar
            eyebrow={showDeptAboveSub ? activeDepartment.label : undefined}
            title={subcategoryTitle}
            onBack={() => {
              if (activeDepartment && namedChildren(activeDepartment).length > 0) {
                goToSections()
              } else {
                goToDepartments()
              }
            }}
          />
          <div className="flex-1 min-h-0 overflow-y-auto">
            {inactiveInCurrentView.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowInactiveInView((v) => !v)}
                className="mb-2 min-h-12 w-full rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-3 text-[10px] font-black uppercase tracking-wider text-zinc-600 hover:border-[#36606F]/30 hover:text-[#36606F] active:opacity-80"
              >
                {showInactiveInView
                  ? 'Ocultar no activos'
                  : `Mostrar no activos (${inactiveInCurrentView.length})`}
              </button>
            ) : null}
            <ProductPickGrid
              products={productsInCurrentView}
              qtyByProductId={qtyByProductId}
              onAdd={addProduct}
              onDecrement={decrementProduct}
              onSetQuantity={setProductQuantity}
            />
          </div>
        </div>
      )
    }

    return null
  })()

  const editorHeaderTrailing = (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={usePavelloPrice}
        onClick={() => setUsePavelloPrice((current) => !current)}
        className="relative flex h-full max-h-full min-h-0 shrink-0 items-center gap-1.5 border-0 bg-transparent px-1.5 text-ds-texto shadow-none outline-none hover:bg-black/5 active:opacity-70"
        aria-label="Usar precio de pabellón para todo el pedido"
        title="Precio de pabellón"
      >
        <span className="text-[9px] font-black uppercase tracking-wide text-zinc-500">Pab.</span>
        <span
          className={cn(
            'relative h-5 w-9 rounded-full transition-colors',
            usePavelloPrice ? 'bg-[#36606F]' : 'bg-zinc-300'
          )}
        >
          <span
            className={cn(
              'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
              usePavelloPrice ? 'translate-x-[18px]' : 'translate-x-0.5'
            )}
          />
        </span>
      </button>
      <button
        type="button"
        onClick={() => setCartModalOpen(true)}
        className="relative flex h-full max-h-full min-h-0 w-[var(--modal-header-height)] shrink-0 items-center justify-center border-0 bg-transparent text-ds-texto shadow-none outline-none hover:bg-black/5 disabled:opacity-40 active:opacity-70 before:absolute before:inset-0 before:-m-[6px] before:min-h-12 before:min-w-12 before:content-['']"
        aria-label={unitCount > 0 ? `Pedido actual, ${unitCount} unidades` : 'Pedido actual'}
      >
        <ShoppingBag size={20} strokeWidth={2.25} />
        {unitCount > 0 ? (
          <span className="absolute top-0.5 right-0.5 z-[1] min-h-[16px] min-w-[16px] px-0.5 rounded-full bg-rose-500 text-[9px] font-black text-white flex items-center justify-center leading-none">
            {unitCount > 99 ? '99+' : unitCount}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        onClick={handleDeleteRequest}
        disabled={isPending}
        className="relative flex h-full max-h-full min-h-0 w-[var(--modal-header-height)] shrink-0 items-center justify-center border-0 bg-transparent text-ds-texto shadow-none outline-none hover:bg-black/5 disabled:opacity-40 active:opacity-70 before:absolute before:inset-0 before:-m-[6px] before:min-h-12 before:min-w-12 before:content-['']"
        aria-label="Eliminar encargo"
      >
        <Trash2 size={20} strokeWidth={2.25} />
      </button>
    </>
  )

  const editorFooter = (
    <>
      <Button
        type="button"
        variant="secondary"
        instance="encargo-product-editor-cancel"
        disabled={isPending}
        onClick={onClose}
      >
        Cancelar
      </Button>
      <Button
        type="button"
        variant="primary"
        instance="encargo-product-editor-save"
        disabled={isPending || loadingMenu}
        loading={isPending}
        loadingLabel="Guardar"
        onClick={handleSave}
      >
        Guardar
      </Button>
    </>
  )

  const editorContent = (
    <>
      <div className="flex-1 min-h-0 flex flex-col bg-white overflow-hidden">
        <div className="shrink-0 px-3 py-2 border-b border-zinc-100 bg-white">
          <SearchField
            instance="encargo-product-search"
            value={search}
            onChange={setSearch}
            placeholder="Buscar producto…"
          />
        </div>

        <div className="flex-1 min-h-0 px-3 py-2 overflow-hidden bg-white">
          {searchActive ? (
            <div className="h-full flex flex-col min-h-0">
              <BrowseNavBar eyebrow="Búsqueda" title={`“${search.trim()}”`} onBack={() => setSearch('')} />
              <div className="flex-1 min-h-0 overflow-y-auto">
                {searchResults.length > 0 ? (
                  <ProductPickGrid
                    products={searchResults}
                    qtyByProductId={qtyByProductId}
                    onAdd={addProduct}
                    onDecrement={decrementProduct}
                    onSetQuantity={setProductQuantity}
                    showCategory
                  />
                ) : (
                  <EmptyState instance="encargo-search-mismatch" variant="mismatch" title="Sin resultados." />
                )}
              </div>
            </div>
          ) : (
            browsePanel
          )}
        </div>
      </div>

      {cartModalOpen ? (
        <EncargoCartModal
          lines={lines}
          lineCount={lineCount}
          unitCount={unitCount}
          onClose={() => setCartModalOpen(false)}
          onUpdateLine={updateLine}
          onRemoveLine={removeLine}
        />
      ) : null}

      <ConfirmModal
        open={deleteConfirmOpen}
        onClose={() => { if (!isPending) setDeleteConfirmOpen(false) }}
        title="Eliminar encargo"
        confirmLabel="Eliminar"
        instance="encargo-delete-confirm"
        usageLabel="Confirmar eliminar encargo"
        confirming={isPending}
        onConfirm={() => {
          setDeleteConfirmOpen(false)
          handleDelete()
        }}
      >
        ¿Eliminar este encargo? Esta acción no se puede deshacer.
      </ConfirmModal>
    </>
  )

  if (!asModal) {
    return (
      <DashboardDetailLayout
        title={eventName}
        subtitle="Encargo"
        showBackButton
        backHref="/staff/reservas"
        template="form"
        maxWidthClass="max-w-2xl"
        fillViewport
        contentClassName="p-0 flex flex-col min-h-0"
        rightSlot={<div className="flex items-center">{editorHeaderTrailing}</div>}
      >
        {editorContent}
        <div className="shrink-0 flex items-center justify-end gap-2 border-t border-zinc-100 px-3 py-2 bg-white">
          {editorFooter}
        </div>
      </DashboardDetailLayout>
    )
  }

  return (
    <Modal
      open
      onClose={() => { if (!isPending) onClose() }}
      variant="standard"
      layer="base"
      instance="encargo-product-editor"
      title={eventName}
      subtitle="Editor de pedido"
      headerTrailing={editorHeaderTrailing}
      ariaLabel={`Editor de pedido: ${eventName}`}
      closeOnBackdrop={!isPending}
      className={EDITOR_MODAL_CLASS}
      footer={editorFooter}
    >
      {editorContent}
    </Modal>
  )
}
