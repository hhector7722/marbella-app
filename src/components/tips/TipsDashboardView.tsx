'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { toast } from 'sonner';
import { RefreshCw } from 'lucide-react';
import { PeriodNav, PeriodFilterButton } from '@/components/time/PeriodNav';
import { TimeFilterModal } from '@/components/time/TimeFilterModal';
import {
  formatTimeFilterPeriodLabel,
  shiftTimeFilterValue,
  timeFilterBounds,
  type TimeFilterValue,
} from '@/components/time/time-filter-types';
import { TipOverrideModal, type TipOverrideDraft } from '@/components/tips/TipOverrideModal';
import { TipConfirmDistributionModal } from '@/components/tips/TipConfirmDistributionModal';
import { TipDistributionHistorySection } from '@/components/tips/TipDistributionHistorySection';
import { TipDistributionMatrix, type TipPreviewStaffRow } from '@/components/tips/TipDistributionMatrix';
import { TipPoolCashModal, type TipPoolType } from '@/components/tips/TipPoolCashModal';
import { Button } from '@/components/ui/button';
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout';
import {
  roundTipToHalfEuro,
  type TipDistributionHistoryRow,
} from '@/lib/tip-distribution-display';

type PoolType = TipPoolType;

type TipPreview = {
  range: { startDate: string; endDate: string };
  pools: {
    weekday: { id: string | null; cashTotal: number; cashBreakdown: Record<string, number>; notes: string | null };
    weekend: { id: string | null; cashTotal: number; cashBreakdown: Record<string, number>; notes: string | null };
  };
  totals: {
    weekdayHours: number;
    weekendHours: number;
    weekdayCash: number;
    weekendCash: number;
    grandCash: number;
  };
  staff: TipPreviewStaffRow[];
};

