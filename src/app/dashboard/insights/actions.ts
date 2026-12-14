'use server'

import { createClient } from '@/utils/supabase/server'
import { z } from 'zod'
import { getLaborReportingPeriod, reportingLaborCost } from '@/lib/use-cases/get-labor-reporting-period'
import { applyReportingLaborToExpenses, allocateReportingLaborByRevenue } from '@/lib/read-models/labor-cost-consumers'
import {
  hourlyProfitabilityRowSchema,
  weekdayAnalysisRowSchema,
  productMarginRowSchema,
  type HourlyProfitabilityRow,
  type WeekdayAnalysisRow,
  type ProductMarginRow,
} from './schemas'

const madridDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha inválido (YYYY-MM-DD)')
  .superRefine((value, ctx) => {
    const parts = value.split('-')
    const year = Number(parts[0])
    const month = Number(parts[1])
    const day = Number(parts[2])
    const parsed = new Date(year, month - 1, day)
    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      ctx.addIssue({ code: 'custom', message: 'Fecha calendario inválida' })
    }
  })

const dateRangeSchema = z
  .object({
    dateFrom: madridDateSchema,
    dateTo: madridDateSchema,
  })
  .superRefine(({ dateFrom, dateTo }, ctx) => {
    const [y1, m1, d1] = dateFrom.split('-').map(Number)
    const [y2, m2, d2] = dateTo.split('-').map(Number)
    const from = new Date(y1, m1 - 1, d1).getTime()
    const to = new Date(y2, m2 - 1, d2).getTime()
    if (from > to) {
      ctx.addIssue({
        code: 'custom',
        message: 'dateFrom no puede ser posterior a dateTo',
        path: ['dateFrom'],
      })
    }
  })

const limitSchema = z.coerce.number().int().min(1).max(500).optional()

type ActionSuccess<T> = { success: true; data: T }
type ActionFailure = { success: false; error: string }

export type FinancialStatementLine = {
  key: string
  label: string
  amount: number
}

export type FinancialSummaryData = {
  pyg: {
    income: { total: number }
    expenses: { total: number }
    net: number
  }
  cashFlow: { net: number }
  reconciliation: { delta: number }
  incomeLines: FinancialStatementLine[]
  expenseLines: FinancialStatementLine[]
  /** Entradas brutas de caja (treasury_log IN + CLOSE_ENTRY), sin restar salidas. */
  efectivoEntradas: number
  salesGross: number
  /** Tarjeta del periodo (get_period_card_payments). */
  cardPayments: number
  /** efectivoEntradas + cardPayments */
  cobrosTotales: number
}

type FinancialActionFailure = { success: false; error: string; forbidden?: boolean }

const financialStatementLineSchema = z.object({
  key: z.string(),
  label: z.string(),
  amount: z.coerce.number(),
})

const financialStatementExtractSchema = z.object({
  pyg: z.object({
    income: z.object({
      total: z.coerce.number(),
      gross_total: z.coerce.number(),
      gross_net: z.coerce.number(),
      lines: z.array(financialStatementLineSchema),
    }),
    expenses: z.object({
      total: z.coerce.number(),
      lines: z.array(financialStatementLineSchema),
    }),
    net: z.coerce.number(),
  }),
  cashFlow: z.object({
    net: z.coerce.number(),
    inflows: z.object({ total: z.coerce.number() }),
    outflows: z.object({ total: z.coerce.number() }),
  }),
  reconciliation: z.object({
    delta: z.coerce.number(),
  }),
})

type GateResult =
  | { ok: true; supabase: Awaited<ReturnType<typeof createClient>> }
  | { ok: false; error: string }

async function gateManager(): Promise<GateResult> {
  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError) {
    console.error('[insights] auth error:', authError.message)
    return { ok: false, error: authError.message }
  }
  if (!user) return { ok: false, error: 'No autenticado' }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError) {
    console.error('[insights] profile error:', profileError.message)
    return { ok: false, error: profileError.message }
  }

  const role = (profile as { role?: string | null } | null)?.role ?? null
  const allowed = role === 'manager' || role === 'admin'
  if (!allowed) return { ok: false, error: 'Sin permiso (solo manager o admin)' }

  return { ok: true, supabase }
}

