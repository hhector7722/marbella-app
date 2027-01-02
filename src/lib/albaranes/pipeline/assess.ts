import type { CanonicalDocument } from '../extractors/canonical.ts'
import { buildExactMappedSnapshot, type ExactMappingInput } from '../k5/mapped-snapshot.ts'
import { matchSupplierProduct, normalizeSupplierText, supplierNameKey, type SupplierProductMemory } from './matcher.ts'
import {
  isMisreadDiscountAmount,
  interpretAmetllerLine,
  reconcileFixedDiscountedUnitPrice,
  reconcilePercentageDiscountedUnitPrice,
  reconcileRoundedDisplayedUnitPrice,
  reconcileUnadjustedNetUnitPrice,
  validateObservedDocument,
} from './validate.ts'
import { isAdministrativeNonProductRow } from './non-product-line.ts'

export type PresentationMemory = SupplierProductMemory & ExactMappingInput & {
  lineBillingUnit: string
  status: 'confirmed' | 'trusted_legacy' | 'unverified'
}

/** Exact, owner-confirmed supplier SKU + presentation. Never use for a renamed product. */
export type VerifiedSkuRule = {
  supplier_code: string
  expected_description: string
  ingredient_id: string
  mapping_version_id: string
}

export type LineAssessment = {
  rowIndex: number
  status: 'ready_for_review' | 'needs_review' | 'needs_mapping' | 'excluded'
  ingredientId: string | null
  mappingVersionId: string | null
  matchSource: string
  matchScore: number
  normalized: ReturnType<typeof buildExactMappedSnapshot>
  observedQuantity: number | null
  observedUnitPrice: number | null
  observedLineTotal: number | null
  economicQuantity: string | null
  effectiveUnitPrice: string | null
  reasons: string[]
}

function unit(value: string | null): string | null {
  const normalized = String(value ?? '').trim().toLowerCase()
  if (!normalized) return null
  if (['kg', 'kilo', 'kilos','quilo', 'quilos'].includes(normalized)) return 'kg'
  if (['g', 'gr', 'gramos'].includes(normalized)) return 'g'
  if (['l', 'lt', 'lts', 'litros'].includes(normalized)) return 'l'
  if (normalized === 'ml') return 'ml'
  if (normalized === 'cl') return 'cl'
  if (['ud', 'uds', 'u', 'un', 'uni', 'unidad', 'unidades'].includes(normalized)) return 'ud'
  if (['ca','cj', 'caja', 'cajas'].includes(normalized)) return 'caja'
  if (['bu', 'bulto', 'bultos'].includes(normalized)) return 'bulto'
  return null
}

function unique(values: string[]): string[] { return [...new Set(values)] }

