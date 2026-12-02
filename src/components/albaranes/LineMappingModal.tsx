'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Loader2, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { SearchField } from '@/components/ui/SearchField'
import { Field } from '@/components/ui/Field'
import {
  ALBARAN_LINE_CONTENT_UNITS,
  billingMassVolumeNormForAuto,
  buildAutomaticSameFamilyDimensional,
  deriveReceiptPresentationEconomics,
  ingredientPurchaseUnitNormForMapping,
  isSimpleAlbaranUnitMapping,
  sameFamilyAutomaticConversionCaption,
  sameMassVolumeFamilyBillingAndIngredient,
  SIMPLE_ALBARAN_UNIT_DIMENSIONAL,
  suggestedDimensionalMappingFromIngredient,
  type IngredientDimensionalSource,
} from '@/lib/ingredient-pack-pricing'
import type { PurchaseInvoiceLine } from '@/app/dashboard/albaranes/actions'
import {
  markInvoiceLineExpenseOnlyAction,
  resolveLineMappingAction,
  searchIngredientsForMappingAction,
  updatePurchaseInvoiceLineAction,
} from '@/app/dashboard/albaranes/actions'
import {
  applyReceiptLineAction,
  listReceiptOrderAllocationOptionsAction,
  previewReceiptLineAction,
  saveReceiptMappingProposalAction,
  type ReceiptAllocationInput,
} from '@/app/dashboard/albaranes/receipt-actions'
import { useModalUsageTracking } from '@/hooks/useModalUsageTracking'
import { useTrackModalApply } from '@/hooks/useTrackModalApply'
import { namedEntitySummary } from '@/lib/usage/modal-apply'
import { explainReviewReason } from '@/lib/albaranes/k5/review-reason-labels'
import { reviewDiscountedLine } from '@/lib/albaranes/k5/discounted-line'
import { calculateManualDiscount } from '@/lib/albaranes/k5/manual-discount'
import {
  reconcileFixedDiscountedUnitPrice,
  reconcileFreeFixedDiscountedUnitPrice,
  reconcilePercentageDiscountedUnitPrice,
  reconcileRoundedDisplayedUnitPrice,
  reconcileUnadjustedNetUnitPrice,
  parseObservedDecimal,
} from '@/lib/albaranes/pipeline/validate'
import { IngredientCanonicalEditModal } from '@/components/ingredients/IngredientCanonicalEditModal'
type LineDimensionalDraft = {
  lineBillingUnit: string
  lineContentQty: string
  lineContentUnit: string
}

const EMPTY_DIMENSIONAL: LineDimensionalDraft = {
  lineBillingUnit: '',
  lineContentQty: '',
  lineContentUnit: '',
}

type IngredientMappingSearchItem = IngredientDimensionalSource & {
  id: string
  name: string
  purchase_unit: string
  current_price: number
}

type ReceiptOrderOption = {
  purchaseOrderItemId: string
  purchaseOrderId: string
  label: string
  orderUnit: string
  quantityPending: number
}

type ReceiptAllocationDraft = Record<string, { orderQuantity: string; lineQuantity: string }>

function parseDimensionalPayload(dim: LineDimensionalDraft): {
  lineBillingUnit: string | null
  lineContentQty: number | null
  lineContentUnit: string | null
} {
  const lineBillingUnit = dim.lineBillingUnit.trim() || null
  const qtyRaw = dim.lineContentQty.trim().replace(',', '.')
  const lineContentQty = qtyRaw === '' ? null : Number(qtyRaw)
  const lineContentUnit = dim.lineContentUnit.trim() || null
  return { lineBillingUnit, lineContentQty, lineContentUnit }
}

function formatLineTotal(v: number | null | undefined) {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : null
  if (n == null || n === 0) return '—'
  return `${n.toFixed(2)}€`
}

export type LineMappingModalProps = {
  open: boolean
  line: PurchaseInvoiceLine | null
  invoiceId: string | null
  supplierId: number | null
  stockApplied?: boolean
  standalone?: boolean
  busy?: boolean
  onBackgroundStateChange?: (lineId: string, phase: 'review' | 'confirm' | null) => void
  onClose: () => void
  onSuccess: () => void | Promise<void>
  /** Guardado final: vuelve al albarán principal sin cerrar su contexto. */
  onCompleted?: () => void | Promise<void>
  onCreateIngredient?: () => void
}

/** Una sola superficie derivada a la vez (ADR-0007). */

