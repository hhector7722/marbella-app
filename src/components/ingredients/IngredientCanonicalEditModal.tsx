'use client'

import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Camera } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/ui/ConfirmModal'
import { Field } from '@/components/ui/Field'
import { Modal } from '@/components/ui/modal'
import {
  getIngredientCanonicalConfigAction,
  updateIngredientNameAction,
  listIngredientSuppliersAction,
  updateIngredientSuppliersAction,
  setIngredientArchivedAction,
  setIngredientPriceAndUnitAction,
  setIngredientContentPerUnitAction,
  transitionIngredientToMetersAction,
  uploadIngredientPhotoAction,
} from '@/app/ingredients/actions'
export interface Ingredient {
  id: string
  name: string
  current_price: number
  purchase_unit: string
  base_unit?: string | null
  density_g_per_ml?: number | null
  pack_unit_size_qty?: number | null
  pack_unit_size_unit?: string | null
  price_locked?: boolean
  supplier?: string | null
  supplier_2?: string | null
  unit_type?: string
  category?: string
  waste_percentage?: number
  image_url?: string | null
  allergens?: string[]
  order_unit?: string | null
  preferred_invoice_unit?: string | null
  recipe_unit?: string | null
  recommended_stock?: number | null
  archived_at?: string | null
}

type Props = {
  ingredient: Ingredient
  onClose: () => void
  onSaved: (updated?: {
    currentPrice: number
    purchaseUnit: string
    baseUnit: string
    recipeUnit: string
    densityGPerMl: number | null
  }) => void
  layer?: 'base' | 'derived'
  parentInstance?: string
}

function priceInputValue(price: number): string {
  return Number.isFinite(price) && price > 0 ? String(price).replace('.', ',') : ''
}

