'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import {
  formatLocalIsoDateLabel,
  formatTipDistributionNumber,
  type TipDistributionHistoryRow,
} from '@/lib/tip-distribution-display';
import { TipPaidStamp } from '@/components/tips/TipPaidStamp';
import { TipDistributionMatrix, type TipPreviewStaffRow } from '@/components/tips/TipDistributionMatrix';

type DistributionLine = {
  id: string;
  distribution_id: string;
  user_id: string;
  weekday_hours: number;
  weekend_hours: number;
  jornadas_totales: number;
  jornadas_con_olvido: number;
  tji_pct: number;
  penalizacion_pct: number;
  weekday_hours_effective: number;
  weekend_hours_effective: number;
  weekday_amount: number;
  weekend_amount: number;
  total_amount: number;
  weekday_bonus: number;
  weekend_bonus: number;
  is_sanctioned: boolean;
  paid_amount: number | null;
};

type ProfileName = { id: string; first_name: string | null; last_name: string | null };

const fmtMoney = (val: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(val);

type Props = {
  refreshToken?: number;
  onEdit?: (distributionId: string, staffId: string, staffName: string) => void;
};

export function TipDistributionHistorySection({ refreshToken = 0, onEdit }: Props) {
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [histories, setHistories] = useState<TipDistributionHistoryRow[]>([]);
  const [totalsByDistribution, setTotalsByDistribution] = useState<Record<string, number>>({});
  const [linesByDistribution, setLinesByDistribution] = useState<Record<string, DistributionLine[]>>({});
  const [nameByUserId, setNameByUserId] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [savingPaid, setSavingPaid] = useState<Record<string, boolean>>({});

  const loadHistories = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('tip_distribution_history')
        .select('id, distribution_number, period_start, period_end, weekday_total, weekend_total, confirmed_at, notes, tip_distribution_fully_paid')
        .order('confirmed_at', { ascending: false })
        .limit(40);

      if (error) throw error;
      const rows = (data ?? []) as TipDistributionHistoryRow[];
      const totals: Record<string, number> = Object.fromEntries(rows.map(row => [row.id, 0]));
      // Read the confirmed lines, not the cash pools or live preview; paginate to avoid API row caps.
      if (rows.length) {
        for (let offset = 0; ; offset += 500) {
          const { data: amounts, error: amountError } = await supabase
            .from('tip_distribution_lines').select('distribution_id,total_amount')
            .in('distribution_id', rows.map(row => row.id)).order('id').range(offset, offset + 499);
          if (amountError) throw amountError;
          for (const line of amounts ?? []) totals[line.distribution_id] += Number(line.total_amount);
          if ((amounts?.length ?? 0) < 500) break;
        }
      }
      setTotalsByDistribution(totals);
      setHistories(rows);
    } catch (e) {
      console.error(e);
      toast.error('Error al cargar historial de repartos.');
      setHistories([]);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    if (open) void loadHistories();
    setLinesByDistribution({});
    setExpandedId(null);
  }, [open, loadHistories, refreshToken]);

  const loadLines = useCallback(
    async (distributionId: string) => {
      if (linesByDistribution[distributionId]) return;

      try {
        const { data: lines, error: linesError } = await supabase
          .from('tip_distribution_lines')
          .select('*')
          .eq('distribution_id', distributionId)
          .order('id', { ascending: true });

        if (linesError) throw linesError;

        const rows = (lines ?? []) as DistributionLine[];
        const userIds = [...new Set(rows.map((l) => l.user_id))];

        let names: Record<string, string> = {};
        if (userIds.length > 0) {
          const { data: profiles, error: profError } = await supabase
            .from('profiles')
            .select('id, first_name, last_name')
            .in('id', userIds);

          if (profError) throw profError;

          names = Object.fromEntries(
            ((profiles ?? []) as ProfileName[]).map((p) => [
              p.id,
              `${(p.first_name ?? '').trim()} ${(p.last_name ?? '').trim()}`.trim() || '—',
            ])
          );
        }

        setLinesByDistribution((prev) => ({ ...prev, [distributionId]: rows }));
        setNameByUserId((prev) => ({ ...prev, ...names }));
      } catch (e) {
        console.error(e);
        toast.error('Error al cargar detalle del reparto.');
      }
    },
    [supabase, linesByDistribution]
  );

  const togglePaid = async (line: DistributionLine) => {
    if (!onEdit || savingPaid[line.id]) return;
    const total = Number(line.total_amount);
    const paid = line.paid_amount != null && Number(line.paid_amount) === total;
    setSavingPaid(prev => ({ ...prev, [line.id]: true }));
    try {
      const { error } = await supabase.rpc('set_tip_distribution_line_paid', {
        p_line_id: line.id,
        p_paid: !paid,
        p_expected_amount: total,
      });
      if (error) throw error;
      setLinesByDistribution(prev => ({
        ...prev,
        [line.distribution_id]: (prev[line.distribution_id] ?? []).map(row =>
          row.id === line.id ? { ...row, paid_amount: paid ? null : total } : row
        ),
      }));
    } catch (e) {
      console.error(e);
      toast.error('No se pudo actualizar el estado de pago.');
    } finally {
      setSavingPaid(prev => ({ ...prev, [line.id]: false }));
    }
  };

  const toggleExpand = (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    void loadLines(id);
  };

  const countLabel = useMemo(() => {
    if (histories.length === 0) return 'Sin repartos confirmados';
    return `${histories.length} reparto${histories.length === 1 ? '' : 's'}`;
  }, [histories.length]);

  return (
    <div className="bg-white rounded-xl md:rounded-3xl shadow-sm overflow-hidden border border-zinc-100">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 md:py-4 min-h-[48px] text-left hover:bg-zinc-50/80 transition-colors"
      >
        <div>
          <p className="text-[10px] md:text-xs font-black uppercase tracking-widest text-[#36606F]">
            Historial de repartos
          </p>
          <p className="text-[11px] text-zinc-500 font-bold mt-0.5">{countLabel}</p>
        </div>
        <ChevronDown
          className={cn('w-5 h-5 text-zinc-400 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div className="border-t border-zinc-100 px-2 pb-3 md:px-4 md:pb-4">
          {loading && (
            <div className="flex items-center gap-2 py-4 text-zinc-400 text-[10px] font-black uppercase">
              <RefreshCw className="animate-spin" size={14} />
              Cargando…
            </div>
          )}

          {!loading && histories.length === 0 && (
            <p className="py-6 text-center text-zinc-400 font-bold text-sm">Aún no hay repartos confirmados</p>
          )}

          <ul className="space-y-2">
            {histories.map((h) => {
              const isExpanded = expandedId === h.id;
              const lines = linesByDistribution[h.id] ?? [];
              const payable = lines.filter(l => Number(l.total_amount) > 0);
              const fullyPaid = linesByDistribution[h.id] !== undefined
                ? payable.length > 0 && payable.every(l => l.paid_amount != null && Number(l.paid_amount) === Number(l.total_amount))
                : h.tip_distribution_fully_paid === true;
              return (
                <li key={h.id} className="rounded-xl border border-zinc-100 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleExpand(h.id)}
                    className="w-full text-left px-3 py-3 min-h-[48px] hover:bg-zinc-50 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-black text-zinc-800">
                        {formatLocalIsoDateLabel(h.period_start, h.period_start.slice(0,4) === h.period_end.slice(0,4) ? 'd MMM' : 'd MMM yyyy')} –{' '}
                        {formatLocalIsoDateLabel(h.period_end, 'd MMM yyyy')}
                      </p>
                      <p className="text-[10px] text-zinc-500 font-bold mt-0.5 tabular-nums">
                        {fmtMoney(totalsByDistribution[h.id] ?? 0)}
                      </p>
                    </div>
                    <span className="shrink-0 text-right text-[10px] font-medium tabular-nums text-zinc-400">
                      {formatTipDistributionNumber(h.distribution_number)}
                    </span>
                    {fullyPaid && <TipPaidStamp />}
                    <ChevronDown
                      className={cn(
                        'w-4 h-4 text-zinc-400 shrink-0 mt-1 transition-transform',
                        isExpanded && 'rotate-180'
                      )}
                    />
                  </button>

                  {isExpanded && (
                    <div className="border-t border-zinc-100 bg-white">
                      <TipDistributionMatrix
                        instance="tips-history-matrix"
                        historical
                        loading={!linesByDistribution[h.id]}
                        staffWithWorkedHours={lines.filter(l => Math.abs(Number(l.weekday_hours) + Number(l.weekend_hours)) > 0.005 || Number(l.total_amount) > 0).map((l): TipPreviewStaffRow => ({
                          id: l.user_id,
                          name: nameByUserId[l.user_id] ?? '—',
                          role: '',
                          weekdayHours: Number(l.weekday_hours),
                          weekendHours: Number(l.weekend_hours),
                          weekdayHoursRaw: Number(l.weekday_hours),
                          weekendHoursRaw: Number(l.weekend_hours),
                          weekdayHoursEffective: Number(l.weekday_hours_effective),
                          weekendHoursEffective: Number(l.weekend_hours_effective),
                          jornadasTotales: Number(l.jornadas_totales),
                          jornadasConOlvido: Number(l.jornadas_con_olvido),
                          tjiPct: Number(l.tji_pct),
                          penalizacionPct: Number(l.penalizacion_pct),
                          weekdayAmount: Number(l.weekday_amount),
                          weekendAmount: Number(l.weekend_amount),
                          totalAmount: Number(l.total_amount),
                          redistributionBonus: Number(l.weekday_bonus) + Number(l.weekend_bonus),
                          unroundedTotalAmount: Number(l.weekday_amount) + Number(l.weekend_amount) + Number(l.weekday_bonus) + Number(l.weekend_bonus),
                          isSanctioned: l.is_sanctioned,
                          hasOverrides: false,
                        })).sort((a,b) => a.name.localeCompare(b.name, 'es'))}
                        openOverride={onEdit ? (_, staffId, name) => onEdit(h.id, staffId, name) : undefined}
                        renderPaid={onEdit ? (row) => {
                          const l = lines.find(line => line.user_id === row.id);
                          if (!l || Number(l.total_amount) <= 0) return null;
                          const paid = l.paid_amount != null && Number(l.paid_amount) === Number(l.total_amount);
                          return (
                            <button
                              type="button"
                              aria-label={`${paid ? 'Marcar como pendiente' : 'Marcar como pagado'}: ${row.name}`}
                              aria-pressed={paid}
                              disabled={!!savingPaid[l.id]}
                              onClick={() => void togglePaid(l)}
                              className="mx-auto flex h-8 w-8 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50"
                            >
                              <span className={cn(
                                'flex h-5 w-5 items-center justify-center rounded-full border-2 transition-colors',
                                paid ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-zinc-300 bg-transparent'
                              )}>
                                {paid && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                              </span>
                            </button>
                          );
                        } : undefined}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
