'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { toast } from 'sonner';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { StaffSelectionModal } from '@/components/modals/StaffSelectionModal';
import {
  filterVisiblePlantillaEmployees,
  PLANTILLA_EMPLOYEE_SELECT,
} from '@/lib/staff/plantilla-employees';
import { isMasterDashboardUser } from '@/lib/master-dashboard';
import { firstGivenName } from '@/lib/utils';
import {
  mapStaffTipHistoryRows,
  STAFF_TIP_HISTORY_SELECT,
  type TipDistributionLineRow,
} from '@/lib/staff-tip-history';
import {
  formatLocalIsoDateLabel,
  formatTipDistributionNumber,
  formatRoundedTipMoney,
  type StaffTipHistoryEntry,
} from '@/lib/tip-distribution-display';
import { TipPaidStamp } from '@/components/tips/TipPaidStamp';
import { StaffTipRepartoPanel } from '@/components/tips/StaffTipRepartoPanel';
import { StaffTipDistributionDetailModal } from '@/components/tips/StaffTipDistributionDetailModal';
import { TipPoolCashModal, type TipPoolType } from '@/components/tips/TipPoolCashModal';
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/Surface';
import { EmptyState } from '@/components/ui/EmptyState';

export type { StaffTipHistoryEntry };

type EmployeeOption = {
  id: string;
  first_name: string;
  last_name: string;
  avatar_url?: string | null;
};

type TipPoolRow = {
  pool_type: TipPoolType;
  cash_total: number;
  cash_breakdown: Record<string, number> | null;
  notes: string | null;
};

