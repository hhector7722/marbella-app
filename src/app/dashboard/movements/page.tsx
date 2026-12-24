'use client';

import { useState, useEffect, useRef } from 'react';
import { createClient } from "@/utils/supabase/client";
import { useRouter } from 'next/navigation';
import {
    Plus,
    Minus,
    ArrowUp,
    ArrowDown,
    RefreshCw,
    Share,
} from 'lucide-react';

import { toast } from 'sonner';
import { format, startOfMonth, endOfMonth, isSameMonth, subMonths, addMonths } from 'date-fns';
import { es } from 'date-fns/locale';
import { cn } from '@/lib/utils';
import { TABLE_COMPONENT_ID } from '@/lib/design-system';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { SearchField } from '@/components/ui/SearchField';
import { KpiStat } from '@/components/ui/KpiStat';
import { CashDenominationForm, CASH_COUNT_FORM_ID } from '@/components/CashDenominationForm';
import { BoxInventoryView } from '@/components/BoxInventoryView';
import { MovementDetailModal } from '@/components/MovementDetailModal';
import CashClosingModal from '@/components/CashClosingModal';
import { PeriodNav, PeriodFilterButton } from '@/components/time/PeriodNav';
import { TimeFilterModal } from '@/components/time/TimeFilterModal';
import type { TimeFilterValue } from '@/components/time/time-filter-types';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout';
import { CashCountFooter } from '@/components/cash/CashCountFooter';
import { CashCountDateButton, formatCashCountDateInput } from '@/components/cash/CashCountDateButton';
import * as XLSX from 'xlsx';
import { downloadWorkbook, printHtml } from '@/lib/export/browser-output';
import type { Json, Tables } from '@/types/supabase';

interface Movement {
    id: string;
    created_at: string;
    amount: number;
    type: 'income' | 'expense' | 'adjustment';
    notes: string;
    running_balance: number;
    breakdown?: Json;
    tpv2_purchase_id?: string | null;
    tpv2_purchase_occurred_at?: string | null;
    original_type?: string;
}

type TreasuryMovementRow = Tables<'v_treasury_movements_balance'>;

// Los intercambios de caja física/TPV y los cambios staff pueden registrarse
// como IN/OUT. La vista no expone exchange_group_id, así que se filtran por
// sus conceptos identificativos sin alterar el libro ni el saldo acumulado.
// El caso notes.is.null conserva movimientos legítimos sin observaciones.
const HIDE_CASH_EXCHANGES_FILTER =
    'notes.is.null,and(notes.not.ilike.Intercambio:*,notes.not.ilike."Cambio staff:*")';

type BoxData = {
    id: string;
    name: string;
    current_balance: number;
};

type TreasuryLogInsertPayload = {
    box_id: string;
    type: string;
    amount: number;
    breakdown: Record<number, number>;
    notes: string;
    created_at?: string;
};