export function assessDocument(params: {
  document: CanonicalDocument
  supplierId: number
  memory: SupplierProductMemory[]
  presentations: PresentationMemory[]
  verifiedSkuRules?: VerifiedSkuRule[]
  verifiedBillingUnits?: boolean
  verifiedFinancialSource?: boolean
}): { lines: LineAssessment[]; documentReasons: string[]; readyCount: number } {
  const validation = validateObservedDocument(params.document, params.supplierId)
  const lines = params.document.lines.flatMap((line, rowIndex): LineAssessment[] => {
    if (isAdministrativeNonProductRow({
      name: line.description_raw,
      supplierProductCode: line.supplier_product_code_raw,
      quantity: line.quantity_raw,
      unitPrice: line.unit_price_raw,
      total: line.line_total_raw,
      netUnitPrice: line.net_unit_price_raw,
      discount: line.discount_raw,
    })) return []
    const check = validation.lines[rowIndex]!
    const economicLine = interpretAmetllerLine(params.document, params.supplierId, line)
    const code = normalizeSupplierText(line.supplier_product_code_raw ?? '').replaceAll(' ', '')
    // A verified, monetary non-stock row must remain in the document total,
    // but never acquire a product, a cost per ingredient or a stock movement.
    // These profiles are deliberately exact; an OCR guess with the same label
    // remains a review item, and an ordinary product never becomes a charge.
    if (params.verifiedFinancialSource) {
      const description = normalizeSupplierText(line.description_raw)
      const rawQuantity = Number(String(line.quantity_raw ?? '').replace(',', '.'))
      const rawPrice = Number(String(line.unit_price_raw ?? '').replace(',', '.'))
      const rawTotal = Number(String(line.line_total_raw ?? '').replace(',', '.'))
      const reconciles = Boolean(line.quantity_raw && line.unit_price_raw && line.line_total_raw)
        && [rawQuantity,rawPrice,rawTotal].every(Number.isFinite)
        && rawPrice >= 0 && Math.abs(rawQuantity*rawPrice-rawTotal) <= .01+Math.abs(rawQuantity)*.005
      const isCharge = params.supplierId === 8 && code === '7056100001'
        && description === 'PER RADIAL' && rawQuantity > 0 && rawTotal > 0
      const isCredit = (params.supplierId === 9 && description.startsWith('ABONO DEL SIGUIENTE GENERO ')
        || params.supplierId === 5 && /^\d{4}$/.test(code) && line.billing_unit_raw === 'kg')
        && rawQuantity < 0 && rawTotal < 0
      if (reconciles && (isCharge || isCredit)) return [{
        rowIndex,status:'excluded',ingredientId:null,mappingVersionId:null,
        matchSource:'verified_non_stock',matchScore:1,normalized:null,
        observedQuantity:rawQuantity,observedUnitPrice:rawPrice,observedLineTotal:rawTotal,
        economicQuantity:rawQuantity.toFixed(3),effectiveUnitPrice:(rawTotal/rawQuantity).toFixed(4),
        reasons:[isCredit ? 'abono_economico_no_inventariable' : 'cargo_economico_no_inventariable'],
      }]
    }
    const verifiedRule = code && (params.verifiedSkuRules ?? []).find((rule) =>
      normalizeSupplierText(rule.supplier_code).replaceAll(' ', '') === code
      && supplierNameKey(rule.expected_description) === supplierNameKey(line.description_raw))
    const verifiedPresentation = verifiedRule && params.presentations.find((item) =>
      item.mappingVersionId === verifiedRule.mapping_version_id
      && item.ingredientId === verifiedRule.ingredient_id
      && item.status !== 'unverified')
    // A SKU authoritatively confirmed by the owner wins over contradictory
    // historic aliases ONLY if the product description and presentation agree.
    const match = verifiedRule && verifiedPresentation
      ? { ingredientId: verifiedRule.ingredient_id,
          mappingVersionId: verifiedRule.mapping_version_id,
          source: 'code' as const, score: 1, alternatives: [],
          trustedPresentation: true }
      : matchSupplierProduct({ supplierId: params.supplierId,
          productCode: line.supplier_product_code_raw,
          description: line.description_raw, memory: params.memory, billedUnit: params.verifiedBillingUnits === true ? line.billing_unit_raw : null })
    const reasons = [...check.reasons]
    if (!match.ingredientId) reasons.push(match.source === 'ambiguous' ? 'varios_ingredientes_posibles' : 'producto_sin_mapping')
    if (match.ingredientId && match.source === 'fuzzy') reasons.push('mapping_requires_human_review')

    const presentation = params.presentations.find((candidate) =>
      candidate.mappingVersionId === match.mappingVersionId
      && candidate.ingredientId === match.ingredientId
      && candidate.status !== 'unverified')
    if (match.ingredientId && !presentation) reasons.push('presentacion_sin_validar')

    // A stated roll length is physical evidence; never price a 300 m roll
    // as one metre just because an old supplier alias used that factor.
    const rollLength = params.supplierId === 9 && presentation?.purchaseUnit === 'm'
      ? line.description_raw.match(/[0-9]+\s*x\s*([0-9]+)\s*mts\.?/i)?.[1] : null
    if (rollLength && Number(presentation?.conversionFactor) !== Number(rollLength)) {
      reasons.push('contenido_rollo_incompatible')
    }
    const billedUnit = unit(line.billing_unit_raw)
    const mappingUnit = unit(presentation?.lineBillingUnit ?? null)
    if (billedUnit && mappingUnit && billedUnit !== mappingUnit && check.priceBasis !== 'package_content') {
      reasons.push('unidad_facturada_incompatible')
    }

    let normalized: ReturnType<typeof buildExactMappedSnapshot> = null
    let economicQuantity: string | null = null
    // Para todos los proveedores: el documento manda sobre el precio
    // impreso redondeado. El precio efectivo se materializa aunque aún
    // falte confirmar la presentación, pero solo con aritmética probada.
    let effectiveUnitPrice: string | null = check.priceBasis === 'billing_quantity'
      && !check.reasons.length
      ? reconcileFixedDiscountedUnitPrice(economicLine)
        ?? (check.discountPercent != null ? reconcilePercentageDiscountedUnitPrice(economicLine) : null)
        ?? reconcileUnadjustedNetUnitPrice(economicLine)
        ?? ((!economicLine.discount_raw || isMisreadDiscountAmount(economicLine)) && !economicLine.net_unit_price_raw
          ? reconcileRoundedDisplayedUnitPrice(economicLine.quantity_raw, economicLine.unit_price_raw, economicLine.line_total_raw)
          : null)
      : null
    if (presentation && check.quantity != null && check.quantity > 0
      && check.unitPrice != null && check.lineTotal != null && check.priceBasis) {
      let numericEconomicQuantity = check.quantity
      if (check.priceBasis === 'package_content') {
        const packageContent = check.packageContent
        if (packageContent == null || packageContent <= 0) reasons.push('contenido_de_caja_invalido')
        else numericEconomicQuantity *= packageContent
      } else if (check.priceBasis === 'units_per_package') {
        const unitsPerPackage = Number(String(line.units_per_package_raw ?? '').replace(',', '.'))
        if (!Number.isFinite(unitsPerPackage) || unitsPerPackage <= 0) reasons.push('unidades_por_caja_invalidas')
        else numericEconomicQuantity *= unitsPerPackage
      }
      const observedUnitPrice = check.lineTotal / numericEconomicQuantity
      if (Number.isFinite(observedUnitPrice) && observedUnitPrice >= 0) {
        // K4 persiste cantidad con 3 decimales y precio con 4. La propuesta
        // debe calcular exactamente a esa escala para que el preview coincida.
        if (Math.abs(numericEconomicQuantity - Number(numericEconomicQuantity.toFixed(3))) > 0.00000001) {
          reasons.push('cantidad_supera_precision_k4')
        } else {
          economicQuantity = numericEconomicQuantity.toFixed(3)
          effectiveUnitPrice = observedUnitPrice.toFixed(4)
          if (Math.abs(Number(economicQuantity) * Number(effectiveUnitPrice) - check.lineTotal) > 0.03) {
            reasons.push('redondeo_economico_no_reconcilia')
          } else {
            normalized = buildExactMappedSnapshot({ lineQuantity: economicQuantity,
              observedUnitPrice: effectiveUnitPrice, mapping: presentation })
          }
        }
      }
      if (!normalized) reasons.push('conversion_de_presentacion_incompatible')
    }

    const distinct = unique(reasons)
    const status = !match.ingredientId ? 'needs_mapping'
      : distinct.length ? 'needs_review' : 'ready_for_review'
    return [{ rowIndex, status, ingredientId: match.ingredientId,
      // Se conserva la versión candidata para revisión aunque su presentación
      // no sea reutilizable. La propuesta seguirá bloqueada hasta validarla.
      mappingVersionId: presentation?.mappingVersionId ?? match.mappingVersionId ?? null,
      matchSource: match.source, matchScore: match.score, normalized,
      observedQuantity: check.quantity, observedUnitPrice: check.unitPrice,
      observedLineTotal: check.lineTotal, economicQuantity, effectiveUnitPrice,
      reasons: distinct }]
  })
  return { lines, documentReasons: validation.reasons,
    readyCount: lines.filter((line) => line.status === 'ready_for_review').length }
}

