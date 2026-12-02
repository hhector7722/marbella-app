'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { format, subWeeks } from 'date-fns';
import { es } from 'date-fns/locale';
import { CloudSun } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { toast } from 'sonner';
import { randomId } from '@/lib/random-id';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/modal';
import { CashBreakdownModal } from '@/components/cash/CashBreakdownModal';
import { SalesPreviewModal, type SalesPreview } from './SalesPreviewModal';
import { HomeSalesMobileSummary, type HomeWidgetTopProduct } from './HomeSalesMobileSummary';
import { SalesLaborKpi, useSalesLaborRatio } from './SalesLaborKpi';
import { HomeHourlySalesChart, HomeTopProducts } from './HomeSalesWidgetDetails';
import { BUSINESS_HOURS } from '@/lib/constants';
import { getBusinessHourFromTicket, cn } from '@/lib/utils';
import { formatRoundedCurrencySpanish } from '@/lib/rounded-currency';
import {
    buildLastClosingMetrics,
    formatClosingValue,
    formatClosingDifference,
    formatCurrencySpanish,
    formatNumberSpanish,
    type LastClosingMetrics,
} from '@/lib/cash-closing-metrics';

const parseLocalSafe = (dateStr: string | null) => {
    if (!dateStr) return new Date();
    const [y, m, d] = dateStr.split('T')[0].split('-').map(Number);
    return new Date(y, m - 1, d);
};

function hourToSlotLabel(h: number): string | null {
    if (h >= 7 && h <= 22) {
        const start = `${String(h).padStart(2, '0')}:00`;
        const end = `${String(h + 1).padStart(2, '0')}:00`;
        return `${start} - ${end}`;
    }
    if (h === 23) return '23:00 - 24:00';
    return null;
}

type LastClosingKpi = {
    label: string;
    format: (m: LastClosingMetrics) => string;
};

const PRIMARY_KPIS: readonly LastClosingKpi[] = [
    { label: 'Ventas', format: (m) => formatClosingValue(m.tpvSales, 'tpv_sales') },
    { label: 'Venta neta', format: (m) => formatClosingValue(m.netSales, 'net_sales') },
];

const SECONDARY_KPIS: readonly LastClosingKpi[] = [
    { label: 'Tarjeta', format: (m) => formatClosingValue(m.salesCard, 'tpv_sales') },
    { label: 'Efectivo', format: (m) => formatClosingValue(m.cashCounted, 'cash_counted') },
    { label: 'Diferencia', format: (m) => formatClosingDifference(m.difference) },
];

const pillClassName =
    'relative shrink-0 inline-flex items-center justify-center text-[8px] lg:text-[10px] font-black uppercase tracking-wider ' +
    'text-[var(--home-widget-ink)] transition-all active:scale-[0.98] hover:opacity-80 ' +
    'before:absolute before:inset-0 before:-m-2 before:min-h-[var(--tactil-minimo)] before:min-w-[var(--tactil-minimo)] before:content-[\'\']';

/**
 * Último cierre en el mosaico Master: misma magnitud que la card de
 * /dashboard/history (un solo productor, PRINCIPIOS §3). 4×1: cabecera con la
 * fecha, el tiempo y los tickets, y dos bandas de KPIs (Ventas + Venta neta, y
 * Efectivo + Mano de obra + Diferencia). El cero se muestra como espacio en blanco
 * (CONTENIDO-Y-TONO §3).
 */