function formatPrice(price: number): string {
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(price)
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

function isAllowedImage(file: File): boolean {
  if (ALLOWED_IMAGE_TYPES.has(file.type)) return true
  if (file.type) return false
  return /\.(jpe?g|png|webp)$/i.test(file.name)
}

export function IngredientCanonicalEditModal({
  ingredient,
  onClose,
  onSaved,
  layer = 'base',
  parentInstance,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const stagedBlobRef = useRef<string | null>(null)
  const [newName, setNewName] = useState(ingredient.name)
  const [newPrice, setNewPrice] = useState(() => priceInputValue(ingredient.current_price))
  const [packagePriceMode, setPackagePriceMode] = useState(false)
  const [packagePriceInput, setPackagePriceInput] = useState('')
  const [packageCountInput, setPackageCountInput] = useState('')
  const [newUnit, setNewUnit] = useState(() => ingredient.purchase_unit || 'ud')
  const [newRecipeUnit, setNewRecipeUnit] = useState(() => ingredient.recipe_unit || ingredient.purchase_unit || 'ud')
  const [packContentInput, setPackContentInput] = useState(() =>
    ingredient.pack_unit_size_qty != null ? String(ingredient.pack_unit_size_qty).replace('.', ',') : ''
  )
  const [packContentUnit, setPackContentUnit] = useState<'ml' | 'g'>(() =>
    ingredient.pack_unit_size_unit === 'g' ? 'g' : 'ml'
  )
  const [baselinePackContent, setBaselinePackContent] = useState<number | null>(
    () => ingredient.pack_unit_size_qty ?? null
  )
  const [baselinePackContentUnit, setBaselinePackContentUnit] = useState<string | null>(
    () => ingredient.pack_unit_size_unit ?? null
  )
  const [densityInput, setDensityInput] = useState(() =>
    ingredient.density_g_per_ml != null ? String(ingredient.density_g_per_ml).replace('.', ',') : ''
  )
  const [baselineRecipeUnit, setBaselineRecipeUnit] = useState(() => ingredient.recipe_unit || ingredient.purchase_unit || 'ud')
  const [baselineBaseUnit, setBaselineBaseUnit] = useState(() => ingredient.base_unit || 'ud')
  const [openingMetersInput, setOpeningMetersInput] = useState('')
  const [confirmUnitTransition, setConfirmUnitTransition] = useState(false)
  const unitTransitionRequestRef = useRef<string | null>(null)
  const [baselineDensity, setBaselineDensity] = useState<number | null>(() => ingredient.density_g_per_ml ?? null)
  const [configLoading, setConfigLoading] = useState(true)
  const [baselineImageUrl, setBaselineImageUrl] = useState(ingredient.image_url ?? null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null)
  const [supplier, setSupplier] = useState(ingredient.supplier ?? '')
  const [supplier2, setSupplier2] = useState(ingredient.supplier_2 ?? '')
  const [supplierOptions, setSupplierOptions] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)

  // A package is an input format, never a second authority for ingredient prices.
  const packageMode = packagePriceMode && newUnit === 'ud'
  const packagePrice = Number(packagePriceInput.trim().replace(',', '.'))
  const packageCount = Number(packageCountInput.trim())
  const validPackage = /^\d+(?:[.,]\d{1,8})?$/.test(packagePriceInput.trim())
    && Number.isFinite(packagePrice) && packagePrice > 0
    && /^\d+$/.test(packageCountInput.trim())
    && Number.isSafeInteger(packageCount) && packageCount > 0 && packageCount <= 100000
  const parsedPrice = packageMode
    ? (validPackage ? Number((packagePrice / packageCount).toFixed(8)) : NaN)
    : Number(newPrice.trim().replace(',', '.'))
  const validPrice = Number.isFinite(parsedPrice) && parsedPrice > 0
  const parsedDensity = densityInput.trim() === '' ? null : Number(densityInput.trim().replace(',', '.'))
  const validDensity = parsedDensity == null || (Number.isFinite(parsedDensity) && parsedDensity > 0)
  const baselinePrice =
    Number.isFinite(ingredient.current_price) && ingredient.current_price > 0
      ? ingredient.current_price
      : null
  const priceChanged =
    baselinePrice != null
      ? !(Number.isFinite(parsedPrice) && Math.abs(parsedPrice - baselinePrice) < 1e-9)
      : packageMode || newPrice.trim() !== ''
  const unitChanged = newUnit !== (ingredient.purchase_unit || 'ud')
  const recipeUnitChanged = newRecipeUnit !== baselineRecipeUnit
  const densityChanged =
    baselineDensity == null || parsedDensity == null
      ? baselineDensity !== parsedDensity
      : Math.abs(baselineDensity - parsedDensity) >= 1e-9
  const parsedPackContent = Number(packContentInput.trim().replace(',', '.'))
  const packChanged = newUnit === 'ud' && (
    (packContentInput.trim() !== '' || baselinePackContent !== null) &&
    (baselinePackContent !== parsedPackContent
      || (baselinePackContentUnit ?? 'ml') !== packContentUnit)
  )
  const validPackContent = !packChanged || (
    packContentInput.trim() !== ''
    && Number.isFinite(parsedPackContent)
    && parsedPackContent > 0
    && parsedPackContent <= 100000
  )
  const nameChanged = newName.trim() !== ingredient.name.trim()
  const validName = newName.trim().length > 0 && newName.trim().length <= 200
  const imageChanged = selectedFile != null
  const suppliersChanged = supplier !== (ingredient.supplier ?? '') || supplier2 !== (ingredient.supplier_2 ?? '')
  const requiresUnitTransition = unitChanged && newUnit === 'm' && baselineBaseUnit !== 'm'
  const openingMeters = Number(openingMetersInput.trim().replace(',', '.'))
  const validOpeningMeters = openingMetersInput.trim() !== ''
    && Number.isFinite(openingMeters) && openingMeters >= 0
  const canonicalChanged = priceChanged || unitChanged || recipeUnitChanged || densityChanged
  const canSave = (
    nameChanged || suppliersChanged || imageChanged || canonicalChanged || packChanged
  ) && (!canonicalChanged || (validPrice && validDensity
      && (!requiresUnitTransition || validOpeningMeters)))
    && (!packageMode || (validPackage && validPrice)) && validPackContent && validName
  const unit = newUnit || 'ud'
  const isArchived = Boolean(ingredient.archived_at)
  const displayImageSrc = previewBlobUrl ?? baselineImageUrl

  function revokeStagedBlob() {
    if (stagedBlobRef.current) {
      URL.revokeObjectURL(stagedBlobRef.current)
      stagedBlobRef.current = null
    }
  }

  useEffect(() => {
    let active = true
    void listIngredientSuppliersAction().then(result => {
      if (!active) return
      if (result.ok) setSupplierOptions(result.suppliers)
      else toast.error(result.message)
    })
    void getIngredientCanonicalConfigAction(ingredient.id).then((result) => {
      if (!active) return
      if (!result.ok) {
        toast.error(result.message)
        setConfigLoading(false)
        return
      }
      setNewPrice(priceInputValue(result.currentPrice))
      setNewUnit(result.purchaseUnit)
      setBaselineBaseUnit(result.baseUnit)
      setNewRecipeUnit(result.recipeUnit)
      setBaselineRecipeUnit(result.recipeUnit)
      setDensityInput(result.densityGPerMl == null ? '' : String(result.densityGPerMl).replace('.', ','))
      setBaselineDensity(result.densityGPerMl)
      setPackContentInput(result.packUnitSizeQty == null ? '' : String(result.packUnitSizeQty).replace('.', ','))
      setPackContentUnit(result.packUnitSizeUnit === 'g' ? 'g' : 'ml')
      setBaselinePackContent(result.packUnitSizeQty)
      setBaselinePackContentUnit(result.packUnitSizeUnit)
      setConfigLoading(false)
    })
    return () => {
      active = false
    }
  }, [ingredient.id])

  useEffect(() => {
    return () => {
      if (stagedBlobRef.current) URL.revokeObjectURL(stagedBlobRef.current)
    }
  }, [])

  function pickImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!file) return

    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('La imagen es muy grande (máx. 10 MB)')
      return
    }
    if (!isAllowedImage(file)) {
      toast.error('Formato no válido. Usa JPG, PNG o WebP.')
      return
    }

    revokeStagedBlob()
    const url = URL.createObjectURL(file)
    stagedBlobRef.current = url
    setPreviewBlobUrl(url)
    setSelectedFile(file)
  }

  function clearStagedImage() {
    revokeStagedBlob()
    setPreviewBlobUrl(null)
    setSelectedFile(null)
  }

  async function save() {
    if (requiresUnitTransition) {
      if (!validPrice || !validOpeningMeters || newRecipeUnit !== 'm') {
        toast.error('Indica el precio por metro y el stock real en metros (0 si no hay existencias).')
        return
      }
      setConfirmUnitTransition(true)
      return
    }
    if (canonicalChanged && !validPrice) {
      toast.error('El precio debe ser mayor que cero.')
      return
    }
    if (canonicalChanged && !validDensity) {
      toast.error('La densidad debe ser mayor que cero o quedar vacía.')
      return
    }
    if (packChanged && !validPackContent) {
      toast.error('Indica los mililitros o gramos que contiene cada unidad.')
      return
    }
    if (!nameChanged && !imageChanged && !canonicalChanged && !suppliersChanged && !packChanged) return

    setSaving(true)
    try {
      let imagePersisted = false
      if (nameChanged) {
        const renamed = await updateIngredientNameAction(ingredient.id, newName)
        if (!renamed.ok) { toast.error(renamed.message); return }
      }
      if (suppliersChanged) {
        const suppliersResult = await updateIngredientSuppliersAction(ingredient.id, supplier || null, supplier2 || null)
        if (!suppliersResult.ok) { toast.error(suppliersResult.message); return }
      }

      if (selectedFile) {
        const formData = new FormData()
        formData.append('file', selectedFile)
        const photo = await uploadIngredientPhotoAction(ingredient.id, formData)
        if (!photo.ok) {
          toast.error(photo.message)
          return
        }
        imagePersisted = true
        setBaselineImageUrl(photo.imageUrl)
        clearStagedImage()
      }

      if (!canonicalChanged) {
        if (packChanged) {
          const result = await setIngredientContentPerUnitAction(
            ingredient.id, parsedPackContent, packContentUnit
          )
          if (!result.ok) { toast.error(result.message); return }
        }
        toast.success(packChanged ? 'Contenido por unidad actualizado.' :
          nameChanged ? 'Nombre actualizado.' : suppliersChanged ? 'Proveedor actualizado.' : 'Imagen actualizada.')
        onSaved()
        onClose()
        return
      }

      const result = await setIngredientPriceAndUnitAction(
        ingredient.id,
        parsedPrice,
        newUnit,
        newRecipeUnit,
        parsedDensity,
      )
      if (!result.ok) {
        if (imagePersisted) {
          onSaved()
          toast.error(`La imagen se ha guardado, pero la configuración no: ${result.message}`)
        } else {
          toast.error(result.message)
        }
        return
      }

      if (packChanged) {
        const content = await setIngredientContentPerUnitAction(
          ingredient.id, parsedPackContent, packContentUnit
        )
        if (!content.ok) {
          onSaved()
          toast.error('La configuración principal se guardó, pero el contenido no: ' + content.message)
          return
        }
      }
      if (imagePersisted) toast.success('Imagen actualizada.')
      if (result.priceChanged || result.unitChanged || result.recipeUnitChanged || result.densityChanged || packChanged) {
        toast.success('Ingrediente actualizado.')
      } else {
        toast.success('El ingrediente ya estaba actualizado.')
      }
      onSaved({
        currentPrice: result.currentPrice,
        purchaseUnit: result.purchaseUnit,
        baseUnit: result.baseUnit,
        recipeUnit: result.recipeUnit,
        densityGPerMl: result.densityGPerMl,
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  async function confirmMetersUnitTransition() {
    if (saving || !requiresUnitTransition || !validPrice || !validOpeningMeters) return
    setSaving(true)
    try {
      const requestId = unitTransitionRequestRef.current ?? crypto.randomUUID()
      unitTransitionRequestRef.current = requestId
      const result = await transitionIngredientToMetersAction(
        ingredient.id,
        baselineBaseUnit,
        parsedPrice,
        openingMeters,
        requestId,
      )
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      if (nameChanged) {
        const renamed = await updateIngredientNameAction(ingredient.id, newName)
        if (!renamed.ok) toast.warning(renamed.message)
      }
      if (suppliersChanged) {
        const suppliersResult = await updateIngredientSuppliersAction(ingredient.id, supplier || null, supplier2 || null)
        if (!suppliersResult.ok) toast.warning(suppliersResult.message)
      }
      setConfirmUnitTransition(false)
      toast.success(`Unidad actualizada a metros. Saldo inicial: ${result.openingMeters.toLocaleString('es-ES')} m.`)
      if (selectedFile) {
        const formData = new FormData()
        formData.append('file', selectedFile)
        const photo = await uploadIngredientPhotoAction(ingredient.id, formData)
        if (!photo.ok) toast.warning('La unidad y el stock se guardaron; la imagen no pudo actualizarse.')
      }
      onSaved({
        currentPrice: parsedPrice,
        purchaseUnit: 'm',
        baseUnit: 'm',
        recipeUnit: 'm',
        densityGPerMl: null,
      })
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No pudo completarse el cambio a metros.')
    } finally {
      setSaving(false)
    }
  }

  async function setArchived(archived: boolean) {
    setArchiving(true)
    try {
      const result = await setIngredientArchivedAction(ingredient.id, archived)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      toast.success(archived ? 'Ingrediente archivado.' : 'Ingrediente reactivado.')
      setConfirmArchive(false)
      onSaved()
      onClose()
    } finally {
      setArchiving(false)
    }
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="Editar ingrediente"
        subtitle={ingredient.name}
        variant="amplify"
        layer={layer}
        parentInstance={parentInstance}
        instance="ingredient-canonical-price"
        usageId="ingredient-canonical-price"
        usageLabel="Editar ingrediente"
        scrollContent
        footer={
          <div className="flex w-full min-w-0 justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              instance="ingredient-canonical-price-cancel"
              disabled={saving}
              onClick={onClose}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              instance="ingredient-canonical-price-save"
              disabled={!canSave || configLoading}
              loading={saving}
              loadingLabel="Guardando"
              onClick={() => void save()}
            >
              Guardar
            </Button>
          </div>
        }
      >
        <div className="grid gap-5 md:grid-cols-[12rem_minmax(0,1fr)]">
          <aside className="space-y-3">
            <section className="overflow-hidden rounded-ds-superficie border border-ds-borde bg-zinc-50">
              <div className="flex aspect-square items-center justify-center overflow-hidden">
                {displayImageSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element -- URL de Storage o blob local
                  <img src={displayImageSrc} alt="" className="h-full w-full object-contain" />
                ) : (
                  <Camera className="h-12 w-12 text-zinc-200" aria-hidden />
                )}
              </div>
            </section>

            <Button
              type="button"
              variant="secondary"
              instance="ingredient-canonical-photo"
              disabled={saving}
              onClick={() => fileInputRef.current?.click()}
              className="w-full"
            >
              {baselineImageUrl || selectedFile ? 'Cambiar imagen' : 'Añadir imagen'}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={pickImage}
            />

            <section className="rounded-ds-superficie border border-ds-borde bg-zinc-50/80 p-3">
              <p className="text-[11px] font-bold text-zinc-500">Precio actual</p>
              <p className="mt-1 font-mono text-xl font-black tabular-nums text-zinc-950">
                {formatPrice(ingredient.current_price)} €/{ingredient.purchase_unit}
              </p>
              <p className="mt-2 text-[11px] font-semibold leading-snug text-zinc-500">
                Los albaranes {ingredient.price_locked ? 'no pueden' : 'pueden'} actualizar este precio.
              </p>
            </section>
          </aside>

          <div className="space-y-4">
            <Field instance="ingredient-edit-name" label="Nombre del ingrediente" htmlFor="ingredient-edit-name"
              error={!validName ? 'Introduce un nombre de entre 1 y 200 caracteres.' : undefined}>
              <input id="ingredient-edit-name" value={newName} maxLength={200}
                disabled={saving} onChange={(event) => setNewName(event.target.value)} />
            </Field>
            <section className="overflow-hidden rounded-ds-superficie border border-ds-borde bg-ds-superficie">
              <div className="border-b border-ds-borde bg-zinc-50/80 px-4 py-3">
                <h3 className="text-[11px] font-black uppercase tracking-[0.08em] text-zinc-700">
                  Compra
                </h3>
              </div>
              <div className="grid gap-4 px-4 pt-4 sm:grid-cols-2">
                {([['supplier', 'Proveedor principal', supplier, setSupplier], ['supplier2', 'Proveedor secundario', supplier2, setSupplier2]] as const).map(([id, label, value, setter]) => (
                  <Field key={id} instance={`ingredient-${id}`} label={label} htmlFor={`ingredient-${id}`}>
                    <select id={`ingredient-${id}`} value={value} onChange={event => setter(event.target.value)} disabled={saving || configLoading}>
                      <option value="">Sin asignar</option>
                      {[...new Set([...supplierOptions, value].filter(Boolean))].sort((a,b) => a.localeCompare(b)).map(name => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </Field>
                ))}
              </div>
              <div className="grid gap-4 p-4 sm:grid-cols-2">
                <Field
                  instance="ingredient-canonical-unit"
                  label="Unidad del precio"
                  htmlFor="ingredient-canonical-unit"
                >
                  <select
                    id="ingredient-canonical-unit"
                    value={newUnit}
                    onChange={(event) => {
                       const chosen = event.target.value
                       setNewUnit(chosen)
                       if (chosen !== 'ud') setPackagePriceMode(false)
                       if (chosen === 'm') {
                         setNewRecipeUnit('m')
                         if (baselineBaseUnit !== 'm') {
                           setNewPrice('')
                           setOpeningMetersInput('')
                           setDensityInput('')
                           unitTransitionRequestRef.current = null
                         }
                       } else if (newUnit === 'm' && baselineBaseUnit !== 'm') {
                         setNewPrice(priceInputValue(ingredient.current_price))
                         setOpeningMetersInput('')
                         unitTransitionRequestRef.current = null
                       }
                     }}
                  >
                    <option value="kg">kg</option>
                    <option value="g">g</option>
                    <option value="l">l</option>
                    <option value="ml">ml</option>
                    <option value="cl">cl</option>
                    <option value="ud">ud</option>
                     <option value="m">m (metro)</option>
                  </select>
                </Field>

                {newUnit === 'ud' && (
                  <Field instance="ingredient-price-format" label="Formato del precio" htmlFor="ingredient-price-format">
                    <select id="ingredient-price-format"
                      value={packageMode ? 'package' : 'unit'}
                      disabled={saving || configLoading}
                      onChange={(event) => {
                        if (event.target.value === 'unit' && packageMode && validPrice) {
                          setNewPrice(priceInputValue(parsedPrice))
                        }
                        setPackagePriceMode(event.target.value === 'package')
                      }}>
                      <option value="unit">Por unidad</option>
                      <option value="package">Por caja o paquete</option>
                    </select>
                  </Field>
                )}
                {packageMode ? (
                  <div className="space-y-3 sm:col-span-2 rounded-ds-superficie border border-ds-borde p-3">
                    <Field instance="ingredient-package-price" label="Precio de la caja o paquete (€)" htmlFor="ingredient-package-price">
                      <input id="ingredient-package-price" inputMode="decimal" autoComplete="off"
                        value={packagePriceInput} placeholder="Ej.: 3,15" disabled={saving || configLoading}
                        onChange={(event) => setPackagePriceInput(event.target.value)} />
                    </Field>
                    <Field instance="ingredient-package-count" label="Unidades por caja o paquete" htmlFor="ingredient-package-count">
                      <input id="ingredient-package-count" inputMode="numeric" autoComplete="off"
                        value={packageCountInput} placeholder="Ej.: 25" disabled={saving || configLoading}
                        onChange={(event) => setPackageCountInput(event.target.value)} />
                    </Field>
                    <div className="rounded-lg bg-zinc-50 p-3" aria-live="polite">
                      <p className="text-xs font-semibold text-zinc-500">Precio por unidad que se guardará</p>
                      <p className="font-mono text-lg font-bold tabular-nums text-zinc-950">
                        {validPrice ? parsedPrice.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 8 }) + ' €/ud' : '—'}
                      </p>
                    </div>
                    <p className="text-xs leading-snug text-zinc-500">
                      Se guarda el coste por unidad para recetas. Para que los próximos albaranes usen el mismo formato, revisa el contenido de cada unidad facturada en el mapeo del proveedor.
                    </p>
                  </div>
                ) : (
                <Field
                  instance="ingredient-canonical-new-price"
                  label="Precio"
                  htmlFor="ingredient-canonical-new-price"
                  error={newPrice !== '' && !validPrice ? 'Introduce un precio mayor que cero.' : undefined}
                >
                  <div className="flex min-h-12 items-center gap-2">
                    <input
                      id="ingredient-canonical-new-price"
                      inputMode="decimal"
                      autoComplete="off"
                      value={newPrice}
                      onChange={(event) => setNewPrice(event.target.value)}
                      aria-invalid={newPrice !== '' && !validPrice ? true : undefined}
                      className="min-w-0 flex-1 font-mono tabular-nums"
                    />
                    <span className="shrink-0 text-sm font-bold text-zinc-500" aria-hidden>
                      €/{unit}
                    </span>
                  </div>
                </Field>
                )}
              </div>
            </section>

            {requiresUnitTransition ? (
              <section className="rounded-ds-superficie border border-amber-200 bg-amber-50 p-4 space-y-3">
                <h3 className="text-sm font-bold text-amber-950">Cambio de unidad con historial de stock</h3>
                <p className="text-xs leading-relaxed text-amber-900">
                  Se conservará este mismo ingrediente y todos los movimientos históricos en {baselineBaseUnit}.
                  El saldo antiguo se cerrará mediante un ajuste auditable, y se iniciará un nuevo
                  saldo en metros. Los gramos no se convertirán a metros.
                </p>
                <Field
                  instance="ingredient-unit-transition-opening-meters"
                  label="Existencias actuales, contadas en metros"
                  htmlFor="ingredient-unit-transition-opening-meters"
                  hint="Introduce 0 si no hay metros disponibles. No se calcula desde el stock anterior."
                  error={openingMetersInput !== '' && !validOpeningMeters
                    ? 'Indica una cantidad de metros igual o superior a cero.' : undefined}
                >
                  <div className="flex items-center gap-2">
                    <input
                      id="ingredient-unit-transition-opening-meters"
                      className="min-h-12 w-full min-w-0 rounded-lg border border-amber-300 px-3 text-sm tabular-nums"
                      inputMode="decimal"
                      value={openingMetersInput}
                      onChange={(event) => {
                        setOpeningMetersInput(event.target.value)
                        unitTransitionRequestRef.current = null
                      }}
                      placeholder="Ej.: 150"
                    />
                    <span className="font-semibold text-sm text-amber-950">m</span>
                  </div>
                </Field>
                <p className="text-xs text-amber-900">
                  Introduce arriba también el nuevo precio por metro (€/m).
                  No se heredará el precio antiguo por kilogramo.
                </p>
              </section>
            ) : null}

            <section className="overflow-hidden rounded-ds-superficie border border-ds-borde bg-ds-superficie">
              <div className="border-b border-ds-borde bg-zinc-50/80 px-4 py-3">
                <h3 className="text-[11px] font-black uppercase tracking-[0.08em] text-zinc-700">
                  Uso en recetas
                </h3>
              </div>
              <div className="grid gap-4 p-4 sm:grid-cols-2">
                <Field
                  instance="ingredient-canonical-recipe-unit"
                  label="Unidad en recetas"
                  htmlFor="ingredient-canonical-recipe-unit"
                >
                  <select
                    id="ingredient-canonical-recipe-unit"
                    value={newRecipeUnit}
                    onChange={(event) => setNewRecipeUnit(event.target.value)}
                    disabled={configLoading}
                  >
                    <option value="g">g</option>
                    <option value="kg">kg</option>
                    <option value="ml">ml</option>
                    <option value="cl">cl</option>
                    <option value="l">l</option>
                    <option value="ud">ud</option>
                     <option value="m">m (metro)</option>
                  </select>
                </Field>

                {(newUnit !== 'ud' || newRecipeUnit !== 'ud' || densityInput.trim() !== '') && (
                <Field
                  instance="ingredient-canonical-density"
                  label="Densidad"
                  htmlFor="ingredient-canonical-density"
                  error={!validDensity ? 'Introduce gramos por ml, por ejemplo 1,40.' : undefined}
                  hint="Solo hace falta para convertir entre peso y volumen. Sin este dato no se inventa ninguna conversión g ↔ ml."
                >
                  <div className="flex min-h-12 items-center gap-2">
                    <span className="shrink-0 text-sm font-semibold text-zinc-500">1 ml =</span>
                    <input
                      id="ingredient-canonical-density"
                      inputMode="decimal"
                      autoComplete="off"
                      value={densityInput}
                      disabled={configLoading}
                      onChange={(event) => setDensityInput(event.target.value)}
                      className="min-w-0 flex-1 font-mono tabular-nums"
                    />
                    <span className="shrink-0 text-sm font-bold text-zinc-500">g</span>
                  </div>
                </Field>
                )}
                {newUnit === 'ud' ? (
                  <div className="sm:col-span-2 space-y-2 border-t border-zinc-100 pt-3">
                    <label htmlFor="ingredient-pack-content" className="text-xs font-bold text-zinc-700">
                      Contenido por unidad
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="ingredient-pack-content"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={packContentInput}
                        disabled={configLoading}
                        onChange={(event) => setPackContentInput(event.target.value)}
                        placeholder="Ej.: 200"
                        aria-invalid={!validPackContent || undefined}
                        className="min-h-11 min-w-0 flex-1 rounded-lg border border-zinc-200 px-3 font-mono tabular-nums"
                      />
                      <select
                        value={packContentUnit}
                        onChange={(event) => setPackContentUnit(event.target.value as 'ml' | 'g')}
                        disabled={configLoading}
                        aria-label="Unidad del contenido por envase"
                        className="min-h-11 w-24 rounded-lg border border-zinc-200 bg-white px-3 font-semibold"
                      >
                        <option value="ml">ml</option>
                        <option value="g">g</option>
                      </select>
                    </div>
                    <p className="text-[11px] leading-snug text-zinc-500">
                      El ingrediente se compra y se vende por unidad, pero puede utilizarse por ml o g en una receta.
                      Por ejemplo, una botella de 200 ml permite consumir 150 ml como 0,75 ud de stock.
                    </p>
                  </div>
                ) : null}
              </div>
            </section>

            <section className="overflow-hidden rounded-ds-superficie border border-ds-borde bg-ds-superficie">
              <div className="border-b border-ds-borde bg-zinc-50/80 px-4 py-3">
                <h3 className="text-[11px] font-black uppercase tracking-[0.08em] text-zinc-700">
                  Catálogo
                </h3>
              </div>
              <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-black text-zinc-900">
                    {isArchived ? 'Ingrediente archivado' : 'Ingrediente activo'}
                  </p>
                  <p className="mt-1 text-xs font-medium leading-snug text-zinc-500">
                    {isArchived
                      ? 'Está fuera de catálogos, recetas, pedidos y mapeos, pero conserva todo su histórico.'
                      : 'Archivar lo retira de catálogos, recetas, pedidos y mapeos sin borrar su histórico.'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant={isArchived ? 'secondary' : 'destructive'}
                  instance="ingredient-canonical-archive"
                  disabled={archiving}
                  onClick={() => setConfirmArchive(true)}
                  className="shrink-0"
                >
                  {isArchived ? 'Reactivar' : 'Archivar'}
                </Button>
              </div>
            </section>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={confirmUnitTransition}
        onClose={() => { if (!saving) setConfirmUnitTransition(false) }}
        title="Confirmar cambio a metros"
        confirmLabel="Cambiar a metros"
        confirmVariant="primary"
        onConfirm={() => void confirmMetersUnitTransition()}
        instance="ingredient-canonical-unit-transition-confirm"
        usageLabel="Confirmar cambio de unidad y apertura de stock"
        parentInstance="ingredient-canonical-price"
        confirming={saving}
      >
        Se conservará el ingrediente «{ingredient.name}» y su historial en {baselineBaseUnit}.
        Se cerrará el saldo anterior y se abrirán {openingMeters.toLocaleString('es-ES')} m
        con precio {parsedPrice.toLocaleString('es-ES', { maximumFractionDigits: 4 })} €/m.
        Esta operación quedará registrada y no convertirá gramos a metros.
      </ConfirmModal>

      <ConfirmModal
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        title={isArchived ? 'Reactivar ingrediente' : 'Archivar ingrediente'}
        confirmLabel={isArchived ? 'Reactivar' : 'Archivar'}
        confirmVariant={isArchived ? 'primary' : 'destructive'}
        onConfirm={() => void setArchived(!isArchived)}
        instance="ingredient-canonical-archive-confirm"
        usageLabel={isArchived ? 'Reactivar ingrediente' : 'Archivar ingrediente'}
        parentInstance="ingredient-canonical-price"
        confirming={archiving}
      >
        {isArchived
          ? `"${ingredient.name}" volverá a ofrecerse en catálogos, recetas, pedidos y mapeos.`
          : `"${ingredient.name}" dejará de ofrecerse en catálogos, recetas, pedidos y mapeos. No se borra ningún dato ni histórico.`}
      </ConfirmModal>
    </>
  )
}