export function LineMappingModal({
  open,
  line,
  invoiceId,
  supplierId,
  stockApplied = false,
  standalone = false,
  busy = false,
  onBackgroundStateChange,
  onClose,
  onSuccess,
  onCompleted,
  onCreateIngredient,
}: LineMappingModalProps) {
  useModalUsageTracking({ open, usageId: 'albaran-line-mapping', usageLabel: 'Revisar línea de albarán' })
  const trackLineMapping = useTrackModalApply('albaran-line-mapping', 'Revisar línea de albarán')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [expenseMode, setExpenseMode] = useState(false)

  const [ingredientId, setIngredientId] = useState<string | null>(null)
  const [ingredientLabel, setIngredientLabel] = useState<string | null>(null)
  const [ingredientPurchaseUnit, setIngredientPurchaseUnit] = useState<string>('kg')
  const [ingredientCurrentPrice, setIngredientCurrentPrice] = useState<number | null>(null)
  const [selectedIngredientMeta, setSelectedIngredientMeta] =
    useState<IngredientDimensionalSource | null>(null)
  const [showAdvancedCalibration, setShowAdvancedCalibration] = useState(false)
  const [factor, setFactor] = useState('1')
  const [dimensional, setDimensional] = useState<LineDimensionalDraft>(EMPTY_DIMENSIONAL)
  const [observedUnitPriceDraft, setObservedUnitPriceDraft] = useState('')
  const [discountDraft, setDiscountDraft] = useState('')
  const [discountKindOverride, setDiscountKindOverride] = useState<'percent' | 'fixed' | null>(null)
  const [discountValueOverride, setDiscountValueOverride] = useState('')
  const [manualDiscountDraft, setManualDiscountDraft] = useState('')
  const [lineTotalDraft, setLineTotalDraft] = useState('')
  const [verifiedOcrAmount, setVerifiedOcrAmount] = useState(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<IngredientMappingSearchItem[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [orderOptions, setOrderOptions] = useState<ReceiptOrderOption[]>([])
  const [allocationDraft, setAllocationDraft] = useState<ReceiptAllocationDraft>({})
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [ordersLoadedFor, setOrdersLoadedFor] = useState<string | null>(null)
  const [orderError, setOrderError] = useState<string | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [ingredientEditOpen, setIngredientEditOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    void Promise.resolve().then(() => {
      if (cancelled) return
      setOrderOptions([])
      setAllocationDraft({})
      setOrderError(null)
      setOrdersLoadedFor(null)
      if (!open || !ingredientId) {
        setOrdersLoading(false)
        return
      }
      setOrdersLoading(true)
      void listReceiptOrderAllocationOptionsAction({ ingredientId }).then((result) => {
        if (cancelled) return
        if (result.success) {
          setOrderOptions(result.items)
          setOrdersLoadedFor(ingredientId)
        }
        else setOrderError(result.message)
      }).catch((error: unknown) => {
        if (!cancelled) setOrderError(error instanceof Error ? error.message : 'No se pudieron comprobar los pedidos pendientes.')
      }).finally(() => { if (!cancelled) setOrdersLoading(false) })
    })
    return () => { cancelled = true }
  }, [open, ingredientId])

  const applySuggestion = useCallback(
    (
      ing: IngredientDimensionalSource & { purchase_unit?: string },
      opts?: {
        lineUnitFromInvoice?: string | null
        storedBillingUnit?: string | null
        storedContentQty?: number | null
        storedContentUnit?: string | null
        conversionFactorFallback?: number | null
        forceAdvanced?: boolean
      }
    ) => {
      setSelectedIngredientMeta(ing)
      const suggestion = suggestedDimensionalMappingFromIngredient(ing, {
        lineUnitFromInvoice: opts?.lineUnitFromInvoice,
        storedBillingUnit: opts?.storedBillingUnit,
        storedContentQty: opts?.storedContentQty,
        storedContentUnit: opts?.storedContentUnit,
      })
      let nextDim: LineDimensionalDraft = {
        lineBillingUnit: suggestion.lineBillingUnit,
        lineContentQty: suggestion.lineContentQty,
        lineContentUnit: suggestion.lineContentUnit,
      }
      const f =
        suggestion.conversionFactor ??
        (opts?.conversionFactorFallback != null && opts.conversionFactorFallback > 0
          ? opts.conversionFactorFallback
          : null)
      let nextFactor =
        f != null && Number.isFinite(f) && f > 0 ? String(f) : '1'

      const billingNorm = billingMassVolumeNormForAuto(
        nextDim.lineBillingUnit,
        opts?.lineUnitFromInvoice
      )
      const autoFamily =
        !opts?.forceAdvanced &&
        billingNorm != null &&
        sameMassVolumeFamilyBillingAndIngredient(billingNorm, ing)
      const autoDim = autoFamily
        ? buildAutomaticSameFamilyDimensional(billingNorm, ing, opts?.lineUnitFromInvoice)
        : null

      const simple =
        !autoFamily && isSimpleAlbaranUnitMapping(ing, nextDim, nextFactor)

      if (autoDim && !opts?.forceAdvanced) {
        nextDim = {
          lineBillingUnit: autoDim.lineBillingUnit,
          lineContentQty: autoDim.lineContentQty,
          lineContentUnit: autoDim.lineContentUnit,
        }
        nextFactor = String(autoDim.conversionFactor)
        setShowAdvancedCalibration(false)
      } else if (simple && !opts?.forceAdvanced) {
        nextDim = { ...SIMPLE_ALBARAN_UNIT_DIMENSIONAL }
        nextFactor = '1'
        setShowAdvancedCalibration(false)
      } else {
        setShowAdvancedCalibration(true)
      }

      setDimensional(nextDim)
      setFactor(nextFactor)
      if (ing.purchase_unit) setIngredientPurchaseUnit(String(ing.purchase_unit))
    },
    []
  )

  const loadResolve = useCallback(async () => {
    if (!open || !line || !invoiceId) return
    try {
      const res = await resolveLineMappingAction({ invoiceId, lineId: line.id })
      if (!res.success) {
        toast.error(res.message)
        return
      }
      const {
        suggestedIngredientId,
        suggestedFactor,
        candidates,
        lineBillingUnit,
        lineContentQty,
        lineContentUnit,
      } = res.result

      const mappedId = line.ingredient_id ? String(line.ingredient_id) : null
      const pickId = suggestedIngredientId ?? mappedId
      const cand = pickId ? candidates.find((c) => String(c.id) === String(pickId)) : undefined

      setIngredientId(pickId)
      setIngredientLabel(
        line.ingredient_name?.trim() ||
          cand?.name ||
          (pickId ? 'Producto seleccionado' : null)
      )
      if (cand?.purchase_unit) setIngredientPurchaseUnit(cand.purchase_unit)
      setIngredientCurrentPrice(cand ? Number(cand.current_price) : null)
      setSelectedIngredientMeta(cand ?? null)
      setShowAdvancedCalibration(false)

      let nextFactor = '1'
      if (suggestedFactor != null && Number.isFinite(suggestedFactor) && suggestedFactor > 0) {
        nextFactor = String(suggestedFactor)
      } else if (
        line.conversion_factor != null &&
        Number.isFinite(Number(line.conversion_factor)) &&
        Number(line.conversion_factor) > 0
      ) {
        nextFactor = String(line.conversion_factor)
      }
      setFactor(nextFactor)

      const hasStoredDimensional =
        line.line_billing_unit ||
        line.line_content_qty != null ||
        line.line_content_unit ||
        lineBillingUnit ||
        lineContentQty != null ||
        lineContentUnit

      if (hasStoredDimensional) {
        const storedDim: LineDimensionalDraft = {
          lineBillingUnit:
            String(line.line_billing_unit ?? lineBillingUnit ?? line.line_unit ?? '').trim() || '',
          lineContentQty:
            line.line_content_qty != null
              ? String(line.line_content_qty)
              : lineContentQty != null
                ? String(lineContentQty)
                : '',
          lineContentUnit: String(line.line_content_unit ?? lineContentUnit ?? '').trim() || '',
        }
        setDimensional(storedDim)
        if (cand) {
          const billingNorm = billingMassVolumeNormForAuto(
            storedDim.lineBillingUnit,
            line.line_unit
          )
          const autoStored =
            billingNorm != null &&
            sameMassVolumeFamilyBillingAndIngredient(billingNorm, cand)
          const simpleStored =
            !autoStored && isSimpleAlbaranUnitMapping(cand, storedDim, nextFactor)
          setShowAdvancedCalibration(!(autoStored || simpleStored))
        } else {
          setShowAdvancedCalibration(true)
        }
      } else if (pickId && cand) {
        applySuggestion(cand, {
          lineUnitFromInvoice: line.line_unit,
          conversionFactorFallback: suggestedFactor ?? line.conversion_factor,
        })
      } else {
        setDimensional({
          lineBillingUnit: String(line.line_unit ?? '').trim(),
          lineContentQty: '',
          lineContentUnit: '',
        })
        setSelectedIngredientMeta(null)
      }
    } finally {
      setLoading(false)
    }
  }, [open, line, invoiceId, applySuggestion])

  const resolveSyncKey = useMemo(
    () => (open && line && invoiceId ? { line, invoiceId } : null),
    [open, line, invoiceId]
  )
  const [prevResolveSyncKey, setPrevResolveSyncKey] = useState<typeof resolveSyncKey>(null)
  if (resolveSyncKey !== prevResolveSyncKey) {
    setPrevResolveSyncKey(resolveSyncKey)
    if (resolveSyncKey) {
      setLoading(true)
      setExpenseMode(false)
      setManualDiscountDraft('')
      setVerifiedOcrAmount(false)
      setSearchQuery('')
      setSearchResults([])
      // Si K5 guardó un precio efectivo más preciso, el campo sigue mostrando
      // los dos decimales impresos cuando ambos valores reconcilian.
      const currentLine = resolveSyncKey.line
      const originalPrintedPrice = currentLine.printed_unit_price_raw
      const roundingResult = originalPrintedPrice && !currentLine.printed_has_adjustments
        && currentLine.quantity != null && currentLine.total_price != null
        ? (reconcileUnadjustedNetUnitPrice({
            quantity_raw: String(currentLine.quantity),
            unit_price_raw: originalPrintedPrice,
            discount_raw: null,
            net_unit_price_raw: currentLine.printed_net_unit_price == null
              ? null : String(currentLine.printed_net_unit_price),
            line_total_raw: String(currentLine.total_price),
          }) ?? reconcileRoundedDisplayedUnitPrice(
            String(currentLine.quantity), originalPrintedPrice, String(currentLine.total_price)
          ))
        : null
      const storedPrice = currentLine.unit_price
      const mayDisplayPrintedPrice = roundingResult != null && storedPrice != null
        && (Math.abs(Number(roundingResult) - Number(storedPrice)) < 0.00000001
          || Math.abs(Number(originalPrintedPrice!.replace(',', '.')) - Number(storedPrice)) < 0.00000001)
      setObservedUnitPriceDraft(
        mayDisplayPrintedPrice ? originalPrintedPrice!
          : currentLine.printed_unit_price == null
            ? storedPrice == null ? '' : String(storedPrice)
            : String(currentLine.printed_unit_price)
      )
      setDiscountDraft(resolveSyncKey.line.printed_discount_percent == null
        ? '' : String(resolveSyncKey.line.printed_discount_percent))
      setDiscountKindOverride(null)
      setDiscountValueOverride('')
      setLineTotalDraft(resolveSyncKey.line.total_price == null ? '' : String(resolveSyncKey.line.total_price))
    }
  }

  useEffect(() => {
    if (open && line && invoiceId) void loadResolve()
    // Recargar también cuando cambia el vínculo (p.ej. tras «Editar match»), no solo el id.
  }, [
    open,
    line?.id,
    line?.ingredient_id,
    line?.status,
    line?.conversion_factor,
    line?.line_billing_unit,
    line?.line_content_qty,
    line?.line_content_unit,
    invoiceId,
    loadResolve,
  ])

  async function runSearch(q: string) {
    const query = q.trim()
    setSearchQuery(q)
    if (query.length < 2) {
      setSearchResults([])
      return
    }
    setSearchLoading(true)
    try {
      const res = await searchIngredientsForMappingAction({ query, limit: 40 })
      if (!res.success) {
        toast.error(res.message)
        return
      }
      setSearchResults(res.items as IngredientMappingSearchItem[])
    } finally {
      setSearchLoading(false)
    }
  }

  const dimensionalParsed = useMemo(() => parseDimensionalPayload(dimensional), [dimensional])
  const grossUnitPrice = useMemo(() => {
    const raw = observedUnitPriceDraft.trim().replace(',', '.')
    if (!raw) return null
    const value = Number(raw)
    return Number.isFinite(value) && (value > 0 || (value === 0
      && line?.quantity != null && line?.total_price === 0
      && line?.printed_unit_price_raw != null
      && parseObservedDecimal(line.printed_unit_price_raw) === 0)) ? value : null
  }, [observedUnitPriceDraft, line?.quantity, line?.total_price, line?.printed_unit_price_raw])
  const isPanabad = supplierId === 2
  const sourceDiscount = line?.printed_discount_raw == null
    ? null : Number(line.printed_discount_raw.replace(',', '.'))
  const correctedDiscount = discountValueOverride.trim() === ''
    ? sourceDiscount : parseObservedDecimal(discountValueOverride)
  const hasSourceDiscount = sourceDiscount != null && Number.isFinite(sourceDiscount) && sourceDiscount > 0
  const validCorrectedDiscount = correctedDiscount != null && Number.isFinite(correctedDiscount)
    && correctedDiscount > 0
  const isShersFixedDiscount = !isPanabad && hasSourceDiscount && validCorrectedDiscount
    && (discountKindOverride === 'fixed'
      || (discountKindOverride == null && line?.printed_fixed_discount_eur != null))
  const shersEffectiveUnitPrice = isShersFixedDiscount && grossUnitPrice != null
    && line?.quantity != null
    ? reconcileFixedDiscountedUnitPrice({
        quantity_raw: String(line.quantity),
        unit_price_raw: String(grossUnitPrice),
        discount_raw: String(correctedDiscount),
        discount_header_raw: 'DTO.',
        net_unit_price_raw: discountValueOverride.trim() && lineTotalDraft && line.quantity
          ? String(Number(lineTotalDraft.replace(',', '.')) / Number(line.quantity))
          : String(line.printed_net_unit_price),
        line_total_raw: lineTotalDraft,
      }) ?? reconcileFreeFixedDiscountedUnitPrice({
        quantity_raw: String(line.quantity),
        unit_price_raw: String(grossUnitPrice),
        discount_raw: String(correctedDiscount),
        discount_header_raw: 'DTO.',
        net_unit_price_raw: discountValueOverride.trim() && lineTotalDraft && line.quantity
          ? String(Number(lineTotalDraft.replace(',', '.')) / Number(line.quantity))
          : line.printed_net_unit_price == null
          ? null : String(line.printed_net_unit_price),
        line_total_raw: lineTotalDraft,
      })
    : null
  const isOtherPercentDiscount = !isPanabad && !isShersFixedDiscount && hasSourceDiscount && validCorrectedDiscount
    && (discountKindOverride === 'percent'
      || (discountKindOverride == null && line?.printed_discount_percent != null))
  const otherPercentEffectiveUnitPrice = isOtherPercentDiscount && grossUnitPrice != null
    && line?.quantity != null
    ? reconcilePercentageDiscountedUnitPrice({
        quantity_raw: String(line.quantity),
        unit_price_raw: String(grossUnitPrice),
        discount_raw: String(correctedDiscount),
        net_unit_price_raw: discountValueOverride.trim() && lineTotalDraft && line.quantity
          ? String(Number(lineTotalDraft.replace(',', '.')) / Number(line.quantity))
          : line.printed_net_unit_price == null
          ? null : String(line.printed_net_unit_price),
        line_total_raw: lineTotalDraft,
      })
    : null
  const reviewedDiscount = useMemo(() => {
    if (!isPanabad) return null
    const discount = discountDraft.trim().replace(',', '.')
    const total = lineTotalDraft.trim().replace(',', '.')
    if (!discount || !total) return null
    return reviewDiscountedLine({
      quantity: line?.quantity,
      grossUnitPrice,
      discountPercent: Number(discount),
      lineTotal: Number(total),
    })
  }, [isPanabad, discountDraft, lineTotalDraft, line?.quantity, grossUnitPrice])
  // El campo conserva el precio impreso (1,16), pero la recepción utiliza
  // el precio efectivo justificable por el total (11,56 / 10 = 1,156).
  const roundedUnitPrice = !isPanabad && line?.variable_weight_kg == null
    && !line?.printed_has_adjustments
    && line?.quantity != null && line?.total_price != null
    ? (reconcileUnadjustedNetUnitPrice({
        quantity_raw: String(line.quantity),
        unit_price_raw: observedUnitPriceDraft,
        discount_raw: null,
        net_unit_price_raw: line.printed_net_unit_price == null
          ? null : String(line.printed_net_unit_price),
        line_total_raw: String(line.total_price),
      }) ?? reconcileRoundedDisplayedUnitPrice(
        String(line.quantity), observedUnitPriceDraft, String(line.total_price)
      ))
    : null
  const automaticallyDiscountedUnitPrice = isPanabad
    ? reviewedDiscount == null ? null : Number(reviewedDiscount.effectiveUnitPrice.toFixed(4))
    : isShersFixedDiscount
      ? shersEffectiveUnitPrice == null ? null : Number(shersEffectiveUnitPrice)
      : isOtherPercentDiscount
        ? otherPercentEffectiveUnitPrice == null ? null : Number(otherPercentEffectiveUnitPrice)
        : hasSourceDiscount ? null
        : roundedUnitPrice == null ? grossUnitPrice : Number(roundedUnitPrice)

  // La revisión manual se aplica después del cálculo OCR, que permanece intacto.
  const manualDiscountActive = manualDiscountDraft.trim() !== ''
  const manualDiscount = useMemo(() => {
    if (!manualDiscountActive) return null
    const raw = manualDiscountDraft.trim().replace(',', '.')
    if (!/^\d+(?:\.\d{1,4})?$/.test(raw)) return null
    return calculateManualDiscount({
      quantity: line?.quantity,
      baseUnitPrice: automaticallyDiscountedUnitPrice ?? grossUnitPrice,
      discountPerUnit: Number(raw),
    })
  }, [manualDiscountActive, manualDiscountDraft, automaticallyDiscountedUnitPrice, grossUnitPrice, line?.quantity])
  const observedUnitPrice = manualDiscountActive
    ? manualDiscount?.finalUnitPrice ?? null
    : automaticallyDiscountedUnitPrice

  const purchaseUnitForPresentation = useMemo(
    () =>
      ingredientPurchaseUnitNormForMapping(
        selectedIngredientMeta ?? { purchase_unit: ingredientPurchaseUnit }
      ),
    [selectedIngredientMeta, ingredientPurchaseUnit]
  )

  const variableWeightKg = line?.variable_weight_kg
  const isVariableWeightMode = useMemo(
    () =>
      Boolean(
        ingredientId
        && variableWeightKg != null
        && Number(variableWeightKg) > 0
        && purchaseUnitForPresentation === 'kg'
      ),
    [ingredientId, variableWeightKg, purchaseUnitForPresentation]
  )
  const billingUnitForDisplay = isVariableWeightMode
    ? 'kg'
    : dimensionalParsed.lineBillingUnit || line?.line_unit || 'unidad'

  const billingMassVolumeNorm = useMemo(
    () => billingMassVolumeNormForAuto(dimensional.lineBillingUnit, line?.line_unit),
    [dimensional.lineBillingUnit, line?.line_unit]
  )

  const purchaseMassVolumeNorm = useMemo(
    () =>
      ingredientPurchaseUnitNormForMapping(
        selectedIngredientMeta ?? { purchase_unit: ingredientPurchaseUnit }
      ),
    [selectedIngredientMeta, ingredientPurchaseUnit]
  )

  const canConvertAutomatically = Boolean(
    ingredientId
    && selectedIngredientMeta
    && billingMassVolumeNorm
    && sameMassVolumeFamilyBillingAndIngredient(billingMassVolumeNorm, selectedIngredientMeta)
  )
  const isAutoSameFamilyMode = canConvertAutomatically && !showAdvancedCalibration
  const automaticDimensional = useMemo(
    () => isAutoSameFamilyMode && selectedIngredientMeta && billingMassVolumeNorm
      ? buildAutomaticSameFamilyDimensional(billingMassVolumeNorm, selectedIngredientMeta, line?.line_unit)
      : null,
    [isAutoSameFamilyMode, selectedIngredientMeta, billingMassVolumeNorm, line?.line_unit]
  )

  const autoSameFamilyCaption = useMemo(
    () => automaticDimensional && billingMassVolumeNorm
      ? sameFamilyAutomaticConversionCaption(billingMassVolumeNorm, purchaseMassVolumeNorm)
      : null,
    [automaticDimensional, billingMassVolumeNorm, purchaseMassVolumeNorm]
  )

  const presentationEconomics = useMemo(
    () => {
      if (isVariableWeightMode && observedUnitPrice != null) {
        return {
          conversionFactor: 1,
          normalizedUnitPrice: observedUnitPrice,
          purchaseUnit: 'kg',
        }
      }
      return deriveReceiptPresentationEconomics({
        contentQty: automaticDimensional
          ? Number(automaticDimensional.lineContentQty)
          : dimensionalParsed.lineContentQty,
        contentUnit: automaticDimensional?.lineContentUnit ?? dimensionalParsed.lineContentUnit,
        purchaseUnit: purchaseUnitForPresentation,
        observedUnitPrice,
      })
    },
    [
      dimensionalParsed.lineContentQty,
      dimensionalParsed.lineContentUnit,
      purchaseUnitForPresentation,
      observedUnitPrice,
      isVariableWeightMode,
      automaticDimensional,
    ]
  )

  const presentationBlockingMessage = useMemo(() => {
    if (!ingredientId) return 'Selecciona un ingrediente del catálogo.'
    if (observedUnitPrice == null) return isPanabad
      ? 'Revisa precio, descuento e importe: deben cuadrar con la cantidad de cajas.'
      : isShersFixedDiscount
        ? 'El descuento fijo no concilia con el precio neto y el importe impresos.'
        : isOtherPercentDiscount
          ? 'El descuento porcentual no concilia con el importe original.'
          : hasSourceDiscount
            ? 'Selecciona si el descuento impreso es un porcentaje o un importe fijo.'
          : 'Indica un precio facturado válido.'
    if (isVariableWeightMode) return null
    if (!dimensionalParsed.lineBillingUnit && !automaticDimensional) {
      return 'Indica la unidad que factura el proveedor (por ejemplo, caja, pack o ud).'
    }
    if (automaticDimensional) return presentationEconomics ? null : 'No se pudo calcular la conversión automática.'
    if (dimensionalParsed.lineContentQty == null || dimensionalParsed.lineContentQty <= 0) {
      return 'Indica cuánta cantidad contiene una unidad facturada.'
    }
    if (!dimensionalParsed.lineContentUnit) {
      return 'Selecciona la unidad del contenido físico.'
    }
    if (!purchaseUnitForPresentation) {
      return 'El ingrediente no tiene una unidad de compra válida.'
    }
    if (!presentationEconomics) {
      return `No se puede convertir ${dimensionalParsed.lineContentUnit} a ${purchaseUnitForPresentation}. El albarán y el ingrediente usan unidades incompatibles. Edita la unidad del ingrediente aquí mismo.`
    }
    return null
  }, [
    ingredientId,
    observedUnitPrice,
    isPanabad,
    isShersFixedDiscount,
    isOtherPercentDiscount,
    hasSourceDiscount,
    isVariableWeightMode,
    dimensionalParsed.lineBillingUnit,
    dimensionalParsed.lineContentQty,
    dimensionalParsed.lineContentUnit,
    purchaseUnitForPresentation,
    presentationEconomics,
    automaticDimensional,
  ])

  const isSimpleMode = useMemo(() => {
    if (!ingredientId || !selectedIngredientMeta || showAdvancedCalibration) return false
    if (isAutoSameFamilyMode) return false
    return isSimpleAlbaranUnitMapping(selectedIngredientMeta, dimensional, factor)
  }, [
    ingredientId,
    selectedIngredientMeta,
    showAdvancedCalibration,
    dimensional,
    factor,
    isAutoSameFamilyMode,
  ])

  const canSave = useMemo(() => {
    if (manualDiscountActive && !manualDiscount) return false
    if (!ingredientId || !invoiceId || supplierId == null || observedUnitPrice == null) return false
    if (isVariableWeightMode) return true
    if (automaticDimensional) {
      return presentationEconomics != null && Number(line?.quantity) > 0
    }
    const { lineBillingUnit, lineContentQty, lineContentUnit } = dimensionalParsed
    if (!lineBillingUnit) return false
    if (lineContentQty == null || !Number.isFinite(lineContentQty) || lineContentQty <= 0) return false
    if (!lineContentUnit || !presentationEconomics) return false
    return true
  }, [
    ingredientId,
    invoiceId,
    supplierId,
    observedUnitPrice,
    manualDiscountActive,
    manualDiscount,
    dimensionalParsed,
    presentationEconomics,
    isVariableWeightMode,
    automaticDimensional,
    line?.quantity,
  ])

  async function handleSaveMapping(options?: { refresh?: boolean }) {
    const reject = (message: string) => { setApplyError(message); toast.error(message) }
    if (!line || !invoiceId || !ingredientId) {
      reject('Selecciona un ingrediente del catálogo.')
      return
    }
    if (supplierId == null) {
      reject('Este albarán no tiene proveedor asignado.')
      return
    }

    let factorNum = presentationEconomics?.conversionFactor ?? Number(String(factor).replace(',', '.'))
    let { lineContentQty, lineContentUnit } = dimensionalParsed
    let lineBillingUnit = String(dimensionalParsed.lineBillingUnit ?? line.line_unit ?? '').trim()

    if (isVariableWeightMode) {
      lineBillingUnit = 'kg'
      lineContentQty = 1
      lineContentUnit = 'kg'
      factorNum = 1
    } else if (isAutoSameFamilyMode && selectedIngredientMeta && billingMassVolumeNorm) {
      const auto = buildAutomaticSameFamilyDimensional(
        billingMassVolumeNorm,
        selectedIngredientMeta,
        line.line_unit
      )
      if (auto) {
        lineBillingUnit = auto.lineBillingUnit
        lineContentQty = Number(auto.lineContentQty)
        lineContentUnit = auto.lineContentUnit
        factorNum = auto.conversionFactor
      }
    } else if (isSimpleMode && selectedIngredientMeta) {
      lineBillingUnit = SIMPLE_ALBARAN_UNIT_DIMENSIONAL.lineBillingUnit
      lineContentQty = 1
      lineContentUnit = SIMPLE_ALBARAN_UNIT_DIMENSIONAL.lineContentUnit
      factorNum = 1
    }

    if (!Number.isFinite(factorNum) || factorNum <= 0) {
      reject('El contenido indicado no se puede convertir a la unidad de compra.')
      return
    }

    if (!lineBillingUnit) {
      reject('Indica la unidad de facturación (ej. garrafa, caja).')
      return
    }
    if (lineContentQty == null || !Number.isFinite(lineContentQty) || lineContentQty <= 0) {
      reject('Indica la cantidad por unidad (ej. 5 litros → 5).')
      return
    }
    if (!lineContentUnit) {
      reject('Selecciona la unidad de contenido.')
      return
    }
    if (observedUnitPrice == null) {
      reject(isPanabad
        ? 'Revisa precio, descuento e importe: deben cuadrar con la cantidad de cajas.'
        : isShersFixedDiscount
          ? 'El descuento fijo no concilia con el precio neto y el importe impresos.'
          : isOtherPercentDiscount
            ? 'El descuento porcentual no concilia con el importe original.'
            : hasSourceDiscount
              ? 'Selecciona si el descuento impreso es un porcentaje o un importe fijo.'
            : 'Indica un precio facturado válido.')
      return
    }

    setSaving(true)
    try {
      const storedPrice = line.unit_price == null ? null : Number(line.unit_price)
      const updatedTotal = manualDiscount?.lineTotal ?? (isPanabad ? reviewedDiscount?.lineTotal : null)
      if (storedPrice == null || Math.abs(storedPrice - observedUnitPrice) > 0.00000001
        || (updatedTotal != null && Math.abs(Number(line.total_price) - updatedTotal) > 0.00000001)) {
        const priceUpdate = await updatePurchaseInvoiceLineAction({
          lineId: line.id,
          patch: { unit_price: observedUnitPrice,
            ...(updatedTotal != null ? { total_price: updatedTotal } : {}) },
        })
        if (!priceUpdate.success) {
          reject(priceUpdate.message)
          return
        }
      }

      const res = await saveReceiptMappingProposalAction({
        invoiceId,
        lineId: line.id,
        ingredientId,
        conversionFactor: factorNum,
        lineBillingUnit,
        lineContentQty,
        lineContentUnit,
        pricingReview: isPanabad && reviewedDiscount ? {
          grossUnitPrice: reviewedDiscount.grossUnitPrice,
          discountPercent: reviewedDiscount.discountPercent,
          lineTotal: reviewedDiscount.lineTotal,
        } : null,
        discountCorrectionReview: isShersFixedDiscount && discountValueOverride.trim()
          && correctedDiscount != null && correctedDiscount !== sourceDiscount
          ? { kind: 'fixed', discount: correctedDiscount } : null,
        manualDiscountReview: manualDiscount,
        verifiedOcrAmount,
      })

      if (!res.success) {
        reject(res.message)
        return
      }

      // El documento puede tener avisos que no bloquean la línea. Pero si la
      // línea aún conserva bloqueos propios, no se previsualiza: se explica el
      // motivo real en lugar del mensaje genérico de K4.
      if (res.status === 'needs_review') {
        const reasons = [...new Set((res.reviewReasons ?? []).filter(Boolean))]
        reject(
          reasons.length
            ? reasons.map(explainReviewReason).join(' ')
            : 'La línea todavía tiene una incidencia de datos pendiente.'
        )
        await onSuccess()
        return
      }

      const lineLabel = line.original_name?.trim() || line.id
      const ingredientName = ingredientLabel?.trim() || ingredientId || '?'
      trackLineMapping(`${namedEntitySummary(lineLabel)} → ${namedEntitySummary(ingredientName)}`, {
        lineId: line.id,
        ingredientId: ingredientId ?? undefined,
      })

      if (options?.refresh !== false) await onSuccess()
      return res.mappingVersionId
    } finally {
      setSaving(false)
    }
  }

  function buildAllocations(): ReceiptAllocationInput[] | null {
    const allocations: ReceiptAllocationInput[] = []
    for (const option of orderOptions) {
      const draft = allocationDraft[option.purchaseOrderItemId]
      const orderRaw = draft?.orderQuantity.trim() ?? ''
      const lineRaw = draft?.lineQuantity.trim() ?? ''
      if (!orderRaw && !lineRaw) continue
      const orderQuantity = Number(orderRaw.replace(',', '.'))
      const lineQuantity = Number(lineRaw.replace(',', '.'))
      if (!Number.isFinite(orderQuantity) || orderQuantity <= 0 || !Number.isFinite(lineQuantity) || lineQuantity <= 0) {
        toast.error('Cada asignación debe indicar ambas cantidades positivas.')
        return null
      }
      allocations.push({
        purchase_order_item_id: option.purchaseOrderItemId,
        quantity_in_order_unit: orderQuantity,
        quantity_in_invoice_line_unit: lineQuantity,
      })
    }
    return allocations
  }

  async function handleReview() {
    if (!line) return
    const currentLineId = line.id
    setApplyError(null)
    onBackgroundStateChange?.(currentLineId, 'review')
    setConfirming(true)
    try {
      const allocations = buildAllocations()
      if (!allocations) return
      const savedMappingId = await handleSaveMapping({ refresh: false })
      if (!savedMappingId) return

      const previewResult = await previewReceiptLineAction({
        lineId: currentLineId,
        mappingVersionId: savedMappingId,
        allocations,
      })
      if (!previewResult.success) {
        setApplyError(previewResult.message)
        toast.error(previewResult.message)
        return
      }
      const result = await applyReceiptLineAction({
        lineId: currentLineId,
        mappingVersionId: savedMappingId,
        allocations,
        idempotencyKey: `receipt-manual:${currentLineId}:${savedMappingId}`,
      })
      if (!result.success) {
        setApplyError(result.message)
        toast.error(result.message)
        return
      }
      toast.success('Mapeo guardado y recepción aplicada.')
      if (onCompleted) await onCompleted()
      else {
        handleClose()
        await onSuccess()
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo aplicar la recepción.'
      setApplyError(message)
      toast.error(message)
    } finally {
      setConfirming(false)
      onBackgroundStateChange?.(currentLineId, null)
    }
  }

  async function handleSaveExpenseOnly() {
    if (!line || !invoiceId || stockApplied || saving || confirming || busy) return
    const lineId = line.id
    setApplyError(null)
    setSaving(true)
    try {
      const result = await markInvoiceLineExpenseOnlyAction({ lineId })
      if (!result.success) {
        setApplyError(result.message)
        toast.error(result.message)
        return
      }
      if (result.warning) toast.warning(result.warning)
      else toast.success('Otros: gasto registrado sin modificar el stock.')
      if (onCompleted) await onCompleted()
      else {
        handleClose()
        await onSuccess()
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo registrar el gasto.'
      setApplyError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  function handleClose() {
    setExpenseMode(false)
    setOrderOptions([])
    setAllocationDraft({})
    setApplyError(null)
    onClose()
  }

  if (!open || !line) return null

  const headerTitle = `${line.original_name || 'Sin nombre'} — ${formatLineTotal(manualDiscount?.lineTotal ?? (isPanabad && reviewedDiscount ? reviewedDiscount.lineTotal : line.total_price))}`

  return (
    <>
    <Modal
      open={open && !ingredientEditOpen}
      onClose={handleClose}
      variant="work"
      layer={standalone ? "base" : "derived"}
      instance="albaran-line-mapping"
      parentInstance={standalone ? undefined : "albaran-detail"}
      dismissScope="self"
      usageId="albaran-line-mapping"
      usageLabel="Revisar línea de albarán"
      headerTitleAlign="left"
      title="Revisar compra"
      subtitle={headerTitle}
      disableUsageTracking
      footer={
        <>
          <Button
            type="button"
            variant="tertiary"
            instance="albaran-line-mapping-cancel"
            onClick={handleClose}
            disabled={saving || confirming || ordersLoading || busy}
          >
            Cancelar
          </Button>

          {!stockApplied && line.status !== 'expense_only' ? expenseMode ? (
            <Button
              type="button"
              variant="primary"
              instance="albaran-line-mapping-other-expense-apply"
              onClick={() => void handleSaveExpenseOnly()}
              disabled={saving || confirming || busy || !(Number(line.total_price) > 0)}
              loading={saving}
              loadingLabel="Registrando gasto…"
            >
              Guardar como gasto
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              instance="albaran-line-mapping-review"
              onClick={() => void handleReview()}
              disabled={!canSave || loading || saving || confirming || ordersLoading || ordersLoadedFor !== ingredientId || Boolean(orderError) || busy}
              loading={saving || confirming}
              loadingLabel="Guardando y aplicando…"
            >
              Guardar y aplicar
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-1.5 min-w-0 max-w-full bg-zinc-50">
        {orderError ? <p role="alert" className="text-sm text-red-700">{orderError}</p> : null}
        {applyError ? <p role="alert" className="text-sm text-red-700">{applyError}</p> : null}
        {expenseMode ? (
          <section className="rounded-lg border border-[#36606F]/25 bg-white px-4 py-4 flex flex-col gap-3">
            <p className="text-sm font-semibold text-[#284c59]">Otros · gasto sin stock</p>
            <p className="text-xs leading-relaxed text-zinc-600">
              Compra puntual, material de mantenimiento o gasto que no forma parte del inventario.
              Se conserva el artículo y su importe en el albarán, sin crear un ingrediente,
              sin descontar existencias y sin generar movimientos de stock.
            </p>
            <div className="flex items-center justify-between border-t border-zinc-100 pt-3 gap-3">
              <span className="text-xs font-medium text-zinc-700">Importe del gasto</span>
              <span className="text-base font-semibold tabular-nums text-zinc-900">
                {Number(line.total_price ?? 0).toLocaleString('es-ES', {
                  minimumFractionDigits: 2, maximumFractionDigits: 2,
                })} €
              </span>
            </div>
            {!(Number(line.total_price) > 0) ? (
              <p role="alert" className="text-xs font-medium text-amber-800">
                El importe está vacío o es inválido. Corrige la línea antes de guardarla como gasto.
              </p>
            ) : null}
            <Button
              type="button"
              variant="tertiary"
              instance="albaran-line-mapping-back-to-ingredient"
              onClick={() => setExpenseMode(false)}
              disabled={saving}
            >
              Volver a ingredientes
            </Button>
          </section>
        ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs font-medium text-zinc-600">
              <Loader2 className="h-5 w-5 animate-spin text-[#36606F]" />
              Preparando sugerencias…
            </div>
          ) : (
            <>
              <section className="rounded-lg border border-zinc-200 bg-white p-2 flex flex-col gap-1.5">
                <p className="text-[9px] font-black uppercase tracking-wider text-zinc-400 px-1">
                  Ingrediente
                </p>

                <div className="flex gap-1.5 px-1">
                  <div className="min-h-12 flex-1">
                    <SearchField
                      instance="albaran-line-mapping-search"
                      value={searchQuery}
                      onChange={(v) => void runSearch(v)}
                      placeholder="Buscar en catálogo…"
                    />
                  </div>
                  {onCreateIngredient && !ingredientId && (
                    <Button
                      type="button"
                      variant="secondary"
                      instance="albaran-line-mapping-new-ingredient"
                      className="shrink-0"
                      onClick={() => {
                        onCreateIngredient()
                      }}
                    >
                      Crear
                    </Button>
                  )}
                </div>

                {!stockApplied && line.status !== 'expense_only' ? (
                  <Button
                    type="button"
                    variant="tertiary"
                    instance="albaran-line-mapping-select-other-expense"
                    className="mx-1 justify-start"
                    onClick={() => setExpenseMode(true)}
                    disabled={saving || confirming || busy}
                  >
                    Otros · gasto sin stock
                  </Button>
                ) : null}

                {ingredientId ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 min-h-12 mx-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Check className="h-4 w-4 shrink-0 text-emerald-700" strokeWidth={2.5} />
                      <span className="truncate text-xs font-medium text-emerald-950">
                        {ingredientLabel?.trim() || 'Seleccionado'}
                      </span>
                      <span className="shrink-0 text-[10px] font-normal tabular-nums text-emerald-800">
                        {ingredientCurrentPrice != null && Number.isFinite(ingredientCurrentPrice)
                          ? `${ingredientCurrentPrice.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €/${ingredientPurchaseUnit}`
                          : `€/${ingredientPurchaseUnit}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="tertiary"
                        instance="albaran-line-mapping-edit-ingredient"
                        composition="icon-and-text"
                        exceptionReason="El lápiz distingue editar del botón contiguo para cambiar ingrediente"
                        className="shrink-0"
                        icon={<Pencil className="h-3.5 w-3.5" />}
                        onClick={() => setIngredientEditOpen(true)}
                      >
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="tertiary"
                        instance="albaran-line-mapping-change-ingredient"
                        className="shrink-0"
                        onClick={() => {
                          setIngredientId(null)
                          setIngredientLabel(null)
                          setIngredientCurrentPrice(null)
                          setSelectedIngredientMeta(null)
                          setShowAdvancedCalibration(false)
                        }}
                      >
                        Cambiar
                      </Button>
                    </div>
                  </div>
                ) : null}

                {searchLoading ? (
                  <div className="flex items-center gap-2 text-[10px] font-medium text-zinc-500 py-1 px-1">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Buscando…
                  </div>
                ) : searchResults.length > 0 ? (
                  <div className="max-h-40 overflow-y-auto space-y-1 px-1">
                    {searchResults.map((it) => (
                      <Button
                        key={it.id}
                        type="button"
                        variant={ingredientId === it.id ? 'secondary' : 'tertiary'}
                        className="w-full"
                        instance={`albaran-line-mapping-search-${it.id}`}
                        onClick={() => {
                          setIngredientId(it.id)
                          setIngredientLabel(it.name)
                          setIngredientCurrentPrice(Number(it.current_price))
                          applySuggestion(it, { lineUnitFromInvoice: line.line_unit })
                        }}
                      >
                        <span className="flex w-full min-w-0 items-center justify-between gap-2 text-left">
                          <span className="truncate text-xs font-medium">{it.name}</span>
                          <span className="shrink-0 text-[10px] font-normal tabular-nums">
                            {Number(it.current_price || 0).toFixed(2)}€/{it.purchase_unit}
                          </span>
                        </span>
                      </Button>
                    ))}
                  </div>
                ) : searchQuery.trim().length >= 2 ? (
                  <p className="text-[10px] text-zinc-500 px-1">Sin resultados.</p>
                ) : (
                  <p className="text-[10px] text-zinc-500 px-1">Escribe al menos 2 caracteres para buscar.</p>
                )}
              </section>

              {ingredientId ? (
                <section className="rounded-lg border border-zinc-200 bg-white p-2 flex flex-col gap-1.5">
                  <p className="text-[9px] font-black uppercase tracking-wider text-zinc-400 px-1">
                    {isPanabad || isShersFixedDiscount || isOtherPercentDiscount ? 'Precio antes del descuento' : 'Precio del albarán'}
                  </p>
                  <div className="flex items-center gap-2 px-1">
                    <input
                      inputMode="decimal"
                      value={observedUnitPriceDraft}
                      onChange={(e) => {
                        setObservedUnitPriceDraft(e.target.value)
                                          }}
                      aria-label={isPanabad || isShersFixedDiscount || isOtherPercentDiscount ? 'Precio antes del descuento' : 'Precio facturado por unidad de línea'}
                      className="min-h-12 w-28 shrink-0 rounded-lg border border-zinc-200 bg-white px-2 text-sm font-semibold tabular-nums text-zinc-900 outline-none focus:border-[#36606F]/50"
                    />
                    <span className="text-xs font-semibold text-zinc-700">
                      € por {billingUnitForDisplay}
                    </span>
                  </div>
                  {!isPanabad && hasSourceDiscount ? (
                    <div className="flex flex-wrap items-end gap-2 px-1 text-xs font-semibold text-zinc-700">
                      <label className="flex flex-col gap-1">
                        Descuento leído (corrige si es el IVA)
                        <input
                          aria-label="Corregir descuento leído"
                          inputMode="decimal"
                          value={discountValueOverride || String(sourceDiscount ?? '')}
                          onChange={(event) => setDiscountValueOverride(event.target.value)}
                          className="min-h-12 w-28 rounded-lg border border-zinc-300 bg-white px-2 text-sm tabular-nums text-zinc-900"
                        />
                      </label>
                      <select
                        aria-label="Interpretación del descuento impreso"
                        value={discountKindOverride ?? (line?.printed_fixed_discount_eur != null
                          ? 'fixed' : line?.printed_discount_percent != null ? 'percent' : '')}
                        onChange={(event) => setDiscountKindOverride(event.target.value as 'percent' | 'fixed')}
                        className="min-h-12 rounded-lg border border-zinc-300 bg-white px-2 text-sm text-zinc-900"
                      >
                        <option value="" disabled>Elegir unidad</option>
                        <option value="percent">% porcentaje</option>
                        <option value="fixed">€ por {billingUnitForDisplay}</option>
                      </select>
                    </div>
                  ) : null}
                  {isPanabad ? (
                    <>
                      <div className="flex flex-wrap items-end gap-3 px-1">
                        <Field instance="albaran-line-discount" label="Descuento del albarán (%)" htmlFor="albaran-line-discount">
                          <input
                            id="albaran-line-discount"
                            inputMode="decimal"
                            value={discountDraft}
                            onChange={(e) => setDiscountDraft(e.target.value)}
                            className="w-28 tabular-nums"
                          />
                        </Field>
                        <Field instance="albaran-line-net-total" label="Importe total de la línea (€)" htmlFor="albaran-line-net-total">
                          <input
                            id="albaran-line-net-total"
                            inputMode="decimal"
                            value={lineTotalDraft}
                            onChange={(e) => setLineTotalDraft(e.target.value)}
                            className="w-28 tabular-nums"
                          />
                        </Field>
                      </div>
                      {reviewedDiscount ? (
                        <p className="px-1 text-sm font-semibold text-zinc-800" aria-live="polite">
                          Precio con descuento: {reviewedDiscount.effectiveUnitPrice.toLocaleString('es-ES', {
                            minimumFractionDigits: 2, maximumFractionDigits: 2,
                          })} € por caja
                        </p>
                      ) : (
                        <p role="alert" className="px-1 text-xs font-semibold text-amber-800">
                          Revisa precio, descuento e importe: deben cuadrar con la cantidad de cajas.
                        </p>
                      )}
                      <p className="px-1 text-[10px] leading-snug text-zinc-500">
                        El importe ya incluye el descuento. Corrige aquí cualquier cifra que se haya leído mal.
                      </p>
                    </>
                  ) : isShersFixedDiscount ? (
                    <div className="flex flex-col gap-1 px-1 text-xs text-zinc-700">
                      <p>Descuento fijo: <span className="font-semibold tabular-nums">
                        {correctedDiscount?.toLocaleString('es-ES', {
                          minimumFractionDigits: 2, maximumFractionDigits: 2,
                        })} € por {billingUnitForDisplay}</span>
                      </p>
                      <p>Precio neto impreso: <span className="tabular-nums">
                        {line?.printed_net_unit_price?.toLocaleString('es-ES', {
                          minimumFractionDigits: 2, maximumFractionDigits: 2,
                        })} €</span>
                      </p>
                      {shersEffectiveUnitPrice != null ? (
                        <p className="font-semibold text-zinc-900">
                          Precio efectivo: {Number(shersEffectiveUnitPrice).toLocaleString('es-ES', {
                            minimumFractionDigits: 2, maximumFractionDigits: 4,
                          })} € por {billingUnitForDisplay}
                        </p>
                      ) : (
                        <p role="alert" className="font-semibold text-amber-800">
                          El descuento y el importe no concilian. Revisa la lectura original.
                        </p>
                      )}
                    </div>
                  ) : isOtherPercentDiscount ? (
                    <div className="flex flex-col gap-1 px-1 text-xs text-zinc-700">
                      <p>Descuento: <span className="font-semibold">
                        {correctedDiscount?.toLocaleString('es-ES')} %
                      </span></p>
                      {otherPercentEffectiveUnitPrice != null ? (
                        <p className="font-semibold text-zinc-900">
                          Precio efectivo: {Number(otherPercentEffectiveUnitPrice).toLocaleString('es-ES', {
                            minimumFractionDigits: 2, maximumFractionDigits: 4,
                          })} € por {billingUnitForDisplay}
                        </p>
                      ) : (
                        <p role="alert" className="font-semibold text-amber-800">
                          El descuento porcentual no concilia con el importe original.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="px-1 text-[10px] leading-snug text-zinc-500">
                      Es el precio que figura en el albarán. Si la lectura lo interpretó mal, corrígelo aquí.
                    </p>
                  )}
                </section>
              ) : null}

              {ingredientId && line?.proposal_review_reasons.includes('cantidad_precio_importe_no_reconcilian')
                && line.printed_line_total_raw != null && line.total_price != null
                && parseObservedDecimal(line.printed_line_total_raw) !== Number(line.total_price)
                && !line.printed_has_adjustments ? (
                  <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-zinc-800">
                    <input
                      type="checkbox"
                      checked={verifiedOcrAmount}
                      onChange={(event) => setVerifiedOcrAmount(event.target.checked)}
                      aria-label="He cotejado el importe corregido con el original"
                      className="mt-0.5 size-4 shrink-0"
                    />
                    <span>He cotejado el original: el importe es {Number(line.total_price).toLocaleString('es-ES', {
                      minimumFractionDigits: 2, maximumFractionDigits: 2,
                    })} €, y la lectura automática indicó {line.printed_line_total_raw} € por error. Solo se corregirá
                      esta lectura; la evidencia anterior quedará registrada.</span>
                  </label>
                ) : null}

              {ingredientId ? (
                <section className="rounded-lg border border-zinc-200 bg-white p-3 flex flex-col gap-2">
                  <p className="text-[9px] font-black uppercase tracking-wider text-zinc-400">
                    Descuento manual adicional
                  </p>
                  <p className="text-xs text-zinc-600">
                    Se aplica después del descuento automático, sin modificarlo.
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      aria-label="Descuento manual adicional por unidad facturada"
                      inputMode="decimal"
                      value={manualDiscountDraft}
                      onChange={(e) => setManualDiscountDraft(e.target.value)}
                      placeholder="0,00"
                      className="min-h-11 w-28 rounded-lg border border-zinc-200 bg-white px-2 text-sm tabular-nums text-zinc-900 outline-none focus:border-[#36606F]/50"
                    />
                    <span className="text-xs font-semibold text-zinc-700">€ por {billingUnitForDisplay}</span>
                  </div>
                  {manualDiscountActive ? manualDiscount ? (
                    <p aria-live="polite" className="text-sm font-semibold text-zinc-900">
                      Total final: {manualDiscount.lineTotal.toLocaleString('es-ES', {
                        minimumFractionDigits: 2, maximumFractionDigits: 2,
                      })} € · {manualDiscount.finalUnitPrice.toLocaleString('es-ES', {
                        minimumFractionDigits: 2, maximumFractionDigits: 4,
                      })} € por {billingUnitForDisplay}
                    </p>
                  ) : (
                    <p role="alert" className="text-xs font-semibold text-amber-800">
                      El descuento debe ser positivo y no superar el precio después del descuento automático.
                    </p>
                  ) : automaticallyDiscountedUnitPrice === 0 ? (
                    <p className="text-xs text-emerald-700">
                      El descuento automático ya deja esta línea en 0,00 €.
                    </p>
                  ) : null}
                </section>
              ) : null}

              {ingredientId ? (
                <section className="rounded-lg border border-zinc-200 bg-white p-2 flex flex-col gap-2">
                  {isVariableWeightMode ? (
                    <>
                      <div className="mx-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                        <p className="text-[9px] font-black uppercase tracking-wider text-emerald-700">
                          Peso variable detectado
                        </p>
                        <p className="mt-1 text-base font-black text-emerald-950">
                          {Number(line.variable_weight_kg).toLocaleString('es-ES', { maximumFractionDigits: 3 })} kg recibidos
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-emerald-900">
                          {line.variable_piece_count != null
                            ? `${Number(line.variable_piece_count).toLocaleString('es-ES', { maximumFractionDigits: 2 })} pieza${Number(line.variable_piece_count) === 1 ? '' : 's'} · `
                            : ''}
                          {observedUnitPrice != null
                            ? `${observedUnitPrice.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €/kg`
                            : 'precio pendiente'}
                        </p>
                      </div>
                      <p className="px-1 text-[10px] leading-snug text-zinc-600">
                        El número de piezas puede cambiar en cada entrega. No se guarda ninguna equivalencia pieza→kg; el stock usa el peso real de este albarán.
                      </p>
                      {presentationEconomics ? (
                        <div className="mx-1 rounded-lg border border-[#36606F]/25 bg-[#eef5f7] px-2 py-2">
                          <p className="text-[10px] font-medium text-zinc-600">Precio resultante</p>
                          <p className="mt-0.5 text-sm font-black text-[#284c59]">
                            Stock +{Number(line.variable_weight_kg).toLocaleString('es-ES', { maximumFractionDigits: 3 })} kg
                            {' · '}
                            {presentationEconomics.normalizedUnitPrice.toLocaleString('es-ES', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 4,
                            })} €/kg
                          </p>
                        </div>
                      ) : null}
                    </>
                  ) : automaticDimensional ? (
                    <>
                      <p className="px-1 text-xs font-semibold text-zinc-800">
                        Se usará la cantidad del albarán
                      </p>
                      <p className="px-1 text-sm font-bold text-zinc-900 tabular-nums">
                        {Number.isFinite(Number(line.quantity)) && Number(line.quantity) > 0
                          ? `${Number(line.quantity).toLocaleString('es-ES', { maximumFractionDigits: 3 })} ${billingMassVolumeNorm}`
                          : 'Cantidad pendiente'}
                        {' · '}
                        {presentationEconomics
                          ? `${presentationEconomics.normalizedUnitPrice.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €/${purchaseUnitForPresentation}`
                          : 'Precio pendiente'}
                      </p>
                      <p className="px-1 text-xs text-zinc-600">
                        {autoSameFamilyCaption ? `${autoSameFamilyCaption}.` : ''}
                        {billingMassVolumeNorm === 'kg' || billingMassVolumeNorm === 'g'
                          ? ' Las cajas y las piezas no cambian el peso facturado.'
                          : ''}
                      </p>
                      <Button
                        type="button"
                        variant="tertiary"
                        instance="albaran-line-mapping-correct-presentation"
                        className="self-start"
                        onClick={() => {
                          setShowAdvancedCalibration(true)
                                              }}
                      >
                        Corregir presentación
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="text-[9px] font-black uppercase tracking-wider text-zinc-400 px-1">
                        Contenido de cada unidad facturada
                      </p>
                      {canConvertAutomatically ? (
                        <Button
                          type="button"
                          variant="tertiary"
                          instance="albaran-line-mapping-use-automatic-presentation"
                          className="self-start"
                          onClick={() => {
                            setShowAdvancedCalibration(false)
                                                  }}
                        >
                          Usar conversión automática
                        </Button>
                      ) : null}
                      <p className="text-[10px] font-normal text-zinc-600 leading-snug px-1">
                        Indica qué contiene una unidad del albarán. El precio final se calcula automáticamente.
                      </p>
                      {purchaseUnitForPresentation === 'm' ? (
                        <p className="px-1 text-xs text-zinc-700">
                          Precio por metro: indica la longitud real de lo facturado.
                          Ejemplo: 1 rollo de 300 m contiene 300 m; un rollo de 23,64 €
                          equivale a 0,0788 €/m. No se convierte de kg a metros.
                        </p>
                      ) : null}

                      <div className="px-1">
                        <Field
                          instance="albaran-line-billing-unit"
                          label="Unidad facturada"
                          htmlFor="albaran-line-billing-unit"
                          hint="Escribe la unidad que figura en el albarán: caja, pack, ud…"
                        >
                          <input
                            id="albaran-line-billing-unit"
                            value={dimensional.lineBillingUnit}
                            onChange={(event) => {
                              setShowAdvancedCalibration(true)
                              setDimensional((current) => ({ ...current, lineBillingUnit: event.target.value }))
                            }}
                          />
                        </Field>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 px-1">
                        <span className="text-[11px] font-semibold text-zinc-700 shrink-0">
                          1 {billingUnitForDisplay} contiene
                        </span>
                        <input
                          inputMode="decimal"
                          value={dimensional.lineContentQty}
                          onChange={(e) => {
                            setShowAdvancedCalibration(true)
                            setDimensional((d) => ({
                              ...d,
                              lineContentQty: e.target.value,
                            }))
                                                  }}
                          placeholder="125"
                          aria-label="Cantidad contenida en una unidad facturada"
                          className="min-h-12 w-24 shrink-0 rounded-lg border border-zinc-200 bg-white px-2 text-sm font-semibold text-zinc-900 tabular-nums outline-none focus:border-[#36606F]/50"
                        />
                        <select
                          value={dimensional.lineContentUnit}
                          onChange={(e) => {
                            setShowAdvancedCalibration(true)
                            setDimensional((d) => ({
                              ...d,
                              lineContentUnit: e.target.value,
                            }))
                                                  }}
                          aria-label="Unidad del contenido"
                          className="min-h-12 min-w-[5.5rem] shrink-0 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-semibold text-zinc-900 outline-none focus:border-[#36606F]/50"
                        >
                          <option value="">—</option>
                          {ALBARAN_LINE_CONTENT_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>

                      {presentationEconomics ? (
                        <div className="mx-1 rounded-lg border border-[#36606F]/25 bg-[#eef5f7] px-2 py-2">
                          <p className="text-[10px] font-medium text-zinc-600">Precio resultante</p>
                          <p className="mt-0.5 text-sm font-black text-[#284c59]">
                            {presentationEconomics.normalizedUnitPrice.toLocaleString('es-ES', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 4,
                            })} €/{presentationEconomics.purchaseUnit}
                          </p>
                        </div>
                      ) : (
                        <p className="mx-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] font-semibold text-amber-900">
                          {presentationBlockingMessage ?? 'No se puede calcular el precio de compra con estos datos.'}
                        </p>
                      )}
                    </>
                  )}
                </section>
              ) : null}

              {supplierId == null ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-[10px] font-semibold text-rose-800">
                  Asigna un proveedor al albarán antes de vincular líneas.
                </p>
              ) : null}

              {stockApplied ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[10px] font-semibold text-emerald-900">
                  Esta línea ya tiene una recepción registrada. K4 no permite reescribirla desde esta pantalla.
                </p>
              ) : null}

              {ingredientId ? (
                <section className="rounded-lg border border-zinc-200 bg-white p-2 flex flex-col gap-2">
                  <div className="px-1">
                    <p className="text-[9px] font-black uppercase tracking-wider text-zinc-400">
                      Conciliación con pedidos (opcional)
                    </p>
                    <p className="mt-0.5 text-[10px] leading-snug text-zinc-600">
                      Deja todo vacío si este albarán no procede de un pedido. Una línea puede repartirse entre varios pedidos.
                    </p>
                  </div>
                  {ordersLoading ? (
                    <p className="px-1 text-[10px] text-zinc-500">Comprobando pedidos…</p>
                  ) : orderOptions.length === 0 ? (
                    <p className="px-1 text-[10px] text-zinc-500">No hay líneas de pedido pendientes para este ingrediente.</p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {orderOptions.map((option) => {
                        const draft = allocationDraft[option.purchaseOrderItemId] ?? { orderQuantity: '', lineQuantity: '' }
                        return (
                          <div key={option.purchaseOrderItemId} className="rounded-lg border border-zinc-200 bg-zinc-50 p-2">
                            <p className="text-[10px] font-semibold text-zinc-800">
                              Pedido {option.purchaseOrderId.slice(0, 8)} · pendiente {option.quantityPending} {option.orderUnit}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              <label className="min-w-[8rem] flex-1 text-[9px] font-semibold uppercase tracking-wide text-zinc-500">
                                Del pedido ({option.orderUnit})
                                <input
                                  inputMode="decimal"
                                  value={draft.orderQuantity}
                                  onChange={(event) => {
                                    setAllocationDraft((current) => ({
                                      ...current,
                                      [option.purchaseOrderItemId]: { ...draft, orderQuantity: event.target.value },
                                    }))
                                  }}
                                  className="mt-0.5 min-h-12 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs font-medium tabular-nums text-zinc-900 outline-none focus:border-[#36606F]/50"
                                />
                              </label>
                              <label className="min-w-[8rem] flex-1 text-[9px] font-semibold uppercase tracking-wide text-zinc-500">
                                Recibido ({billingUnitForDisplay})
                                <input
                                  inputMode="decimal"
                                  value={draft.lineQuantity}
                                  onChange={(event) => {
                                    setAllocationDraft((current) => ({
                                      ...current,
                                      [option.purchaseOrderItemId]: { ...draft, lineQuantity: event.target.value },
                                    }))
                                  }}
                                  className="mt-0.5 min-h-12 w-full rounded-lg border border-zinc-200 bg-white px-2 text-xs font-medium tabular-nums text-zinc-900 outline-none focus:border-[#36606F]/50"
                                />
                              </label>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              ) : null}
            </>
          )}
      </div>
    </Modal>

    {ingredientEditOpen && ingredientId ? (
      <IngredientCanonicalEditModal
        ingredient={{
          id: ingredientId,
          name: ingredientLabel?.trim() || 'Ingrediente',
          current_price: ingredientCurrentPrice ?? 0,
          purchase_unit: ingredientPurchaseUnit || 'ud',
        }}
        layer="derived"
        parentInstance="albaran-line-mapping"
        onClose={() => setIngredientEditOpen(false)}
        onSaved={(updated) => {
          if (updated) {
            setIngredientCurrentPrice(updated.currentPrice)
            setIngredientPurchaseUnit(updated.purchaseUnit)
            setSelectedIngredientMeta((current) => current ? {
              ...current,
              purchase_unit: updated.purchaseUnit,
            } : current)
                                  }
        }}
      />
    ) : null}
  </>
  )
}
