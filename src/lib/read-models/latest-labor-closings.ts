import type { SupabaseClient } from '@supabase/supabase-js';

type Closing = { closing_date: string; net_sales: number | string | null; closed_at?: string | null; id?: string | number };

export function latestLaborNetByDay(rows: readonly Closing[]): Map<string, number> {
  const sorted = [...rows].sort((a, b) => {
    const dateOrder = a.closing_date.localeCompare(b.closing_date);
    if (dateOrder) return dateOrder;
    const timeOrder = (b.closed_at ? Date.parse(b.closed_at) : -Infinity) -
      (a.closed_at ? Date.parse(a.closed_at) : -Infinity);
    if (timeOrder) return timeOrder;
    // PostgREST devuelve timestamps normalizados; conserva su precisión sub-ms.
    const preciseTimeOrder = String(b.closed_at ?? '').localeCompare(String(a.closed_at ?? ''));
    if (preciseTimeOrder) return preciseTimeOrder;
    if (typeof a.id === 'number' && typeof b.id === 'number') return b.id - a.id;
    return String(b.id ?? '').localeCompare(String(a.id ?? ''));
  });
  const result = new Map<string, number>();
  for (const row of sorted) {
    if (!result.has(row.closing_date)) result.set(row.closing_date, Number(row.net_sales ?? 0));
  }
  return result;
}

export async function loadLatestLaborNetByDay(supabase: SupabaseClient, start: string, end: string) {
  const { data, error } = await supabase.from('cash_closings')
    .select('closing_date,net_sales,closed_at,id')
    .gte('closing_date', start).lte('closing_date', end)
    .order('closing_date', { ascending: true })
    .order('closed_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false });
  if (error) throw new Error('cash_closings: ' + error.message);
  return latestLaborNetByDay(data ?? []);
}
