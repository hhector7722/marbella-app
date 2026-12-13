'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { addDays, format, isToday, subDays } from 'date-fns';
import { es } from 'date-fns/locale';
import { createClient } from '@/utils/supabase/client';
import { cn, getBusinessHourFromTicket } from '@/lib/utils';
import { BUSINESS_HOURS } from '@/lib/constants';
import PremiumCountUp from '@/components/ui/PremiumCountUp';
import LiveClock from '@/components/ui/LiveClock';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { randomId } from '@/lib/random-id';
import { MiniMonthCalendar } from '@/components/time/MiniMonthCalendar';
import { Surface } from '@/components/ui/Surface';
import { KpiStat } from '@/components/ui/KpiStat';
import { useTrackModalApply } from '@/hooks/useTrackModalApply';
import { formatYmdShort } from '@/lib/usage/modal-apply';
import { formatCurrencySpanish, formatNumberSpanish } from '@/lib/cash-closing-metrics';
import { liveNetSales } from '@/lib/live-sales-net';
import { SalesPreviewModal, type SalesPreview } from './SalesPreviewModal';
import { HomeSalesMobileSummary, type HomeWidgetTopProduct } from './HomeSalesMobileSummary';
import { HomeTopProducts } from './HomeSalesWidgetDetails';
import visualStyles from './DashboardVentasVisualAdjustments.module.css';

function hourToSlotLabel(h: number): string | null {
    if (h >= 7 && h <= 22) {
        const start = `${String(h).padStart(2, '0')}:00`;
        const end = `${String(h + 1).padStart(2, '0')}:00`;
        return `${start} - ${end}`;
    }
    if (h === 23) return '23:00 - 24:00';
    return null;
}

export type DashboardVentasInitialData = {
    liveTickets?: { total: number; count: number };
    salesChartData?: { hora: number; total: number }[];
};

type DashboardVentasSectionProps = {
    initialData?: DashboardVentasInitialData;
    fullWidget?: boolean;
};