export default function StaffPropinasView({
  initialHistory,
  viewerUserId,
  viewerEmail,
  viewerFirstName = '',
}: {
  initialHistory: StaffTipHistoryEntry[];
  viewerUserId: string;
  viewerEmail: string;
  viewerFirstName?: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const canSelectEmployee = isMasterDashboardUser(viewerEmail);

  const [history, setHistory] = useState(initialHistory);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<StaffTipHistoryEntry | null>(null);

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(viewerUserId);
  const [showEmployeeModal, setShowEmployeeModal] = useState(false);

  const [cashModal, setCashModal] = useState<{ open: boolean; poolType: TipPoolType } | null>(null);
  const [poolsByType, setPoolsByType] = useState<Partial<Record<TipPoolType, TipPoolRow>>>({});

  const lastEntry = useMemo(() => history[0] ?? null, [history]);

  const viewingOther = canSelectEmployee && selectedEmployeeId !== viewerUserId;
  const selectedEmployee = employees.find((e) => e.id === selectedEmployeeId);
  const headerEmployeeLabel = viewingOther
    ? firstGivenName(selectedEmployee?.first_name, 'Trabajador')
    : firstGivenName(viewerFirstName) || firstGivenName(selectedEmployee?.first_name, 'Mis propinas');

  const fetchPools = useCallback(async () => {
    const { data, error } = await supabase
      .from('tip_pools')
      .select('pool_type, cash_total, cash_breakdown, notes');

    if (error) {
      console.error(error);
      toast.error('No se pudieron cargar los botes de propinas.');
      return;
    }

    const next: Partial<Record<TipPoolType, TipPoolRow>> = {};
    for (const row of data ?? []) {
      const rawType = row.pool_type;
      const poolType: TipPoolType | null =
        rawType === 'weekday' || rawType === 'weekend' ? rawType : null;
      if (!poolType) continue;
      next[poolType] = {
        pool_type: poolType,
        cash_total: Number(row.cash_total) || 0,
        cash_breakdown:
          row.cash_breakdown && typeof row.cash_breakdown === 'object'
            ? (row.cash_breakdown as Record<string, number>)
            : null,
        notes: row.notes ?? null,
      };
    }
    setPoolsByType(next);
  }, [supabase]);

  const openCash = (poolType: TipPoolType) => {
    void (async () => {
      await fetchPools();
      setCashModal({ open: true, poolType });
    })();
  };

  const fetchHistoryForUser = useCallback(
    async (userId: string) => {
      setHistoryLoading(true);
      try {
        const { data, error } = await supabase
          .from('tip_distribution_lines')
          .select(STAFF_TIP_HISTORY_SELECT)
          .eq('user_id', userId);

        if (error) throw error;
        setHistory(mapStaffTipHistoryRows(data as TipDistributionLineRow[] | null));
      } catch (e: unknown) {
        console.error(e);
        toast.error('Error crítico al cargar las propinas del trabajador.');
        setHistory([]);
      } finally {
        setHistoryLoading(false);
      }
    },
    [supabase]
  );

  useEffect(() => {
    if (!canSelectEmployee) return;

    void (async () => {
      const { data: emps, error } = await supabase
        .from('profiles')
        .select(PLANTILLA_EMPLOYEE_SELECT)
        .eq('visible_in_plantilla', true)
        .order('first_name');

      if (error) {
        console.error(error);
        toast.error('No se pudo cargar la lista de trabajadores.');
        return;
      }

      setEmployees(filterVisiblePlantillaEmployees((emps ?? []) as EmployeeOption[]));
    })();
  }, [canSelectEmployee, supabase]);

  useEffect(() => {
    if (!canSelectEmployee) return;
    if (selectedEmployeeId === viewerUserId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- al volver al propio usuario se restaura el historial SSR
      setHistory(initialHistory);
      return;
    }
    void fetchHistoryForUser(selectedEmployeeId);
  }, [canSelectEmployee, selectedEmployeeId, viewerUserId, initialHistory, fetchHistoryForUser]);

  const handleSaveCash = async (
    poolType: TipPoolType,
    total: number,
    breakdown: Record<string, number>,
    notes: string
  ) => {
    try {
      const normalizedTotal = Number.isFinite(total) ? Number(total.toFixed(2)) : 0;
      const normalizedBreakdown = breakdown ?? {};
      const normalizedNotes = (notes || '').trim() || null;

      const { error } = await supabase.rpc('upsert_tip_pool', {
        p_pool_type: poolType,
        p_cash_total: normalizedTotal,
        p_cash_breakdown: normalizedBreakdown,
        p_notes: normalizedNotes,
      });
      if (error) throw error;

      setPoolsByType((prev) => ({
        ...prev,
        [poolType]: {
          pool_type: poolType,
          cash_total: normalizedTotal,
          cash_breakdown: normalizedBreakdown,
          notes: normalizedNotes,
        },
      }));

      toast.success('Bote guardado correctamente');
      setCashModal(null);
      await fetchPools();
    } catch (e: unknown) {
      console.error(e);
      toast.error('Error crítico guardando propina en BD (permiso o validación).');
    }
  };

  const emptyLastMessage = viewingOther
    ? 'Este trabajador aún no tiene repartos confirmados.'
    : 'Aún no tienes repartos confirmados.';

  const emptyHistoryMessage = viewingOther
    ? 'Sin repartos anteriores para este trabajador.'
    : 'Sin repartos anteriores.';

  const activePoolType = cashModal?.poolType ?? 'weekday';

  return (
    <>
      <DashboardDetailLayout
        title="Propinas"
        showBackButton={false}
        template="detail"
        work="catalog"
        maxWidthClass="max-w-2xl"
        contentClassName="flex flex-col gap-4 p-0"
        rightSlot={
          canSelectEmployee ? (
            <div className="relative shrink-0">
              <Button
                type="button"
                variant="tertiary"
                instance="staff-propinas-select-employee"
                onClick={() => setShowEmployeeModal(true)}
              >
                {headerEmployeeLabel}
              </Button>
              {viewingOther ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedEmployeeId(viewerUserId);
                  }}
                  className="absolute -right-1.5 -top-1.5 z-30 flex h-6 w-6 min-h-12 min-w-12 items-center justify-center rounded-full bg-red-500 text-white shadow-lg transition-colors hover:bg-red-600"
                  aria-label="Ver mis propinas"
                >
                  <X size={10} strokeWidth={4} />
                </button>
              ) : null}
            </div>
          ) : null
        }
      >
        <Surface variant="block" instance="staff-propinas-last">
          <div data-element="header" className="flex items-center justify-between gap-2">
            <span data-element="title">Último reparto</span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="primary"
                layout="hug"
                instance="staff-propinas-pool-weekday"
                onClick={() => openCash('weekday')}
              >
                Lun - vie
              </Button>
              <Button
                type="button"
                variant="primary"
                layout="hug"
                instance="staff-propinas-pool-weekend"
                onClick={() => openCash('weekend')}
              >
                Sáb - dom
              </Button>
            </div>
          </div>
          <div className="p-4">
            {historyLoading ? (
              <div className="flex justify-center py-8">
                <LoadingSpinner className="text-ds-marca" />
              </div>
            ) : !lastEntry ? (
              <EmptyState
                instance="staff-propinas-last-empty"
                variant="none"
                title={emptyLastMessage}
              />
            ) : (
              <StaffTipRepartoPanel entry={lastEntry} hidePeriodIndicator />
            )}
          </div>
        </Surface>

        <div data-instance="staff-propinas-history" className="flex flex-col gap-3">
          <div data-element="title">Historial</div>
          {historyLoading ? (
            <div className="flex justify-center py-6">
              <LoadingSpinner className="text-ds-marca" />
            </div>
          ) : history.length === 0 ? (
            <EmptyState
              instance="staff-propinas-history-empty"
              variant="none"
              title={emptyHistoryMessage}
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {history.map((entry) => (
                <li key={entry.lineId}>
                  <Surface variant="block" instance="staff-propinas-history-entry">
                    <button
                      type="button"
                      onClick={() => setSelectedEntry(entry)}
                      className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-4 text-left transition-opacity active:scale-[0.99]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold">
                          <span className="mr-2 text-[10px] font-normal tabular-nums opacity-60">{formatTipDistributionNumber(entry.distributionNumber)}</span>
                          {formatLocalIsoDateLabel(entry.periodStart, 'd MMM')} –{' '}
                          {formatLocalIsoDateLabel(entry.periodEnd, 'd MMM yyyy')}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-base font-black tabular-nums text-white">
                          {formatRoundedTipMoney(entry.totalAmount)}
                        </span>
                        {entry.isFullyPaid && <TipPaidStamp />}
                        <ChevronRight size={18} className="opacity-50" strokeWidth={2.5} />
                      </div>
                    </button>
                  </Surface>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DashboardDetailLayout>

      <StaffTipDistributionDetailModal
        entry={selectedEntry}
        onClose={() => setSelectedEntry(null)}
      />

      {cashModal?.open ? (
        <TipPoolCashModal
          key={activePoolType}
          open
          poolType={activePoolType}
          cashBreakdown={poolsByType[activePoolType]?.cash_breakdown}
          onClose={() => setCashModal(null)}
          onSave={(total, breakdown, notes) => handleSaveCash(activePoolType, total, breakdown, notes)}
        />
      ) : null}

      {canSelectEmployee ? (
        <StaffSelectionModal
          isOpen={showEmployeeModal}
          onClose={() => setShowEmployeeModal(false)}
          employees={employees}
          title="Trabajador"
          onSelect={(emp) => {
            setSelectedEmployeeId(emp.id);
            setShowEmployeeModal(false);
          }}
        />
      ) : null}
    </>
  );
}