export default function TipsDashboardView({
  canEditPools = true,
  canEditOverrides = false,
  canConfirmDistribution = false,
  initialStartDate,
  initialEndDate,
}: {
  canEditPools?: boolean;
  canEditOverrides?: boolean;
  canConfirmDistribution?: boolean;
  initialStartDate: string;
  initialEndDate: string;
  lastDistribution?: TipDistributionHistoryRow | null;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<TipPreview | null>(null);
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [filterValue, setFilterValue] = useState<TimeFilterValue>({
    kind: 'range',
    startDate: initialStartDate,
    endDate: initialEndDate,
  });
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);

  const [isTimeFilterOpen, setIsTimeFilterOpen] = useState(false);
  const [cashModal, setCashModal] = useState<{ open: boolean; poolType: PoolType } | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [overrideModal, setOverrideModal] = useState<{
    open: boolean;
    poolType: PoolType;
    staffId: string;
    staffName: string;
    distributionId?: string;
  } | null>(null);

  const applyTimeFilter = useCallback((v: TimeFilterValue) => {
    const bounds = timeFilterBounds(v);
    if (!bounds) return;
    setFilterValue(v);
    setStartDate(bounds.startDate);
    setEndDate(bounds.endDate);
  }, []);

  const hasPendingPeriod = startDate <= endDate;
  const rangeLabel = useMemo(() => hasPendingPeriod ? formatTimeFilterPeriodLabel(filterValue) : 'Sin periodo pendiente', [filterValue, hasPendingPeriod]);

  const defaultFilterActive = useMemo(
    () => startDate === initialStartDate && endDate === initialEndDate,
    [startDate, endDate, initialStartDate, initialEndDate]
  );

  const fetchPreview = useCallback(async () => {
    // A distribution confirmed through today has no pending date range yet.
    if (startDate > endDate) {
      setPreview(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('get_tip_pool_preview', {
        p_start_date: startDate,
        p_end_date: endDate,
      });
      if (error) throw error;
      setPreview((data as unknown) as TipPreview);
    } catch (e: unknown) {
      console.error(e);
      toast.error('Error crítico de base de datos al calcular propinas.');
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }, [supabase, startDate, endDate]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga del preview al cambiar el rango
    void fetchPreview();
  }, [fetchPreview]);

  useEffect(() => {
    const ensurePools = async () => {
      if (!preview) return;
      const missingWeekday = !preview.pools.weekday.id;
      const missingWeekend = !preview.pools.weekend.id;
      if (!missingWeekday && !missingWeekend) return;
      try {
        if (missingWeekday) {
          await supabase.rpc('upsert_tip_pool', {
            p_pool_type: 'weekday',
            p_cash_total: preview.pools.weekday.cashTotal ?? 0,
            p_cash_breakdown: preview.pools.weekday.cashBreakdown ?? {},
            p_notes: preview.pools.weekday.notes ?? null,
          });
        }
        if (missingWeekend) {
          await supabase.rpc('upsert_tip_pool', {
            p_pool_type: 'weekend',
            p_cash_total: preview.pools.weekend.cashTotal ?? 0,
            p_cash_breakdown: preview.pools.weekend.cashBreakdown ?? {},
            p_notes: preview.pools.weekend.notes ?? null,
          });
        }
        await fetchPreview();
      } catch (e: unknown) {
        console.error(e);
      }
    };
    void ensurePools();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview?.pools.weekday.id, preview?.pools.weekend.id]);

  const openCash = (poolType: PoolType) => {
    if (!preview || !hasPendingPeriod) return;
    if (!canEditPools) {
      toast.error('Acceso denegado: no puedes editar botes de propinas.');
      return;
    }
    setCashModal({ open: true, poolType });
  };

  const handleSaveCash = async (poolType: PoolType, total: number, breakdown: Record<string, number>, notes: string) => {
    try {
      const normalizedTotal = Number.isFinite(total) ? Number(total.toFixed(2)) : 0;
      const normalizedBreakdown = breakdown ?? {};
      const normalizedNotes = (notes || '').trim() || null;

      await supabase.rpc('upsert_tip_pool', {
        p_pool_type: poolType,
        p_cash_total: normalizedTotal,
        p_cash_breakdown: normalizedBreakdown,
        p_notes: normalizedNotes,
      });

      setPreview((prev) => {
        if (!prev) return prev;
        const poolKey = poolType;
        const existingPool = prev.pools[poolKey];
        return {
          ...prev,
          pools: {
            ...prev.pools,
            [poolKey]: {
              ...existingPool,
              cashTotal: normalizedTotal,
              cashBreakdown: normalizedBreakdown,
              notes: normalizedNotes,
            },
          },
        };
      });

      toast.success('Bote guardado correctamente');
      setCashModal(null);
      await fetchPreview();
    } catch (e: unknown) {
      console.error(e);
      toast.error('Error crítico guardando propina en BD (permiso o validación).');
    }
  };

  const handleSaveOverride = async (draft: TipOverrideDraft) => {
    if (!overrideModal) throw new Error('No hay trabajador seleccionado');
    try {
      if (draft.distributionId) {
        const { error } = await supabase.rpc('set_tip_history_exclusion', {
          p_distribution_id: draft.distributionId,
          p_user_id: overrideModal.staffId,
          p_excluded: draft.isSanctioned,
          p_notes: draft.notes || null,
        });
        if (error) throw error;
        setHistoryRefreshToken(t => t + 1);
        router.refresh();
      } else {
        const poolId = overrideModal.poolType === 'weekday' ? preview?.pools.weekday.id : preview?.pools.weekend.id;
        if (!poolId) throw new Error('No existe el bote');
        const { error } = await supabase.rpc('save_tip_period_adjustment', {
          p_period_start: initialStartDate,
          p_pool_id: poolId,
          p_user_id: overrideModal.staffId,
          p_excluded: draft.isSanctioned,
          p_override_amount: draft.overrideAmount,
          p_notes: draft.notes || null,
        });
        if (error) throw error;
        await fetchPreview();
      }
      toast.success('Ajuste guardado en el reparto seleccionado');
    } catch (e: unknown) {
      console.error(e);
      toast.error('No se pudo guardar el ajuste de propina.');
      throw e;
    }
  };

  const handleConfirmDistribution = async () => {
    setConfirming(true);
    try {
      const { error } = await supabase.rpc('confirm_tip_distribution', {
        p_start_date: startDate,
        p_end_date: endDate,
        p_notes: null,
      });
      if (error) throw error;
      toast.success('Reparto confirmado y guardado en el historial.');
      setConfirmModalOpen(false);
      setHistoryRefreshToken((t) => t + 1);
      router.refresh();
      await fetchPreview();
    } catch (e: unknown) {
      console.error(e);
      toast.error('Error al confirmar el reparto (permiso o validación).');
    } finally {
      setConfirming(false);
    }
  };

  const weekdayPool = preview?.pools.weekday;
  const weekendPool = preview?.pools.weekend;
  const staffWithWorkedHours = useMemo(
    () =>
      (preview?.staff ?? []).filter(
        (s) => Math.abs((s.weekdayHoursRaw ?? 0) + (s.weekendHoursRaw ?? 0)) > 0.005
      ),
    [preview?.staff]
  );

  const openOverride = (poolType: PoolType, staffId: string, staffName: string) => {
    if (!canEditOverrides) {
      toast.error('Acceso denegado: no puedes editar overrides de empleados y horas.');
      return;
    }
    setOverrideModal({ open: true, poolType, staffId, staffName });
  };

  return (
    <>
    <DashboardDetailLayout
      title="Propinas"
      showBackButton={false}
      maxWidthClass="max-w-6xl"
      template="list"
      work="table"
      contentClassName="space-y-1.5 min-w-0"
      periodSlot={
        <PeriodNav
          label={rangeLabel}
          onPrev={() => applyTimeFilter(shiftTimeFilterValue(filterValue, -1))}
          onNext={() => applyTimeFilter(shiftTimeFilterValue(filterValue, 1))}
          onLabelClick={() => setIsTimeFilterOpen(true)}
          prevAriaLabel="Periodo anterior"
          nextAriaLabel="Periodo siguiente"
        />
      }
      rightSlot={
              <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
                <PeriodFilterButton instance="tips-period-filter" onClick={() => setIsTimeFilterOpen(true)} />
                <Button
                  type="button"
                  variant="tertiary"
                  instance="tips-recalculate"
                  onClick={() => void fetchPreview()}
                  aria-label="Recalcular"
                  className="shrink-0"
                  icon={<RefreshCw size={16} strokeWidth={3} />}
                />
              </div>
      }
    >
            <div className="-mx-4 md:-mx-6">
              <div className="overflow-x-auto overscroll-x-contain px-4 md:px-6 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                <div className="flex w-max min-w-full flex-nowrap items-center gap-x-2 pe-2">
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="whitespace-nowrap text-[8px] font-black uppercase tracking-wider text-[var(--color-texto-invertido)] md:text-[9px]">
                      <span className="md:hidden">L-V</span>
                      <span className="hidden md:inline">Lun – Vie</span>
                    </span>
                    <Button
                      type="button"
                      variant="primary"
                      layout="hug"
                      instance="tips-pool-weekday-open"
                      aria-label="Introducir cantidades entre semana"
                      disabled={!preview || !hasPendingPeriod}
                      onClick={() => openCash('weekday')}
                    >
                      {(weekdayPool?.cashTotal ?? 0) > 0.005
                        ? `${weekdayPool!.cashTotal.toFixed(2)} €`
                        : ' '}
                    </Button>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="whitespace-nowrap text-[8px] font-black uppercase tracking-wider text-[var(--color-texto-invertido)] md:text-[9px]">
                      <span className="md:hidden">S-D</span>
                      <span className="hidden md:inline">Sáb – Dom</span>
                    </span>
                    <Button
                      type="button"
                      variant="primary"
                      layout="hug"
                      instance="tips-pool-weekend-open"
                      aria-label="Introducir cantidades fin de semana"
                      disabled={!preview || !hasPendingPeriod}
                      onClick={() => openCash('weekend')}
                    >
                      {(weekendPool?.cashTotal ?? 0) > 0.005
                        ? `${weekendPool!.cashTotal.toFixed(2)} €`
                        : ' '}
                    </Button>
                  </div>

                  {canConfirmDistribution ? (
                    <Button
                      type="button"
                      variant="primary"
                      layout="hug"
                      instance="tips-confirm-distribution-open"
                      className="ml-auto shrink-0"
                      disabled={!hasPendingPeriod || loading || !preview || staffWithWorkedHours.length === 0}
                      onClick={() => setConfirmModalOpen(true)}
                    >
                      CONFIRMAR
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>

            <TipDistributionMatrix staffWithWorkedHours={staffWithWorkedHours} loading={loading} openOverride={canEditOverrides ? openOverride : undefined} />

        <TipDistributionHistorySection refreshToken={historyRefreshToken} onEdit={canEditOverrides ? (distributionId, staffId, staffName) => setOverrideModal({ open: true, poolType: 'weekday', staffId, staffName, distributionId }) : undefined} />
        <div className="scroll-end-touch" aria-hidden />
    </DashboardDetailLayout>

      {cashModal?.open ? (
        <TipPoolCashModal
          key={cashModal.poolType}
          open
          poolType={cashModal.poolType}
          cashBreakdown={
            cashModal.poolType === 'weekend'
              ? preview?.pools?.weekend?.cashBreakdown
              : preview?.pools?.weekday?.cashBreakdown
          }
          onClose={() => setCashModal(null)}
          onSave={(total, breakdown, notes) =>
            handleSaveCash(cashModal.poolType, total, breakdown, notes)
          }
        />
      ) : null}

      {overrideModal?.open && (
        <TipOverrideModal
          isOpen={overrideModal.open}
          onClose={() => setOverrideModal(null)}
          staffId={overrideModal.staffId}
          currentStartDate={initialStartDate}
          currentEndDate={initialEndDate}
          initialDistributionId={overrideModal.distributionId}
          employeeName={overrideModal.staffName}
          poolType={overrideModal.poolType}
          poolId={
            overrideModal.poolType === 'weekday'
              ? preview?.pools.weekday.id ?? null
              : preview?.pools.weekend.id ?? null
          }
          onSave={handleSaveOverride}
          initial={{
            isSanctioned: preview?.staff.find((x) => x.id === overrideModal.staffId)?.isSanctioned ?? false,
            overrideAmount: null,
            notes: '',
          }}
        />
      )}

      <TipConfirmDistributionModal
        isOpen={confirmModalOpen}
        onClose={() => !confirming && setConfirmModalOpen(false)}
        startDate={startDate}
        endDate={endDate}
        weekdayTotal={weekdayPool?.cashTotal ?? 0}
        weekendTotal={weekendPool?.cashTotal ?? 0}
        staff={staffWithWorkedHours.map((s) => ({
          id: s.id,
          name: s.name,
          totalAmount: roundTipToHalfEuro(s.totalAmount),
          weekdayAmount: s.weekdayAmount,
          weekendAmount: s.weekendAmount,
          isSanctioned: s.isSanctioned,
        }))}
        confirming={confirming}
        onConfirm={() => void handleConfirmDistribution()}
      />

      <TimeFilterModal
        isOpen={isTimeFilterOpen}
        onClose={() => setIsTimeFilterOpen(false)}
        allowedKinds={['date', 'range', 'week', 'month', 'year']}
        initialValue={filterValue}
        onApply={(v) => {
          applyTimeFilter(v);
        }}
      />
    </>
  );
}