export default function DashboardVentasSection({ initialData, fullWidget = false }: DashboardVentasSectionProps) {
    const [salesPreview, setSalesPreview] = useState<SalesPreview | null>(null);
    const supabase = useMemo(() => createClient(), []);

    const [liveTickets, setLiveTickets] = useState(initialData?.liveTickets || { total: 0, count: 0 });
    const [salesChartData, setSalesChartData] = useState<{ hora: number; total: number }[]>(
        initialData?.salesChartData || Array.from({ length: 24 }, (_, h) => ({ hora: h, total: 0 }))
    );
    const [salesTickets, setSalesTickets] = useState<any[]>([]);
    const [salesViewDate, setSalesViewDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
    const [salesClosure, setSalesClosure] = useState<{ date: string; closed: boolean } | null>(null);
    // Solo presentación: reutiliza la conexión y las lecturas que ya existen.
    const [salesRealtimeConnected, setSalesRealtimeConnected] = useState(false);
    const [salesLiveFreshness, setSalesLiveFreshness] = useState<{ date: string; at: number } | null>(
        () => initialData?.liveTickets != null && initialData?.salesChartData != null
            ? { date: format(new Date(), 'yyyy-MM-dd'), at: Date.now() } : null
    );
    const salesWidgetContentRef = useRef<HTMLDivElement>(null);
    const previousLiveAmountRef = useRef<{ date: string; total: number; active: boolean } | null>(null);

    // Dos reconciliaciones fallidas consecutivas desactivan el directo.
    // Una jornada tranquila sigue en directo si las lecturas tienen éxito.
    useEffect(() => {
        if (!salesLiveFreshness) return;
        const expiry = salesLiveFreshness.at + 130_000;
        const expire = () => {
            if (Date.now() >= expiry) {
                setSalesLiveFreshness(current => current === salesLiveFreshness ? null : current);
            }
        };
        const timeout = window.setTimeout(expire, Math.max(0, expiry - Date.now()));
        window.addEventListener('focus', expire);
        document.addEventListener('visibilitychange', expire);
        return () => {
            window.clearTimeout(timeout);
            window.removeEventListener('focus', expire);
            document.removeEventListener('visibilitychange', expire);
        };
    }, [salesLiveFreshness]);
    const salesViewDateRef = useRef(salesViewDate);
    const initialLoadDoneRef = useRef(false);
    const hourlyFetchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [isSalesDateModalOpen, setIsSalesDateModalOpen] = useState(false);
    const trackVentasDate = useTrackModalApply('dashboard-ventas-date', 'Selector de fecha ventas');
    const [salesCalendarBaseDate, setSalesCalendarBaseDate] = useState(() => new Date());
    const [selectedChartHour, setSelectedChartHour] = useState<number | null>(null);
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const tooltipRef = useRef<HTMLDivElement>(null);
    const [salesLoading, setSalesLoading] = useState(
        !(initialData?.liveTickets != null && initialData?.salesChartData != null)
    );
    const [filterHourRange, setFilterHourRange] = useState<{ start: number; end: number } | null>(null);

    // Sales Summary Modal states
    const [isSalesSummaryModalOpen, setIsSalesSummaryModalOpen] = useState(false);
    const [salesSummaryLoading, setSalesSummaryLoading] = useState(false);
    const [salesProducts, setSalesProducts] = useState<any[]>([]);
    const [topHours, setTopHours] = useState<any[]>([]);
    // La tarjeta solo conserva los tres productos visibles de la fecha exacta.
    // El ranking completo se solicita únicamente desde el modal de detalle.
    const [productSnapshot, setProductSnapshot] = useState<{ date: string; items: HomeWidgetTopProduct[] } | null>(null);
    const productCacheRef = useRef<Map<string, HomeWidgetTopProduct[]>>(new Map());
    const [productRequest, setProductRequest] = useState<{ date: string; loading: boolean; error: boolean } | null>(null);
    const [productRefresh, setProductRefresh] = useState(0);
    const mobileTopProducts = productSnapshot?.date === salesViewDate
        ? productSnapshot.items : productCacheRef.current.get(salesViewDate) ?? [];

    // El cierre puede registrarse hoy: no basta con comprobar la fecha.
    // Evita destacar una franja como "en curso" tras el cierre de caja.
    useEffect(() => {
        let active = true;
        const checkClosed = async () => {
            const { data, error } = await supabase.from('cash_closings')
                .select('closing_date')
                .eq('closing_date', salesViewDate)
                .limit(1)
                .maybeSingle();
            if (!active) return;
            if (error) {
                console.warn('No se pudo comprobar el cierre de ventas:', error);
                return;
            }
            setSalesClosure({ date: salesViewDate, closed: Boolean(data) });
        };
        void checkClosed();
        const channel = supabase
            .channel(`home:sales-closing:${randomId()}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_closings' }, () => {
                void checkClosed();
            }).subscribe();
        return () => {
            active = false;
            void supabase.removeChannel(channel);
        };
    }, [supabase, salesViewDate]);

    const titleDate = useMemo(() => {
        const [y, m, d] = salesViewDate.split('-').map(Number);
        const dateObj = new Date(y, (m || 1) - 1, d || 1);
        return isNaN(dateObj.getTime()) ? "Fecha Inválida" : format(dateObj, 'eeee d MMM', { locale: es });
    }, [salesViewDate]);

    const fetchSalesSummaryData = async () => {
        setSalesSummaryLoading(true);
        try {
            const { data: productsData, error: productsError } = await supabase.rpc('get_product_sales_ranking', {
                p_start_date: salesViewDate,
                p_end_date: salesViewDate,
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

            // Tickets del día para el ranking horario
            const { data: ticketsData, error: ticketsError } = await supabase
                .from('tickets_marbella')
                .select('hora_cierre, total_documento, fecha')
                .eq('fecha', salesViewDate);

            if (ticketsError) {
                console.error("Error fetching tickets:", ticketsError);
            }

            const ticketsList = ticketsData || [];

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

        } catch (err) {
            console.error("Error fetching sales summary data:", err);
        } finally {
            setSalesSummaryLoading(false);
        }
    };

    const getTicketHour = (ticket: { hora_cierre?: string; fecha?: string }): number =>
        getBusinessHourFromTicket(ticket);

    const fetchHourlySales = async (targetDate?: string) => {
        const dateStr = targetDate ?? format(new Date(), 'yyyy-MM-dd');
        try {
            const { data, error } = await supabase.rpc('get_hourly_sales', {
                p_start_date: dateStr,
                p_end_date: dateStr,
            });
            if (!error && data && data.length > 0) {
                const hourly = Array.from({ length: 24 }, (_, h) => ({ hora: h, total: 0 }));
                data.forEach((r: { hora: number; total: number }) => {
                    const h = Number(r.hora);
                    if (h >= 0 && h < 24) hourly[h] = { hora: h, total: Number(r.total) || 0 };
                });
                if (salesViewDateRef.current === dateStr) setSalesChartData(hourly);
                return;
            }
            const { data: tickets } = await supabase
                .from('tickets_marbella')
                .select('hora_cierre, fecha, total_documento')
                .eq('fecha', dateStr);
            const hourly = Array.from({ length: 24 }, (_, h) => ({ hora: h, total: 0 }));
            (tickets || []).forEach((t: { hora_cierre?: string; fecha?: string; total_documento?: number }) => {
                const hour = getBusinessHourFromTicket(t);
                hourly[hour].total += Number(t.total_documento) || 0;
            });
            if (salesViewDateRef.current === dateStr) setSalesChartData(hourly);
        } catch {
            if (salesViewDateRef.current === dateStr) {
                setSalesChartData(Array.from({ length: 24 }, (_, h) => ({ hora: h, total: 0 })));
            }
        }
    };

    const fetchSalesForDate = async (dateStr: string) => {
        setSalesLoading(true);
        try {
            await fetchHourlySales(dateStr);
            try {
                const { data: salesStats, error: salesStatsError } = await supabase.rpc('get_daily_sales_stats', { target_date: dateStr });
                if (salesViewDateRef.current === dateStr) {
                    setLiveTickets({
                        total: Number(salesStats?.total_ventas ?? 0),
                        count: Number(salesStats?.recuento_tickets ?? 0),
                    });
                    if (!salesStatsError && dateStr === format(new Date(), 'yyyy-MM-dd')) {
                        setSalesLiveFreshness({ date: dateStr, at: Date.now() });
                    }
                }
            } catch {
                if (salesViewDateRef.current === dateStr) {
                    setLiveTickets({ total: 0, count: 0 });
                }
            }
        } finally {
            if (salesViewDateRef.current === dateStr) setSalesLoading(false);
        }
    };

    useEffect(() => {
        // Reconciliar la franja en curso, incluso si se pierde algún evento
        // realtime. También mantiene al día la gráfica sin cambiar de fecha.
        const dayCheckInterval = setInterval(() => {
            const nowStr = format(new Date(), 'yyyy-MM-dd');
            if (salesViewDateRef.current !== nowStr) return;
            void fetchHourlySales(nowStr);
            setProductRefresh(value => value + 1);
            void supabase.rpc('get_daily_sales_stats', { target_date: nowStr })
                .then(({ data, error }) => {
                    if (error || salesViewDateRef.current !== nowStr) return;
                    setLiveTickets({
                        total: Number(data?.total_ventas ?? 0),
                        count: Number(data?.recuento_tickets ?? 0),
                    });
                    setSalesLiveFreshness({ date: nowStr, at: Date.now() });
                });
        }, 60_000);
        // Nombre único: reutilizar el mismo topic tras subscribe() (Strict Mode / remount)
        // lanza "cannot add postgres_changes callbacks ... after subscribe()".
        const channelName = `realtime_tickets_dashboard:${randomId()}`;
        let channelActive = true;
        const channel = supabase
            .channel(channelName)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'tickets_marbella',
                },
                (payload: any) => {
                    const todayStr = format(new Date(), 'yyyy-MM-dd');
                    if (salesViewDateRef.current !== todayStr) return;
                    const rawFecha = payload.new?.fecha as string | Date | undefined;
                    const ticketFecha = rawFecha == null ? '' : String(rawFecha).split('T')[0];
                    if (ticketFecha !== todayStr) return;
                    setSalesLiveFreshness({ date: todayStr, at: Date.now() });
                    const newTotal = Number(payload.new.total_documento) || 0;
                    setLiveTickets((prev) => ({
                        total: prev.total + newTotal,
                        count: prev.count + (newTotal > 0 ? 1 : newTotal < 0 ? -1 : 0),
                    }));
                    if (hourlyFetchDebounceRef.current) {
                        clearTimeout(hourlyFetchDebounceRef.current);
                    }
                    hourlyFetchDebounceRef.current = setTimeout(() => {
                        void fetchHourlySales(todayStr);
                        setProductRefresh(value => value + 1);
                        hourlyFetchDebounceRef.current = null;
                    }, 300);
                }
            )
            .subscribe(status => {
                if (channelActive) setSalesRealtimeConnected(status === 'SUBSCRIBED');
            });

        return () => {
            channelActive = false;
            void supabase.removeChannel(channel);
            clearInterval(dayCheckInterval);
            if (hourlyFetchDebounceRef.current) {
                clearTimeout(hourlyFetchDebounceRef.current);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- suscripción única al montar
    }, [supabase]);

    // En la vista inicial, si hoy todavía no hay ventas, presentar el último
    // día con actividad real. No sustituir por ceros una jornada anterior.
    useEffect(() => {
        const today = format(new Date(), 'yyyy-MM-dd');
        if (salesViewDate !== today) return;
        let active = true;

        const selectLastSalesDay = async () => {
            const { data: stats, error: statsError } = await supabase.rpc(
                'get_daily_sales_stats', { target_date: today }
            );
            if (!active || statsError || Number(stats?.total_ventas ?? 0) > 0) return;

            const { data: previous, error } = await supabase
                .from('tickets_marbella')
                .select('fecha')
                .lt('fecha', today)
                .gt('total_documento', 0)
                .order('fecha', { ascending: false })
                .limit(1)
                .maybeSingle();
            if (!active || error || !previous?.fecha) return;
            const lastDate = String(previous.fecha).split('T')[0];
            if (salesViewDateRef.current === today && lastDate < today) {
                setSalesViewDate(lastDate);
            }
        };
        void selectLastSalesDay();
        return () => { active = false; };
    }, [salesViewDate, supabase]);

    salesViewDateRef.current = salesViewDate;

    // La consulta trae como máximo tres productos, ordenados por facturación.
    // Respuestas, caché y estado de carga tienen fecha: al cambiar de día no
    // aparecen datos antiguos ni se deja el ranking vacío por una petición lenta.
    useEffect(() => {
        const requestDate = salesViewDate;
        let active = true;
        const cached = productCacheRef.current.get(requestDate);
        if (cached) setProductSnapshot({ date: requestDate, items: cached });
        setProductRequest({ date: requestDate, loading: true, error: false });

        const load = async () => {
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    const query = supabase.rpc('get_product_sales_ranking', {
                        p_start_date: requestDate, p_end_date: requestDate,
                        p_start_time: null, p_end_time: null,
                    });
                    const { data, error } = attempt === 0
                        ? await query.order('total_ingresos', { ascending: false }).limit(3)
                        : await query.limit(3);
                    if (!active || salesViewDateRef.current !== requestDate) return;
                    if (error) {
                        console.warn('Ranking breve del widget de ventas:', error);
                        continue;
                    }
                    const items = ((data ?? []) as {
                        nombre_articulo: string; cantidad_total: number; total_ingresos: number;
                    }[]).map(item => ({
                        name: String(item.nombre_articulo ?? 'Producto'),
                        quantity: Number(item.cantidad_total ?? 0),
                        revenue: Number(item.total_ingresos ?? 0),
                    }));
                    productCacheRef.current.set(requestDate, items);
                    setProductSnapshot({ date: requestDate, items });
                    setProductRequest({ date: requestDate, loading: false, error: false });
                    return;
                } catch (error) {
                    if (!active || salesViewDateRef.current !== requestDate) return;
                    console.warn('Reintentando el top 3 del widget:', error);
                }
            }
            if (active && salesViewDateRef.current === requestDate) {
                setProductRequest({ date: requestDate, loading: false, error: true });
            }
        };
        void load();
        return () => { active = false; };
    }, [salesViewDate, productRefresh, supabase]);

    useEffect(() => {
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const hasInitialTodayData =
            salesViewDate === todayStr &&
            initialData?.liveTickets != null &&
            initialData?.salesChartData != null;

        if (hasInitialTodayData && !initialLoadDoneRef.current) {
            initialLoadDoneRef.current = true;
            return;
        }

        void fetchSalesForDate(salesViewDate);
    }, [salesViewDate]);

    useEffect(() => {
        if (selectedChartHour === null) return;
        const handleClickOutside = (e: MouseEvent | TouchEvent) => {
            const chartEl = chartContainerRef.current;
            const tooltipEl = tooltipRef.current;
            const target = e.target as Node;
            if (chartEl?.contains(target) || tooltipEl?.contains(target)) return;
            setSelectedChartHour(null);
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside, { passive: true });
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [selectedChartHour]);

    useEffect(() => {
        if (filterHourRange === null) return;
        let cancelled = false;
        supabase
            .from('tickets_marbella')
            .select('numero_documento, fecha, hora_cierre, total_documento')
            .eq('fecha', salesViewDate)
            .order('fecha', { ascending: false })
            .order('hora_cierre', { ascending: false })
            .limit(100)
            .then(({ data, error }) => {
                if (!cancelled) {
                    if (error) {
                        console.warn('Error fetching sales tickets:', error);
                        setSalesTickets([]);
                    } else {
                        setSalesTickets(data || []);
                    }
                }
            });
        return () => {
            cancelled = true;
        };
    }, [salesViewDate, filterHourRange, supabase]);

    const displayTickets =
        filterHourRange === null
            ? salesTickets
            : salesTickets.filter((t) => {
                  const h = getTicketHour(t);
                  const lo = Math.min(filterHourRange.start, filterHourRange.end);
                  const hi = Math.max(filterHourRange.start, filterHourRange.end);
                  return h >= lo && h <= hi;
              });

    const displaySummary =
        filterHourRange === null
            ? liveTickets
            : {
                  total: displayTickets.reduce((s, t) => s + (Number(t.total_documento) || 0), 0),
                  count: displayTickets.length,
              };

    const salesLive = salesRealtimeConnected
        && salesViewDate === format(new Date(), 'yyyy-MM-dd')
        && salesClosure?.date === salesViewDate && salesClosure.closed === false
        && salesLiveFreshness?.date === salesViewDate
        && !salesLoading && filterHourRange === null;

    useEffect(() => {
        const previous = previousLiveAmountRef.current;
        previousLiveAmountRef.current = { date: salesViewDate, total: displaySummary.total, active: salesLive };
        if (!salesLive || !previous?.active || previous.date !== salesViewDate
            || previous.total === displaySummary.total
            || !window.matchMedia('(max-width: 1023px)').matches
            || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        const kpis = salesWidgetContentRef.current?.querySelectorAll<HTMLElement>(
            '[data-element="mobile-sales-kpis"] > div'
        );
        const animations: Animation[] = [];
        kpis?.forEach(card => {
            const amount = card.querySelector('strong');
            if (typeof card.animate !== 'function') return;
            animations.push(card.animate(
                [{ filter: 'brightness(1.23)' }, { filter: 'brightness(1)' }],
                { duration: 620, easing: 'ease-out' }
            ));
            if (amount) animations.push(amount.animate(
                [{ opacity: 0.65, transform: 'translateY(2px)' }, { opacity: 1, transform: 'translateY(0)' }],
                { duration: 300, easing: 'ease-out' }
            ));
        });
        return () => animations.forEach(animation => animation.cancel());
    }, [salesLive, salesViewDate, displaySummary.total]);

    const parseSalesViewDate = () => {
        const [y, m, d] = salesViewDate.split('-').map(Number);
        return new Date(y, (m || 1) - 1, d || 1);
    };

    const chartRangeData = salesChartData.slice(BUSINESS_HOURS.start, BUSINESS_HOURS.end + 1);
    const chartHasData = Math.max(...chartRangeData.map((d) => d.total), 0) > 0;

    return (
        <>
            <Surface variant="page" instance="dashboard-ventas" className="flex h-full min-h-0 flex-col overflow-hidden">
                <div data-element="header" data-tone="plain" data-sales-live={salesLive ? 'true' : 'false'} className="relative flex h-8 w-full shrink-0 items-center justify-end">
                    <div data-element="mobile-sales-clock" className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--home-widget-ink-secondary)]" aria-label="Hora actual">
                        <LiveClock display="time" />
                    </div>
                    <div data-element="centered-date-controls" className="absolute left-1/2 top-1/2 z-10 flex max-w-full -translate-x-1/2 -translate-y-1/2 items-center justify-center">
                        <div className="inline-flex items-stretch gap-0.5 whitespace-nowrap rounded-lg lg:items-center lg:gap-1">
                            <button
                                type="button"
                                onClick={() => setSalesViewDate(format(subDays(parseSalesViewDate(), 1), 'yyyy-MM-dd'))}
                                className="flex w-[17px] shrink-0 items-center justify-center rounded-md hover:bg-zinc-100 active:scale-[0.98] transition-all cursor-pointer touch-manipulation lg:h-full lg:min-w-[36px] lg:w-auto"
                                aria-label="Día anterior"
                            >
                                <ChevronLeft className="h-3 w-3 text-zinc-700 lg:h-5 lg:w-5" />
                            </button>
                            <button
                                onClick={() => {
                                    setSalesCalendarBaseDate(parseSalesViewDate());
                                    setIsSalesDateModalOpen(true);
                                }}
                                className="flex min-h-[18px] shrink-0 flex-col items-center justify-center rounded-lg px-0.5 py-0 hover:bg-zinc-100 active:scale-[0.98] transition-all cursor-pointer lg:h-full lg:px-2"
                            >
                                {isToday(parseSalesViewDate()) ? (
                                    <>
                                        <span data-element="mobile-sales-date"><LiveClock display="date" /></span>
                                    </>
                                ) : (
                                    <>
                                        <span data-element="mobile-sales-history-date" className="text-[9px] md:text-[10px] font-medium uppercase tracking-widest text-zinc-700 whitespace-nowrap">
                                            {format(parseSalesViewDate(), 'eee d MMM', { locale: es }).replace('.', '')}
                                        </span>
                                        <span className="hidden text-[8px] font-medium text-zinc-400">histórico</span>
                                    </>
                                )}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    const next = addDays(parseSalesViewDate(), 1);
                                    if (format(next, 'yyyy-MM-dd') <= format(new Date(), 'yyyy-MM-dd')) {
                                        setSalesViewDate(format(next, 'yyyy-MM-dd'));
                                    }
                                }}
                                className="flex w-[17px] shrink-0 items-center justify-center rounded-md hover:bg-zinc-100 active:scale-[0.98] transition-all cursor-pointer touch-manipulation disabled:opacity-50 disabled:pointer-events-none lg:h-full lg:min-w-[36px] lg:w-auto"
                                aria-label="Día siguiente"
                                disabled={format(addDays(parseSalesViewDate(), 1), 'yyyy-MM-dd') > format(new Date(), 'yyyy-MM-dd')}
                            >
                                <ChevronRight className="h-3 w-3 text-zinc-700 lg:h-5 lg:w-5" />
                            </button>
                        </div>
                    </div>
                    <Link href="/dashboard/ventas"
                        data-style="calculator-primary"
                        aria-label="Abrir análisis completo de ventas"
                        style={{ color: '#ffffff' }}
                        className="relative isolate z-0 mr-2 ml-auto inline-flex h-8 shrink-0 items-center justify-center rounded-lg px-2 text-[12px] lg:ml-auto lg:mr-2 font-extrabold leading-none text-white transition-transform duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 active:scale-95">
                        <span data-element="sales-normal-label" style={{ color: '#ffffff' }}>Ventas</span>
                        <span data-element="sales-live-label" className="hidden" aria-hidden="true">
                            <span data-element="sales-live-dot" /> LIVE
                        </span>
                    </Link>
                </div>

                <div ref={salesWidgetContentRef} data-element="sales-widget-content" className={cn("min-h-0 flex-1 cursor-pointer lg:cursor-auto", visualStyles.salesWidget)} onClick={(event) => {
                    const target = event.target as HTMLElement;
                    // La tarjeta Venta neta no abre modal en smartphone.
                    if (window.matchMedia('(max-width: 1023px)').matches &&
                        target.closest('[data-element="mobile-sales-net-kpi"]')) return;
                    // En escritorio solo las cifras y los productos abren el resumen.
                    // La gráfica y las horas conservan su selección interactiva.
                    if (window.matchMedia('(min-width: 1024px)').matches) {
                        if (!target.closest('[data-element="mobile-sales-kpis"], [data-element="mobile-sales-products"]')) return;
                    } else if (target.closest('[data-element="mobile-sales-hour-chart"], [data-element="mobile-sales-hours"], [data-element="mobile-sales-hour-row"], [data-mobile-hour-select]')) {
                        return;
                    }
                    setSalesPreview({ mode: 'current', date: salesViewDate });
                }}>
                <HomeSalesMobileSummary
                    sales={formatCurrencySpanish(displaySummary.total)}
                    net={formatCurrencySpanish(liveNetSales(displaySummary.total))}
                    date={salesViewDate}
                    hours={salesChartData}
                    products={mobileTopProducts}
                    productsLoading={productRequest?.date === salesViewDate && productRequest.loading && mobileTopProducts.length === 0}
                    productsError={productRequest?.date === salesViewDate && productRequest.error && mobileTopProducts.length === 0}
                    hasSales={displaySummary.total > 0}
                    cardsAndChartOnly={!fullWidget}
                    hideHourChart={!fullWidget}
                    compactDesktopRankings={fullWidget}
                    plainHourAxis
                    isDayClosed={salesClosure?.date === salesViewDate && salesClosure.closed}
                />
                </div>
                <div
                    data-element="metrics"
                    className={cn(
                        'hidden min-h-0 flex-1 flex-col overflow-hidden',
                        chartHasData ? 'justify-end' : 'justify-center'
                    )}
                >
                {chartHasData && (() => {
                    const chartData = salesChartData;
                    const rangeData = chartRangeData;
                    const maxMain = Math.max(...rangeData.map((d) => d.total), 0);
                    const scaleMax = Math.max(maxMain, 1);
                    const numPoints = rangeData.length;
                    const maxSelectableHour = isToday(parseSalesViewDate()) ? new Date().getHours() : BUSINESS_HOURS.end;
                    const toPath = (data: { hora: number; total: number }[]) => {
                        const currentHour = isToday(parseSalesViewDate()) ? new Date().getHours() : null;
                        const lastHour = currentHour === null ? BUSINESS_HOURS.end : Math.min(BUSINESS_HOURS.end, currentHour);
                        const visible = data.slice(0, Math.max(0, lastHour - BUSINESS_HOURS.start + 1));
                        const pts = visible.map((d, i) => {
                            const x = (i / (numPoints - 1 || 1)) * 120;
                            const y = 16 - (d.total / scaleMax) * 13;
                            return `${x},${y}`;
                        });
                        return pts.length > 0 ? `M ${pts.join(' L ')}` : '';
                    };
                    const getHourFromClientX = (clientX: number): number => {
                        const el = chartContainerRef.current;
                        if (!el) return BUSINESS_HOURS.start;
                        const rect = el.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                        const rawHour = BUSINESS_HOURS.start + Math.round(ratio * (numPoints - 1));
                        return Math.min(maxSelectableHour, Math.max(BUSINESS_HOURS.start, rawHour));
                    };
                    const handleChartTap = (clientX: number) => {
                        const hour = getHourFromClientX(clientX);
                        if (hour <= maxSelectableHour) setSelectedChartHour(hour);
                    };
                    const totalHastaHora =
                        selectedChartHour === null
                            ? 0
                            : Array.from({ length: selectedChartHour - BUSINESS_HOURS.start + 1 }, (_, i) => chartData[BUSINESS_HOURS.start + i]?.total ?? 0).reduce(
                                  (a, b) => a + Number(b),
                                  0
                              );
                    return (
                        <div className="w-full shrink-0 px-2 pt-0">
                            <div
                                ref={chartContainerRef}
                                className="w-full relative"
                                onClick={(e) => handleChartTap(e.clientX)}
                                onTouchEnd={(e) => {
                                    if (e.changedTouches.length) {
                                        e.preventDefault();
                                        handleChartTap(e.changedTouches[0].clientX);
                                    }
                                }}
                            >
                                <svg viewBox="0 0 120 20" className="w-full h-3 lg:h-7 block select-none" preserveAspectRatio="none">
                                    <path d={toPath(rangeData)} fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="butt" strokeLinejoin="miter" vectorEffect="non-scaling-stroke" className="text-ds-marca" />
                                </svg>
                            </div>
                            <div className="flex justify-between px-0 text-[8px] lg:text-[11px] font-mono leading-none text-ds-marca select-none pointer-events-none">
                                <span>{BUSINESS_HOURS.start} h</span>
                                <span>{BUSINESS_HOURS.end} h</span>
                            </div>
                            {selectedChartHour !== null &&
                                (() => {
                                    const idx = selectedChartHour - BUSINESS_HOURS.start;
                                    const xPct = (idx / (numPoints - 1 || 1)) * 100;
                                    const yView = 16 - ((chartData[selectedChartHour]?.total ?? 0) / scaleMax) * 13;
                                    const yPct = (yView / 20) * 100;
                                    const rect = chartContainerRef.current?.getBoundingClientRect();
                                    const pointLeft = rect ? rect.left + (xPct / 100) * rect.width : 0;
                                    const pointTop = rect ? rect.top + (yPct / 100) * rect.height : 0;
                                    const tooltipEl = (
                                        <div className="fixed z-[100] pointer-events-none" style={{ left: pointLeft, top: pointTop, transform: 'translate(-50%, -100%)', marginTop: '-4px' }}>
                                            <div ref={tooltipRef} className="rounded-lg bg-white border border-zinc-200 shadow-lg px-2.5 py-1.5 text-center min-w-[4rem]">
                                                <div className="text-[10px] md:text-xs font-mono font-bold text-zinc-800 leading-tight">{String(selectedChartHour).padStart(2, '0')}:00</div>
                                                <div className="text-[10px] md:text-xs font-black tabular-nums text-emerald-600 leading-tight">{formatNumberSpanish(totalHastaHora, 2)}€</div>
                                            </div>
                                            <div className="absolute left-1/2 top-full w-3 h-3 rounded-full bg-ds-marca border-2 border-white shadow-sm -translate-x-1/2 -translate-y-1/2" />
                                        </div>
                                    );
                                    return typeof document !== 'undefined' ? createPortal(tooltipEl, document.body) : null;
                                })()}
                        </div>
                    );
                })()}

                <div
                    data-element="kpis"
                    className="grid shrink-0 grid-cols-3 items-start gap-0.5 px-2 pt-0.5"
                >
                    {salesLoading ? (
                        <div className="col-span-3 flex items-center justify-center py-2" role="status" aria-label="Cargando ventas">
                            <LoadingSpinner size="md" className="text-ds-marca" />
                        </div>
                    ) : (
                    <>
                    <div
                        onClick={() => {
                            void fetchSalesSummaryData();
                            setIsSalesSummaryModalOpen(true);
                        }}
                        className="flex min-h-0 w-full flex-col items-center justify-start text-center cursor-pointer hover:opacity-80 active:scale-[0.98] transition-all relative before:absolute before:inset-0 before:-m-2 before:min-h-[var(--tactil-minimo)] before:min-w-[var(--tactil-minimo)] before:content-[''] select-none"
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                void fetchSalesSummaryData();
                                setIsSalesSummaryModalOpen(true);
                            }
                        }}
                    >
                        <KpiStat
                            instance="dashboard-ventas-total"
                            label="Ventas"
                        >
                            <PremiumCountUp value={displaySummary.total} suffix="€" decimals={2} groupThousands />
                        </KpiStat>
                    </div>
                    <div className="flex flex-col items-center justify-center text-center">
                        <KpiStat instance="dashboard-ventas-neta" label="Venta Neta" tone="positive">
                        <PremiumCountUp value={liveNetSales(displaySummary.total)} suffix="€" decimals={2} groupThousands />
                        </KpiStat>
                    </div>
                    <div className="flex flex-col items-center justify-center text-center">
                        <KpiStat instance="dashboard-ventas-ticket" label="Ticket Medio" tone="info">
                        <PremiumCountUp value={displaySummary.count > 0 ? displaySummary.total / displaySummary.count : 0} suffix="€" decimals={2} groupThousands />
                        </KpiStat>
                    </div>
                    </>
                    )}
                </div>
                <HomeTopProducts products={mobileTopProducts}/>
                </div>
            </Surface>

            <SalesPreviewModal preview={salesPreview} onClose={() => setSalesPreview(null)}/>
            <Modal
                open={isSalesDateModalOpen}
                onClose={() => setIsSalesDateModalOpen(false)}
                variant="compact"
                layer="base"
                instance="dashboard-ventas-date"
                usageId="dashboard-ventas-date"
                usageLabel="Selector de fecha ventas"
                title="Seleccionar fecha"
                footer={
                    !isToday(parseSalesViewDate()) ? (
                        <Button
                            type="button"
                            variant="primary"
                            instance="dashboard-ventas-date-today"
                            onClick={() => {
                                const todayStr = format(new Date(), 'yyyy-MM-dd');
                                trackVentasDate(formatYmdShort(todayStr), { selectedDate: todayStr });
                                setSalesViewDate(todayStr);
                                setIsSalesDateModalOpen(false);
                            }}
                        >
                            Ver hoy
                        </Button>
                    ) : undefined
                }
            >
                        <div className="pb-2 flex items-center gap-2">
                            <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-wider shrink-0">Seleccionar hora</span>
                            <select
                                value={filterHourRange?.start ?? ''}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    if (v === '') setFilterHourRange(null);
                                    else setFilterHourRange((prev) => ({ start: Number(v), end: prev?.end ?? 23 }));
                                }}
                                className="rounded-xl border border-zinc-200 px-2 py-2 text-[10px] font-mono font-bold min-h-[40px] flex-1"
                            >
                                <option value="">Todo el día</option>
                                {Array.from({ length: 17 }, (_, i) => i + 7).map((h) => (
                                    <option key={h} value={h}>
                                        {String(h).padStart(2, '0')}:00
                                    </option>
                                ))}
                            </select>
                            <span className="text-zinc-300 shrink-0">–</span>
                            <select
                                value={filterHourRange?.end ?? ''}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    if (v === '') setFilterHourRange(null);
                                    else setFilterHourRange((prev) => ({ start: prev?.start ?? 7, end: Number(v) }));
                                }}
                                className="rounded-xl border border-zinc-200 px-2 py-2 text-[10px] font-mono font-bold min-h-[40px] flex-1"
                            >
                                <option value="">Todo el día</option>
                                {Array.from({ length: 17 }, (_, i) => i + 7).map((h) => (
                                    <option key={h} value={h}>
                                        {String(h).padStart(2, '0')}:00
                                    </option>
                                ))}
                            </select>
                        </div>
                         <div className="px-4 pb-4">
                             <MiniMonthCalendar
                                 month={salesCalendarBaseDate}
                                 onMonthChange={setSalesCalendarBaseDate}
                                 onSelectDay={(day) => {
                                     const dStr = format(day, 'yyyy-MM-dd');
                                     trackVentasDate(formatYmdShort(dStr), { selectedDate: dStr });
                                     setSalesViewDate(dStr);
                                     setIsSalesDateModalOpen(false);
                                 }}
                                 isSelected={(day) => format(day, 'yyyy-MM-dd') === salesViewDate}
                                 isDisabled={(day) => format(day, 'yyyy-MM-dd') > format(new Date(), 'yyyy-MM-dd')}
                             />
                         </div>
             </Modal>

            {/* Modal Resumen de Ventas */}
            <Modal
                open={isSalesSummaryModalOpen}
                onClose={() => setIsSalesSummaryModalOpen(false)}
                variant="compact"
                layer="base"
                instance="dashboard-ventas-summary"
                title="Resumen de Ventas"
                subtitle={titleDate}
                scheme="dark"
                scrollContent={true}
            >
                <div className="text-white flex flex-col min-h-full select-none">
                    <div className="p-4 flex flex-col flex-1">
                        {salesSummaryLoading ? (
                            <div className="flex justify-center items-center py-16 flex-1">
                                <LoadingSpinner size="lg" className="text-white" />
                            </div>
                        ) : (
                        <>
                            {/* KPIs */}
                            <div className="grid grid-cols-3 mb-3 shrink-0">
                                <div className="flex flex-col items-center justify-center text-center">
                                    <span className="text-base md:text-xl font-black tabular-nums leading-none text-white">
                                        {displaySummary.total > 0 ? `${formatNumberSpanish(displaySummary.total, 2)}€` : " "}
                                    </span>
                                    <span className="text-[6.5px] md:text-[8px] font-black text-white/60 uppercase tracking-widest mt-0.5">Ventas Totales</span>
                                </div>

                                <div className="flex flex-col items-center justify-center text-center border-l border-white/10">
                                    <span className="text-base md:text-xl font-black tabular-nums leading-none text-white">
                                        {displaySummary.count > 0 ? displaySummary.count : " "}
                                    </span>
                                    <span className="text-[6.5px] md:text-[8px] font-black text-white/60 uppercase tracking-widest mt-0.5">Nº Tickets</span>
                                </div>

                                <div className="flex flex-col items-center justify-center text-center border-l border-white/10 italic">
                                    <span className="text-base md:text-xl font-black tabular-nums leading-none text-white">
                                        {displaySummary.count > 0 ? `${formatNumberSpanish((displaySummary.total / displaySummary.count), 2)}€` : " "}
                                    </span>
                                    <span className="text-[6.5px] md:text-[8px] font-black text-white/60 uppercase tracking-widest mt-0.5">Ticket Medio</span>
                                </div>
                            </div>

                            {/* Horizonal Graph */}
                            {(() => {
                                const maxMain = Math.max(...chartRangeData.map(d => d.total), 0);
                                const scaleMax = Math.max(maxMain, 1);
                                const hasData = maxMain > 0;
                                if (!hasData) return null;
                                const numPoints = chartRangeData.length;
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
                                                    d={toPath(chartRangeData)}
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
                                                        <td className="py-1 text-center text-white/60 tabular-nums">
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
        </>
    );
}
