import { roundClosingMoney } from './cash-closing-balance.ts';

type Breakdown = Record<string, number>;
type ClosingCash = {
    tpv2_settlement_version?: number | null;
    tpv2_purchase_total?: number | null;
    tpv2_purchase_breakdown?: unknown;
    physical_breakdown?: unknown;
    breakdown?: unknown;
    cash_withdrawn?: number | null;
    cash_counted?: number | null;
};

const denominations = new Set([0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500]);
function normalize(value: unknown): Breakdown | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const result: Breakdown = {};
    for (const [den, count] of Object.entries(value)) {
        const unit = Number(den);
        const qty = Number(count);
        if (!denominations.has(unit) || !Number.isSafeInteger(qty) || qty < 0) return null;
        if (qty) result[String(unit)] = (result[String(unit)] || 0) + qty;
    }
    return result;
}
const total = (value: Breakdown) => roundClosingMoney(Object.entries(value).reduce((sum, [den, qty]) => sum + Number(den) * qty, 0));
const merge = (a: Breakdown, b: Breakdown): Breakdown => {
    const next = { ...a };
    for (const [den, qty] of Object.entries(b)) next[den] = (next[den] || 0) + qty;
    return next;
};
export function hasPhysicalSettlement(row: ClosingCash): boolean {
    return row.tpv2_settlement_version === 1;
}

/** Never derive the counted denominations by subtracting an amount alone. */
export function physicalCashForClosing(row: ClosingCash) {
    if (!hasPhysicalSettlement(row)) return null;
    const physical = normalize(row.physical_breakdown);
    const purchases = normalize(row.tpv2_purchase_breakdown);
    const combined = normalize(row.breakdown);
    if (!physical || !purchases || !combined) return null;
    const physicalTotal = total(physical);
    const purchaseTotal = total(purchases);
    if (row.cash_withdrawn == null || row.cash_counted == null || row.tpv2_purchase_total == null ||
        physicalTotal !== roundClosingMoney(Number(row.cash_withdrawn)) ||
        purchaseTotal !== roundClosingMoney(Number(row.tpv2_purchase_total)) ||
        roundClosingMoney(physicalTotal + purchaseTotal) !== roundClosingMoney(Number(row.cash_counted))) return null;
    const merged = merge(physical, purchases);
    if (new Set([...Object.keys(merged), ...Object.keys(combined)]).size !== Object.keys(merged).length ||
        Object.entries(merged).some(([den, qty]) => combined[den] !== qty)) return null;
    return { physical, purchases, physicalTotal, purchaseTotal };
}

export function editPhysicalCash(row: ClosingCash, den: string, qty: number) {
    const state = physicalCashForClosing(row);
    const unit = Number(den);
    if (!state || !denominations.has(unit) || !Number.isSafeInteger(qty) || qty < 0) return null;
    const physical = { ...state.physical };
    if (qty === 0) delete physical[String(unit)];
    else physical[String(unit)] = qty;
    const breakdown = merge(physical, state.purchases);
    return {
        physical_breakdown: physical,
        breakdown,
        cash_withdrawn: total(physical),
        cash_counted: total(breakdown),
        cash_left: 0,
    };
}