export function MasterLastClosingWidget({ compact = false, fullWidget = false }: { compact?: boolean; fullWidget?: boolean } = {}) {
    const supabase = useMemo(() => createClient(), []);
    const [closing, setClosing] = useState<Record<string, unknown> | null>(null);
    const [loading, setLoading] = useState(true);

    // Modals states
    const [isCashModalOpen, setIsCashModalOpen] = useState(false);
    const [isSalesModalOpen, setIsSalesModalOpen] = useState(false);
    const [preview, setPreview] = useState<SalesPreview | null>(null);
    const [salesModalLoading, setSalesModalLoading] = useState(false);
    const [salesProducts, setSalesProducts] = useState<any[]>([]);
    const [salesChartData, setSalesChartData] = useState<{ hora: number; total: number }[]>([]);
    const [topHours, setTopHours] = useState<any[]>([]);
    const [salesSummary, setSalesSummary] = useState({ totalSales: 0, count: 0, avgTicket: 0 });
    const [mobileClosingSnapshot, setMobileClosingSnapshot] = useState<{ date: string; hours: { hora: number; total: number }[]; products: HomeWidgetTopProduct[] } | null>(null);
    const [compactPerformance, setCompactPerformance] = useState<{ date: string; percent: number | null } | null>(null);

    useEffect(() => {
        let cancelled = false;

        const fetchLastClosing = async () => {
            const { data, error } = await supabase
                .from('cash_closings')
                .select('*')
                .order('closing_date', { ascending: false })
                .order('closed_at', { ascending: false, nullsFirst: false })
                .order('id', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (cancelled) return;
            if (error) {
                console.error(error);
                toast.error('No se pudo cargar el último cierre');
            }
            setClosing((data ?? null) as Record<string, unknown> | null);
            setLoading(false);
        };

        void fetchLastClosing();

        const channel = supabase
            .channel(`master:last-closing:${randomId()}`)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'cash_closings' },
                () => {
                    void fetchLastClosing();
                },
            )
            .subscribe();

        return () => {
            cancelled = true;
            void supabase.removeChannel(channel);
        };
    }, [supabase]);

    const laborDate = compact && fullWidget && closing?.closing_date ? String(closing.closing_date).split('T')[0] : undefined;
    const labor = useSalesLaborRatio(laborDate, laborDate, laborDate ? JSON.stringify([closing?.id, closing?.closed_at, closing?.net_sales]) : undefined);
    const metrics = useMemo(() => buildLastClosingMetrics(closing), [closing]);

    // Mismo cálculo de Rendimiento que Ventas: venta neta frente a cierres
    // previos del mismo día de la semana (hasta 8, excluyendo agosto).
    useEffect(() => {
        if (!compact || !fullWidget || !closing?.closing_date) return;
        const date = String(closing.closing_date).split('T')[0];
        const currentDate = parseLocalSafe(date);
        const dates = Array.from({ length: 16 }, (_, i) => subWeeks(currentDate, i + 1))
            .filter(day => day.getMonth() !== 7)
            .map(day => format(day, 'yyyy-MM-dd'));
        let active = true;
        void supabase.from('cash_closings')
            .select('closing_date,net_sales,closed_at')
            .in('closing_date', dates)
            .order('closed_at', { ascending: true })
            .then(({ data, error }) => {
                if (!active) return;
                if (error) {
                    console.warn('No se pudo obtener el rendimiento histórico del cierre', error);
                    setCompactPerformance({ date, percent: null });
                    return;
                }
                const netByDate = new Map((data ?? []).map(row =>
                    [String(row.closing_date), Number(row.net_sales ?? 0)] as const));
                let total = 0;
                let seen = 0;
                let missing = 0;
                for (let weeks = 1; weeks <= 16 && seen + missing < 8; weeks++) {
                    const previous = subWeeks(currentDate, weeks);
                    if (previous.getMonth() === 7) continue;
                    const net = netByDate.get(format(previous, 'yyyy-MM-dd'));
                    if (net !== undefined && net > 0) {
                        total += net;
                        seen++;
                    } else {
                        missing++;
                    }
                }
                const expected = seen > 0 ? total / seen : null;
                setCompactPerformance({
                    date,
                    percent: expected && expected > 0
                        ? (Number(closing.net_sales ?? 0) - expected) / expected * 100
                        : null,
                });
            });
        return () => { active = false; };
    }, [supabase, compact, fullWidget, closing?.closing_date, closing?.net_sales]);

    const dateLabel = useMemo(() => {
        if (!closing) return '';
        const raw = format(parseLocalSafe(closing.closing_date as string), 'd MMM', { locale: es });
        return raw.charAt(0).toUpperCase() + raw.slice(1);
    }, [closing]);

    const titleDate = useMemo(() => {
        if (!closing) return '';
        const d = parseLocalSafe(closing.closing_date as string);
        return isNaN(d.getTime()) ? "Fecha Inválida" : format(d, 'eeee d MMM', { locale: es });
    }, [closing]);

    // El resumen compacto se carga con el último cierre; el modal completo sigue siendo bajo demanda.
    useEffect(() => {
        const date = closing?.closing_date ? String(closing.closing_date).split('T')[0] : null;
        if (!date || compact) {
            setMobileClosingSnapshot(null);
            return;
        }
        let active = true;
        setMobileClosingSnapshot(null);
        void Promise.all([
            supabase.rpc('get_hourly_sales', { p_start_date: date, p_end_date: date }),
            supabase.rpc('get_product_sales_ranking', {
                p_start_date: date, p_end_date: date, p_start_time: null, p_end_time: null,
            }),
        ]).then(([hourly, ranking]) => {
            if (!active) return;
            if (hourly.error) console.warn('Gráfica de último cierre:', hourly.error);
            if (ranking.error) console.warn('Productos de último cierre:', ranking.error);
            setMobileClosingSnapshot({
                date,
                hours: ((hourly.data ?? []) as { hora: number; total: number }[]).map(item => ({
                    hora: Number(item.hora),
                    total: Number(item.total ?? 0),
                })),
                products: ((ranking.data ?? []) as { nombre_articulo: string; cantidad_total: number; total_ingresos: number }[]).slice(0, 3).map(item => ({
                    name: String(item.nombre_articulo ?? 'Producto'),
                    quantity: Number(item.cantidad_total ?? 0),
                    revenue: Number(item.total_ingresos ?? 0),
                })),
            });
        });
        return () => { active = false; };
    }, [supabase, closing?.closing_date, compact]);

    const fetchSalesData = async (rawClosingDate: string) => {
        const closingDate = rawClosingDate.split('T')[0];
        setSalesModalLoading(true);
        try {
            const { data: productsData, error: productsError } = await supabase.rpc('get_product_sales_ranking', {
                p_start_date: closingDate,
                p_end_date: closingDate,
                p_start_time: null,
                p_end_time: null,
            });

            if (productsError) {
                console.error("Error fetching products ranking:", productsError);
            }
            const ranking = (productsData || []).map((p: any, idx: number) => ({
                ...p,
                rank: idx + 1,
            }));
            setSalesProducts(ranking);

            // Tickets del día para gráfica y ranking horario
            const { data: ticketsData, error: ticketsError } = await supabase
                .from('tickets_marbella')
                .select('hora_cierre, total_documento, fecha')
                .eq('fecha', closingDate);

            if (ticketsError) {
                console.error("Error fetching tickets:", ticketsError);
            }

            // Aggregate hourly sales
            const hourly = Array.from({ length: 24 }, (_, h) => ({ hora: h, total: 0 }));
            const ticketsList = ticketsData || [];
            ticketsList.forEach((t: any) => {
                const hour = getBusinessHourFromTicket(t);
                hourly[hour].total += Number(t.total_documento) || 0;
            });
            setSalesChartData(hourly);

            // Calculate hourSlotsRows
            const map = new Map<string, { count: number; sum: number }>();
            for (const t of ticketsList) {
                const h = getBusinessHourFromTicket(t);
                const label = hourToSlotLabel(h);
                if (!label) continue;
                const amt = Number(t.total_documento) || 0;
                const prev = map.get(label) ?? { count: 0, sum: 0 };
                prev.count += 1;
                prev.sum += amt;
                map.set(label, prev);
            }
            const rows: any[] = [];
            for (const [label, { count, sum }] of map) {
                if (count === 0) continue;
                rows.push({
                    label,
                    cant: count,
                    media: sum / count,
                    total: sum
                });
            }
            rows.sort((a, b) => b.total - a.total);
            setTopHours(rows);

            // Calculate KPIs
            const totalSales = ticketsList.reduce((acc: number, t: any) => acc + (Number(t.total_documento) || 0), 0);
            const count = ticketsList.length;
            const avgTicket = count > 0 ? totalSales / count : 0;
            setSalesSummary({ totalSales, count, avgTicket });

        } catch (err) {
            console.error("Error fetching sales data for closing date:", err);
            toast.error("Error al cargar detalles de ventas");
        } finally {
            setSalesModalLoading(false);
        }
    };

    const cashTotal = Number(closing?.cash_counted ?? 0);
    const displayBreakdown = (closing?.breakdown ?? {}) as Record<string, any>;

    return (
        <div data-has-closing={closing ? "true" : "false"} className="flex h-full min-h-0 flex-col overflow-hidden">
            {compact ? (
                <div data-element="closing-compact" className="flex h-full min-h-0 flex-col justify-center gap-1 px-1.5 py-1 tabular-nums">
                    <div className="flex h-[15px] min-w-0 shrink-0 items-center justify-between gap-1">
                        <button type="button" onClick={() => { if (closing) setPreview({ mode: 'day', date: String(closing.closing_date).split('T')[0] }); }}
                            className="shrink-0 whitespace-nowrap text-[9px] font-bold leading-none text-white hover:text-sky-200">
                            Último cierre
                        </button>
                        <span className="inline-flex min-w-0 items-center gap-x-1.5 text-right text-[8px] text-white/65">
                            {metrics.weatherIcon && <img src={metrics.weatherIcon} alt="" title={metrics.weatherLabel ?? ''} className="h-3 w-3 shrink-0 object-contain"/>}
                            <span className="whitespace-nowrap">{closing ? dateLabel : '—'}</span>
                            {closing && (
                                <span className="shrink-0 whitespace-nowrap text-white/85"
                                    title={`${formatNumberSpanish(metrics.tickets)} tickets`}>
                                    {formatNumberSpanish(metrics.tickets)} t
                                </span>
                            )}
                        </span>
                    </div>
                    {loading ? (
                        <div className="flex min-h-0 flex-1 items-center justify-center"><LoadingSpinner size="sm" className="text-white"/></div>
                    ) : !closing ? (
                        <div className="flex min-h-0 flex-1 items-center justify-center text-[10px] text-white/65">Sin cierres registrados</div>
                    ) : (
                        <div className="flex min-h-0 flex-1 items-center justify-center">
                            {fullWidget ? (
                            <div className="grid w-full min-w-0 grid-cols-3 items-stretch gap-x-0.5 gap-y-1">
                                <button type="button" onClick={() => {
                                    setPreview({ mode: 'day', date: String(closing.closing_date).split('T')[0] });
                                }} title="Ver detalles de las ventas del cierre"
                                    data-kpi-tone="sales" className="ventas-kpi-primary flex h-full w-full min-w-0 flex-col items-center justify-center overflow-hidden rounded-md border px-1 py-0.5 text-left">
                                    <div className="flex w-fit max-w-full min-w-0 flex-col items-start text-left"><span className="block whitespace-nowrap text-[7px] leading-tight text-white/70">Ventas</span>
                                    <strong className="block whitespace-nowrap text-[clamp(8px,1.2vw,11px)] font-bold leading-tight tracking-tight text-white"
                                        title={formatCurrencySpanish(metrics.tpvSales)}>
                                        {formatCurrencySpanish(metrics.tpvSales)}
                                    </strong></div>
                                </button>
                                <div data-kpi-tone="net" className="ventas-kpi-primary flex h-full w-full min-w-0 flex-col items-center justify-center overflow-hidden rounded-md border px-1 py-0.5">
                                    <div className="flex w-fit max-w-full min-w-0 flex-col items-start text-left"><span className="block whitespace-nowrap text-[7px] leading-tight text-white/70">Venta neta</span>
                                    <strong className="block whitespace-nowrap text-[clamp(8px,1.2vw,11px)] font-bold leading-tight tracking-tight text-white"
                                        title={formatCurrencySpanish(metrics.netSales)}>
                                        {formatCurrencySpanish(metrics.netSales)}
                                    </strong></div>
                                </div>
                                <div className={cn(
                                    'flex h-full w-full min-w-0 flex-col items-center justify-center overflow-hidden rounded-md border px-1 py-0.5',
                                    compactPerformance?.date !== String(closing.closing_date).split('T')[0] || compactPerformance.percent === null
                                        ? 'border-white/15 bg-white/[0.035]'
                                        : compactPerformance.percent >= 0
                                            ? 'border-emerald-400/50 bg-emerald-500/10'
                                            : 'border-rose-400/55 bg-rose-500/15'
                                )} title="Comparación con la venta neta media de hasta 8 cierres previos del mismo día de la semana">
                                    <div className="flex w-fit max-w-full min-w-0 flex-col items-start text-left"><span className="block whitespace-nowrap text-[7px] leading-tight text-white/70">Rendimiento</span>
                                    <strong className="block whitespace-nowrap text-[clamp(8px,1.2vw,11px)] font-bold leading-tight tracking-tight text-white">
                                        {compactPerformance?.date === String(closing.closing_date).split('T')[0] && compactPerformance.percent !== null
                                            ? `${compactPerformance.percent >= 0 ? '▲' : '▼'} ${formatNumberSpanish(Math.abs(compactPerformance.percent), 1)}%`
                                            : '—'}
                                    </strong></div>
                                </div>

                                <button type="button" onClick={() => setIsCashModalOpen(true)}
                                    className="flex min-w-0 flex-col items-center justify-center rounded-md px-0.5 py-0.5 text-left hover:bg-white/10"
                                    title="Ver desglose del efectivo">
                                    <div className="flex w-fit max-w-full min-w-0 flex-col items-start text-left"><span className="block whitespace-nowrap text-[7px] leading-tight text-white/65">Efectivo</span>
                                    <strong className="block whitespace-nowrap text-[clamp(8px,1.5vw,10px)] font-semibold leading-tight text-white"
                                        title={formatCurrencySpanish(metrics.cashCounted)}>{formatCurrencySpanish(metrics.cashCounted)}</strong></div>
                                </button>
                                <div className="flex min-w-0 justify-center">
                                    <SalesLaborKpi compact plain instance="master-ultimo-cierre-mano-de-obra" {...labor}/>
                                </div>
                                <div className="flex min-w-0 flex-col items-center justify-center rounded-md px-0.5 py-0.5"
                                    title="Diferencia del arqueo de caja">
                                    <div className="flex w-fit max-w-full min-w-0 flex-col items-start text-left"><span className="block whitespace-nowrap text-[7px] leading-tight text-white/65">Diferencia</span>
                                    <strong className={cn('block whitespace-nowrap text-[clamp(8px,1.5vw,10px)] font-semibold leading-tight',
                                        Math.abs(metrics.difference) < 0.005 ? 'text-emerald-200' : 'text-amber-200')}>
                                        {formatClosingDifference(metrics.difference)}
                                    </strong></div>
                                </div>
                            </div>
                            ) : (
                            <div data-element="closing-primary-cards" className="grid h-full w-full min-w-0 grid-cols-1 items-stretch gap-1.5">
                                <button type="button" data-kpi-tone="sales" className="ventas-kpi-primary flex h-full min-w-0 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left"
                                    onClick={() => setPreview({ mode: 'day', date: String(closing.closing_date).split('T')[0] })}
                                    title="Ver detalles de las ventas del cierre">
                                    <span className="text-xs font-medium leading-tight text-white/75">Ventas</span>
                                    <strong className="max-w-full whitespace-nowrap text-[clamp(14px,1.35vw,24px)] font-bold leading-tight tracking-tight tabular-nums text-white"
                                        title={formatCurrencySpanish(metrics.tpvSales)}>{formatRoundedCurrencySpanish(metrics.tpvSales)}</strong>
                                </button>
                                <button type="button" data-kpi-tone="net" className="ventas-kpi-primary flex h-full min-w-0 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left"
                                    onClick={() => setPreview({ mode: 'day', date: String(closing.closing_date).split('T')[0] })}
                                    title="Ver detalles de la venta neta del cierre">
                                    <span className="text-xs font-medium leading-tight text-white/75">Venta neta</span>
                                    <strong className="max-w-full whitespace-nowrap text-[clamp(14px,1.35vw,24px)] font-bold leading-tight tracking-tight tabular-nums text-white"
                                        title={formatCurrencySpanish(metrics.netSales)}>{formatRoundedCurrencySpanish(metrics.netSales)}</strong>
                                </button>
                            </div>
                            )}
                        </div>
                    )}
                </div>
            ) : (
                <>
            <div data-element="header" className="flex h-8 min-h-8 shrink-0 items-center justify-between gap-2 px-2 py-0 lg:h-auto lg:min-h-0 lg:px-3 lg:pt-2">
                <Link href="/dashboard/history" className={pillClassName}>
                    Último cierre
                </Link>
                <div data-element="closing-header-facts" className="flex min-w-0 flex-wrap items-center justify-end gap-x-1.5 gap-y-0.5 text-[7px] md:text-[8px] lg:text-[10px] font-medium tabular-nums text-[var(--home-widget-ink-secondary)]">
                    {closing ? <span data-element="closing-header-date" className="shrink-0">{dateLabel}</span> : null}
                    {metrics.weatherLabel ? (
                        <span data-element="closing-header-weather" className="inline-flex shrink-0 items-center gap-1" title={metrics.weatherLabel}>
                            {metrics.weatherIcon ? (
                                <img src={metrics.weatherIcon} alt="" className="h-2.5 w-2.5 object-contain" />
                            ) : (
                                <CloudSun size={10} className="shrink-0 opacity-70" aria-hidden />
                            )}
                            <span>{metrics.weatherLabel}</span>
                        </span>
                    ) : null}
                    <span data-element="closing-header-tickets" className="shrink-0" title={metrics.avgTicket > 0 ? `${formatCurrencySpanish(metrics.avgTicket)} de ticket medio` : undefined}>
                        {metrics.tickets === 0
                            ? ' '
                            : `${formatNumberSpanish(metrics.tickets)} tickets`}
                    </span>
                    <span data-element="closing-header-avg-ticket" className="shrink-0">
                        {metrics.avgTicket === 0
                            ? ' '
                            : `${formatCurrencySpanish(metrics.avgTicket)} t medio`}
                    </span>
                </div>
            </div>
            {closing && (
                <HomeSalesMobileSummary
                    sales={formatClosingValue(metrics.tpvSales, 'tpv_sales')}
                    net={formatClosingValue(metrics.netSales, 'net_sales')}
                    date={String(closing.closing_date).split('T')[0]}
                    hours={mobileClosingSnapshot?.date === String(closing.closing_date).split('T')[0]
                        ? mobileClosingSnapshot.hours : []}
                    products={mobileClosingSnapshot?.date === String(closing.closing_date).split('T')[0]
                        ? mobileClosingSnapshot.products : []}
                    hasSales={metrics.tpvSales > 0}
                    isDayClosed
                />
            )}
            <div data-element="metrics" className="hidden min-h-0 flex-1 flex-col justify-between px-2 pb-1 pt-0 lg:flex lg:px-3 lg:pb-2 lg:pt-1">
                {closing && <HomeHourlySalesChart hours={
                    mobileClosingSnapshot?.date === String(closing.closing_date).split('T')[0]
                        ? mobileClosingSnapshot.hours : []
                }/>}
                {loading ? (
                    <div
                        className="flex flex-1 items-center justify-center"
                        role="status"
                        aria-label="Cargando último cierre"
                    >
                        <LoadingSpinner size="sm" className="text-[var(--home-widget-ink)]" />
                    </div>
                ) : !closing ? (
                    <EmptyState instance="master-ultimo-cierre-none" variant="none" title="Sin cierre" />
                ) : (
                    <div data-element="kpi-stack" className="flex flex-col gap-y-2.5 lg:gap-y-2 w-full">
                        {/* Primera fila: Ventas y Venta neta alineados matemáticamente con los midpoints de la segunda fila */}
                        <div data-element="primary-kpis" className="grid grid-cols-6 gap-x-1 w-full">
                            {/* Ventas: col-start-2 col-span-2 (centrado a 1/3 del ancho, entre Tarjeta y Efectivo) */}
                            {(() => {
                                const kpi = PRIMARY_KPIS[0];
                                const handleClick = () => {
                                    if (closing?.closing_date) {
                                        void fetchSalesData(closing.closing_date as string);
                                        setIsSalesModalOpen(true);
                                    }
                                };
                                return (
                                    <div
                                        onClick={handleClick}
                                        className="col-start-2 col-span-2 flex min-w-0 flex-col items-center justify-center text-center select-none cursor-pointer hover:opacity-80 active:scale-[0.98] transition-all relative before:absolute before:inset-0 before:-m-2 before:min-h-[var(--tactil-minimo)] before:min-w-[var(--tactil-minimo)] before:content-['']"
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                handleClick();
                                            }
                                        }}
                                    >
                                        <span className="font-bold tabular-nums leading-none text-[12px] md:text-[14px] lg:text-[20px] text-[var(--home-widget-ink)]">
                                            {kpi.format(metrics)}
                                        </span>
                                        <span className="mt-1 text-[9px] md:text-[10px] lg:text-[12px] leading-none text-[var(--home-widget-ink-secondary)]">
                                            {kpi.label}
                                        </span>
                                    </div>
                                );
                            })()}

                            {/* Venta neta: col-start-4 col-span-2 (centrado a 2/3 del ancho, entre Efectivo y Diferencia) */}
                            {(() => {
                                const kpi = PRIMARY_KPIS[1];
                                return (
                                    <div
                                        className="col-start-4 col-span-2 flex min-w-0 flex-col items-center justify-center text-center select-none"
                                    >
                                        <span className="font-bold tabular-nums leading-none text-[12px] md:text-[14px] lg:text-[20px] text-[var(--home-widget-ink)]">
                                            {kpi.format(metrics)}
                                        </span>
                                        <span className="mt-1 text-[9px] md:text-[10px] lg:text-[12px] leading-none text-[var(--home-widget-ink-secondary)]">
                                            {kpi.label}
                                        </span>
                                    </div>
                                );
                            })()}
                        </div>

                        {/* Segunda fila: Tarjeta, Efectivo, Diferencia — valor arriba, etiqueta debajo */}
                        <div data-element="secondary-kpis" className="grid grid-cols-3 gap-x-1 w-full">
                            {SECONDARY_KPIS.map((kpi) => {
                                const isClickable = kpi.label === 'Efectivo';
                                const handleClick = () => {
                                    if (kpi.label === 'Efectivo') {
                                        setIsCashModalOpen(true);
                                    }
                                };

                                return (
                                    <div
                                        key={kpi.label}
                                        onClick={isClickable ? handleClick : undefined}
                                        className={cn(
                                            "flex min-w-0 flex-col items-center justify-center text-center select-none",
                                            isClickable && "cursor-pointer hover:opacity-80 active:scale-[0.98] transition-all relative before:absolute before:inset-0 before:-m-2 before:min-h-[var(--tactil-minimo)] before:min-w-[var(--tactil-minimo)] before:content-['']"
                                        )}
                                        role={isClickable ? "button" : undefined}
                                        tabIndex={isClickable ? 0 : undefined}
                                        onKeyDown={isClickable ? (e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                handleClick();
                                            }
                                        } : undefined}
                                    >
                                        <span className="font-bold tabular-nums leading-none text-[9px] md:text-[11px] lg:text-[15px] text-[var(--home-widget-ink)]">
                                            {kpi.format(metrics)}
                                        </span>
                                        <span className="mt-0.5 text-[8px] md:text-[9px] lg:text-[11px] leading-none text-[var(--home-widget-ink-secondary)]">
                                            {kpi.label}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
                {closing && <HomeTopProducts products={
                    mobileClosingSnapshot?.date === String(closing.closing_date).split('T')[0]
                        ? mobileClosingSnapshot.products : []
                }/>}
            </div>

                </>
            )}
            {/* Modal de Desglose Monetario de Efectivo */}
            <CashBreakdownModal
                isOpen={isCashModalOpen}
                onClose={() => setIsCashModalOpen(false)}
                breakdown={displayBreakdown}
                date={closing?.closing_date as string}
                total={cashTotal}
                layer="base"
                instance="master-last-closing-cash-breakdown"
            />

            <SalesPreviewModal preview={preview} source="closing" onClose={() => setPreview(null)}/>

            {/* Modal Resumen de Ventas */}
            <Modal
                open={isSalesModalOpen}
                onClose={() => setIsSalesModalOpen(false)}
                variant="compact"
                layer="base"
                instance="master-last-closing-sales-summary"
                title="Resumen de Ventas"
                subtitle={titleDate}
                scheme="dark"
                scrollContent={true}
            >
                <div className="text-white flex flex-col min-h-full select-none">
                    <div className="p-4 flex flex-col flex-1">
                        {salesModalLoading ? (
                            <div className="flex justify-center items-center py-16 flex-1">
                                <LoadingSpinner size="lg" className="text-white" />
                            </div>
                        ) : (
                        <>
                            {/* KPIs */}
                            <div className="grid grid-cols-3 mb-3 shrink-0">
                                <div className="flex flex-col items-center justify-center text-center">
                                    <span className="text-base md:text-xl font-black tabular-nums leading-none text-white">
                                        {salesSummary.totalSales > 0 ? `${formatNumberSpanish(salesSummary.totalSales, 2)}€` : " "}
                                    </span>
                                    <span className="text-[6.5px] md:text-[8px] font-black text-white/60 uppercase tracking-widest mt-0.5">Ventas Totales</span>
                                </div>

                                <div className="flex flex-col items-center justify-center text-center border-l border-white/10">
                                    <span className="text-base md:text-xl font-black tabular-nums leading-none text-white">
                                        {salesSummary.count > 0 ? salesSummary.count : " "}
                                    </span>
                                    <span className="text-[6.5px] md:text-[8px] font-black text-white/60 uppercase tracking-widest mt-0.5">Nº Tickets</span>
                                </div>

                                <div className="flex flex-col items-center justify-center text-center border-l border-white/10 italic">
                                    <span className="text-base md:text-xl font-black tabular-nums leading-none text-white">
                                        {salesSummary.avgTicket > 0 ? `${formatNumberSpanish(salesSummary.avgTicket, 2)}€` : " "}
                                    </span>
                                    <span className="text-[6.5px] md:text-[8px] font-black text-white/60 uppercase tracking-widest mt-0.5">Ticket Medio</span>
                                </div>
                            </div>

                            {/* Horizonal Graph */}
                            {(() => {
                                const rangeData = salesChartData.slice(BUSINESS_HOURS.start, BUSINESS_HOURS.end + 1);
                                const maxMain = Math.max(...rangeData.map(d => d.total), 0);
                                const scaleMax = Math.max(maxMain, 1);
                                const hasData = maxMain > 0;
                                if (!hasData) return null;
                                const numPoints = rangeData.length;
                                const toPath = (data: { hora: number; total: number }[]) => {
                                    const pts = data.map((d, i) => {
                                        const x = (i / (numPoints - 1 || 1)) * 120;
                                        const y = 22 - (d.total / scaleMax) * 18;
                                        return `${x},${y}`;
                                    });
                                    return pts.length > 0 ? `M ${pts.join(' L ')}` : '';
                                };
                                return (
                                    <div className="w-full mb-3 shrink-0">
                                        <div className="w-full relative">
                                            <svg viewBox="0 0 120 24" className="w-full h-6 block select-none" preserveAspectRatio="none">
                                                <path
                                                    d={toPath(rangeData)}
                                                    fill="none"
                                                    stroke="white"
                                                    strokeWidth="2"
                                                    strokeLinecap="butt"
                                                    strokeLinejoin="miter"
                                                    vectorEffect="non-scaling-stroke"
                                                />
                                            </svg>
                                        </div>
                                        <div className="flex justify-between px-0 text-[8px] font-mono text-white/60 leading-none select-none pointer-events-none mt-0.5">
                                            <span>7h</span>
                                            <span>23h</span>
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="mt-3 flex min-h-0 flex-col gap-ds-4">
                                <div className="min-h-0 max-h-[min(32vh,14rem)] overflow-x-hidden overflow-y-auto overscroll-contain">
                                    {salesProducts.length === 0 ? (
                                        <p className="text-[10px] text-white/40 font-medium italic">No hay productos registrados.</p>
                                    ) : (
                                        <table className="w-full text-left border-collapse">
                                            <thead className="sticky top-0 z-[1] bg-[var(--color-envolvente-bajo)]">
                                                <tr className="border-b border-white/10 text-[8px] font-black uppercase text-white/40">
                                                    <th className="pb-1 w-[55%]">Producto</th>
                                                    <th className="pb-1 text-center w-[15%]">Cant</th>
                                                    <th className="pb-1 text-center w-[15%]">Media</th>
                                                    <th className="pb-1 text-right w-[15%]">Total</th>
                                                </tr>
                                            </thead>
                                            <tbody className="font-bold text-[10px] text-white/70">
                                                {salesProducts.map((prod, idx) => (
                                                    <tr key={idx} className="border-b border-white/5 last:border-0 hover:bg-white/5">
                                                        <td className="py-1 text-white truncate max-w-[150px]">
                                                            <span className="text-white/35 tabular-nums">{prod.rank} </span>
                                                            {prod.nombre_articulo}
                                                        </td>
                                                        <td className="py-1 text-center text-white/60 tabular-nums">
                                                            {formatNumberSpanish(Number(prod.cantidad_total), 0)}
                                                        </td>
                                                        <td className="py-1 text-center text-white/50 tabular-nums">
                                                            {formatNumberSpanish(Number(prod.precio_medio), 1)}€
                                                        </td>
                                                        <td className="py-1 text-right font-black tabular-nums text-emerald-400">
                                                            {formatNumberSpanish(Number(prod.total_ingresos), 1)}€
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>

                                <div className="min-h-0 max-h-[min(28vh,10rem)] overflow-x-hidden overflow-y-auto overscroll-contain border-t border-white/10 pt-3">
                                    {topHours.length === 0 ? (
                                        <p className="text-[10px] text-white/40 font-medium italic">No hay registros horarios.</p>
                                    ) : (
                                        <table className="w-full text-left border-collapse">
                                            <thead className="sticky top-0 z-[1] bg-[var(--color-envolvente-bajo)]">
                                                <tr className="border-b border-white/10 text-[8px] font-black uppercase text-white/40">
                                                    <th className="pb-1 w-[45%]">Horas</th>
                                                    <th className="pb-1 text-center w-[15%]">Cant</th>
                                                    <th className="pb-1 text-center w-[20%]">Media</th>
                                                    <th className="pb-1 text-right w-[20%]">Total</th>
                                                </tr>
                                            </thead>
                                            <tbody className="font-bold text-[10px] text-white/70">
                                                {topHours.map((row, idx) => (
                                                    <tr key={idx} className="border-b border-white/5 last:border-0 hover:bg-white/5">
                                                        <td className="py-1 font-mono font-bold text-white tabular-nums">
                                                            {row.label}
                                                        </td>
                                                        <td className="py-1 text-center text-white/70 tabular-nums">
                                                            {row.cant}
                                                        </td>
                                                        <td className="py-1 text-center text-white/50 tabular-nums">
                                                            {formatNumberSpanish(row.media, 1)}€
                                                        </td>
                                                        <td className="py-1 text-right font-black tabular-nums text-emerald-400">
                                                            {formatNumberSpanish(row.total, 1)}€
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            </div>
                        </>
                    )}
                    </div>
                </div>
            </Modal>
        </div>
    );
}