function parseRpcRows<T>(
  schema: z.ZodType<T>,
  rows: unknown,
  label: string
): { ok: true; data: T[] } | { ok: false; error: string } {
  if (!Array.isArray(rows)) {
    console.error(`[insights] ${label}: respuesta RPC no es array`, rows)
    return { ok: false, error: `Respuesta inválida de ${label}` }
  }

  const parsed = z.array(schema).safeParse(rows)
  if (!parsed.success) {
    console.error(`[insights] ${label}: validación zod fallida`, parsed.error.flatten())
    return { ok: false, error: `Datos de ${label} no válidos` }
  }

  return { ok: true, data: parsed.data }
}

export async function getHourlySalesVsLabor(
  dateFrom: string,
  dateTo: string
): Promise<ActionSuccess<HourlyProfitabilityRow[]> | ActionFailure> {
  const parsed = dateRangeSchema.safeParse({ dateFrom, dateTo })
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Rango de fechas inválido' }
  }

  const gate = await gateManager()
  if (!gate.ok) return { success: false, error: gate.error }

  const { dateFrom: from, dateTo: to } = parsed.data

  // Ventas netas agregadas en PostgreSQL: incluye todos los tickets del periodo
  // sin el límite de filas de PostgREST. Misma regla de IVA que el PyG.
  // Coste laboral atribuible al periodo, prorrateado por peso de ventas.
  const report = await getLaborReportingPeriod(gate.supabase, { startDate: from, endDate: to }).catch((error: unknown) => {
    console.error('[insights] coste laboral:', error)
    return null
  })
  const labor = report && reportingLaborCost(report, from === to ? 'operational' : 'accounting')
  if (!labor) return { success: false, error: 'Coste laboral del periodo no disponible' }
  const salesRes = await gate.supabase.rpc('get_insights_hourly_ticket_sales', {
    p_date_from: from,
    p_date_to: labor.throughDate,
  })

  if (salesRes.error) {
    console.error('[insights] get_insights_hourly_ticket_sales error:', salesRes.error.message)
    return { success: false, error: salesRes.error.message }
  }

  const byHour = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    total_revenue: 0,
    ticket_count: 0,
  }))

  for (const sale of salesRes.data ?? []) {
    const hour = Number(sale.hour)
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue
    byHour[hour]!.total_revenue = Number(sale.total_revenue) || 0
    byHour[hour]!.ticket_count = Number(sale.ticket_count) || 0
  }

  const allocation = allocateReportingLaborByRevenue(labor.total, byHour.map(r => r.total_revenue))
  if (!allocation) return { success: false, error: 'No hay ventas positivas para repartir el coste laboral por horas' }

  const rows: HourlyProfitabilityRow[] = byHour.map((r, i) => {
    const labor_cost = allocation[i]!
    const avg_ticket =
      r.ticket_count > 0 ? r.total_revenue / r.ticket_count : 0
    return {
      hour: r.hour,
      total_revenue: Math.round(r.total_revenue * 100) / 100,
      ticket_count: r.ticket_count,
      avg_ticket: Math.round(avg_ticket * 100) / 100,
      labor_cost,
      margin: Math.round((r.total_revenue - labor_cost) * 100) / 100,
    }
  })

  const validated = parseRpcRows(hourlyProfitabilityRowSchema, rows, 'hourly_ssot')
  if (!validated.ok) return { success: false, error: validated.error }

  return { success: true, data: validated.data }
}

export async function getWeekdayAnalysis(
  dateFrom: string,
  dateTo: string
): Promise<ActionSuccess<WeekdayAnalysisRow[]> | ActionFailure> {
  const parsed = dateRangeSchema.safeParse({ dateFrom, dateTo })
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Rango de fechas inválido' }
  }

  const gate = await gateManager()
  if (!gate.ok) return { success: false, error: gate.error }

  const { data, error } = await gate.supabase.rpc('get_weekday_ticket_analysis', {
    p_date_from: parsed.data.dateFrom,
    p_date_to: parsed.data.dateTo,
  })

  if (error) {
    console.error('[insights] get_weekday_ticket_analysis RPC error:', error.message)
    return { success: false, error: error.message }
  }

  const validated = parseRpcRows(weekdayAnalysisRowSchema, data, 'get_weekday_ticket_analysis')
  if (!validated.ok) return { success: false, error: validated.error }

  return { success: true, data: validated.data }
}