export default function MovementsPage() {
    const supabase = createClient();
    const router = useRouter();
    const tableRef = useRef<HTMLTableElement | null>(null);

    // NUMERIC Postgres (normalmente string) -> céntimos enteros.
    // Redondea al céntimo (para corregir imprecisión binaria tipo 392.7599999).
    const parseNumericToCents = (value: unknown): number => {
        if (value === null || value === undefined) return 0;
        const s = String(value).trim();
        if (!s) return 0;

        const neg = s.startsWith('-');
        const clean = neg || s.startsWith('+') ? s.slice(1) : s;
        const [intPartRaw, fracPartRaw = ''] = clean.split('.');
        const intPart = parseInt(intPartRaw || '0', 10);
        const frac3 = (fracPartRaw || '').padEnd(3, '0').slice(0, 3);
        const frac2 = frac3.slice(0, 2);
        const thirdDigit = frac3[2] ?? '0';

        const third = parseInt(thirdDigit, 10) || 0;
        let roundedFrac = parseInt(frac2 || '0', 10) || 0;
        let roundedInt = intPart;

        if (third >= 5) {
            roundedFrac += 1;
            if (roundedFrac >= 100) {
                roundedFrac = 0;
                roundedInt += 1;
            }
        }

        const cents = roundedInt * 100 + roundedFrac;
        return neg ? -cents : cents;
    };

    const formatCentsToEur = (cents: number, opts?: { showPlus?: boolean }) => {
        const showPlus = opts?.showPlus ?? false;
        const neg = cents < 0;
        const abs = Math.abs(cents);
        const euros = Math.trunc(abs / 100);
        const c = abs % 100;
        const prefix = neg ? '-' : (showPlus && cents > 0 ? '+' : '');
        return `${prefix}${euros}.${String(c).padStart(2, '0')}€`;
    };

    // 1. Estados de Filtro y UI
    const [filterMode, setFilterMode] = useState<'single' | 'range'>('range');
    const [selectedDate, setSelectedDate] = useState<string>(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    const [rangeStart, setRangeStart] = useState<string | null>(() => {
        const d = startOfMonth(new Date());
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    const [rangeEnd, setRangeEnd] = useState<string | null>(() => {
        const d = endOfMonth(new Date());
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
    const movementRequestRef = useRef(0);
    const toggleTypeFilter = (type: 'income' | 'expense') => {
        movementRequestRef.current += 1;
        setLoading(true);
        setTypeFilter(current => current === type ? 'all' : type);
    };
    const [dateSortDir, setDateSortDir] = useState<'asc' | 'desc'>('desc');
    const [searchQuery, setSearchQuery] = useState('');

    const parseLocalSafe = (dateStr: string | null) => {
        if (!dateStr) return new Date();
        const [y, m, d] = dateStr.split('T')[0].split('-').map(Number);
        return new Date(y, m - 1, d);
    };

    const handlePrevMonth = () => {
        const current = parseLocalSafe(rangeStart);
        const prev = subMonths(current, 1);
        setRangeStart(format(startOfMonth(prev), 'yyyy-MM-dd'));
        setRangeEnd(format(endOfMonth(prev), 'yyyy-MM-dd'));
        setFilterMode('range');
    };

    const handleNextMonth = () => {
        const current = parseLocalSafe(rangeStart);
        const next = addMonths(current, 1);
        setRangeStart(format(startOfMonth(next), 'yyyy-MM-dd'));
        setRangeEnd(format(endOfMonth(next), 'yyyy-MM-dd'));
        setFilterMode('range');
    };

    // Estados de UI
    const [loading, setLoading] = useState(true);
    const [isClosingModalOpen, setIsClosingModalOpen] = useState(false);
    const [isTimeFilterOpen, setIsTimeFilterOpen] = useState(false);
    const [shareMenuOpen, setShareMenuOpen] = useState(false);
    const [shareBusy, setShareBusy] = useState<null | 'excel' | 'pdf' | 'print'>(null);

    // Datos
    const [movements, setMovements] = useState<Movement[]>([]);
    const [boxData, setBoxData] = useState<BoxData | null>(null);
    const [cashModalMode, setCashModalMode] = useState<'none' | 'in' | 'out' | 'audit' | 'inventory'>('none');
    const [cashCountTotal, setCashCountTotal] = useState(0);
    const [cashOpDate, setCashOpDate] = useState(formatCashCountDateInput);
    const [boxInventoryMap, setBoxInventoryMap] = useState<Record<number, number>>({});
    const [boxInventory, setBoxInventory] = useState<Tables<'cash_box_inventory'>[]>([]);
    const [periodSummary, setPeriodSummary] = useState({
        income: 0,
        expense: 0,
    });

    // ESTADO ATEMPORAL (No afectado por filtros)
    const [currentBoxStatus, setCurrentBoxStatus] = useState<{
        theoreticalBalance: number;
        physicalBalance: number;
        difference: number;
        loading: boolean;
    }>({
        theoreticalBalance: 0,
        physicalBalance: 0,
        difference: 0,
        loading: true
    });
    const [selectedMovement, setSelectedMovement] = useState<Movement | null>(null);

    // SALDO ACTUAL (KPI) = running_balance más reciente del libro (caja operativa).
    // DIFERENCIA (UI) = efectivo físico contado − saldo libro (ignora ADJUSTMENT/SWAP).
    const [physicalBalanceCents, setPhysicalBalanceCents] = useState<number>(0);
    const [latestLedgerSaldoCents, setLatestLedgerSaldoCents] = useState<number>(0);
    const [latestLedgerLoading, setLatestLedgerLoading] = useState<boolean>(true);
    const diffFromSaldoCents = physicalBalanceCents - latestLedgerSaldoCents;

    const conceptOf = (mov: Movement) =>
        mov.notes || (mov.type === 'income' ? 'Entrada manual' : mov.type === 'expense' ? 'Salida manual' : 'Arqueo de caja');

    const searchNeedle = searchQuery.trim().toLowerCase();
    const visibleMovements = movements.filter((mov) =>
        (typeFilter === 'all' || mov.type === typeFilter) &&
        (!searchNeedle || conceptOf(mov).toLowerCase().includes(searchNeedle))
    );

    const incomeValue = periodSummary.income > 0.005 ? `+${periodSummary.income.toFixed(2)}€` : '\u00A0';
    const expenseValue = periodSummary.expense > 0.005 ? `-${periodSummary.expense.toFixed(2)}€` : '\u00A0';
    const saldoValue =
        !latestLedgerLoading && latestLedgerSaldoCents !== 0
            ? formatCentsToEur(latestLedgerSaldoCents)
            : '\u00A0';
    const diffValue =
        !latestLedgerLoading && diffFromSaldoCents !== 0
            ? formatCentsToEur(diffFromSaldoCents, { showPlus: true })
            : '\u00A0';
    const diffTone = diffFromSaldoCents > 0 ? 'info' : diffFromSaldoCents < 0 ? 'negative' : 'neutral';

    // ARCHITECT_ULTRAFLUIDITY: True Network Pagination
    const PAGE_SIZE = 40;
    const [page, setPage] = useState(0);
    const [hasMore, setHasMore] = useState(true);
    const [isLoadingMore, setIsLoadingMore] = useState(false);

    // 1. CARGA ATEMPORAL (Global)
    useEffect(() => {
        void fetchCurrentBoxStatus();
    }, []);

    async function fetchCurrentBoxStatus() {
        try {
            // Todo calculado en DB (RPC): saldo teórico, físico, diferencia — sin cálculo en frontend
            const { data: statusRows, error } = await supabase.rpc('get_operational_box_status');

            if (error) throw error;

            const status = Array.isArray(statusRows) ? statusRows[0] : statusRows;
            if (status?.box_id != null) {
                const physicalCents = parseNumericToCents(status.physical_balance ?? 0);
                const physical = physicalCents / 100;
                setBoxData({ id: status.box_id, current_balance: physical, name: status.box_name ?? '' });
                setPhysicalBalanceCents(physicalCents);

                setCurrentBoxStatus({
                    theoreticalBalance: Number(status.theoretical_balance ?? 0),
                    physicalBalance: physical,
                    difference: Number(status.difference ?? 0),
                    loading: false
                });

                await fetchLatestLedgerSaldo(status.box_id);
            } else {
                toast.error("BLOQUEO: No se ha detectado ninguna 'Caja Operativa' en la base de datos.");
                setCurrentBoxStatus(prev => ({ ...prev, loading: false }));
                setLatestLedgerLoading(false);
            }
        } catch (error) {
            console.error("Error crítico leyendo caja:", error);
            toast.error("Error de base de datos. Revisa la consola.");
            setCurrentBoxStatus(prev => ({ ...prev, loading: false }));
            setLatestLedgerLoading(false);
        }
    }

    async function fetchLatestLedgerSaldo(boxId: string) {
        setLatestLedgerLoading(true);
        try {
            const { data: ledgerRows, error: ledgerError } = await supabase
                .from('v_treasury_movements_balance')
                .select('running_balance')
                .eq('box_id', boxId)
                .neq('type', 'ADJUSTMENT')
                .neq('type', 'SWAP')
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .limit(1);

            if (ledgerError) throw ledgerError;
            const raw = ledgerRows?.[0]?.running_balance ?? 0;
            setLatestLedgerSaldoCents(parseNumericToCents(raw));
        } catch (e) {
            console.error('Error calculando latestLedgerSaldo en movements:', e);
            toast.error('Error de base de datos al calcular el saldo del libro.');
            setLatestLedgerSaldoCents(0);
        } finally {
            setLatestLedgerLoading(false);
        }
    }

    // 2. CARGA TEMPORAL (Filtrada)
    useEffect(() => {
        if (!currentBoxStatus.loading) {
            fetchFilteredMovements();
        }
    }, [selectedDate, rangeStart, rangeEnd, filterMode, typeFilter, dateSortDir, currentBoxStatus.loading]);

    async function fetchFilteredMovements() {
        const requestId = ++movementRequestRef.current;
        setIsLoadingMore(false);
        setLoading(true);
        setPage(0);
        setMovements([]);
        setHasMore(true);
        try {
            let startISO: string;
            let endISO: string;

            if (filterMode === 'single') {
                const d = parseLocalSafe(selectedDate);
                d.setHours(0, 0, 0, 0);
                startISO = d.toISOString();
                d.setHours(23, 59, 59, 999);
                endISO = d.toISOString();
            } else {
                if (!rangeStart || !rangeEnd) {
                    setMovements([]);
                    setPeriodSummary({ income: 0, expense: 0 });
                    setLoading(false);
                    return;
                }
                const s = parseLocalSafe(rangeStart);
                s.setHours(0, 0, 0, 0);
                const e = parseLocalSafe(rangeEnd);
                e.setHours(23, 59, 59, 999);
                startISO = s.toISOString();
                endISO = e.toISOString();
            }

            // Estadísticas para el resumen del periodo (p_box_id null = todas las cajas)
            const { data: summaryData, error: summaryError } = await supabase.rpc('get_treasury_period_summary', {
                p_box_id: boxData?.id ?? null,
                p_start_date: startISO,
                p_end_date: endISO
            });

            if (requestId !== movementRequestRef.current) return;

            if (summaryError) {
                console.error("Error en el RPC de resumen:", summaryError);
            }

            // RPC devuelve TABLE → array de filas; tomar primera fila
            const row = Array.isArray(summaryData) ? summaryData[0] : summaryData;
            setPeriodSummary({
                income: Number(row?.income ?? 0),
                expense: Number(row?.expense ?? 0),
            });

            // Obtener la primera página
            await fetchPage(0, startISO, endISO, true, requestId);

        } catch (error) { console.error(error); } finally {
            if (requestId === movementRequestRef.current) setLoading(false);
        }
    }

    const refreshMovementsAfterMutation = async () => {
        // Recalcular y refrescar: saldo libro + físico (DIFER) + resumen del periodo + listado
        await fetchCurrentBoxStatus();
        await fetchFilteredMovements();
    };

    async function fetchPage(pageIndex: number, startISO: string, endISO: string, isInitial: boolean = false, requestId = movementRequestRef.current) {
        if (!isInitial) setIsLoadingMore(true);
        try {
            const from = pageIndex * PAGE_SIZE;
            const to = from + PAGE_SIZE - 1;

            // Solo movimientos de la caja operativa; running_balance es por box_id (vista SQL).
            let q = supabase
                .from('v_treasury_movements_balance')
                .select('*')
                .gte('created_at', startISO)
                .lte('created_at', endISO)
                .neq('type', 'ADJUSTMENT')
                .neq('type', 'SWAP')
                .or(HIDE_CASH_EXCHANGES_FILTER)
                .order('created_at', { ascending: dateSortDir === 'asc' })
                .order('id', { ascending: dateSortDir === 'asc' })
                .range(from, to);

            if (typeFilter === 'income') {
                q = q.in('type', ['IN', 'CLOSE_ENTRY']);
            } else if (typeFilter === 'expense') {
                q = q.eq('type', 'OUT');
            }

            if (boxData?.id) {
                q = q.eq('box_id', boxData.id);
            }

            const { data: pageMoves, error: fetchError } = await q;
            if (requestId !== movementRequestRef.current) return;

            if (fetchError) {
                console.error("Error crítico cargando movimientos:", fetchError);
                toast.error("Error de base de datos. Revisa la consola.");
            }

            if (pageMoves) {
                const rows = pageMoves as TreasuryMovementRow[];
                const formatted: Movement[] = rows.map((m) => ({
                    id: m.id ?? '',
                    created_at: m.created_at ?? '',
                    amount: Number(m.amount ?? 0),
                    type: (m.type === 'IN' || m.type === 'CLOSE_ENTRY') ? 'income' :
                        (m.type === 'OUT' ? 'expense' : 'adjustment'),
                    notes: m.notes ?? '',
                    breakdown: m.breakdown ?? undefined,
                    tpv2_purchase_id: m.tpv2_purchase_id ?? null,
                    tpv2_purchase_occurred_at: m.tpv2_purchase_occurred_at ?? null,
                    original_type: m.type ?? undefined,
                    running_balance: parseNumericToCents(m.running_balance || 0) / 100
                }));

                if (isInitial) {
                    setMovements(formatted);
                } else {
                    setMovements(prev => [...prev, ...formatted]);
                }

                setHasMore(rows.length === PAGE_SIZE);
            } else {
                setHasMore(false);
            }
        } catch (error) {
            console.error(error);
        } finally {
            if (!isInitial && requestId === movementRequestRef.current) setIsLoadingMore(false);
        }
    }

    const loadMore = () => {
        setPage(prevPage => {
            const nextPage = prevPage + 1;

            let startISO: string;
            let endISO: string;

            if (filterMode === 'single') {
                const d = parseLocalSafe(selectedDate);
                d.setHours(0, 0, 0, 0);
                startISO = d.toISOString();
                d.setHours(23, 59, 59, 999);
                endISO = d.toISOString();
            } else {
                if (!rangeStart || !rangeEnd) return prevPage;
                const s = parseLocalSafe(rangeStart);
                s.setHours(0, 0, 0, 0);
                const e = parseLocalSafe(rangeEnd);
                e.setHours(23, 59, 59, 999);
                startISO = s.toISOString();
                endISO = e.toISOString();
            }

            fetchPage(nextPage, startISO, endISO);
            return nextPage;
        });
    };

    const handleCashTransaction = async (total: number, breakdown: Record<number, number>, notes: string, customDate?: string) => {
        try {
            if (!boxData) {
                toast.error("Error: Datos de caja no cargados");
                return;
            }

            const payload: TreasuryLogInsertPayload = {
                box_id: boxData.id,
                type: cashModalMode === 'audit' ? 'ADJUSTMENT' : (cashModalMode === 'in' ? 'IN' : 'OUT'),
                amount: total,
                breakdown: breakdown,
                notes: cashModalMode === 'audit' ? 'Arqueo de caja' : notes
            };

            if (customDate) {
                payload.created_at = customDate;
            } else if (selectedDate) {
                payload.created_at = selectedDate;
            }

            const { error } = await supabase.from('treasury_log').insert(payload);

            if (error) throw error;

            setCashModalMode('none');
            await fetchCurrentBoxStatus();
            await fetchFilteredMovements();
            toast.success('Operación realizada correctamente');
        } catch (error) {
            console.error(error);
            toast.error("Error al registrar operación");
        }
    };

    const openAudit = async () => {
        if (!boxData) { toast.error("Error: Caja no inicializada"); return; }
        const { data } = await supabase.from('cash_box_inventory').select('*').eq('box_id', boxData.id).gt('quantity', 0);
        const inventoryRows = (data ?? []) as Tables<'cash_box_inventory'>[];
        const initial: Record<number, number> = {};
        inventoryRows.forEach((d) => { initial[Number(d.denomination)] = d.quantity ?? 0; });
        setBoxInventoryMap(initial);
        setBoxInventory(inventoryRows);
        setCashModalMode('audit');
    };

    const openOut = async () => {
        if (!boxData) { toast.error("Error: Caja no inicializada"); return; }
        const { data } = await supabase.from('cash_box_inventory').select('*').eq('box_id', boxData.id).gt('quantity', 0);
        const inventoryRows = (data ?? []) as Tables<'cash_box_inventory'>[];
        const initial: Record<number, number> = {};
        inventoryRows.forEach((d) => { initial[Number(d.denomination)] = d.quantity ?? 0; });
        setBoxInventoryMap(initial);
        setCashModalMode('out');
    };

    const monthsList = Array.from({ length: 6 }).map((_, i) => {
        const d = subMonths(new Date(), i);
        return {
            label: format(d, 'MMMM', { locale: es }),
            start: startOfMonth(d),
            end: endOfMonth(d),
            isCurrent: i === 0
        };
    });

    const handleMonthSelect = (m: { start: Date, end: Date }) => {
        setRangeStart(format(m.start, 'yyyy-MM-dd'));
        setRangeEnd(format(m.end, 'yyyy-MM-dd'));
        setFilterMode('range');
    };

    const getCurrentFilterISO = () => {
        let startISO: string;
        let endISO: string;

        if (filterMode === 'single') {
            const d = parseLocalSafe(selectedDate);
            d.setHours(0, 0, 0, 0);
            startISO = d.toISOString();
            d.setHours(23, 59, 59, 999);
            endISO = d.toISOString();
            return { startISO, endISO };
        }

        if (!rangeStart || !rangeEnd) {
            const d = new Date();
            d.setHours(0, 0, 0, 0);
            startISO = d.toISOString();
            d.setHours(23, 59, 59, 999);
            endISO = d.toISOString();
            return { startISO, endISO };
        }

        const s = parseLocalSafe(rangeStart);
        s.setHours(0, 0, 0, 0);
        const e = parseLocalSafe(rangeEnd);
        e.setHours(23, 59, 59, 999);
        startISO = s.toISOString();
        endISO = e.toISOString();
        return { startISO, endISO };
    };

    const fetchAllFilteredMovementsForExport = async (): Promise<Movement[]> => {
        const { startISO, endISO } = getCurrentFilterISO();
        const out: Movement[] = [];
        const pageSize = 1000;
        for (let offset = 0; offset < 100_000; offset += pageSize) {
            const from = offset;
            const to = offset + pageSize - 1;
            let q = supabase
                .from('v_treasury_movements_balance')
                .select('*')
                .gte('created_at', startISO)
                .lte('created_at', endISO)
                .neq('type', 'ADJUSTMENT')
                .neq('type', 'SWAP')
                .or(HIDE_CASH_EXCHANGES_FILTER)
                .order('created_at', { ascending: true })
                .order('id', { ascending: true })
                .range(from, to);

            if (typeFilter === 'income') {
                q = q.in('type', ['IN', 'CLOSE_ENTRY']);
            } else if (typeFilter === 'expense') {
                q = q.eq('type', 'OUT');
            }

            if (boxData?.id) {
                q = q.eq('box_id', boxData.id);
            }

            const { data, error } = await q;

            if (error) throw error;
            const rows = (data ?? []) as TreasuryMovementRow[];
            const formatted: Movement[] = rows.map((m) => ({
                id: m.id ?? '',
                created_at: m.created_at ?? '',
                amount: Number(m.amount ?? 0),
                type: (m.type === 'IN' || m.type === 'CLOSE_ENTRY') ? 'income' :
                    (m.type === 'OUT' ? 'expense' : 'adjustment'),
                notes: m.notes ?? '',
                breakdown: m.breakdown ?? undefined,
                original_type: m.type ?? undefined,
                running_balance: parseNumericToCents(m.running_balance || 0) / 100
            }));
            out.push(...formatted);
            if (rows.length < pageSize) break;
        }
        return out;
    };

    const exportFilteredTableToExcel = async () => {
        if (shareBusy) return;
        setShareBusy('excel');
        try {
            const all = await fetchAllFilteredMovementsForExport();
            if (all.length === 0) {
                toast.error('No hay movimientos para exportar con el filtro actual.');
                return;
            }

            const rows = all.map((mov) => {
                const d = new Date(mov.created_at);
                const concept = mov.notes || (mov.type === 'income' ? 'Entrada manual' : mov.type === 'expense' ? 'Salida manual' : 'Arqueo de caja');
                const signedAmount = mov.type === 'income' ? mov.amount : mov.type === 'expense' ? -mov.amount : mov.amount;
                return {
                    Fecha: isNaN(d.getTime()) ? '' : format(d, 'dd/MM/yyyy', { locale: es }),
                    Hora: isNaN(d.getTime()) ? '' : format(d, 'HH:mm'),
                    Concepto: concept,
                    Importe: Number(signedAmount.toFixed(2)),
                    Saldo: Number((mov.running_balance ?? 0).toFixed(2)),
                };
            });

            const ws = XLSX.utils.json_to_sheet(rows, { header: ['Fecha', 'Hora', 'Concepto', 'Importe', 'Saldo'] });
            ws['!cols'] = [{ wch: 12 }, { wch: 6 }, { wch: 40 }, { wch: 10 }, { wch: 10 }];

            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Movimientos');
            const now = new Date();
            const fileName = `movimientos_${format(now, 'yyyy-MM-dd_HHmm')}.xlsx`;
            downloadWorkbook(wb, fileName);
            toast.success('Excel descargado.');
        } catch (e) {
            console.error(e);
            toast.error('Error exportando a Excel.');
        } finally {
            setShareBusy(null);
            setShareMenuOpen(false);
        }
    };

    const getExportPeriod = () => {
        const today = format(new Date(), 'yyyy-MM-dd');
        const start = filterMode === 'single' ? selectedDate : (rangeStart && rangeEnd ? rangeStart : today);
        const end = filterMode === 'single' ? selectedDate : (rangeStart && rangeEnd ? rangeEnd : today);
        const labelStart = format(parseLocalSafe(start), 'dd/MM/yyyy');
        const labelEnd = format(parseLocalSafe(end), 'dd/MM/yyyy');
        return {
            start,
            end,
            label: start === end ? labelStart : `Del ${labelStart} al ${labelEnd}`,
        };
    };

    const exportFilteredTableToPdf = async () => {
        if (shareBusy) return;
        setShareBusy('pdf');
        try {
            const all = await fetchAllFilteredMovementsForExport();
            if (all.length === 0) {
                toast.error('No hay movimientos para exportar con el filtro actual.');
                return;
            }

            const rows = all.map((mov) => {
                const date = new Date(mov.created_at);
                return {
                    date: isNaN(date.getTime()) ? '' : format(date, 'dd/MM/yyyy'),
                    concept: conceptOf(mov),
                    amount: mov.type === 'income'
                        ? `+${mov.amount.toFixed(2)}€`
                        : mov.type === 'expense'
                            ? `-${mov.amount.toFixed(2)}€`
                            : `${mov.amount >= 0 ? '+' : ''}${mov.amount.toFixed(2)}€`,
                    balance: `${(mov.running_balance ?? 0).toFixed(2)}€`,
                };
            });
            const period = getExportPeriod();
            const { downloadMovementsPdf } = await import('@/lib/export/movements-pdf');
            await downloadMovementsPdf(rows, period.label, `movimientos_${period.start}_${period.end}.pdf`);
            toast.success('PDF descargado.');
        } catch (error) {
            console.error(error);
            toast.error('Error exportando a PDF.');
        } finally {
            setShareBusy(null);
            setShareMenuOpen(false);
        }
    };

    const printFilteredTable = async () => {
        if (shareBusy) return;
        setShareBusy('print');
        try {
            const all = await fetchAllFilteredMovementsForExport();
            if (all.length === 0) {
                toast.error('No hay movimientos para imprimir con el filtro actual.');
                return;
            }

            const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
            }[char] ?? char));

            const periodLabel = getExportPeriod().label;

            const rowsHtml = all.map((mov) => {
                const d = new Date(mov.created_at);
                const dateStr = isNaN(d.getTime()) ? '' : format(d, 'dd/MM/yyyy', { locale: es });
                const concept = mov.notes || (mov.type === 'income' ? 'Entrada manual' : mov.type === 'expense' ? 'Salida manual' : 'Arqueo de caja');

                const signedAmount =
                    mov.type === 'income'
                        ? `+${mov.amount.toFixed(2)}€`
                        : mov.type === 'expense'
                            ? `-${mov.amount.toFixed(2)}€`
                            : `${mov.amount >= 0 ? '+' : ''}${mov.amount.toFixed(2)}€`;

                const saldo = `${(mov.running_balance ?? 0).toFixed(2)}€`;

                return `<tr>
  <td>${dateStr}</td>
  <td>${escapeHtml(concept)}</td>
  <td>${signedAmount}</td>
  <td>${saldo}</td>
</tr>`;
            }).join('');

            const html = `<header class="movements-print-heading">
  <img src="/icons/logo-white.png" alt="Bar La Marbella" width="88" height="90" />
  <div class="movements-print-heading-text">
    <h1>Movimientos de tesorería</h1>
    <p>Período: ${escapeHtml(periodLabel)}</p>
  </div>
</header>
<table class="movements-print-table">
  <thead>
    <tr>
      <th>FECHA</th>
      <th>CONCEPTO</th>
      <th>IMPORTE</th>
      <th>SALDO</th>
    </tr>
  </thead>
  <tbody>${rowsHtml}</tbody>
</table>`;

            // Precarga del logo para que esté disponible cuando se abra la impresión/PDF.
            const logo = new Image();
            logo.src = '/icons/logo-white.png';
            try { await logo.decode(); } catch { /* El documento sigue siendo imprimible. */ }

            printHtml(html, {
                extraCss: `
                    @page { size: A4 portrait; margin: 0; }
                    #marbella-print-container { padding: 16mm 14mm !important; }
                    .movements-print-heading {
                        display: flex; align-items: center; gap: 16px;
                        margin-bottom: 24px; padding-bottom: 16px;
                    }
                    .movements-print-heading img {
                        width: 88px; height: 90px; object-fit: contain; flex-shrink: 0;
                    }
                    .movements-print-heading h1 {
                        font-size: 14px; font-weight: 400; margin: 0 0 8px;
                        color: #18181B; letter-spacing: 0;
                    }
                    .movements-print-heading p {
                        margin: 0; font-size: 12px; font-weight: 400; color: #52525B;
                    }
                    .movements-print-table {
                        border-collapse: separate; border-spacing: 0;
                        border: 1px solid #D9E2EC; border-radius: 12px;
                        width: 100%; background: white;
                    }
                    .movements-print-table thead th {
                        background: #2B527C; color: white; text-align: center;
                        border: 0 !important; outline: 0 !important; box-shadow: none !important;
                        -webkit-print-color-adjust: exact; print-color-adjust: exact;
                    }
                    .movements-print-table thead th:first-child { border-top-left-radius: 11px; }
                    .movements-print-table thead th:last-child { border-top-right-radius: 11px; }
                    .movements-print-table tbody td,
                    .movements-print-table tbody tr:nth-child(even) td {
                        background: white; text-align: center;
                    }
                    .movements-print-table tbody tr:last-child td:first-child { border-bottom-left-radius: 11px; }
                    .movements-print-table tbody tr:last-child td:last-child { border-bottom-right-radius: 11px; }
                    .movements-print-table tbody tr { break-inside: avoid; page-break-inside: avoid; }
                `,
            });
        } catch (e) {
            console.error(e);
            toast.error('Error al imprimir.');
        } finally {
            setShareBusy(null);
            setShareMenuOpen(false);
        }
    };

    return (
        <>
        <DashboardDetailLayout
            title="Tesorería"
            showBackButton={false}
            template="list"
            work="table"
            maxWidthClass="max-w-4xl"
            contentClassName="p-0 flex flex-col min-h-0"
            periodSlot={
                <PeriodNav
                    label={
                        filterMode === 'range' && rangeStart && rangeEnd && isSameMonth(parseLocalSafe(rangeStart), parseLocalSafe(rangeEnd))
                            ? format(parseLocalSafe(rangeStart), 'MMMM yyyy', { locale: es })
                            : 'Periodo'
                    }
                    onPrev={handlePrevMonth}
                    onNext={handleNextMonth}
                    onLabelClick={() => setIsTimeFilterOpen(true)}
                />
            }
            rightSlot={
                <div className="flex items-center gap-1 shrink-0">
                    <PeriodFilterButton instance="movements-period-filter" onClick={() => setIsTimeFilterOpen(true)} />
                    <Button
                        type="button"
                        variant="tertiary"
                        instance="movements-compartir"
                        onClick={() => setShareMenuOpen(true)}
                        disabled={!!shareBusy}
                        aria-label="Compartir"
                        icon={<Share size={14} strokeWidth={2} />}
                    />
                </div>
            }
            toolbarSlot={
                <div className="flex flex-row items-center gap-2 w-full justify-between">
                    <div className="min-w-0 flex-1 md:max-w-xs">
                        <SearchField
                            instance="movements-search"
                            placeholder="Buscar..."
                            value={searchQuery}
                            onChange={setSearchQuery}
                            ariaLabel="Buscar movimientos"
                        />
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
                        <button
                            type="button"
                            onClick={() => setCashModalMode('in')}
                            aria-label="Entrada"
                            className="shrink-0 flex flex-col items-center justify-center gap-1 min-w-[48px] min-h-[48px] rounded-lg transition-colors hover:bg-white/10 active:scale-95"
                        >
                            <div className="w-5 h-5 flex items-center justify-center bg-emerald-500 rounded-full shadow-sm">
                                <Plus className="w-3 h-3 text-white" strokeWidth={3} />
                            </div>
                            <span className="text-[8px] font-black uppercase tracking-widest text-white leading-none">Entrada</span>
                        </button>
                        <button
                            type="button"
                            onClick={openOut}
                            aria-label="Salida"
                            className="shrink-0 flex flex-col items-center justify-center gap-1 min-w-[48px] min-h-[48px] rounded-lg transition-colors hover:bg-white/10 active:scale-95"
                        >
                            <div className="w-5 h-5 flex items-center justify-center bg-rose-500 rounded-full shadow-sm">
                                <Minus className="w-3 h-3 text-white" strokeWidth={3} />
                            </div>
                            <span className="text-[8px] font-black uppercase tracking-widest text-white leading-none">Salida</span>
                        </button>
                        <button
                            type="button"
                            onClick={openAudit}
                            aria-label="Arqueo"
                            className="shrink-0 flex flex-col items-center justify-center gap-1 min-w-[48px] min-h-[48px] rounded-lg transition-colors hover:bg-white/10 active:scale-95"
                        >
                            <div className="w-5 h-5 flex items-center justify-center bg-orange-500 rounded-full shadow-sm">
                                <RefreshCw className="w-2.5 h-2.5 text-white" strokeWidth={4} />
                            </div>
                            <span className="text-[8px] font-black uppercase tracking-widest text-white leading-none">Arqueo</span>
                        </button>
                    </div>
                </div>
            }
            leadSlot={
                <div className="grid grid-cols-4 items-start gap-1 w-full">
                    <button
                        type="button"
                        aria-pressed={typeFilter === 'income'}
                        onClick={() => toggleTypeFilter('income')}
                        className={cn("min-w-0 w-full cursor-pointer rounded-md text-inherit focus-visible:outline-2 focus-visible:outline-white", typeFilter === 'income' && "ring-1 ring-inset ring-white/80")}
                    >
                        <KpiStat instance="movements-ingresos" label="Ingresos" tone="neutral">
                            <span style={{ fontSize: '0.85rem', color: '#fff', fontWeight: 900 }} className="truncate block leading-tight">{incomeValue}</span>
                        </KpiStat>
                    </button>
                    <button
                        type="button"
                        aria-pressed={typeFilter === 'expense'}
                        onClick={() => toggleTypeFilter('expense')}
                        className={cn("min-w-0 w-full cursor-pointer rounded-md text-inherit focus-visible:outline-2 focus-visible:outline-white", typeFilter === 'expense' && "ring-1 ring-inset ring-white/80")}
                    >
                        <KpiStat instance="movements-gastos" label="Gastos" tone="neutral">
                            <span style={{ fontSize: '0.85rem', color: '#fff', fontWeight: 900 }} className="truncate block leading-tight">{expenseValue}</span>
                        </KpiStat>
                    </button>
                    <KpiStat instance="movements-saldo" label="Saldo actual" tone="neutral">
                        <span style={{ fontSize: '0.85rem', color: '#fff', fontWeight: 900 }} className="truncate block leading-tight">{saldoValue}</span>
                    </KpiStat>
                    <KpiStat instance="movements-diferencia" label="Diferencia" tone="neutral">
                        <span style={{ fontSize: '0.85rem', color: '#fff', fontWeight: 900 }} className="truncate block leading-tight">{diffValue}</span>
                    </KpiStat>
                </div>
            }
        >
                        <div className="p-1.5">
                            <div data-table-piece className="overflow-hidden">
                                <div className="w-full min-w-0 overflow-x-hidden">
                                    <table ref={tableRef} data-component={TABLE_COMPONENT_ID} data-instance="tesoreria-movimientos" className="w-full text-left font-sans">
                                        <thead>
                                            <tr>
                                                <th className="w-[24%] md:w-[22%] text-center">
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            setDateSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                                                        }}
                                                        className={cn(
                                                            "w-full",
                                                            "inline-flex items-center justify-center gap-1",
                                                            "rounded-md hover:bg-white/10 active:bg-white/20 transition-colors",
                                                            "outline-none"
                                                        )}
                                                        aria-label="Ordenar por fecha"
                                                        title={dateSortDir === 'asc' ? 'Orden ascendente' : 'Orden descendente'}
                                                    >
                                                        <span>FECHA</span>
                                                        {dateSortDir === 'asc' ? (
                                                            <ArrowUp className="w-3 h-3 md:w-3.5 md:h-3.5 opacity-90" strokeWidth={3} />
                                                        ) : (
                                                            <ArrowDown className="w-3 h-3 md:w-3.5 md:h-3.5 opacity-90" strokeWidth={3} />
                                                        )}
                                                    </button>
                                                </th>
                                                <th className="text-center w-[26%] md:w-[28%]">CONCEPTO</th>
                                                <th className="text-center w-[25%]">IMPORTE</th>
                                                <th className="text-center w-[25%]">SALDO</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-zinc-50/50">
                                            {loading ? (
                                                <tr>
                                                    <td colSpan={4} className="py-20">
                                                        <div className="flex items-center justify-center">
                                                            <LoadingSpinner size="lg" />
                                                        </div>
                                                    </td>
                                                </tr>
                                            ) : movements.length === 0 ? (
                                                <tr>
                                                    <td colSpan={4}>
                                                        <EmptyState
                                                            instance="movements-none"
                                                            variant="none"
                                                            title="Sin movimientos"
                                                        />
                                                    </td>
                                                </tr>
                                            ) : visibleMovements.length === 0 ? (
                                                <tr>
                                                    <td colSpan={4}>
                                                        <EmptyState
                                                            instance="movements-mismatch"
                                                            variant="mismatch"
                                                            title="No hay movimientos que coincidan."
                                                        />
                                                    </td>
                                                </tr>
                                            ) : (
                                                visibleMovements.map((mov) => {
                                                    const date = new Date(mov.created_at);
                                                    return (
                                                        <tr
                                                            key={mov.id}
                                                            className="group hover:bg-zinc-50/80 transition-colors cursor-pointer active:bg-zinc-100"
                                                            onClick={(e) => {
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                setSelectedMovement(mov);
                                                            }}
                                                        >
                                                            <td>
                                                                <div className="flex flex-col">
                                                                    <span className="text-[10px] md:text-[13px] font-black text-zinc-900 italic">
                                                                        {isNaN(date.getTime()) ? (
                                                                            <span className="text-rose-500 text-[10px]">Fecha Inválida</span>
                                                                        ) : (
                                                                            <>
                                                                                <span className="md:inline hidden">{format(date, 'eeee d MMM', { locale: es })}</span>
                                                                                <span className="md:hidden inline">{format(date, 'd MMM', { locale: es })}</span>
                                                                            </>
                                                                        )}
                                                                    </span>
                                                                    <span className="text-[8px] md:text-[10px] font-bold text-zinc-400 font-mono">
                                                                        {isNaN(date.getTime()) ? '--:--' : format(date, 'HH:mm')}
                                                                    </span>
                                                                </div>
                                                            </td>
                                                            <td>
                                                                <div data-element="concept-row" className="flex min-w-0 items-center gap-0.5">
                                                                    <div className={cn(
                                                                        "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-md shadow-sm transition-transform group-hover:scale-110 md:h-6 md:w-6 md:rounded-lg",
                                                                        mov.type === 'income' ? "bg-emerald-50 text-emerald-500" :
                                                                            mov.type === 'expense' ? "bg-rose-50 text-rose-500" :
                                                                                "bg-orange-50 text-orange-500"
                                                                    )}>
                                                                        {mov.type === 'income' ? <Plus size={8} className="md:size-[16px]" strokeWidth={3} /> :
                                                                            mov.type === 'expense' ? <ArrowUp size={8} className="md:size-[16px]" strokeWidth={3} /> :
                                                                                <RefreshCw size={8} className="md:size-[14px]" strokeWidth={3} />}
                                                                    </div>
                                                                    <span
                                                                        data-element="concept"
                                                                        className="min-w-0 text-[9px] font-bold uppercase tracking-tight text-zinc-500 md:text-[11px]"
                                                                    >
                                                                        {conceptOf(mov)}
                                                                    </span>
                                                                </div>
                                                            </td>
                                                            <td className="px-0.5 md:px-4 py-2 md:py-2.5 text-center">
                                                                <span className={cn(
                                                                    "text-[10px] md:text-[15px] font-black tabular-nums",
                                                                    mov.type === 'income' ? "text-emerald-500" :
                                                                        mov.type === 'expense' ? "text-rose-500" :
                                                                            mov.amount > 0 ? "text-blue-500" : "text-orange-500"
                                                                )}>
                                                                    {mov.type === 'income' ? '+' : mov.type === 'expense' ? '-' : (mov.amount > 0 ? '+' : '')}{mov.amount.toFixed(2)}€
                                                                </span>
                                                            </td>
                                                            <td className="px-0.5 md:px-5 py-2 md:py-2.5 text-center md:text-right">
                                                                <span className="text-[10px] md:text-[15px] font-black text-zinc-900 tabular-nums">
                                                                    {mov.running_balance.toFixed(2)}€
                                                                </span>
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>

                                    {/* SCROLL SENSOR */}
                                    {hasMore && movements.length > 0 && !searchNeedle && (
                                        <div
                                            className="py-6 flex justify-center"
                                            ref={(el) => {
                                                if (!el) return;
                                                const observer = new IntersectionObserver((entries) => {
                                                    if (entries[0].isIntersecting && !isLoadingMore && !loading) {
                                                        loadMore();
                                                        observer.disconnect();
                                                    }
                                                });
                                                observer.observe(el);
                                                return () => observer.disconnect();
                                            }}
                                        >
                                            <LoadingSpinner size="sm" />
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
        </DashboardDetailLayout>

            {/* MODALES EXTERNOS */}
            <TimeFilterModal
                isOpen={isTimeFilterOpen}
                onClose={() => setIsTimeFilterOpen(false)}
                allowedKinds={["date", "range", "week", "month", "year"]}
                initialValue={
                    filterMode === "single"
                        ? ({ kind: "date", date: selectedDate } satisfies TimeFilterValue)
                        : rangeStart && rangeEnd
                            ? ({ kind: "range", startDate: rangeStart, endDate: rangeEnd } satisfies TimeFilterValue)
                            : ({ kind: "date", date: selectedDate } satisfies TimeFilterValue)
                }
                onApply={(v) => {
                    if (v.kind === "date") {
                        setSelectedDate(v.date);
                        setFilterMode("single");
                        return;
                    }
                    if (v.kind === "range" || v.kind === "week") {
                        setRangeStart(v.startDate);
                        setRangeEnd(v.endDate);
                        setFilterMode("range");
                        return;
                    }
                    if (v.kind === "month") {
                        const s = new Date(v.year, v.month - 1, 1);
                        const e = new Date(v.year, v.month, 0);
                        setRangeStart(format(s, "yyyy-MM-dd"));
                        setRangeEnd(format(e, "yyyy-MM-dd"));
                        setFilterMode("range");
                        return;
                    }
                    if (v.kind === "year") {
                        const s = new Date(v.year, 0, 1);
                        const e = new Date(v.year, 11, 31);
                        setRangeStart(format(s, "yyyy-MM-dd"));
                        setRangeEnd(format(e, "yyyy-MM-dd"));
                        setFilterMode("range");
                    }
                }}
            />

            <Modal
                open={cashModalMode !== 'none'}
                onClose={() => setCashModalMode('none')}
                variant="amplify"
                layer="base"
                instance="treasury-cash-operation"
                usageId={`movements-treasury-${cashModalMode}`}
                usageLabel={
                    cashModalMode === 'in' ? 'Entrada de caja'
                    : cashModalMode === 'out' ? 'Salida de caja'
                    : cashModalMode === 'audit' ? 'Arqueo de caja'
                    : cashModalMode === 'inventory' ? 'Inventario de caja'
                    : 'Tesorería'
                }
                title={
                    cashModalMode === 'in' ? 'Entrada de caja'
                    : cashModalMode === 'out' ? 'Salida de caja'
                    : cashModalMode === 'audit' ? 'Arqueo de caja'
                    : cashModalMode === 'inventory' ? 'Inventario de efectivo'
                    : 'Tesorería'
                }
                subtitle={cashModalMode === 'inventory' ? (boxData?.name || 'Caja') : (boxData?.name || undefined)}
                headerTrailing={
                    cashModalMode !== 'none' && cashModalMode !== 'inventory' ? (
                        <CashCountDateButton value={cashOpDate} onChange={setCashOpDate} />
                    ) : null
                }
                ariaLabel={
                    cashModalMode === 'in' ? 'Entrada de caja'
                    : cashModalMode === 'out' ? 'Salida de caja'
                    : cashModalMode === 'audit' ? 'Arqueo de caja'
                    : cashModalMode === 'inventory' ? 'Inventario de caja'
                    : 'Tesorería'
                }
                footer={
                    cashModalMode !== 'none' && cashModalMode !== 'inventory' ? (
                        <CashCountFooter
                            total={cashCountTotal}
                            instancePrefix={`treasury-${cashModalMode}`}
                            onCancel={() => setCashModalMode('none')}
                            saveType="submit"
                            saveForm={CASH_COUNT_FORM_ID}
                        />
                    ) : undefined
                }
            >
                {cashModalMode === 'inventory' ? (
                    <BoxInventoryView boxName={boxData?.name || 'Caja'} inventory={boxInventory} />
                ) : cashModalMode !== 'none' ? (
                    <CashDenominationForm
                        key={cashModalMode + (boxData?.id || '')}
                        variant="embedded"
                        type={cashModalMode === 'audit' ? 'audit' : (cashModalMode === 'in' ? 'in' : 'out')}
                        boxName={boxData?.name || 'Caja'}
                        boxId={boxData?.id}
                        onSubmit={handleCashTransaction}
                        onCancel={() => setCashModalMode('none')}
                        onTotalChange={setCashCountTotal}
                        selectedDate={cashOpDate}
                        onSelectedDateChange={setCashOpDate}
                        initialCounts={cashModalMode === 'audit' ? boxInventoryMap : {}}
                        availableStock={boxInventoryMap}
                    />
                ) : null}
            </Modal>

            {selectedMovement ? (
                <MovementDetailModal
                    movement={selectedMovement}
                    onClose={() => setSelectedMovement(null)}
                    onAfterMutation={refreshMovementsAfterMutation}
                />
            ) : null}

            <CashClosingModal
                isOpen={isClosingModalOpen}
                onClose={() => setIsClosingModalOpen(false)}
                onSuccess={async () => {
                    setIsClosingModalOpen(false);
                    await fetchCurrentBoxStatus();
                    await fetchFilteredMovements();
                    toast.success("Cierre realizado correctamente");
                }}
            />

            {shareMenuOpen && (
                <Modal
                    open={shareMenuOpen}
                    onClose={() => setShareMenuOpen(false)}
                    instance="movements-share-menu"
                    title="Exportar"
                    variant="compact"
                >
                    <div className="flex flex-col items-center gap-1">
                        <Button
                            type="button"
                            variant="secondary"
                            instance="movements-export-excel"
                            onClick={() => void exportFilteredTableToExcel()}
                            disabled={!!shareBusy}
                        >
                            Exportar Excel
                        </Button>
                        <Button
                            type="button"
                            variant="primary"
                            instance="movements-export-pdf"
                            onClick={() => void exportFilteredTableToPdf()}
                            disabled={!!shareBusy}
                        >
                            Exportar PDF
                        </Button>
                        <Button
                            type="button"
                            variant="secondary"
                            instance="movements-export-print"
                            onClick={() => void printFilteredTable()}
                            disabled={!!shareBusy}
                        >
                            Imprimir
                        </Button>
                    </div>
                </Modal>
            )}
        </>
    );
}