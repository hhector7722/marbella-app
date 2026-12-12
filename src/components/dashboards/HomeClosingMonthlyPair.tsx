'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, addMonths, endOfMonth, format, isAfter, startOfMonth, subMonths } from 'date-fns';
import { es } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { formatRoundedCurrencySpanish } from '@/lib/rounded-currency';
import { liveNetSales } from '@/lib/live-sales-net';
import { formatCurrencySpanish, formatNumberSpanish } from '@/lib/cash-closing-metrics';
import { SalesLaborKpi, useSalesLaborRatio } from './SalesLaborKpi';
import { MasterLastClosingWidget } from './MasterLastClosingWidget';
import { SalesPreviewModal, type SalesPreview } from './SalesPreviewModal';

type MonthlySnapshot = {
    key: string;
    sales: number;
    net: number | null;
    tickets: number;
    daily: number | null;
    salesDays: number;
    closingRevision: string | null;
    previousSales: number | null;
    previousMonthLabel: string;
    comparisonDays: number;
    monthChange: number | null;
};

function MonthlyMetric({ label, value, tone, title }: {
    label: string;
    value: string;
    tone: 'sales' | 'net';
    title?: string;
}) {
    return (
        <div data-metric={tone} data-kpi-tone={tone} title={title}
            className="ventas-kpi-primary flex h-full w-full min-w-0 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left">
            <span className="text-xs font-medium leading-tight text-white/75">{label}</span>
            <strong className="max-w-full whitespace-nowrap text-[clamp(14px,1.35vw,24px)] font-bold leading-tight tracking-tight tabular-nums text-white" title={value}>
                {value}
            </strong>
        </div>
    );
}

function MasterFullMonthlyMetric({ label, value, tone, title, trend }: {
    label: string;
    value: string;
    tone?: 'sales' | 'net' | 'trend';
    title?: string;
    trend?: number | null;
}) {
    return (
        <div data-metric={tone ?? 'plain'} data-kpi-tone={tone === 'sales' || tone === 'net' ? tone : undefined} title={title}
            className={'flex h-fit w-fit max-w-full min-w-0 flex-col items-start justify-center rounded-md text-left ' +
                (tone === 'sales' || tone === 'net' ? 'ventas-kpi-primary ' : '') +
                (tone ? 'min-w-[74px] px-2 py-0.5 ' : 'px-1 py-0.5 ') + (
                tone === 'sales' ? 'border'
                    : tone === 'net' ? 'border'
                    : tone === 'trend' ? (trend == null
                        ? 'border border-white/20 bg-white/[0.035]'
                        : trend >= 0 ? 'border border-emerald-400/50 bg-emerald-500/10'
                            : 'border border-rose-400/55 bg-rose-500/15') : '')}>
            <div data-element="monthly-metric-content" className="flex w-fit max-w-full min-w-0 flex-col items-start justify-center text-left">
                <span className={'block whitespace-nowrap leading-tight text-white/65 ' + 'text-[7px]'}>{label}</span>
                <strong className={'block whitespace-nowrap leading-tight tracking-tight ' +
                    (trend == null ? 'text-white ' : trend >= 0 ? 'text-emerald-200 ' : 'text-rose-200 ') +
                    (tone ? 'text-[clamp(8px,1.2vw,10px)] font-bold' : 'text-[clamp(8px,1.4vw,10px)] font-semibold')}
                    title={value}>{value}</strong>
            </div>
        </div>
    );
}