export async function getProductMarginRanking(
  limit?: number,
  dateFrom?: string,
  dateTo?: string
): Promise<ActionSuccess<ProductMarginRow[]> | ActionFailure> {
  const parsedLimit = limitSchema.safeParse(limit ?? 20)
  if (!parsedLimit.success) {
    return { success: false, error: 'Límite inválido (1–500)' }
  }

  const gate = await gateManager()
  if (!gate.ok) return { success: false, error: gate.error }

  const rpcArgs: {
    p_limit: number
    p_date_from?: string
    p_date_to?: string
  } = {
    p_limit: parsedLimit.data ?? 20,
  }

  if (dateFrom !== undefined && dateTo !== undefined) {
    const parsedRange = dateRangeSchema.safeParse({ dateFrom, dateTo })
    if (!parsedRange.success) {
      return {
        success: false,
        error: parsedRange.error.issues[0]?.message ?? 'Rango de fechas inválido',
      }
    }
    rpcArgs.p_date_from = parsedRange.data.dateFrom
    rpcArgs.p_date_to = parsedRange.data.dateTo
  }

  const { data, error } = await gate.supabase.rpc('get_product_margin_ranking', rpcArgs)

  if (error) {
    console.error('[insights] get_product_margin_ranking RPC error:', error.message)
    return { success: false, error: error.message }
  }

  const validated = parseRpcRows(productMarginRowSchema, data, 'get_product_margin_ranking')
  if (!validated.ok) return { success: false, error: validated.error }

  return { success: true, data: validated.data }
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100
}

/** Cobros tarjeta del periodo: RPC get_closing_sales_breakdown por día o fallback tickets. */
async function getPeriodCardPayments(
  supabase: Awaited<ReturnType<typeof createClient>>,
  dateFrom: string,
  dateTo: string
): Promise<number> {
  const { data, error } = await supabase.rpc('get_period_card_payments', {
    p_start: dateFrom,
    p_end: dateTo,
  })

  if (error) {
    console.error('[insights] get_period_card_payments RPC error:', error.message)
    return 0
  }

  return roundMoney(Math.max(0, Number(data) || 0))
}

export async function getFinancialSummary(
  dateFrom: string,
  dateTo: string
): Promise<ActionSuccess<FinancialSummaryData> | FinancialActionFailure> {
  const parsed = dateRangeSchema.safeParse({ dateFrom, dateTo })
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Rango de fechas inválido' }
  }

  const gate = await gateManager()
  if (!gate.ok) return { success: false, error: gate.error, forbidden: true }
  const supabase = gate.supabase
  const { dateFrom: from, dateTo: to } = parsed.data
  const report = await getLaborReportingPeriod(supabase, { startDate: from, endDate: to }).catch((error: unknown) => {
    console.error('[insights] coste laboral:', error)
    return null
  })
  const labor = report && reportingLaborCost(report, from === to ? 'operational' : 'accounting')
  if (!labor) return { success: false, error: 'Coste laboral del periodo no disponible' }
  const { data, error } = await supabase.rpc('get_financial_statement', {
    p_start_date: from,
    p_end_date: labor.throughDate,
  })

  if (error) {
    const forbidden = error.message.toLowerCase().includes('forbidden')
    console.error('[insights] get_financial_statement RPC error:', error.message)
    return { success: false, error: error.message, forbidden }
  }

  const extracted = financialStatementExtractSchema.safeParse(data)
  if (!extracted.success) {
    console.error(
      '[insights] get_financial_statement: validación zod fallida',
      extracted.error.flatten()
    )
    return { success: false, error: 'Datos de estado financiero no válidos' }
  }

  const row = extracted.data
  const expenses = applyReportingLaborToExpenses(row.pyg.expenses.lines, labor)
  const pygNet = roundMoney(row.pyg.income.total - expenses.total)
  const efectivoEntradas = row.cashFlow.inflows.total
  const cardPayments = await getPeriodCardPayments(
    supabase,
    from,
    labor.throughDate
  )
  const cobrosTotales = roundMoney(efectivoEntradas + cardPayments)

  return {
    success: true,
    data: {
      pyg: {
        income: { total: row.pyg.income.total },
        expenses: { total: expenses.total },
        net: pygNet,
      },
      cashFlow: { net: row.cashFlow.net },
      reconciliation: { delta: roundMoney(pygNet - row.cashFlow.net) },
      incomeLines: row.pyg.income.lines,
      expenseLines: expenses.lines,
      efectivoEntradas,
      salesGross: row.pyg.income.gross_net,
      cardPayments,
      cobrosTotales,
    },
  }
}