function HomeMonthlySalesWidget({ fullWidget = false }: { fullWidget?: boolean }) {
    const [preview, setPreview] = useState<SalesPreview | null>(null);
    const supabase = useMemo(() => createClient(), []);
    const [month, setMonth] = useState(() => startOfMonth(new Date()));
    // El cambio automático solo se aplica al mes inicial, nunca a una fecha
    // elegida expresamente con las flechas del widget.
    const manualMonthSelectionRef = useRef(false);
    // El comparativo es histórico: no necesita releerse cada 90 s.
    const comparisonCacheRef = useRef(new Map<string, { totalSales: number | null; expiresAt: number }>());
    // No lanzar la misma batería de consultas si aún hay una pendiente.
    const inFlightKeyRef = useRef<string | null>(null);
    const [snapshot, setSnapshot] = useState<MonthlySnapshot | null>(null);
    const [errorKey, setErrorKey] = useState<string | null>(null);
    const monthStart = format(startOfMonth(month), 'yyyy-MM-dd');
    const monthEnd = format(endOfMonth(month), 'yyyy-MM-dd');
    const key = monthStart + ':' + monthEnd;
    const today = format(new Date(), 'yyyy-MM-dd');
    const isCurrentMonth = format(month, 'yyyy-MM') === today.slice(0, 7);
    // Agosto es mes de cierre: en septiembre la referencia válida es julio.
    const comparisonMonth = month.getMonth() === 8 ? subMonths(month, 2) : subMonths(month, 1);
    const comparisonStart = format(startOfMonth(comparisonMonth), 'yyyy-MM-dd');
    // Comparación justa: exactamente los mismos días desde el día 1.
    // El mes actual se cuenta hasta hoy; en meses cerrados, hasta el
    // mínimo entre los días del mes mostrado y el de referencia.
    const elapsedDays = isCurrentMonth ? new Date().getDate() : endOfMonth(month).getDate();
    const comparisonDays = Math.min(elapsedDays, endOfMonth(comparisonMonth).getDate());
    const matchingCurrentEnd = format(addDays(startOfMonth(month), comparisonDays - 1), 'yyyy-MM-dd');
    const comparisonEnd = format(addDays(startOfMonth(comparisonMonth), comparisonDays - 1), 'yyyy-MM-dd');
    const comparisonLabel = format(comparisonMonth, 'MMMM yyyy', { locale: es });
    const visible = snapshot?.key === key ? snapshot : null;
    const failed = errorKey === key;
    const labor = useSalesLaborRatio(fullWidget && visible?.closingRevision ? monthStart : undefined, monthEnd, visible?.closingRevision ?? undefined);

    const refresh = useCallback(async (signal?: AbortSignal) => {
        if (signal?.aborted || inFlightKeyRef.current === key) return;
        inFlightKeyRef.current = key;
        try {
        const comparisonKey = comparisonStart + ':' + comparisonEnd;
        const cachedComparison = comparisonCacheRef.current.get(comparisonKey);
        const useCachedComparison = Boolean(cachedComparison && cachedComparison.expiresAt > Date.now());
        // Reutilizar las mismas fuentes que el resumen mensual de /dashboard/ventas.
        // La RPC contiene todas las facturas del periodo, independientemente del cierre.
        const [ticketsResult, closingsResult, comparisonResult, matchingCurrentResult, todayResult] = await Promise.all([
            supabase.rpc('get_ventas_crossfilter', {
                p_start_date: monthStart, p_end_date: monthEnd, p_limit: 1,
            }),
            supabase.from('cash_closings')
                .select('id,closing_date,closed_at,tpv_sales,net_sales')
                .gte('closing_date', monthStart).lte('closing_date', monthEnd)
                .order('closed_at', { ascending: true }),
            useCachedComparison ? Promise.resolve(null) : supabase.rpc('get_ventas_crossfilter', {
                p_start_date: comparisonStart, p_end_date: comparisonEnd, p_limit: 1,
            }),
            matchingCurrentEnd === monthEnd ? Promise.resolve(null) :
                supabase.rpc('get_ventas_crossfilter', {
                    p_start_date: monthStart, p_end_date: matchingCurrentEnd, p_limit: 1,
                }),
            isCurrentMonth ? supabase.rpc('get_ventas_crossfilter', {
                p_start_date: today, p_end_date: today, p_limit: 1,
            }) : Promise.resolve(null),
        ]);
        if (signal?.aborted) return;
        if (ticketsResult.error) {
            console.warn('No se pudieron cargar las ventas mensuales', ticketsResult.error);
            setErrorKey(key);
            return;
        }
        const summary = (ticketsResult.data as { summary?: { totalSales?: number; count?: number } } | null)?.summary;
        if (!summary) {
            setErrorKey(key);
            return;
        }
        const sales = Number(summary.totalSales ?? 0);
        if (isCurrentMonth && sales === 0 && !manualMonthSelectionRef.current) {
            // Al empezar un mes sin ventas, enseñar el anterior en lugar de 0 €.
            // No hacerlo ante un error de consulta ni al navegar manualmente.
            setMonth(value => subMonths(value, 1));
            return;
        }
        const previousRaw = comparisonResult === null
            ? cachedComparison?.totalSales
            : comparisonResult.error ? null
                : (comparisonResult.data as { summary?: { totalSales?: number } } | null)?.summary?.totalSales;
        if (comparisonResult !== null && !comparisonResult.error) {
            comparisonCacheRef.current.set(comparisonKey, {
                totalSales: previousRaw == null ? null : Number(previousRaw),
                expiresAt: Date.now() + 300_000,
            });
        }
        const previousSales = previousRaw != null && Number(previousRaw) > 0
            ? Number(previousRaw) : null;
        const matchingSalesRaw = matchingCurrentResult === null
            ? sales
            : !matchingCurrentResult.error
                ? (matchingCurrentResult.data as { summary?: { totalSales?: number } } | null)?.summary?.totalSales
                : null;
        const matchingSales = matchingSalesRaw == null ? null : Number(matchingSalesRaw);
        const monthChange = previousSales !== null && matchingSales !== null
            ? (matchingSales - previousSales) / previousSales * 100 : null;
        const tickets = Number(summary.count ?? 0);
        // Un cierre por día; nunca duplicar cierres si un día se reabre.
        const unique = new Map<string, { tpv_sales: number; net_sales: number }>();
        for (const c of closingsResult.data ?? []) {
            unique.set(String(c.closing_date), {
                tpv_sales: Number(c.tpv_sales ?? 0),
                net_sales: Number(c.net_sales ?? 0),
            });
        }
        // Si hoy ya tiene cierre, conservar el dato oficial y no duplicar el día.
        const needsToday = isCurrentMonth && !unique.has(today);
        const todaySummary = todayResult?.error ? null :
            (todayResult?.data as { summary?: { totalSales?: number } } | null)?.summary;
        const todayGross = needsToday ? Number(todaySummary?.totalSales ?? NaN) : 0;
        const complete = !closingsResult.error && Number.isFinite(todayGross);
        const positiveDays = [...unique.values()].filter(item => item.tpv_sales > 0);
        const salesDays = positiveDays.length + (todayGross > 0 ? 1 : 0);
        const closedSales = positiveDays.reduce((sum, item) => sum + item.tpv_sales, 0);
        setSnapshot({
            key, sales, net: complete ?
                [...unique.values()].reduce((sum, item) => sum + item.net_sales, 0) + liveNetSales(todayGross) : null,
            tickets,
            daily: complete && salesDays ? (closedSales + Math.max(0, todayGross)) / salesDays : null,
            salesDays,
            closingRevision: closingsResult.error || !closingsResult.data?.length ? null :
                JSON.stringify(closingsResult.data.map(c => [c.id, c.closing_date, c.closed_at, c.net_sales])),
            previousSales,
            previousMonthLabel: comparisonLabel,
            comparisonDays,
            monthChange,
        });
        setErrorKey(null);
        } finally {
            if (inFlightKeyRef.current === key) inFlightKeyRef.current = null;
        }
    }, [supabase, monthStart, monthEnd, comparisonStart, comparisonEnd, matchingCurrentEnd, comparisonLabel, comparisonDays, key, isCurrentMonth, today]);

    useEffect(() => {
        const controller = new AbortController();
        // No consultar ventas de forma periódica mientras la pestaña está oculta.
        const refreshVisible = () => {
            if (document.visibilityState === 'visible') void refresh(controller.signal);
        };
        const initial = window.setTimeout(refreshVisible, 0);
        const onVisibility = () => { if (document.visibilityState === 'visible') refreshVisible(); };
        document.addEventListener('visibilitychange', onVisibility);
        const interval = isCurrentMonth ? window.setInterval(refreshVisible, 90_000) : null;
        return () => {
            controller.abort();
            window.clearTimeout(initial);
            if (interval !== null) window.clearInterval(interval);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [refresh, isCurrentMonth]);

    return (
        <>
        <section data-element="monthly-half" onClick={(event) => {
            if (!event.currentTarget.contains(event.target as Node) || (event.target as HTMLElement).closest('button')) return;
            setPreview({ mode: 'month', date: format(month, 'yyyy-MM-dd') });
        }}
            className="flex h-full min-h-0 min-w-0 flex-col justify-center gap-1 px-1.5 py-1 text-white tabular-nums"
            aria-label="Resumen mensual de ventas">
            <div className="flex h-[15px] shrink-0 items-center justify-center gap-0.5">
                <span data-element="monthly-widget-title" className="hidden text-center text-white">Ventas mensuales</span>
                <button type="button" aria-label="Mes anterior" title="Mes anterior"
                    onClick={() => {
                        manualMonthSelectionRef.current = true;
                        setMonth(value => subMonths(value, 1));
                    }}
                    className="shrink-0 rounded p-0.5 text-white/75 hover:bg-white/10"><ChevronLeft size={12}/></button>
                <span className="whitespace-nowrap text-center text-[10px] font-bold capitalize leading-none text-white">
                    {format(month, 'MMMM yyyy', { locale: es })}
                </span>
                <button type="button" aria-label="Mes siguiente" title="Mes siguiente"
                    disabled={isCurrentMonth || isAfter(addMonths(month, 1), startOfMonth(new Date()))}
                    onClick={() => {
                        manualMonthSelectionRef.current = true;
                        setMonth(value => addMonths(value, 1));
                    }}
                    className="shrink-0 rounded p-0.5 text-white/75 hover:bg-white/10 disabled:opacity-25"><ChevronRight size={12}/></button>
            </div>
            {!visible && !failed ? (
                <p role="status" className="flex flex-1 items-center justify-center text-[10px] text-white/65">Cargando mes…</p>
            ) : !visible && failed ? (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1">
                    <span className="text-[10px] text-amber-200">Error al cargar el mes</span>
                    <button type="button" onClick={() => void refresh()} className="text-[10px] underline">Reintentar</button>
                </div>
            ) : visible ? (
                <div className="flex min-h-0 flex-1 items-center justify-center">
                    {fullWidget ? (
                    <div className="grid w-full min-w-0 grid-cols-6 items-center gap-x-1 gap-y-1.5 text-left">
                        <div className="col-span-3 flex min-w-0 justify-center">
                            <MasterFullMonthlyMetric label="Ventas" value={formatCurrencySpanish(visible.sales)} tone="sales"/>
                        </div>
                        <div className="col-span-3 flex min-w-0 justify-center">
                            <MasterFullMonthlyMetric label="Venta neta" value={visible.net === null ? '—' : formatCurrencySpanish(visible.net)}
                                tone="net" title="Ventas netas de los cierres registrados más el neto provisional de hoy si no tiene cierre."/>
                        </div>
                        <div data-element="monthly-comparison" className="hidden min-w-0 justify-center lg:flex"
                            title={visible.previousSales === null
                                ? 'Sin datos del mes de referencia'
                                : `Del día 1 al ${visible.comparisonDays}: ${visible.previousMonthLabel} (${formatCurrencySpanish(visible.previousSales)}) frente al mismo periodo del mes seleccionado`}>
                            <MasterFullMonthlyMetric label="Mes anterior"
                                value={visible.monthChange === null ? '—'
                                    : `${visible.monthChange >= 0 ? '▲' : '▼'} ${formatNumberSpanish(Math.abs(visible.monthChange), 1)}%`}
                                title={`Comparación del día 1 al ${visible.comparisonDays} con ${visible.previousMonthLabel}`}
                                tone="trend" trend={visible.monthChange}/>
                        </div>
                        <div data-element="monthly-secondary-metric" className="col-span-2 flex min-w-0 justify-center">
                            <MasterFullMonthlyMetric label="Media" value={visible.daily === null ? '—' : formatCurrencySpanish(visible.daily)}
                                title={`Media de ventas entre los ${visible.salesDays} días con ventas positivas, incluido hoy sin cierre`}/>
                        </div>
                        <div data-element="monthly-secondary-metric" className="col-span-2 flex min-w-0 justify-center">
                            <MasterFullMonthlyMetric label="Tickets" value={formatNumberSpanish(visible.tickets)}/>
                        </div>
                        <div data-element="monthly-secondary-metric" className="col-span-2 flex min-w-0 justify-center">
                            <SalesLaborKpi compact plain instance="master-ventas-mensuales-mano-de-obra" {...labor}/>
                        </div>
                    </div>
                    ) : (
                    <div data-element="monthly-primary-cards" className="grid h-full w-full min-w-0 grid-cols-1 items-stretch gap-1.5">
                        <MonthlyMetric label="Ventas" value={formatRoundedCurrencySpanish(visible.sales)} tone="sales"/>
                        <MonthlyMetric label="Venta neta" value={visible.net === null ? '—' : formatRoundedCurrencySpanish(visible.net)}
                            tone="net" title="Ventas netas de los cierres registrados más el neto provisional de hoy si no tiene cierre."/>
                    </div>
                    )}
                </div>
            ) : null}
        </section>
        <SalesPreviewModal preview={preview} source="monthly" onClose={() => setPreview(null)}/>
        </>
    );
}

/** Un solo hueco de HomeScreen, dividido en dos tarjetas iguales: no desplaza horarios ni accesos. */
export function HomeClosingMonthlyPair({ fullWidget = false }: { fullWidget?: boolean }) {
    return (
        <div data-element="home-closing-monthly-pair" data-master-full={fullWidget ? 'true' : undefined} className="grid h-full min-h-0 w-full grid-cols-2 gap-2">
            <section data-element="closing-half" className="min-h-0 min-w-0 overflow-hidden">
                <MasterLastClosingWidget compact fullWidget={fullWidget}/>
            </section>
            <div data-element="monthly-container" className="min-h-0 min-w-0 overflow-hidden">
                <HomeMonthlySalesWidget fullWidget={fullWidget}/>
            </div>
        </div>
    );
}
