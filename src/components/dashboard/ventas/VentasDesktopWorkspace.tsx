'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type MouseEvent, type FocusEvent } from 'react';
import Image from 'next/image';
import { createPortal } from 'react-dom';
import { addDays, addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek, subMonths, subWeeks } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Filter, FileText, CreditCard, Pencil, Plus, Minus, X, ChartNoAxesColumnIncreasing } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { requestBdpSalesRpc } from '@/lib/staff/bdp-sales-client';
import { formatTicketTimeMadrid } from '@/utils/date-utils';
import { MonthCalendarFrame } from '@/components/time/MonthCalendarFrame';
import { TimeFilterModal } from '@/components/time/TimeFilterModal';
import { salesCalendarTone } from '@/components/time/MonthPickerGrid';
import { timeFilterBounds, type TimeFilterValue } from '@/components/time/time-filter-types';
import { cn } from '@/lib/utils';
import { randomId } from '@/lib/random-id';
import { displayedGrossSales, displayedNetSales } from '@/lib/live-sales-net';
import { salesLandingDate, salesLandingPolicy } from '@/lib/sales-landing-date';
import { formatNumberSpanish } from '@/lib/cash-closing-metrics';
import { CLOSING_WEATHER_OPTIONS, weatherIdFromLabel } from '@/lib/cash-closing-weather';
import { CURRENCY_IMAGES, DENOMINATIONS } from '@/lib/constants';
import { ImageLightbox } from '@/components/ui/ImageLightbox';
import { PinchZoomViewport } from '@/components/ui/PinchZoomViewport';
import { getCashClosingPhotoUrlsAction } from '@/app/actions/cash-closing-photos';
import { getProductMarginRanking } from '@/app/dashboard/insights/actions';
import { ProductRankingThumbnail } from './ProductRankingThumbnail';
import ProductSalesModal from './ProductSalesModal';
import { SalesLaborKpi, useSalesLaborRatio } from '@/components/dashboards/SalesLaborKpi';
import RadarSala from '@/components/dashboards/RadarSala';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import VentasClosingEditor from './VentasClosingEditor';
import { Modal } from '@/components/ui/modal';

type Ticket = { numero_documento: string; fecha: string; hora_cierre: string; total_documento: number; mesa: number | null; bdpItems?: Item[]; bdpItemsUnavailable?: boolean };
type Item = { name: string; qty: number; price: number; total: number };
type RankingMetric = 'importe' | 'cantidad' | 'rentabilidad';
const RANKING_LABEL: Record<RankingMetric, string> = {
    importe: 'importe', cantidad: 'cantidad', rentabilidad: 'rentabilidad'
};
type ProductCost = { recipeCost: number | null; name: string; recipeId: string | null };
type TicketReport = {
    summary: { totalSales: number; count: number; avgTicket: number };
    products: { articulo_id?: number; nombre_articulo: string; cantidad_total: number; total_ingresos: number }[];
    hours: { hour: number; count: number; total: number }[];
    historicalCoverage?: {
        source: string; days: number; grossSales: number; tickets: number;
        productAndHourDetailAvailable: boolean;
    };
};
type CrossScope = 'month' | 'period';
type CrossSelection =
    | { kind: 'hour'; hour: number; scope: CrossScope }
    | { kind: 'product'; productId: number; productName: string; scope: CrossScope }
    | { kind: 'payment'; payment: 'card' | 'cash' | 'pending' | 'collections'; scope: CrossScope };
type CrossResponse = TicketReport & { tickets: Ticket[]; hasMore: boolean };
const crossLabel = (selection: CrossSelection) =>
    selection.kind === 'hour' ? `${selection.hour}:00–${selection.hour + 1}:00`
        : selection.kind === 'product' ? selection.productName
        : ({card:'Tarjeta',cash:'Efectivo',pending:'Pendiente',collections:'Cobros'})[selection.payment];
const sameCross = (a: CrossSelection | null, b: CrossSelection) =>
    a !== null && a.kind === b.kind && a.scope === b.scope &&
    (a.kind === 'hour' && b.kind === 'hour' ? a.hour === b.hour
    : a.kind === 'product' && b.kind === 'product' ? a.productId === b.productId
    : a.kind === 'payment' && b.kind === 'payment' ? a.payment === b.payment : false);
type CloseRow = {
    id: string; closing_date: string; closed_at?: string | null; tickets_count?: number | null;
    tpv_sales: number | null; net_sales: number | null;
    sales_card: number | null; cash_counted: number | null;
    cash_expected?: number | null; tpv_terminal?: string | null;
    sales_pending: number | null; debt_recovered: number | null; difference: number | null;
    dataphone_totals_photo_path?: string | null; bdp_closing_ticket_photo_path?: string | null;
    weather?: string | null; breakdown?: Record<string, number> | null;
};
const euro = (v: unknown) => formatNumberSpanish(Number(v ?? 0), 2) + ' €';
// Omitir solo el importe cero de Ventas, Venta neta, Pendiente y Cobros.
const euroNonZero = (value: unknown) =>
    value == null || Number(value) === 0 ? '' : euro(value);
const compactDoc = (id: string) => id.replace(/^0+/, '').replace(/(B)0+(?=\d)/i, '$1');
const EMPTY_ITEMS: Item[] = [];
const PAGE_SIZE = 7;
// El calendario con importes está en la versión de escritorio.
const DESKTOP_SALES_CALENDAR_QUERY = '(min-width: 1024px)';
const subscribeDesktopSalesCalendar = (onChange: () => void) => {
    const media = window.matchMedia(DESKTOP_SALES_CALENDAR_QUERY);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
};
const getDesktopSalesCalendarSnapshot = () => window.matchMedia(DESKTOP_SALES_CALENDAR_QUERY).matches;
const getServerSalesCalendarSnapshot = () => false;
type Period = { start: string; end: string; kind: 'day' | 'week' | 'month' | 'range' };
const todayPeriod = (): Period => {
    const today = format(new Date(), 'yyyy-MM-dd');
    return { start: today, end: today, kind: 'day' };
};
const periodLabel = (p: Period) => {
    if (p.start === p.end) return format(parseISO(p.start), "EEEE d 'de' MMMM yyyy", { locale: es });
    const start = parseISO(p.start);
    const end = parseISO(p.end);
    if (p.start === format(startOfMonth(start), 'yyyy-MM-dd') && p.end === format(endOfMonth(start), 'yyyy-MM-dd'))
        return format(start, 'MMMM yyyy', { locale: es });
    return format(start, 'd MMM yyyy', { locale: es }) + ' – ' + format(end, 'd MMM yyyy', { locale: es });
};
const closingSum = (rows: CloseRow[], key: keyof CloseRow) =>
    rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
const reportedCash = (row: CloseRow) => Number(
    row.tpv_terminal === 'HIST_BDP_PDF' ? row.cash_expected ?? 0 : row.cash_counted ?? 0
);

/** Dos filas de cierre con la misma fecha, hora de cierre y todas las cifras
 * idénticas representan el mismo cierre registrado dos veces. No tocamos los
 * registros en Supabase: solo impedimos que inflen los acumulados de Ventas.
 * Si hay dos cierres distintos para un día, se conservan ambos. */
function distinctCashClosings(rows: CloseRow[]): CloseRow[] {
    const seen = new Set<string>();
    return rows.filter(row => {
        const signature = JSON.stringify([
            row.closing_date, row.closed_at, row.tpv_sales, row.net_sales,
            row.sales_card, row.cash_counted, row.cash_expected, row.tpv_terminal, row.sales_pending,
            row.debt_recovered, row.difference, row.tickets_count
        ]);
        if (seen.has(signature)) return false;
        seen.add(signature);
        return true;
    });
}

/** Misma referencia que el rendimiento del detalle: hasta ocho cierres previos
 * del mismo día de la semana, mirando 16 semanas atrás y excluyendo agosto. */
function historicalExpectedNet(dateYmd: string, netByDate: Map<string, number>): number | null {
    const day = parseISO(dateYmd);
    let total = 0;
    let seen = 0;
    let attempts = 0;
    for (let weeks = 1; weeks <= 16 && seen + attempts < 8; weeks++) {
        const previous = subWeeks(day, weeks);
        if (previous.getMonth() === 7) continue;
        const net = netByDate.get(format(previous, 'yyyy-MM-dd'));
        if (net !== undefined && net > 0) {
            total += net;
            seen++;
        } else {
            attempts++;
        }
    }
    return seen > 0 ? total / seen : null;
}

/** Curvas por semana; los días sin cierre dejan huecos y no se interpretan como cero ventas. */
function calendarWeekChart(values: (number | null)[], floor: number, ceil: number) {
    const topY = 14;
    const baseline = 94;
    const drawableHeight = baseline - topY;
    const denominator = Math.max(1, ceil - floor);
    const runs: { x: number; y: number }[][] = [];
    let run: { x: number; y: number }[] = [];
    values.forEach((value, index) => {
        if (value === null) {
            if (run.length) runs.push(run);
            run = [];
            return;
        }
        const ratio = Math.min(1, Math.max(0, (value - floor) / denominator));
        run.push({ x: (index + 0.5) * 100, y: baseline - ratio * drawableHeight });
    });
    if (run.length) runs.push(run);
    return runs.map(points => {
        // El tramo comienza y termina en los BORDES de las casillas con datos.
        // Se mantienen sus puntos en el centro para que cada importe represente su día.
        const first = points[0];
        const last = points[points.length - 1];
        const startX = first.x - 50;
        const endX = last.x + 50;
        let line = `M ${startX} ${first.y} L ${first.x} ${first.y}`;
        for (let i = 1; i < points.length; i++) {
            const current = points[i];
            line += ` L ${current.x} ${current.y}`;
        }
        line += ` L ${endX} ${last.y}`;
        return {
            line,
            area: `${line} L ${endX} ${baseline} L ${startX} ${baseline} Z`
        };
    });
}

// One continuous 7–23 h axis: each slot lives BETWEEN consecutive hour ticks.
// All sixteen intervals and the full graph fit into the card without scrolling.
// Detail values stay available through pointer hover, keyboard focus and touch.
const FIRST_SALES_HOUR = 7;
const LAST_SALES_HOUR = 22;
const SALES_HOUR_COUNT = LAST_SALES_HOUR - FIRST_SALES_HOUR + 1;
type HourSlot = { hour: number; sales: number; tickets: number };

function HourlySalesTimeline({ hours, onChooseHour, contextLabel, liveHour }: {
    hours?: TicketReport['hours'];
    onChooseHour?: (hour: number) => void;
    contextLabel?: string | null;
    liveHour?: number | null;
}) {
    const [activeIndex, setActiveIndex] = useState<number | null>(null);
    const byHour = new Map((hours ?? []).map(item => [Number(item.hour), item]));
    const slots: HourSlot[] = Array.from({ length: SALES_HOUR_COUNT }, (_, index) => {
        const hour = FIRST_SALES_HOUR + index;
        const record = byHour.get(hour);
        return {
            hour,
            sales: Number(record?.total ?? 0),
            tickets: Number(record?.count ?? 0)
        };
    });
    const peak = Math.max(1, ...slots.map(slot => slot.sales));
    const baseline = 79;
    const revenueY = (sales: number) => baseline - Math.max(0, sales) / peak * 62;
    const points = slots.map((slot, index) => ({
        x: (index + 0.5) * 100, y: revenueY(slot.sales)
    }));
    const path = points.map((point, index) =>
        `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`
    ).join(' ');
    const area = `${path} L ${points[points.length - 1].x} ${baseline} L ${points[0].x} ${baseline} Z`;
    const bestHours = slots.filter(slot => slot.tickets > 0).sort((a, b) => b.sales - a.sales || a.hour - b.hour).slice(0, 3);
    const liveSlot = liveHour !== null && liveHour !== undefined ? slots[liveHour - FIRST_SALES_HOUR] : null;
    const rankedHours = liveSlot ? [liveSlot, ...bestHours.filter(slot => slot.hour !== liveHour).slice(0, 2)] : bestHours;
    // Tres filas constantes: hora real en curso y mejores tramos; al señalar, anterior / hora / siguiente.
    // La primera y la última hora no inventan vecinos.
    const displayHours: (HourSlot | null)[] = activeIndex === null
        ? [rankedHours[0] ?? null, rankedHours[1] ?? null, rankedHours[2] ?? null]
        : [
            activeIndex > 0 ? slots[activeIndex - 1] : null,
            slots[activeIndex],
            activeIndex < slots.length - 1 ? slots[activeIndex + 1] : null
        ];

    return (
        <div className="flex h-full min-h-0 min-w-0 flex-col">
            <div data-element="hours-header" className="mb-1 flex h-5 shrink-0 items-center justify-between gap-2">
                <h3 className="shrink-0 text-xs font-bold uppercase">Horas</h3>
                <span className="min-w-0 max-w-[75%] truncate text-right text-[9px] text-white/50" title={contextLabel ?? undefined}>
                    {contextLabel ?? 'Facturación · 7–23 h'}
                </span>
            </div>
            <div className="w-full shrink-0">
                <div data-element="hours-plot" className="relative h-[82px] w-full" onMouseLeave={() => setActiveIndex(null)}>
                <svg className="block h-full w-full text-[#70b5ff]"
                    viewBox="0 0 1600 90" preserveAspectRatio="none"
                    role="img" aria-label="Evolución de facturación desde las 7 h hasta las 23 h, con datos por tramo al pasar el cursor">
                    <path d={`M 0 ${baseline} H 1600`} stroke="currentColor" strokeOpacity=".28"
                        strokeWidth="1" vectorEffect="non-scaling-stroke"/>
                    {Array.from({ length: SALES_HOUR_COUNT + 1 }, (_, index) => (
                        <path key={index} d={`M ${index * 100} 10 V ${baseline}`}
                            stroke="currentColor" strokeOpacity=".10"
                            strokeWidth="1" vectorEffect="non-scaling-stroke"/>
                    ))}
                    <path d={area} fill="currentColor" fillOpacity=".12"/>
                    <path d={path} fill="none" stroke="currentColor" strokeWidth="2"
                        strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
                </svg>
                {activeIndex !== null && (
                    <span aria-hidden="true"
                        className="pointer-events-none absolute z-[2] h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-[#70b5ff]"
                        style={{
                            left: `${(activeIndex + 0.5) / SALES_HOUR_COUNT * 100}%`,
                            top: `${points[activeIndex].y / 90 * 100}%`
                        }}/>
                )}
                {/* The interaction layer ends at the chart baseline: axis labels never change color. */}
                {slots.map((slot, index) => (
                    <button key={slot.hour} type="button" data-crossfilter-trigger
                        style={{ left: `${index / SALES_HOUR_COUNT * 100}%`, width: `${100 / SALES_HOUR_COUNT}%` }}
                        className={cn('absolute inset-y-0 z-[1] cursor-pointer border-x border-transparent focus-visible:outline focus-visible:outline-1 focus-visible:outline-sky-300',
                            activeIndex === index && 'bg-sky-200/10')}
                        aria-labelledby={undefined}
                        aria-label={`${slot.hour} a ${slot.hour + 1} horas: ${slot.tickets} tickets, ticket medio ${euro(slot.tickets > 0 ? slot.sales / slot.tickets : 0)}, facturación ${euro(slot.sales)}`}
                        onMouseEnter={() => setActiveIndex(index)}
                        onFocus={() => setActiveIndex(index)}
                        onBlur={() => setActiveIndex(null)}
                        onClick={() => onChooseHour?.(slot.hour)}
                    />
                ))}
                </div>
                <div data-element="hours-axis" className="relative h-[18px] w-full border-t border-white/10">
                    {Array.from({ length: SALES_HOUR_COUNT + 1 }, (_, index) => (
                        <span key={index} style={{ left: `${index / SALES_HOUR_COUNT * 100}%` }}
                            className={cn(
                                'pointer-events-none absolute top-1 whitespace-nowrap text-[8px] font-medium leading-none tabular-nums text-white/75',
                                index === 0 ? '' : index === SALES_HOUR_COUNT ? '-translate-x-full' : '-translate-x-1/2'
                            )}>
                            {FIRST_SALES_HOUR + index} h
                        </span>
                    ))}
                </div>

            </div>
            {/* Las tres filas ocupan todo el ancho. Sin cabecera: los cuatro datos
                se identifican por valor y sufijo, sin añadir métricas. */}
            <div data-element="hours-details"
                className="mt-1 h-[100px] w-full shrink-0 overflow-hidden rounded-md border border-white/15 bg-white/[0.04] px-2 py-1">
                <table className="h-full w-full table-fixed border-collapse text-[clamp(12px,0.9vw,15px)] leading-tight tabular-nums"
                    aria-live="polite"
                    aria-label={activeIndex === null ? 'Tres tramos horarios con mayor facturación' : 'Tramo señalado, anterior y siguiente'}>
                    <caption className="sr-only">Hora, ventas, número de tickets y ticket medio</caption>
                    <colgroup>
                        <col className="w-[30%]"/>
                        <col className="w-[27%]"/>
                        <col className="w-[19%]"/>
                        <col className="w-[24%]"/>
                    </colgroup>
                    <tbody>
                        {displayHours.map((slot, position) => {
                            if (!slot) return <tr key={`empty-${position}`} aria-hidden="true"><td colSpan={4}/></tr>;
                            const isHighlighted = activeIndex !== null && position === 1;
                            const isLiveHour = slot.hour === liveHour;
                            return (
                                <tr key={slot.hour}
                                    className={cn(
                                        'border-b border-white/10 last:border-b-0',
                                        isHighlighted && 'bg-sky-300/15 text-sky-100',
                                        activeIndex !== null && !isHighlighted && 'text-white/75'
                                    )}
                                    title={`${slot.hour}:00 - ${slot.hour + 1}:00`}>
                                    <th scope="row" className="whitespace-nowrap pr-1 text-left text-[clamp(11px,0.8vw,14px)] font-semibold"
                                        style={isLiveHour ? { color: '#4ade80' } : undefined}>
                                        {slot.hour}:00 - {slot.hour + 1}:00
                                    </th>
                                    <td className="whitespace-nowrap pr-1 text-right font-semibold text-teal-200"
                                        style={isLiveHour ? { color: '#4ade80' } : undefined}>
                                        {euro(slot.sales)}
                                    </td>
                                    <td className="whitespace-nowrap text-right text-[clamp(11px,0.82vw,14px)] text-white/85">
                                        {slot.tickets.toLocaleString('es-ES', { useGrouping: 'always' })} tick
                                    </td>
                                    <td className="whitespace-nowrap text-right text-[clamp(11px,0.82vw,14px)] text-white/75">
                                        {euro(slot.tickets > 0 ? slot.sales / slot.tickets : 0)} med
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function TicketProductPreview({ items, onOverflowChange }: { items: Item[]; onOverflowChange: (hidden: boolean) => void }) {
    const areaRef = useRef<HTMLDivElement>(null);
    const measureRef = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(0);
    useEffect(() => {
        const area = areaRef.current;
        const ruler = measureRef.current;
        if (!area || !ruler) return;
        const measure = () => {
            const available = area.clientWidth;
            let total = 0;
            let fit = 0;
            for (const child of Array.from(ruler.children)) {
                total += (child as HTMLElement).getBoundingClientRect().width;
                if (total > available + 0.5) break;
                fit++;
            }
            setVisible(fit);
            onOverflowChange(fit < items.length);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(area);
        return () => observer.disconnect();
    }, [items, onOverflowChange]);
    const piece = (item: Item, i: number) => (
        <span key={i} className="inline-flex shrink-0 items-center gap-0.5 border-l border-[#172c61]/30 px-1.5 text-[9px] text-[#1a2854]">
            {item.qty !== 1 && <strong className="font-bold tabular-nums">{item.qty}</strong>}
            <span>{item.name}</span>
        </span>
    );
    return (
        <div ref={areaRef} className="relative min-w-0 flex-1 overflow-hidden">
            <div className="flex h-full min-w-0 items-center overflow-hidden whitespace-nowrap">{items.slice(0, visible).map(piece)}</div>
            <div ref={measureRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 flex w-max items-center whitespace-nowrap opacity-0">{items.map(piece)}</div>
        </div>
    );
}

function SalesTicket({ ticket, items, expanded, onToggle, loadingItems }: {
    ticket: Ticket; items: Item[]; expanded: boolean; onToggle: () => void; loadingItems: boolean;
}) {
    const [hasHiddenProducts, setHasHiddenProducts] = useState(false);
    const canExpand = hasHiddenProducts && !loadingItems;
    useEffect(() => {
        if (expanded && !loadingItems && !hasHiddenProducts) onToggle();
    // Collapse if a resize makes all products visible in the single-line preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [expanded, hasHiddenProducts, loadingItems]);
    return (
        <div className="min-w-0 shrink-0" data-crossfilter-trigger>
            <button type="button" aria-expanded={canExpand && expanded} disabled={!canExpand} onClick={canExpand ? onToggle : undefined}
                className={cn("ventas-ticket-strip flex h-[28px] w-full min-w-0 items-center gap-1.5 overflow-hidden bg-[rgb(255_255_255/0.97)] pl-[18px] pr-[18px] text-left text-[#1a2854] transition-colors", canExpand ? "cursor-pointer hover:bg-white" : "cursor-default")}>
                <strong className="w-[32px] shrink-0 text-[10px] font-semibold tabular-nums">{formatTicketTimeMadrid(ticket.hora_cierre, ticket.fecha)}</strong>
                <span className="w-[68px] shrink-0 border-l border-[#182d5f]/20 pl-1.5 text-right text-[8px] font-medium tabular-nums text-[#1a2854]/55">{compactDoc(ticket.numero_documento)}</span>
                {ticket.mesa != null && Number(ticket.mesa) > 0 && <span className="inline-flex h-[18px] w-[34px] shrink-0 items-center justify-center rounded bg-[#e1eaff] text-center text-[9px] font-semibold tabular-nums">{ticket.mesa}</span>}
                <TicketProductPreview items={items} onOverflowChange={setHasHiddenProducts}/>
                {canExpand && (expanded
                    ? <ChevronUp size={13} className="shrink-0 text-[#8992a8]" aria-label="Ocultar productos" />
                    : <ChevronDown size={13} className="shrink-0 text-[#8992a8]" aria-label="Mostrar más productos" />)}
                <strong className={cn("ml-auto shrink-0 text-[11px] font-semibold tabular-nums", Number(ticket.total_documento) >= 0 ? "text-emerald-700" : "text-rose-700")}>{euro(ticket.total_documento)}</strong>
            </button>
            {canExpand && expanded && (
                <div className="mx-3 rounded-b-lg border border-t-0 border-white/20 bg-white/10 px-3 py-2 text-[10px] text-white/90">
                    {loadingItems ? 'Cargando productos…' : items.length ? (
                        <div className="flex flex-wrap gap-x-4 gap-y-2">
                            {items.map((item, idx) => (
                                <div key={idx} className="inline-flex items-center gap-1.5">
                                    {item.qty !== 1 && <strong className="tabular-nums">{item.qty}</strong>}
                                    <span>{item.name}</span>
                                </div>
                            ))}
                        </div>
                    ) : <span className="text-white/55">No hay líneas disponibles para este ticket.</span>}
                </div>
            )}
        </div>
    );
}

// El listado anterior de smartphone: filas oscuras, detalle legible y despliegue propio.
function MobileSalesTicket({ ticket, cachedItems, bdpSales = false }: { ticket: Ticket; cachedItems?: Item[]; bdpSales?: boolean }) {
    const supabase = useMemo(() => createClient(), []);
    const [expanded, setExpanded] = useState(false);
    const [loaded, setLoaded] = useState<{ key: string; values: Item[] } | null>(null);
    const [loading, setLoading] = useState(false);
    const items = cachedItems ?? (loaded?.key === ticket.numero_documento ? loaded.values : []);
    useEffect(() => {
        if (!expanded || cachedItems || loaded?.key === ticket.numero_documento) return;
        let active = true;
        void (bdpSales ? requestBdpSalesRpc('get_ticket_lines', { p_numero_documento: ticket.numero_documento }) : supabase.rpc('get_ticket_lines', { p_numero_documento: ticket.numero_documento }))
            .then(({ data, error }) => {
                if (!active) return;
                if (!error) setLoaded({ key: ticket.numero_documento, values: ((data ?? []) as {
                    articulo_nombre: string | null; cantidad: number | null;
                    precio_unidad: number | null; importe_total: number | null;
                }[]).map(item => ({
                    name: String(item.articulo_nombre ?? 'Producto'), qty: Number(item.cantidad ?? 1),
                    price: Number(item.precio_unidad ?? 0), total: Number(item.importe_total ?? 0)
                })) });
                setLoading(false);
            });
        return () => { active = false; };
    }, [expanded, cachedItems, loaded?.key, ticket.numero_documento, supabase, bdpSales]);
    const inlineProducts = items.map(item => item.qty !== 1
        ? item.qty.toLocaleString('es-ES', { useGrouping: 'always', maximumFractionDigits: 2 }) + '× ' + item.name
        : item.name).join(' · ');
    return (
        <div className="min-w-0 overflow-hidden rounded-lg border border-white/15 bg-white/[0.06]">
            {/* Mismo orden del listado de escritorio: hora | documento | mesa | productos | desplegar | importe. */}
            <button type="button" aria-expanded={expanded}
                onClick={() => {
                    if (!expanded && !cachedItems && loaded?.key !== ticket.numero_documento) setLoading(true);
                    setExpanded(value => !value);
                }}
                className="flex h-[36px] w-full min-w-0 items-center gap-[3px] overflow-hidden px-1.5 text-left text-white transition-colors hover:bg-white/[0.075]">
                <strong className="w-[34px] shrink-0 whitespace-nowrap text-[9px] font-semibold tabular-nums">
                    {formatTicketTimeMadrid(ticket.hora_cierre, ticket.fecha)}
                </strong>
                <span className="w-[54px] shrink-0 truncate border-l border-white/20 pl-1 text-right text-[8px] tabular-nums text-white/60"
                    title={ticket.numero_documento}>
                    {compactDoc(ticket.numero_documento)}
                </span>
                {ticket.mesa != null && Number(ticket.mesa) > 0 && (
                    <span className="inline-flex h-[17px] w-[25px] shrink-0 items-center justify-center rounded bg-sky-300/15 text-[9px] font-semibold tabular-nums text-sky-100">
                        {ticket.mesa}
                    </span>
                )}
                <span className="min-w-0 flex-1 truncate whitespace-nowrap text-[9px] text-white/80"
                    title={inlineProducts || 'Productos pendientes de cargar'}>
                    {inlineProducts || (cachedItems || loaded?.key === ticket.numero_documento ? 'Sin productos' : ticket.bdpItemsUnavailable ? 'Abre el ticket para reintentar el detalle' : '…')}
                </span>
                {expanded ? <ChevronUp size={12} className="shrink-0 text-white/60"/> :
                    <ChevronDown size={12} className="shrink-0 text-white/60"/>}
                <strong className={cn('ml-0.5 shrink-0 whitespace-nowrap text-right text-[10px] font-semibold tabular-nums',
                    Number(ticket.total_documento) >= 0 ? 'text-teal-200' : 'text-rose-300')}>
                    {euro(ticket.total_documento)}
                </strong>
            </button>
            {expanded && (
                <div className="space-y-1.5 border-t border-white/10 bg-white/[0.035] px-3 py-3 text-xs text-white/85">
                    {loading ? 'Cargando productos…' : items.length ? items.map((item, i) => (
                        <div key={i} className="flex justify-between gap-3">
                            <span className="min-w-0 break-words">{item.qty.toLocaleString('es-ES', { useGrouping: 'always' })} × {item.name}</span>
                            <span className="shrink-0 tabular-nums">{euro(item.total)}</span>
                        </div>
                    )) : <span className="text-white/55">Sin líneas disponibles</span>}
                </div>
            )}
        </div>
    );
}

// Round the scroll viewport down to full 24px rows: no partially visible
// product/hour lines when the browser or dashboard is resized.

function RankingViewport({ children, mobile = false }: { children: ReactNode; mobile?: boolean }) {
    const viewportRef = useRef<HTMLDivElement>(null);
    const [fittedHeight, setFittedHeight] = useState<number | null>(null);
    useEffect(() => {
        const holder = viewportRef.current;
        if (!holder || mobile) return;
        const measure = () => {
            const next = Math.max(0, Math.floor(holder.clientHeight / 28) * 28);
            setFittedHeight(old => old === next ? old : next);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(holder);
        return () => observer.disconnect();
    }, [mobile]);
    return (
        <div ref={viewportRef} className="min-h-0 flex-1 overflow-hidden">
            <div className="custom-scrollbar min-w-0 snap-y snap-mandatory overflow-y-auto overscroll-contain"
                style={{ height: mobile || fittedHeight === null ? '100%' : fittedHeight }}>
                {children}
            </div>
        </div>
    );
}

// Shared product ranking and chronological hourly chart for monthly/period cards.

function SalesBreakdown({ report, baseReport, scope, selection, onSelect, productThumbnails, rangeStart, rangeEnd, mobileView, liveHour }: {
    report: TicketReport | null; baseReport: TicketReport | null; scope: CrossScope;
    liveHour?: number | null;
    selection: CrossSelection | null; onSelect: (value: CrossSelection) => void;
    productThumbnails: Record<number, string>;
    rangeStart: string; rangeEnd: string; mobileView?: 'products' | 'hours';
}) {
    const [metric, setMetric] = useState<RankingMetric>('importe');
    const [menuOpen, setMenuOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);
    const [costData, setCostData] = useState<{ key: string; costs: Record<number, ProductCost>; failed?: boolean } | null>(null);
    const costKey = rangeStart + ':' + rangeEnd;
    const selectedCosts = costData?.key === costKey ? costData.costs : null;
    useEffect(() => {
        if (!menuOpen) return;
        const dismiss = (event: PointerEvent) => {
            if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenuOpen(false);
        };
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', onKey); };
    }, [menuOpen]);
    useEffect(() => {
        if (metric !== 'rentabilidad' || selectedCosts) return;
        let active = true;
        const supabase = createClient();
        void Promise.all([
            getProductMarginRanking(500, rangeStart, rangeEnd),
            supabase.from('map_tpv_receta').select('articulo_id,recipe_id').limit(500),
            supabase.from('bdp_articulos').select('id,nombre').limit(1000)
        ]).then(([result, mapping, articleData]) => {
            if (!active) return;
            const costs: Record<number, ProductCost> = {};
            if (result.success && !mapping.error && !articleData.error) {
                const articleNames = new Map((articleData.data ?? []).map(row => [Number(row.id), String(row.nombre ?? '')]));
                const byRecipe = new Map<string, number[]>();
                for (const row of mapping.data ?? []) {
                    if (!row.recipe_id) continue;
                    const ids = byRecipe.get(row.recipe_id) ?? [];
                    ids.push(Number(row.articulo_id));
                    byRecipe.set(row.recipe_id, ids);
                }
                const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
                for (const row of result.data) {
                    if (!row.recipe_id) continue;
                    const candidates = byRecipe.get(row.recipe_id) ?? [];
                    const matching = candidates.filter(id => normalize(articleNames.get(id) ?? '') === normalize(row.product_name));
                    const id = matching.length === 1 ? matching[0] : candidates.length === 1 ? candidates[0] : null;
                    if (id !== null) costs[id] = {
                        recipeCost: row.recipe_cost === null ? null : Number(row.recipe_cost),
                        name: row.product_name, recipeId: row.recipe_id
                    };
                }
            }
            setCostData({ key: costKey, costs, failed: !result.success || Boolean(mapping.error || articleData.error) });
        }).catch(() => {
            if (active) setCostData({ key: costKey, costs: {}, failed: true });
        });
        return () => { active = false; };
    }, [metric, selectedCosts, costKey, rangeStart, rangeEnd]);
    // Clicking a product filters the *other* sections but must never reorder,
    // hide, or resize the product ranking the user selected from.
    const productRankingReport = selection?.scope === scope && selection.kind === 'product'
        ? baseReport : report;
    const products = productRankingReport?.products ?? [];
    const scoredProducts = products.map((product) => {
        const sales = Number(product.total_ingresos ?? 0);
        const units = Number(product.cantidad_total ?? 0);
        const cost = product.articulo_id == null ? undefined : selectedCosts?.[product.articulo_id]?.recipeCost;
        const margin = cost != null && Number.isFinite(cost) ? sales - cost * units : null;
        return { product, sales, units, margin };
    });
    const ranking = [...scoredProducts].sort((a, b) => {
        const av = metric === 'importe' ? a.sales : metric === 'cantidad' ? a.units : a.margin;
        const bv = metric === 'importe' ? b.sales : metric === 'cantidad' ? b.units : b.margin;
        if (av === null && bv !== null) return 1;
        if (bv === null && av !== null) return -1;
        return (Number(bv ?? 0) - Number(av ?? 0)) || b.sales - a.sales;
    });
    // La columna de posición tiene el mismo ancho en todas las filas.
    // Alineación derecha: del 9. al 10. la miniatura no se desplaza.
    const rankColumnWidth = `${Math.max(3, String(ranking.length).length + 1)}ch`;
    const maxValue = Math.max(1, ...ranking.map(row => Math.max(0,
        metric === 'importe' ? row.sales : metric === 'cantidad' ? row.units : row.margin ?? 0)));
    const totalSales = Number(productRankingReport?.summary?.totalSales ?? 0);
    const totalUnits = scoredProducts.reduce((sum, row) => sum + row.units, 0);
    const shareLabel = (value: number, total: number) => total > 0
        ? (value / total * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + '% del total'
        : 'Sin total disponible';
    const barWidth = (value: number) => Math.max(0, Math.min(100, value / maxValue * 100)) + '%';

    return (
        <div data-element="sales-breakdown" className="flex h-full min-h-0 flex-1 flex-col gap-1 pt-2">
            {mobileView !== 'hours' && (
            <section data-element="products-section" className="flex min-h-0 flex-1 flex-col border-b border-white/15 pb-1">
                <div className="relative z-[5] mb-2 flex h-4 shrink-0 items-center justify-between gap-2">
                    <div ref={menuRef} className="relative flex min-w-0 items-center">
                        <button type="button" aria-haspopup="menu" aria-expanded={menuOpen}
                            aria-label={'Ventas por ' + RANKING_LABEL[metric] + '. Cambiar criterio'}
                            onClick={() => setMenuOpen(open => !open)}
                            className="inline-flex min-w-0 items-center gap-1 text-left text-xs font-bold uppercase tracking-[0.005em] text-white hover:text-sky-100 focus-visible:outline focus-visible:outline-1 focus-visible:outline-sky-300">
                            <span className="truncate">Ventas por {RANKING_LABEL[metric]}</span>
                            <ChevronDown size={12} strokeWidth={1.5} className={cn('shrink-0 text-white/45 transition-transform', menuOpen && 'rotate-180')} aria-hidden="true"/>
                        </button>
                        {menuOpen && (
                            <div role="menu" aria-label="Ordenar ventas por" className="absolute left-0 top-full z-[30] mt-1 min-w-[164px] overflow-hidden rounded-lg border border-white/20 bg-[#182a50] p-1 shadow-[0_12px_26px_rgba(4,13,29,0.45)]">
                                {(['importe', 'cantidad', 'rentabilidad'] as const).map(option => (
                                    <button key={option} type="button" role="menuitemradio" aria-checked={metric === option}
                                        className={cn('block w-full rounded-md px-2.5 py-1.5 text-left text-[11px] capitalize transition-colors hover:bg-white/10', metric === option ? 'bg-sky-300/15 font-semibold text-sky-100' : 'text-white/75')}
                                        onClick={() => { setMetric(option); setMenuOpen(false); }}>
                                        {RANKING_LABEL[option]}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    <span className="max-w-[48%] truncate text-right text-[9px] text-sky-200/75" title={selection?.scope === scope ? crossLabel(selection) : undefined}>
                        {selection?.scope === scope ? crossLabel(selection) : metric === 'rentabilidad' ? 'Margen estimado' : ''}
                    </span>
                </div>
                <RankingViewport mobile={Boolean(mobileView)}>
                    {ranking.map(({ product, sales, units, margin }, index) => {
                        const value = metric === 'importe' ? sales : metric === 'cantidad' ? units : margin;
                        const label = metric === 'importe' ? shareLabel(sales, totalSales)
                            : metric === 'cantidad' ? shareLabel(units, totalUnits)
                            : margin === null ? 'Coste de receta no disponible' : 'Margen bruto estimado; excluye gastos de personal y otros costes';
                        const display = metric === 'cantidad' ? units.toLocaleString('es-ES', { useGrouping: 'always', maximumFractionDigits: 3 }) + ' u'
                            : value === null ? (!selectedCosts ? 'Cargando…' : costData?.failed ? 'No disponible' : 'Sin coste') : euro(value);
                        return (
                            <button key={product.articulo_id ?? index} type="button" data-crossfilter-trigger
                                disabled={product.articulo_id == null}
                                onClick={() => product.articulo_id != null && onSelect({
                                    kind: 'product', productId: product.articulo_id,
                                    productName: product.nombre_articulo, scope
                                })}
                                aria-pressed={selection?.scope === scope && selection?.kind === 'product' && selection.productId === product.articulo_id}
                                className={cn('grid w-full min-w-0 snap-start snap-always items-center gap-x-2 border-b border-white/5 text-left text-[11px]',
                                    mobileView === 'products'
                                        ? 'h-9 grid-cols-[minmax(0,1fr)_max-content_clamp(48px,18vw,78px)_max-content] gap-x-1 px-1 py-1'
                                        : 'h-7 grid-cols-[minmax(0,1.2fr)_auto_minmax(50px,0.9fr)_auto]',
                                    product.articulo_id != null && 'cursor-pointer hover:bg-white/10',
                                    selection?.scope === scope && selection?.kind === 'product' && selection.productId === product.articulo_id && 'bg-sky-200/15')}
                                aria-label={product.nombre_articulo + ' · ' + display + ' · ' + label}>
                                <span className={cn('flex min-w-0 items-center gap-1 text-white/85', mobileView === 'products' && 'min-w-0 overflow-hidden')}>
                                    <span data-element="sales-product-rank" className="block shrink-0 whitespace-nowrap text-right tabular-nums" style={{ width: rankColumnWidth }}>{index + 1}.</span>
                                    <ProductRankingThumbnail key={productThumbnails[product.articulo_id ?? -1] ?? product.articulo_id ?? index}
                                        src={product.articulo_id != null ? productThumbnails[product.articulo_id] : undefined}
                                        name={product.nombre_articulo}/>
                                    <span className={cn('min-w-0', mobileView === 'products' ? 'truncate whitespace-nowrap' : 'truncate')}>{product.nombre_articulo}</span>
                                </span>
                                <span className="shrink-0 whitespace-nowrap text-[10px] tabular-nums text-white/60">
                                    {metric === 'cantidad' ? euro(sales) : units.toLocaleString('es-ES', { useGrouping: 'always', maximumFractionDigits: 3 }) + ' u'}
                                </span>
                                <div role="img" aria-label={label} className="h-[10px] min-w-0 overflow-hidden rounded-sm bg-white/10">
                                    <div className="h-full rounded-sm bg-[#64a4ff]" style={{ width: value === null ? '0%' : barWidth(Math.max(0, value)) }}/>
                                </div>
                                <strong className={cn('min-w-[66px] shrink-0 whitespace-nowrap text-right text-[clamp(10px,0.78vw,12px)] font-semibold tabular-nums',
                                    metric === 'rentabilidad' && margin === null && 'text-white/50',
                                    metric === 'rentabilidad' && margin !== null && margin < 0 && 'text-rose-200')}>{display}</strong>
                            </button>
                        );
                    })}
                </RankingViewport>
            </section>
            )}
            {mobileView !== 'products' && (
            <section data-element="hours-section" className={cn('min-h-0 shrink-0', mobileView === 'hours' ? 'h-[238px]' : 'h-[230px]')}>
                <HourlySalesTimeline
                    hours={selection?.scope === scope && selection.kind === 'hour' ? baseReport?.hours : report?.hours}
                    contextLabel={selection?.scope === scope && selection.kind !== 'hour' ? crossLabel(selection) : null}
                    liveHour={liveHour}
                    onChooseHour={hour => onSelect({ kind: 'hour', hour, scope })}/>
            </section>
            )}
        </div>
    );
}


type PaymentKpiType = 'card' | 'cash' | 'pending' | 'collections';
type SummaryKpiItem = { label: string; value: string; payment?: PaymentKpiType; tone?: string; tooltip?: string; ticketPercent?: number | null };
type FinancialExtras = { cash: number; card: number; pending: number; recovered: number; net: number; difference: number };

// Keep monthly and selected-period labels, tones and cross-filter actions identical.
// A missing financial figure is intentionally empty (not a dash).
function financialSummaryItems(extras?: FinancialExtras, performance: number | null = null, ticketPercents?: { cash: number | null; card: number | null }, performanceTooltip?: string): SummaryKpiItem[] {
    const items: SummaryKpiItem[] = [
        {
            label: 'Rendimiento',
            tooltip: performanceTooltip ?? 'Comparación con la venta media de las últimas semanas.',
            value: performance === null ? '' : (performance >= 0 ? '▲ ' : '▼ ') + Math.abs(performance).toFixed(1) + '%',
            tone: performance === null ? 'border-white/15 bg-white/[0.035]' : (performance >= 0 ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-rose-400/55 bg-rose-500/15')
        },
        { label: 'Tarjeta', value: extras ? euro(extras.card) : '', payment: 'card', ticketPercent: ticketPercents?.card, tone: 'border-sky-400/50 bg-sky-500/10' },
        { label: 'Efectivo', value: extras ? euro(extras.cash) : '', payment: 'cash', ticketPercent: ticketPercents?.cash, tone: 'border-emerald-400/50 bg-emerald-500/10' },
        { label: 'Pendiente', value: extras ? euroNonZero(extras.pending) : '', payment: 'pending', tone: 'border-amber-400/55 bg-amber-500/10' },
        { label: 'Cobros', value: extras ? euroNonZero(extras.recovered) : '', payment: 'collections', tone: 'border-violet-400/55 bg-violet-500/10' },
        { label: 'Diferencia', value: extras ? euro(extras.difference) : '', tone: 'border-teal-400/50 bg-teal-500/10' }
    ];
    return items;
}

function TicketHeaderStats({ report }: { report: TicketReport | null }) {
    return (
        <div className="flex min-w-0 shrink-0 items-center justify-end gap-2 whitespace-nowrap text-[10px] text-white/70">
            {report && (
                <>
                    <span className="tabular-nums"><strong className="font-semibold text-white">{Number(report.summary.count).toLocaleString('es-ES', { useGrouping: 'always' })}</strong> tickets</span>
                    <span className="tabular-nums"><strong className="font-semibold text-white">{euro(report.summary.avgTicket)}</strong> medio</span>
                </>
            )}
        </div>
    );
}

// Mismo contenido y tipografía para el detalle táctil y los paneles hover de escritorio.
function FinancialInfoBody({ kind, tooltip, cashBreakdown }: {
    kind: 'performance' | 'cash';
    tooltip: string;
    cashBreakdown?: Record<string, number> | null;
}) {
    const denominations = DENOMINATIONS.flatMap(denom => {
        const qty = Number(cashBreakdown?.[String(denom)] ?? 0);
        return qty > 0 ? [{ denom, qty, total: denom * qty }] : [];
    });
    return (
        <div className="px-3 py-4 text-white">
            {kind === 'performance' ? (
                <p className="text-sm leading-relaxed text-white/85">{tooltip}</p>
            ) : (
                <>
                    {denominations.length ? (
                        <div className="grid grid-cols-2 gap-2">
                            {denominations.map(({ denom, qty, total }) => (
                                <div key={denom} className="flex min-w-0 items-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] p-1.5">
                                    <Image src={CURRENCY_IMAGES[denom]} alt="" width={35} height={27}
                                        sizes="35px" className="max-h-7 w-[35px] shrink-0 object-contain"/>
                                    <div className="min-w-0">
                                        <span className="block text-[10px] text-white/70">
                                            {denom < 1 ? Math.round(denom * 100) + ' c' : denom + ' €'} × {qty}
                                        </span>
                                        <strong className="block whitespace-nowrap text-xs tabular-nums">{euro(total)}</strong>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-sm leading-relaxed text-white/75">Este periodo no tiene un desglose de denominaciones registrado.</p>
                    )}
                    <div className="mt-3 flex justify-between gap-2 border-t border-white/15 pt-3 text-xs">
                        <span>Total desglosado</span>
                        <strong className="whitespace-nowrap text-teal-200 tabular-nums">
                            {euro(denominations.reduce((sum, entry) => sum + entry.total, 0))}
                        </strong>
                    </div>
                </>
            )}
        </div>
    );
}

// Paneles flotantes con el mismo lenguaje visual que las cards, fuera de sus zonas recortadas.
function FinancialKpiHeader({ sales, net, items, scope, selection, onSelect, cashBreakdown, labor, loading = false }: {
    labor?: ReactNode; sales: string; net: string; items: SummaryKpiItem[];
    scope: CrossScope; selection: CrossSelection | null;
    onSelect: (value: CrossSelection) => void;
    cashBreakdown?: Record<string, number> | null;
    loading?: boolean;
}) {
    const [hover, setHover] = useState<{ label: string; x: number; top: number; bottom: number } | null>(null);
    const reveal = (label: string, element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        setHover({ label, x: rect.left, top: rect.top, bottom: rect.bottom });
    };
    const hovered = items.find(item => item.label === hover?.label);
    const showHelp = hovered && (hovered.tooltip || (hovered.payment === 'cash' && cashBreakdown));
    const tooltipWidth = 360;
    const tooltipHeight = hover?.label === 'Efectivo' ? 348 : 136;
    const tooltipX = hover && typeof window !== 'undefined'
        ? Math.max(8, Math.min(hover.x, window.innerWidth - tooltipWidth - 8)) : 8;
    const tooltipY = hover && typeof window !== 'undefined'
        ? (window.innerHeight - hover.bottom >= tooltipHeight + 12
            ? hover.bottom + 8 : Math.max(8, hover.top - tooltipHeight - 8)) : 8;
    return (
        <div className="flex w-full min-w-0 shrink-0 flex-col gap-1.5">
            <div data-element={labor ? "sales-kpi-row" : undefined} className={cn("grid w-full min-w-0 gap-2", labor ? "grid-cols-3" : "grid-cols-2")}>
                {([
                    { label: 'Ventas', value: sales, tone: 'border-sky-400/35 bg-sky-500/10' },
                    { label: 'Venta neta', value: net, tone: 'border-emerald-400/30 bg-emerald-500/10' }
                ] as const).map(item => (
                    <div key={item.label} data-kpi-tone={item.label === 'Ventas' ? 'sales' : 'net'}
                        className="ventas-kpi-primary flex min-h-[57px] w-full min-w-0 flex-col justify-center rounded-lg border px-2.5 py-1.5">
                        <span className="text-[11px] font-medium leading-tight text-white/80">{item.label}</span>
                        <strong className="flex min-h-[30px] max-w-full items-center overflow-hidden whitespace-nowrap text-[clamp(20px,2.1vw,30px)] font-bold leading-tight tabular-nums text-white">
                            {loading ? <LoadingSpinner size="sm" className="text-white/85"/> : item.value}
                        </strong>
                    </div>
                ))}
                {labor}
            </div>
            <div data-element="financial-kpi-grid" className="grid w-full min-w-0 grid-cols-3 grid-rows-[minmax(42px,auto)_minmax(29px,auto)] gap-x-2 gap-y-1">
                {items.slice(0, 3).map((item) => {
                    const actionable = Boolean(item.payment && item.payment !== 'collections');
                    const selected = actionable && selection?.scope === scope && selection.kind === 'payment' && selection.payment === item.payment;
                    const hasHover = Boolean(item.tooltip || (item.payment === 'cash' && cashBreakdown));
                    const hoverEvents = hasHover ? {
                        onMouseEnter: (event: MouseEvent<HTMLElement>) => reveal(item.label, event.currentTarget),
                        onMouseLeave: () => setHover(null),
                        onFocus: (event: FocusEvent<HTMLElement>) => reveal(item.label, event.currentTarget),
                        onBlur: () => setHover(null)
                    } : {};
                    const content = (
                        <>
                            <span className="flex w-full min-w-0 items-center justify-between gap-1">
                                <span className="min-w-0 truncate text-[11px] font-medium leading-tight text-white/80">{item.label}</span>
                                {(item.payment === 'cash' || item.payment === 'card') && item.ticketPercent != null && (
                                    <span className="shrink-0 text-[9px] font-semibold leading-none tabular-nums text-white/70"
                                        aria-label={`${item.ticketPercent.toFixed(1)}% de los tickets cobrados con ${item.label.toLowerCase()}`}>
                                        {item.ticketPercent.toLocaleString('es-ES', { maximumFractionDigits: 1 })}%
                                    </span>
                                )}
                            </span>
                            <strong className="flex h-[20px] w-full min-w-0 items-center overflow-hidden whitespace-nowrap text-left text-[clamp(13px,1vw,16px)] font-bold leading-tight tabular-nums text-white">
                                {loading ? <LoadingSpinner size="sm" className="text-white/85"/> : item.value}
                            </strong>
                        </>
                    );
                    const rowClass = cn(
                        'relative flex w-full min-w-0 items-start justify-center rounded-md border px-2 text-left',
                        'min-h-[42px] flex-col gap-0.5 py-1',
                        item.tone ?? 'border-white/15 bg-white/[0.035]',
                        actionable && 'cursor-pointer transition-colors hover:brightness-125',
                        selected && 'ring-1 ring-inset ring-white/75'
                    );
                    return actionable ? (
                        <button key={item.label} type="button" data-crossfilter-trigger
                            className={rowClass} aria-pressed={selected} {...hoverEvents}
                            onClick={() => onSelect({ kind: 'payment', payment: item.payment!, scope })}>
                            {content}
                        </button>
                    ) : (
                        <div key={item.label} className={rowClass}
                            tabIndex={hasHover ? 0 : undefined} {...hoverEvents}>{content}</div>
                    );
                })}
                {items.slice(3).map((item) => {
                    const pending = item.payment === 'pending';
                    const selected = pending && selection?.scope === scope &&
                        selection.kind === 'payment' && selection.payment === 'pending';
                    const content = <>
                        <span className="text-[9px] font-medium leading-tight text-white/75">{item.label}</span>
                        <strong className="min-w-0 text-[clamp(11px,0.9vw,13px)] font-bold leading-tight tabular-nums text-white [overflow-wrap:anywhere]">
                            {loading ? <LoadingSpinner size="sm" className="text-white/85"/> : item.value || ' '}
                        </strong>
                    </>;
                    const cellClass = 'ventas-settlement-kpi flex min-h-[29px] w-full min-w-0 flex-col items-start justify-center rounded-md border px-2 py-0.5 text-left';
                    return pending ? (
                        <button key={item.label} type="button" data-element="financial-settlement-item" data-crossfilter-trigger
                            aria-pressed={selected}
                            onClick={() => onSelect({ kind: 'payment', payment: 'pending', scope })}
                            className={cn(cellClass, 'cursor-pointer transition-colors hover:brightness-125', selected && 'ring-1 ring-inset ring-white/75')}>
                            {content}
                        </button>
                    ) : (
                        <div key={item.label} data-element="financial-settlement-item" className={cellClass}>{content}</div>
                    );
                })}
            </div>
            {hover && showHelp && typeof document !== 'undefined' && createPortal(
                <div data-element="ventas-desktop-kpi-tooltip" role="tooltip"
                    aria-label={`Información de ${hover.label}`}
                    className="pointer-events-none fixed z-[9999] w-[360px] max-w-[calc(100vw-16px)]"
                    style={{ left: tooltipX, top: tooltipY, maxHeight: 'min(70vh, 440px)' }}>
                    <div data-element="container"
                        className="flex max-h-[min(70vh,440px)] min-h-0 w-full flex-col overflow-hidden rounded-ds-superficie text-ds-texto-invertido">
                        <div data-element="header"
                            className="relative flex h-ds-modal-header min-h-ds-modal-header shrink-0 items-center overflow-hidden border-b border-white/15 text-ds-texto-invertido">
                            <div data-element="heading"
                                className="flex min-h-0 min-w-0 flex-1 items-center gap-ds-2 overflow-hidden">
                                <h2 className="min-w-0 flex-1 truncate text-[clamp(0.5625rem,2.4vw,0.75rem)] font-medium uppercase tracking-wide text-ds-texto-invertido">
                                    {hovered.payment === 'cash' ? 'Billetes y monedas' : 'Cómo se calcula'}
                                </h2>
                            </div>
                        </div>
                        <div data-element="body" className="custom-scrollbar min-h-0 overflow-y-auto">
                            <FinancialInfoBody
                                kind={hovered.payment === 'cash' ? 'cash' : 'performance'}
                                tooltip={hovered.tooltip ?? ''}
                                cashBreakdown={cashBreakdown}
                            />
                        </div>
                    </div>
                </div>, document.body
            )}
        </div>
    );
}

function SummaryCard({ title, dateText, report, extras, dailyAverage, ticketPercents, onNavigateMonth, breakdownReport, scope, selection, onSelect, productThumbnails, cashBreakdown, rangeStart, rangeEnd, labor, loading = false }: {
    title: string; dateText: string; report: TicketReport | null;
    extras?: FinancialExtras; dailyAverage: number | null; ticketPercents: { cash: number | null; card: number | null };
    onNavigateMonth: (delta: number) => void;
    breakdownReport: TicketReport | null; scope: CrossScope;
    selection: CrossSelection | null; onSelect: (value: CrossSelection) => void;
    productThumbnails: Record<number, string>;
    cashBreakdown?: Record<string, number> | null;
    rangeStart: string; rangeEnd: string; labor?: ReactNode; loading?: boolean;
}) {
    const sales = report ? Number(report.summary.totalSales) : null;
    const monthlyItems = financialSummaryItems(extras, null, ticketPercents).map(item => item.label === 'Rendimiento'
        ? { ...item, label: 'Media', value: dailyAverage === null ? '' : euro(dailyAverage),
            tooltip: 'Venta media diaria: ventas totales del mes divididas entre los días con cierre y ventas positivas. Los días sin ventas no cuentan.',
            tone: 'border-cyan-400/40 bg-cyan-500/10' }
        : item);
    return (
        <div className="history-desktop-summary flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[var(--radio-control)] border border-white/25 bg-white/10 px-3 pb-4 text-white">
            <div data-element="sales-desktop-header" className="relative flex h-[36px] min-h-[36px] min-w-0 shrink-0 items-center justify-between gap-2 border-b border-white/15">
                <strong data-element="sales-desktop-header-left" className="shrink-0 text-sm font-bold">{title}</strong>
                <nav data-element="sales-desktop-header-center" className="absolute left-1/2 flex max-w-[55%] -translate-x-1/2 items-center gap-0.5" aria-label="Navegar por meses del resumen mensual">
                    <button type="button" onClick={() => onNavigateMonth(-1)} aria-label="Mes anterior del resumen"
                        className="inline-flex h-7 w-6 shrink-0 items-center justify-center rounded hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300">
                        <ChevronLeft size={16} aria-hidden="true"/>
                    </button>
                    <span className="min-w-0 truncate whitespace-nowrap text-center text-[12px] font-semibold capitalize text-white" title={dateText}>{dateText}</span>
                    <button type="button" onClick={() => onNavigateMonth(1)} aria-label="Mes siguiente del resumen"
                        className="inline-flex h-7 w-6 shrink-0 items-center justify-center rounded hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300">
                        <ChevronRight size={16} aria-hidden="true"/>
                    </button>
                </nav>
                <div data-element="sales-desktop-header-right" className="ml-auto flex min-w-0 shrink-0 justify-end">
                    <TicketHeaderStats report={report}/>
                </div>
            </div>
            <div data-element="month-financials" className="shrink-0 border-b border-white/10 py-3">
                <FinancialKpiHeader
                    sales={euroNonZero(sales)}
                    net={extras ? euroNonZero(extras.net) : ''}
                    items={monthlyItems} scope={scope} selection={selection} onSelect={onSelect}
                    cashBreakdown={cashBreakdown} labor={labor} loading={loading}/>
            </div>
            {report?.historicalCoverage && (
                <p role="status" className="shrink-0 border-b border-amber-300/20 py-1 text-[10px] leading-snug text-amber-100/85">
                    {report.historicalCoverage.days} jornadas BDP recuperadas: totales y tickets fiables;
                    el detalle por producto, hora y cobro individual no está disponible en el PDF.
                </p>
            )}
            <div data-element="month-breakdown" className="relative flex min-h-0 flex-1 flex-col pt-2">
                <SalesBreakdown report={breakdownReport} baseReport={report} scope={scope}
                    selection={selection?.kind === 'payment' && (selection.payment === 'cash' || selection.payment === 'card') ? null : selection}
                    onSelect={onSelect} productThumbnails={productThumbnails} rangeStart={rangeStart} rangeEnd={rangeEnd}/>
                {loading && (
                    <div role="status" aria-label="Actualizando resumen mensual"
                        className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--color-envolvente-bajo)]/90">
                        <LoadingSpinner size="lg" className="text-sky-200"/>
                    </div>
                )}
            </div>
        </div>
    );
}

export default function VentasDesktopWorkspace({ embeddedMode, embeddedDate, embeddedShowLive, embeddedSalesOnly = false, embeddedBdpSales = false }: { embeddedMode?: 'day' | 'month'; embeddedDate?: string; embeddedShowLive?: boolean; embeddedSalesOnly?: boolean; embeddedBdpSales?: boolean } = {}) {
    const preview = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('preview') : null;
    const previewMode = embeddedMode ?? (preview === 'day' || preview === 'month' ? preview : null);
    const previewDate = embeddedDate ?? (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('date') : null);
    const supabase = useMemo(() => createClient(), []);
    const salesRpc = useMemo(() => embeddedBdpSales ? requestBdpSalesRpc as unknown as typeof supabase.rpc : supabase.rpc.bind(supabase), [supabase, embeddedBdpSales]);
    const [canEditClosings, setCanEditClosings] = useState(false);
    const [canConsultProductStats, setCanConsultProductStats] = useState(false);
    const [productStatsOpen, setProductStatsOpen] = useState(false);
    useEffect(() => {
        let alive = true;
        void (async () => {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;
            const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
            if (alive) {
                setCanEditClosings(data?.role === 'manager');
                setCanConsultProductStats(data?.role === 'manager' || data?.role === 'admin');
            }
        })();
        return () => { alive = false; };
    }, [supabase]);
    const [mobileScope, setMobileScope] = useState<CrossScope>('period');
    const [mobileView, setMobileView] = useState<'products' | 'hours' | 'tickets' | 'live'>('products');
    const [invoiceLive, setInvoiceLive] = useState(false);
    const [reportMenuOpen, setReportMenuOpen] = useState(false);
    const [mobileInfo, setMobileInfo] = useState<'cash' | 'performance' | null>(null);
    const [editingClosingId, setEditingClosingId] = useState<string | null>(null);
    const [closingRefresh, setClosingRefresh] = useState(0);
    // Conservar enlaces existentes: /dashboard/ventas?tab=PRODUCTOS|HORAS|VENTAS|LIVE.
    useEffect(() => {
        const tab = new URLSearchParams(window.location.search).get('tab')?.toUpperCase();
        const section = tab === 'PRODUCTOS' ? 'products' : tab === 'HORAS' ? 'hours'
            : tab === 'VENTAS' ? 'tickets' : tab === 'LIVE' ? 'live' : null;
        if (!section) return;
        const frame = window.requestAnimationFrame(() => setMobileView(section));
        return () => window.cancelAnimationFrame(frame);
    }, []);
    const [monthTicketPage, setMonthTicketPage] = useState(0);
    const [mobileMonthTickets, setMobileMonthTickets] = useState<{ key: string; values: Ticket[]; hasMore: boolean; loading: boolean; error: boolean }>({
        key: '', values: [], hasMore: false, loading: false, error: false,
    });
    const [month, setMonth] = useState(() => startOfMonth(new Date()));
    const [summaryMonth, setSummaryMonth] = useState(() => startOfMonth(new Date()));
    const [productThumbnails, setProductThumbnails] = useState<Record<number, string>>({});
    const [period, setPeriod] = useState<Period>(todayPeriod);
    const [initializing, setInitializing] = useState(true);
    const [returnPeriod, setReturnPeriod] = useState<Period | null>(null);
    const [filterOpen, setFilterOpen] = useState(false);
    const [activeFilter, setActiveFilter] = useState<TimeFilterValue | null>(null);
    const [lastClosingDate, setLastClosingDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
    const [returnFilter, setReturnFilter] = useState<TimeFilterValue | null>(null);
    const [periodClosings, setPeriodClosings] = useState<CloseRow[]>([]);
    const [historicalNetByDate, setHistoricalNetByDate] = useState<Map<string, number>>(() => new Map());
    const [openPhoto, setOpenPhoto] = useState<{ src: string; alt: string } | null>(null);
    const [reportsOpen, setReportsOpen] = useState(false);
    const [reportZoom, setReportZoom] = useState({ tpv: 0, dataphones: 0 });
    const [photos, setPhotos] = useState<{ dataphoneUrl: string | null; bdpUrl: string | null }>({ dataphoneUrl: null, bdpUrl: null });
    const [dailyReport, setDailyReport] = useState<TicketReport | null>(null);
    const [loadedReportKey, setLoadedReportKey] = useState<string | null>(null);
    const [loadedClosingsKey, setLoadedClosingsKey] = useState<string | null>(null);
    const [liveDaySales, setLiveDaySales] = useState<{ date: string; total: number } | null>(null);
    const [salesClock, setSalesClock] = useState(() => new Date());
    const desktopSalesCalendar = useSyncExternalStore(
        subscribeDesktopSalesCalendar,
        getDesktopSalesCalendarSnapshot,
        getServerSalesCalendarSnapshot,
    );
    const currentSalesDate = format(salesClock, 'yyyy-MM-dd');
    const [monthReport, setMonthReport] = useState<TicketReport | null>(null);
    const [loadedMonthKey, setLoadedMonthKey] = useState<string | null>(null);
    const [monthClosings, setMonthClosings] = useState<CloseRow[]>([]);
    const [calendarClosings, setCalendarClosings] = useState<CloseRow[]>([]);
    const [calendarHistory, setCalendarHistory] = useState<{ key: string; netByDate: Map<string, number> } | null>(null);
    const [tickets, setTickets] = useState<Ticket[]>([]);
    const [linesByTicket, setLinesByTicket] = useState<Record<string, Item[]>>({});
    const [linesLoading, setLinesLoading] = useState(false);
    const [dayLoading, setDayLoading] = useState(true);
    const [loadedPeriod, setLoadedPeriod] = useState<string | null>(null);
    const [page, setPage] = useState(0);
    const [hasMore, setHasMore] = useState(true);
    const [expandedTicket, setExpandedTicket] = useState<string | null>(null);
    const [dayError, setDayError] = useState(false);
    const [crossSelection, setCrossSelection] = useState<CrossSelection | null>(null);
    const [monthPaymentCounts, setMonthPaymentCounts] = useState<{ key: string; cash: number; card: number } | null>(null);
    const [periodPaymentCounts, setPeriodPaymentCounts] = useState<{ key: string; cash: number; card: number } | null>(null);
    const [crossResult, setCrossResult] = useState<CrossResponse | null>(null);
    const [crossPage, setCrossPage] = useState(0);
    const [crossLoading, setCrossLoading] = useState(false);
    const [crossError, setCrossError] = useState(false);
    useEffect(() => {
        const syncClock = () => setSalesClock(new Date());
        const interval = window.setInterval(syncClock, 30_000);
        window.addEventListener('focus', syncClock);
        return () => { window.clearInterval(interval); window.removeEventListener('focus', syncClock); };
    }, []);

    const periodKey = period.start + ':' + period.end;
    const periodTitle = periodLabel(period);
    // El resumen mensual y el calendario tienen navegación independiente.
    const monthStart = format(startOfMonth(summaryMonth), 'yyyy-MM-dd');
    const monthEnd = format(endOfMonth(summaryMonth), 'yyyy-MM-dd');
    const monthLabel = format(summaryMonth, 'MMMM yyyy', { locale: es });
    const calendarMonthLabel = format(month, 'MMMM yyyy', { locale: es });
    const monthTicketKey = monthStart + ':' + monthEnd;
    useEffect(() => {
        if (initializing || mobileScope !== 'month' || mobileView !== 'tickets' || crossSelection?.scope === 'month') return;
        let alive = true;
        // Mes y periodo se obtienen desde el mismo RPC paginado que el panel escritorio.
        void salesRpc('get_tickets_marbella_page', {
            p_start_date: monthStart, p_end_date: monthEnd,
            p_limit: 20, p_offset: monthTicketPage * 20, p_start_time: null, p_end_time: null,
        }).then(({ data, error }) => {
            if (!alive) return;
            const values = (data ?? []) as Ticket[];
            setMobileMonthTickets(previous => ({
                key: monthTicketKey, values: monthTicketPage > 0 && previous.key === monthTicketKey
                    ? [...previous.values, ...values] : values,
                hasMore: values.length === 20, loading: false, error: Boolean(error),
            }));
        });
        return () => { alive = false; };
    }, [supabase, monthStart, monthEnd, monthTicketKey, monthTicketPage, mobileScope, mobileView, crossSelection?.scope, initializing]);

    const isSingleDay = period.start === period.end;
    const visibleTickets = crossSelection ? (crossResult?.tickets ?? []) : tickets;
    const paymentOnly = crossSelection?.kind === 'payment' &&
        (crossSelection.payment === 'cash' || crossSelection.payment === 'card');
    // Tarjeta y Efectivo solo filtran facturas, nunca los productos ni las horas.
    const currentMonthLoaded = loadedMonthKey === monthStart + ':' + monthEnd;
    const visibleMonthReport = currentMonthLoaded ? monthReport : null;
    const visibleMonthClosings = currentMonthLoaded ? monthClosings : [];
    const monthBreakdown = crossSelection?.scope === 'month' && !paymentOnly ? crossResult : visibleMonthReport;
    const periodBreakdown = crossSelection?.scope === 'period' && !paymentOnly ? crossResult : dailyReport;
    const crossScopeStart = crossSelection?.scope === 'month' ? monthStart : period.start;
    const crossScopeEnd = crossSelection?.scope === 'month' ? monthEnd : period.end;
    const onChooseCross = (value: CrossSelection) => {
        if (value.kind === 'payment' && value.payment === 'collections') return;
        setCrossSelection(current => sameCross(current, value) ? null : value);
        setCrossResult(null);
        setCrossPage(0);
        setCrossError(false);
    };
    const initialTimeFilter = useMemo<TimeFilterValue>(
        () => activeFilter ?? { kind: 'date', date: period.start },
        [activeFilter, period.start]
    );
    const calendarWeeks = useMemo(() => {
        const start = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
        const end = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
        const days = eachDayOfInterval({ start, end });
        const weeks: Date[][] = [];
        for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
        return weeks;
    }, [month]);
    const calendarHistoryKey = format(calendarWeeks[0][0], 'yyyy-MM-dd') + ':' +
        format(calendarWeeks[calendarWeeks.length - 1][6], 'yyyy-MM-dd');
    const calendarHistoricalNet = calendarHistory?.key === calendarHistoryKey ? calendarHistory.netByDate : null;
    const byDate = useMemo(() => new Map(calendarClosings.map(c => [c.closing_date, c])), [calendarClosings]);
    // El día abierto utiliza ventas en vivo; los días cerrados mantienen el neto de caja.
    const calendarLiveToday = desktopSalesCalendar && isSameMonth(month, salesClock)
        && liveDaySales?.date === currentSalesDate && Number.isFinite(liveDaySales.total)
        ? liveDaySales.total : null;
    const calendarWeekSeries = useMemo(() => calendarWeeks.map(week => week.map(day => {
        const iso = format(day, 'yyyy-MM-dd');
        if (iso === currentSalesDate && calendarLiveToday !== null) return calendarLiveToday === 0 ? null : calendarLiveToday;
        const closing = byDate.get(iso);
        const value = closing?.net_sales == null ? null : Number(closing.net_sales);
        // Un cierre con importe cero no dibuja cifra ni punto en la gráfica del calendario.
        return value !== null && Number.isFinite(value) && value !== 0 ? value : null;
    })), [calendarWeeks, byDate, currentSalesDate, calendarLiveToday]);
    // Escala común mensual basada en mínimo y máximo reales, con margen visual.
    const calendarNetValues = calendarWeekSeries.flat().filter((value): value is number => value !== null);
    const calendarMinNet = calendarNetValues.length ? Math.min(...calendarNetValues) : 0;
    const calendarMaxNet = calendarNetValues.length ? Math.max(...calendarNetValues) : 1;
    const calendarRangePadding = Math.max((calendarMaxNet - calendarMinNet) * 0.12, 40);
    const calendarChartFloor = Math.max(0, calendarMinNet - calendarRangePadding);
    const calendarChartCeil = calendarMaxNet + calendarRangePadding;
    const monthNetValues = calendarWeeks.flatMap((week, wi) => week.flatMap((day, di) => {
        const value = calendarWeekSeries[wi][di];
        return isSameMonth(day, month) && value !== null && value > 0 ? [value] : [];
    }));
    // Clasificar por posición entre los días con ventas del mes (no por rango
    // mínimo/máximo): un día extraordinario no vuelve naranja a todo el calendario.
    // Predominan los verdes; amarillo y naranja quedan para los días más flojos.
    // Los triángulos de rendimiento histórico se calculan por separado.
    const monthNetSorted = [...monthNetValues].sort((a, b) => a - b);
    const calendarSalesTone = (value: number) => salesCalendarTone(value, monthNetSorted);

    const changePeriod = (next: Period, keepReturn = false) => {
        setCrossSelection(null);
        setCrossResult(null);
        setCrossPage(0);
        setPeriod(next);
        if (!keepReturn) setReturnPeriod(null);
        // Una fecha seleccionada o filtrada sincroniza ambos paneles.
        // Las flechas del calendario solo modifican 'month', nunca 'summaryMonth'.
        const nextMonth = startOfMonth(parseISO(next.start));
        setMonth(nextMonth);
        setSummaryMonth(nextMonth);
        setTickets([]);
        setPeriodClosings([]);
        setHistoricalNetByDate(new Map());
        setDailyReport(null);
        setLoadedReportKey(null);
        setLoadedClosingsKey(null);
        setLoadedPeriod(null);
        setLinesByTicket({});
        setExpandedTicket(null);
        setHasMore(true);
        setDayLoading(true);
        setPage(0);
    };
    const selectDate = (date: string) => {
        if (!returnPeriod && (period.start !== date || period.end !== date) && period.kind !== 'day') {
            setReturnPeriod(period);
            setReturnFilter(activeFilter);
        }
        setActiveFilter({ kind: 'date', date });
        changePeriod({ start: date, end: date, kind: 'day' }, true);
    };
    const restorePeriod = () => {
        if (returnPeriod) {
            setActiveFilter(returnFilter);
            changePeriod(returnPeriod);
            setReturnFilter(null);
        }
    };
    const navigateMonth = (delta: number) => setMonth(current => delta < 0 ? subMonths(current, 1) : addMonths(current, 1));
    const navigateSummaryMonth = (delta: number) => {
        setCrossSelection(current => current?.scope === 'month' ? null : current);
        setCrossResult(null);
        setCrossPage(0);
        setMonthReport(null);
        setMonthClosings([]);
        setMonthPaymentCounts(null);
        setLoadedMonthKey(null);
        setSummaryMonth(current => delta < 0 ? subMonths(current, 1) : addMonths(current, 1));
    };
    const applyFilter = (value: TimeFilterValue) => {
        const bounds = timeFilterBounds(value);
        if (!bounds) return;
        setActiveFilter(value);
        setReturnFilter(null);
        changePeriod({
            start: bounds.startDate, end: bounds.endDate,
            kind: value.kind === 'month' ? 'month' : value.kind === 'week' ? 'week' : bounds.startDate === bounds.endDate ? 'day' : 'range',
        });
        setMobileScope('period');
        setFilterOpen(false);
    };
    const clearAllFilters = () => {
        setActiveFilter(null);
        setReturnFilter(null);
        setFilterOpen(false);
        changePeriod({ start: lastClosingDate, end: lastClosingDate, kind: 'day' });
    };
    // Solo el acceso normal a Ventas aplica la preferencia de cada cuenta.
    // Las vistas incrustadas mantienen su fecha explícita, y los cambios
    // manuales de periodo siguen siendo independientes de esta elección inicial.
    useEffect(() => {
        let active = true;
        void (async () => {
            try {
                if (previewMode) {
                    const day = previewDate && /^\d{4}-\d{2}-\d{2}$/.test(previewDate)
                        ? previewDate : format(new Date(), 'yyyy-MM-dd');
                    setLastClosingDate(day);
                    changePeriod({ start: day, end: day, kind: 'day' });
                    if (previewMode === 'month') {
                        setSummaryMonth(startOfMonth(parseISO(day)));
                        setMobileScope('month');
                    }
                    return;
                }

                const today = format(new Date(), 'yyyy-MM-dd');
                const { data: { user }, error: userError } = await supabase.auth.getUser();
                if (!active) return;
                if (userError) console.warn('No se pudo identificar el usuario al entrar en Ventas', userError);
                const policy = salesLandingPolicy(user?.email);

                let initialDate = today;
                if (policy === 'last-closing') {
                    const { data: latestClosing, error: closingError } = await supabase
                        .from('cash_closings')
                        .select('closing_date')
                        .order('closing_date', { ascending: false })
                        .limit(1)
                        .maybeSingle();
                    if (!active) return;
                    if (closingError) console.warn('No se pudo consultar el último cierre', closingError);
                    initialDate = salesLandingDate(policy, today, latestClosing?.closing_date ?? null, false);
                } else {
                    const { data: stats, error: statsError } = await salesRpc(
                        'get_daily_sales_stats', { target_date: today }
                    );
                    if (!active) return;
                    const hasSalesToday = !statsError && Number(stats?.total_ventas ?? 0) > 0;
                    if (policy === 'today-if-sales') {
                        if (!hasSalesToday) {
                            const { data: latestClosing, error: closingError } = await supabase
                                .from('cash_closings')
                                .select('closing_date')
                                .order('closing_date', { ascending: false })
                                .limit(1)
                                .maybeSingle();
                            if (!active) return;
                            if (closingError) console.warn('No se pudo consultar el último cierre', closingError);
                            initialDate = salesLandingDate(policy, today, latestClosing?.closing_date ?? null, false);
                        }
                    } else if (!statsError && !hasSalesToday) {
                        // Las demás cuentas conservan la búsqueda histórica por último ticket.
                        const { data: previous, error } = await supabase
                            .from('tickets_marbella')
                            .select('fecha')
                            .lt('fecha', today)
                            .gt('total_documento', 0)
                            .order('fecha', { ascending: false })
                            .limit(1)
                            .maybeSingle();
                        if (!active) return;
                        if (!error && previous?.fecha) {
                            const lastDate = String(previous.fecha).slice(0, 10);
                            if (/^\d{4}-\d{2}-\d{2}$/.test(lastDate) && lastDate < today) initialDate = lastDate;
                        }
                    }
                }
                setLastClosingDate(initialDate);
                changePeriod({ start: initialDate, end: initialDate, kind: 'day' });
            } finally {
                if (active) setInitializing(false);
            }
        })();
        return () => { active = false; };
    }, [supabase]);
    useEffect(() => {
        let active = true;
        const load = async () => {
            const [monthly, closes] = await Promise.all([
                salesRpc('get_ventas_crossfilter', { p_start_date: monthStart, p_end_date: monthEnd, p_limit: 1 }),
                supabase.from('cash_closings').select('id,closing_date,closed_at,tickets_count,tpv_sales,net_sales,sales_card,cash_counted,sales_pending,debt_recovered,difference,breakdown').gte('closing_date', monthStart).lte('closing_date', monthEnd)
            ]);
            if (!active) return;
            setMonthReport(monthly.error ? null : monthly.data as unknown as TicketReport);
            setLoadedMonthKey(monthStart + ':' + monthEnd);
            setMonthClosings(distinctCashClosings((closes.data ?? []) as CloseRow[]));

        };
        void load();
        return () => { active = false; };
    }, [supabase, monthStart, monthEnd, closingRefresh]);

    // Usar exactamente la foto de la ficha de Recetas, asociada por map_tpv_receta.
    // Si no tiene foto, utilizar la de la carta digital; geometría de fila siempre fija.
    useEffect(() => {
        let active = true;
        void (async () => {
            const [mapping, menu] = await Promise.all([
                supabase.from('map_tpv_receta').select('articulo_id,recipe_id').limit(500),
                supabase.from('v_digital_menu_items').select('articulo_id,photo_url').limit(1000)
            ]);
            const next: Record<number, string> = {};
            for (const item of menu.data ?? []) {
                const id = Number(item.articulo_id);
                const url = typeof item.photo_url === 'string' ? item.photo_url.trim() : '';
                if (Number.isInteger(id) && url.startsWith('https://')) next[id] = url;
            }
            const recipeIds = [...new Set((mapping.data ?? []).map(row => row.recipe_id).filter((id): id is string => typeof id === 'string'))];
            if (recipeIds.length) {
                const { data: recipes } = await supabase.from('recipes').select('id,photo_url').in('id', recipeIds);
                const photos = new Map((recipes ?? []).map(recipe => [recipe.id, recipe.photo_url]));
                for (const row of mapping.data ?? []) {
                    const photo = photos.get(row.recipe_id);
                    const id = Number(row.articulo_id);
                    if (Number.isInteger(id) && typeof photo === 'string' && photo.startsWith('https://')) next[id] = photo;
                }
            }
            if (active) setProductThumbnails(next);
        })();
        return () => { active = false; };
    }, [supabase]);

    // Solo contadores: la API devuelve count exacto, sin descargar cada ticket.
    useEffect(() => {
        let active = true;
        const key = `${monthStart}:${monthEnd}`;
        void Promise.all([
            supabase.from('tickets_marbella').select('numero_documento', { count: 'exact', head: true })
                .gte('fecha', monthStart).lte('fecha', monthEnd).gt('cobro_efectivo', 0),
            supabase.from('tickets_marbella').select('numero_documento', { count: 'exact', head: true })
                .gte('fecha', monthStart).lte('fecha', monthEnd).gt('cobro_tarjeta', 0)
        ]).then(([cash, card]) => {
            if (active) setMonthPaymentCounts(cash.error || card.error ? null : {
                key, cash: cash.count ?? 0, card: card.count ?? 0
            });
        });
        return () => { active = false; };
    }, [supabase, monthStart, monthEnd]);

    useEffect(() => {
        if (initializing) return;
        let active = true;
        const key = `${period.start}:${period.end}`;
        void Promise.all([
            supabase.from('tickets_marbella').select('numero_documento', { count: 'exact', head: true })
                .gte('fecha', period.start).lte('fecha', period.end).gt('cobro_efectivo', 0),
            supabase.from('tickets_marbella').select('numero_documento', { count: 'exact', head: true })
                .gte('fecha', period.start).lte('fecha', period.end).gt('cobro_tarjeta', 0)
        ]).then(([cash, card]) => {
            if (active) setPeriodPaymentCounts(cash.error || card.error ? null : {
                key, cash: cash.count ?? 0, card: card.count ?? 0
            });
        });
        return () => { active = false; };
    }, [supabase, period.start, period.end, initializing]);

    useEffect(() => {
        let active = true;
        // La curva se limita al calendario visible; las referencias para los
        // triángulos incluyen los cierres de las 16 semanas anteriores.
        const firstVisible = format(calendarWeeks[0][0], 'yyyy-MM-dd');
        const historyStart = format(subWeeks(calendarWeeks[0][0], 16), 'yyyy-MM-dd');
        const end = format(calendarWeeks[calendarWeeks.length - 1][6], 'yyyy-MM-dd');
        void supabase.from('cash_closings')
            .select('id,closing_date,closed_at,tickets_count,tpv_sales,net_sales,sales_card,cash_counted,sales_pending,debt_recovered,difference,breakdown')
            .gte('closing_date', historyStart).lte('closing_date', end).limit(4000)
            .then(({ data, error }) => {
                if (!active) return;
                const rows = distinctCashClosings(error ? [] : (data ?? []) as CloseRow[]);
                setCalendarClosings(rows.filter(row => row.closing_date >= firstVisible));
                setCalendarHistory({
                    key: calendarHistoryKey,
                    netByDate: new Map(rows.map(row => [row.closing_date, Number(row.net_sales ?? 0)]))
                });
            });
        return () => { active = false; };
    }, [supabase, calendarWeeks, calendarHistoryKey, closingRefresh]);

    useEffect(() => {
        if (initializing) return;
        let active = true;
        setDailyReport(null);
        void salesRpc('get_ventas_crossfilter', { p_start_date: period.start, p_end_date: period.end, p_limit: 1 })
            .then(({ data, error }) => {
                if (!active) return;
                setDailyReport(error ? null : data as unknown as TicketReport);
                setLoadedReportKey(periodKey);
            });
        return () => { active = false; };
    }, [supabase, period.start, period.end, periodKey, initializing]);

    // El día abierto se actualiza aunque el usuario seleccione otro día en el
    // calendario de escritorio. En móvil se conserva el refresco existente
    // únicamente cuando está seleccionado hoy.
    useEffect(() => {
        if (initializing) return;
        const date = currentSalesDate;
        const todaySelected = period.start === date && period.end === date;
        const todayVisibleInDesktopCalendar = desktopSalesCalendar && isSameMonth(month, salesClock);
        // La media del modal mensual también cuenta el día abierto si ya hay ventas.
        const todayVisibleInMonthlyPreview = previewMode === 'month' && date >= monthStart && date <= monthEnd;
        if (!todaySelected && !todayVisibleInDesktopCalendar && !todayVisibleInMonthlyPreview) return;

        let active = true;
        let latestRequest = 0;
        let inFlight = false;
        const refresh = async () => {
            // La carga en curso ya recupera la misma fecha; no solapar consultas
            // por el temporizador, el foco y los eventos de nuevos tickets.
            if (!active || document.visibilityState !== 'visible' || inFlight) return;
            inFlight = true;
            try {
                const request = ++latestRequest;
                const [sales, report] = await Promise.all([
                    salesRpc('get_daily_sales_stats', { target_date: date }),
                    todaySelected
                        ? salesRpc('get_ventas_crossfilter', { p_start_date: date, p_end_date: date, p_limit: 1 })
                        : Promise.resolve(null),
                ]);
                if (!active || request !== latestRequest) return;
                if (!sales.error) {
                    const total = Number(sales.data?.total_ventas ?? 0);
                    if (Number.isFinite(total)) setLiveDaySales({ date, total });
                }
                if (report && !report.error && report.data) setDailyReport(report.data as TicketReport);
            } finally {
                inFlight = false;
            }
        };
        void refresh();
        const channel = supabase.channel(`realtime_ventas_detail:${randomId()}`)
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tickets_marbella' }, payload => {
                if (String(payload.new?.fecha ?? '').split('T')[0] === date) void refresh();
            }).subscribe();
        const interval = setInterval(() => { void refresh(); }, 60000);
        const onFocus = () => { void refresh(); };
        window.addEventListener('focus', onFocus);
        const onVisibility = () => { if (document.visibilityState === 'visible') void refresh(); };
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            active = false;
            clearInterval(interval);
            window.removeEventListener('focus', onFocus);
            document.removeEventListener('visibilitychange', onVisibility);
            void supabase.removeChannel(channel);
        };
    }, [supabase, period.start, period.end, initializing, desktopSalesCalendar, currentSalesDate, month, previewMode, monthStart, monthEnd]);

    useEffect(() => {
        if (initializing) return;
        let active = true;
        setDayLoading(true);
        setDayError(false);
        const load = async () => {
            if (isSingleDay && !embeddedBdpSales) {
                // A single trading day is small enough to fetch fully; keep the UI
                // and product-line queries limited to seven visible tickets at a time.
                const all: Ticket[] = [];
                let offset = 0;
                const chunk = 150;
                while (active) {
                    const { data, error } = await salesRpc('get_tickets_marbella_page', {
                        p_start_date: period.start, p_end_date: period.end,
                        p_limit: chunk, p_offset: offset, p_start_time: null, p_end_time: null
                    });
                    if (!active) return;
                    if (error) { setDayError(true); setDayLoading(false); return; }
                    const rows = (data ?? []) as Ticket[];
                    all.push(...rows);
                    if (rows.length < chunk) break;
                    offset += chunk;
                }
                if (!active) return;
                setTickets(all);
                setLoadedPeriod(periodKey);
                setHasMore(false);
                setDayLoading(false);
                return;
            }
            // Multi-day selection: never pre-fetch further pages without a click.
            const { data, error } = await salesRpc('get_tickets_marbella_page', {
                p_start_date: period.start, p_end_date: period.end,
                p_limit: PAGE_SIZE, p_offset: page, p_start_time: null, p_end_time: null
            });
            if (!active) return;
            if (error) { setDayError(true); setDayLoading(false); return; }
            const batch = (data ?? []) as Ticket[];
            setTickets(prev => page === 0 ? batch : [...prev, ...batch]);
            if (page === 0) setLoadedPeriod(periodKey);
            setHasMore(batch.length === PAGE_SIZE);
            setDayLoading(false);
        };
        void load();
        return () => { active = false; };
    }, [salesRpc, period.start, period.end, periodKey, page, isSingleDay, initializing, embeddedBdpSales]);


    // Cross-filtering is performed against all receipts in the selected scope,
    // not merely the seven rendered rows. All joins stay in the database.
    useEffect(() => {
        if (!crossSelection || initializing) {
            setCrossLoading(false);
            return;
        }
        let alive = true;
        setCrossLoading(true);
        setCrossError(false);
        const load = async () => {
            const params = {
                p_start_date: crossScopeStart,
                p_end_date: crossScopeEnd,
                p_hour: crossSelection.kind === 'hour' ? crossSelection.hour : null,
                p_product_id: crossSelection.kind === 'product' ? crossSelection.productId : null,
                p_payment: crossSelection.kind === 'payment' ? crossSelection.payment : null,
                ...(embeddedBdpSales ? {p_include_items: true} : {}),
            };
            const limit = !embeddedBdpSales && crossScopeStart === crossScopeEnd ? 200 : PAGE_SIZE;
            let offset = crossPage;
            let result: CrossResponse | null = null;
            const rows: Ticket[] = [];
            do {
                const { data, error } = await salesRpc('get_ventas_crossfilter', {
                    ...params, p_offset: offset, p_limit: limit
                });
                if (!alive) return;
                if (error || !data) {
                    setCrossError(true);
                    setCrossLoading(false);
                    return;
                }
                result = data as CrossResponse;
                rows.push(...(result.tickets ?? []));
                if (embeddedBdpSales || crossScopeStart !== crossScopeEnd || !result.hasMore) break;
                offset += limit;
            } while (alive);
            if (!alive || !result) return;
            setCrossResult(previous => ({
                ...result,
                tickets: crossPage > 0 ? [...(previous?.tickets ?? []), ...rows] : rows
            }));
            setCrossLoading(false);
        };
        void load();
        return () => { alive = false; };
    }, [salesRpc, crossSelection, crossScopeStart, crossScopeEnd, crossPage, initializing, embeddedBdpSales]);

    // Any click outside a selector clears only the crossfilter, preserving
    // the existing day/week/month time filter and ticket pagination.
    useEffect(() => {
        if (!crossSelection) return;
        const onPointer = (event: PointerEvent) => {
            if (!(event.target instanceof Element)) return;
            // En smartphone, el filtro horario se mantiene mientras se consulta
            // el detalle: scroll, pestañas Productos/Tickets y tickets desplegados.
            const mobileHourSelected = crossSelection.kind === 'hour' &&
                crossSelection.scope === 'period' &&
                window.matchMedia('(max-width: 1023px)').matches;
            if (mobileHourSelected) {
                if (event.target.closest('[data-mobile-hour-select], [data-element="mobile-sales-detail-card"]')) return;
            } else {
                if (event.target.closest('[data-crossfilter-trigger]')) return;
                if (event.target.closest('[data-component="HistoryMobileWorkspace"]')) return;
            }
            setCrossSelection(null);
            setCrossResult(null);
            setCrossPage(0);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setCrossSelection(null);
            setCrossResult(null);
            setCrossPage(0);
        };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [crossSelection]);

    // BDP ya devuelve las líneas con su página; el informe general conserva su consulta agrupada.
    useEffect(() => {
        if (embeddedBdpSales) return;
        let active = true;
        const missing = visibleTickets.filter(t => !Object.prototype.hasOwnProperty.call(linesByTicket, t.numero_documento));
        if (!missing.length) return;
        setLinesLoading(true);
        void (async () => {
            const grouped: Record<string, Item[]> = {};
            for (let i = 0; i < missing.length && active; i += 35) {
                const ids = missing.slice(i, i + 35).map(t => t.numero_documento);
                const { data, error } = await supabase.from('ticket_lines_marbella')
                    .select('numero_documento,nombre,articulo_id,unidades,precio_unidad,importe_total,linea')
                    .in('numero_documento', ids).order('linea', { ascending: true }).limit(2000);
                if (!active) return;
                if (error) {
                    // Mantener el desglose disponible incluso si la consulta agrupada está restringida.
                    for (const doc of ids) {
                        const result = await salesRpc('get_ticket_lines', { p_numero_documento: doc });
                        if (!active) return;
                        grouped[doc] = (result.data ?? []).map((l: { articulo_nombre: string | null; cantidad: number | null; precio_unidad: number | null; importe_total: number | null }) => ({
                            name: String(l.articulo_nombre ?? 'Producto'), qty: Number(l.cantidad ?? 1),
                            price: Number(l.precio_unidad ?? 0), total: Number(l.importe_total ?? 0)
                        }));
                    }
                    continue;
                }
                const rows = data ?? [];
                const missingArt = [...new Set(rows.filter(x => !x.nombre && x.articulo_id).map(x => x.articulo_id as number))];
                const names = new Map<number, string>();
                if (missingArt.length) {
                    const catalog = await supabase.from('bdp_articulos').select('id,nombre').in('id', missingArt);
                    (catalog.data ?? []).forEach(a => names.set(Number(a.id), String(a.nombre)));
                }
                for (const doc of ids) grouped[doc] = [];
                for (const row of rows) {
                    const doc = String(row.numero_documento);
                    const name = String(row.nombre || names.get(Number(row.articulo_id)) || 'Producto');
                    const qty = Number(row.unidades ?? 1);
                    const price = Number(row.precio_unidad ?? 0);
                    const total = Number(row.importe_total ?? 0);
                    const list = grouped[doc] ?? (grouped[doc] = []);
                    const current = list.find(x => x.name === name && x.price === price);
                    if (current) { current.qty += qty; current.total += total; }
                    else list.push({ name, qty, price, total });
                }
            }
            if (active) {
                setLinesByTicket(prev => ({ ...prev, ...grouped }));
                setLinesLoading(false);
            }
        })();
        return () => { active = false; };
    }, [supabase, visibleTickets, embeddedBdpSales, salesRpc]);

    // Only the first seven tickets are fetched automatically; additional batches need a user click.
    const canLoadMore = crossSelection
        ? (embeddedBdpSales || crossScopeStart !== crossScopeEnd) && !crossLoading && !crossError && (crossResult?.hasMore ?? false)
        : (embeddedBdpSales || !isSingleDay) && loadedPeriod === periodKey && !dayLoading && hasMore;
    useEffect(() => {
        if (initializing) return;
        let active = true;
        // Load daily closing totals (not tickets) for the selected period and the
        // preceding 16 same-weekday comparisons used by /dashboard/history.
        const comparisonStart = format(subWeeks(parseISO(period.start), 16), 'yyyy-MM-dd');
        void supabase.from('cash_closings')
            .select('id,closing_date,closed_at,tickets_count,tpv_sales,net_sales,sales_card,cash_counted,cash_expected,tpv_terminal,sales_pending,debt_recovered,difference,breakdown,weather,dataphone_totals_photo_path,bdp_closing_ticket_photo_path')
            .gte('closing_date', comparisonStart).lte('closing_date', period.end).limit(4000)
            .then(({ data, error }) => {
                if (!active) return;
                const rows = distinctCashClosings(error ? [] : (data ?? []) as CloseRow[]);
                setHistoricalNetByDate(new Map(rows.map(row => [row.closing_date, Number(row.net_sales ?? 0)])));
                setPeriodClosings(rows.filter(row => row.closing_date >= period.start));
                setLoadedClosingsKey(periodKey);
            });
        return () => { active = false; };
    }, [supabase, period.start, period.end, periodKey, initializing, closingRefresh]);

    const selectedClosing = isSingleDay ? periodClosings.find(c => c.closing_date === period.start) : undefined;
    const selectedWeatherId = weatherIdFromLabel(selectedClosing?.weather);
    const selectedWeatherIcon = CLOSING_WEATHER_OPTIONS.find(option => option.id === selectedWeatherId)?.icon;
    const liveHour = previewMode !== 'month' && isSingleDay && !selectedClosing &&
        period.start === format(salesClock, 'yyyy-MM-dd') &&
        salesClock.getHours() >= FIRST_SALES_HOUR && salesClock.getHours() <= LAST_SALES_HOUR
        ? salesClock.getHours() : null;
    useEffect(() => {
        let alive = true;
        setPhotos({ dataphoneUrl: null, bdpUrl: null });
        if (!selectedClosing?.dataphone_totals_photo_path && !selectedClosing?.bdp_closing_ticket_photo_path) return;
        void getCashClosingPhotoUrlsAction({
            dataphonePath: selectedClosing.dataphone_totals_photo_path ?? null,
            bdpPath: selectedClosing.bdp_closing_ticket_photo_path ?? null
        }).then(result => {
            if (alive && result.success) setPhotos({ dataphoneUrl: result.dataphoneUrl, bdpUrl: result.bdpUrl });
        }).catch(() => {});
        return () => { alive = false; };
    }, [selectedClosing?.id, selectedClosing?.dataphone_totals_photo_path, selectedClosing?.bdp_closing_ticket_photo_path]);

    const asPercentages = (counts: { cash: number; card: number } | null, total: number | undefined) =>
        !counts || !total || total <= 0 ? { cash: null, card: null }
            : { cash: counts.cash / total * 100, card: counts.card / total * 100 };
    const monthTicketPercentages = visibleMonthReport?.historicalCoverage
        ? { cash: null, card: null } : asPercentages(
        monthPaymentCounts?.key === `${monthStart}:${monthEnd}` ? monthPaymentCounts : null,
        visibleMonthReport?.summary.count
    );
    const periodTicketPercentages = dailyReport?.historicalCoverage
        ? { cash: null, card: null } : asPercentages(
        periodPaymentCounts?.key === `${period.start}:${period.end}` ? periodPaymentCounts : null,
        dailyReport?.summary.count
    );
    const aggregateBreakdown = (closings: CloseRow[]): Record<string, number> => {
        const entries: Record<string, number> = {};
        for (const closing of closings) {
            for (const [key, raw] of Object.entries(closing.breakdown ?? {})) {
                const n = Number(raw);
                if (n > 0 && Number.isFinite(n)) entries[key] = (entries[key] ?? 0) + n;
            }
        }
        return entries;
    };
    const monthCashBreakdown = aggregateBreakdown(visibleMonthClosings);
    const periodCashBreakdown = aggregateBreakdown(periodClosings);
    const monthDatesWithSales = new Set(
        visibleMonthClosings.filter(c => Number(c.tpv_sales ?? 0) > 0).map(c => c.closing_date)
    );
    // Si el mes está abierto, la facturación del TPV puede incluir hoy antes del cierre.
    // Contarlo exactamente una vez evita inflar la media al dividir solo entre cierres.
    if (previewMode === 'month' && liveDaySales && liveDaySales.total > 0 &&
        liveDaySales.date >= monthStart && liveDaySales.date <= monthEnd) {
        monthDatesWithSales.add(liveDaySales.date);
    }
    const monthActiveDays = monthDatesWithSales.size;
    const monthDailyAverage = monthActiveDays > 0 && visibleMonthReport
        ? Number(visibleMonthReport.summary.totalSales) / monthActiveDays : null;
    const monthTotals = useMemo(() => visibleMonthClosings.reduce((a, c) => ({
        cash: a.cash + reportedCash(c), card: a.card + Number(c.sales_card ?? 0),
        pending: a.pending + Number(c.sales_pending ?? 0), recovered: a.recovered + Number(c.debt_recovered ?? 0),
        net: a.net + Number(c.net_sales ?? 0), difference: a.difference + Number(c.difference ?? 0)
    }), { cash: 0, card: 0, pending: 0, recovered: 0, net: 0, difference: 0 }), [visibleMonthClosings]);
    const monthKpisLoading = !initializing && !currentMonthLoaded;
    const periodKpisLoading = !initializing &&
        (loadedReportKey !== periodKey || loadedClosingsKey !== periodKey);
    const hasClosingData = periodClosings.length > 0;
    const periodTotals = useMemo(() => ({
        sales: closingSum(periodClosings, 'tpv_sales'),
        net: closingSum(periodClosings, 'net_sales'),
        cash: periodClosings.reduce((sum, closing) => sum + reportedCash(closing), 0),
        card: closingSum(periodClosings, 'sales_card'),
        pending: closingSum(periodClosings, 'sales_pending'),
        recovered: closingSum(periodClosings, 'debt_recovered'),
        difference: closingSum(periodClosings, 'difference')
    }), [periodClosings]);
    const isCurrentDay = isSingleDay && period.start === format(new Date(), 'yyyy-MM-dd');
    const liveGross = isCurrentDay
        ? liveDaySales?.date === period.start ? liveDaySales.total : dailyReport?.summary.totalSales ?? null
        : null;
    const displayedDaySales = displayedGrossSales({
        isCurrentDay,
        liveGross,
        closingGross: !isCurrentDay && isSingleDay && !embeddedSalesOnly && !embeddedBdpSales && selectedClosing && loadedClosingsKey === periodKey
            ? periodTotals.sales : null,
        ticketGross: dailyReport?.summary.totalSales ?? null,
    });
    const closingTicketDifference = !isCurrentDay && isSingleDay && !embeddedSalesOnly && !embeddedBdpSales &&
        selectedClosing && loadedClosingsKey === periodKey && loadedReportKey === periodKey && dailyReport &&
        !dailyReport.historicalCoverage && Math.abs(periodTotals.sales - dailyReport.summary.totalSales) >= 0.01
        ? periodTotals.sales - dailyReport.summary.totalSales : null;
    const displayedDayNet = displayedNetSales({
        isCurrentDay,
        liveGross,
        closingNet: hasClosingData ? periodTotals.net : null,
        previewGross: previewMode ? dailyReport?.summary.totalSales ?? null : null,
    });
    // "Rendimiento" follows the existing history definition: net sales
    // compared with the mean of up to eight prior same-weekday closings.
    // This is not accounting profitability; that would require product costs.
    const periodPerformance = useMemo(() => {
        let expectedSum = 0;
        let netSum = 0;
        for (const closing of periodClosings) {
            const expected = historicalExpectedNet(closing.closing_date, historicalNetByDate);
            if (expected !== null) {
                expectedSum += expected;
                netSum += Number(closing.net_sales ?? 0);
            }
        }
        return expectedSum > 0 ? (netSum - expectedSum) / expectedSum * 100 : null;
    }, [periodClosings, historicalNetByDate]);
    const weekdayNamesPlural = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
    const performanceTooltip = isSingleDay
        ? 'Comparación con la venta media de los últimos 8 ' + weekdayNamesPlural[parseISO(period.start).getDay()] + '.'
        : 'Comparación con las ventas medias de días equivalentes de las últimas 8 semanas.';
    const mobileMonth = mobileScope === 'month';
    const showLabor = !embeddedSalesOnly;
    const periodLabor = useSalesLaborRatio(showLabor && !initializing && previewMode !== 'month' ? period.start : undefined, period.end, closingRefresh);
    const monthLabor = useSalesLaborRatio(showLabor && !initializing && previewMode !== 'day' ? monthStart : undefined, monthEnd, closingRefresh);
    const mobileKpisLoading = mobileMonth ? monthKpisLoading : periodKpisLoading;
    const mobileReport = mobileMonth ? visibleMonthReport : dailyReport;
    const mobileBreakdown = mobileMonth ? monthBreakdown : periodBreakdown;
    const mobileExtras = mobileMonth ? (visibleMonthClosings.length ? monthTotals : null) : (hasClosingData ? periodTotals : null);
    const mobileFinancialItems = financialSummaryItems(mobileExtras ?? undefined,
        mobileMonth ? null : periodPerformance,
        mobileMonth ? monthTicketPercentages : periodTicketPercentages, performanceTooltip)
        .map(item => (mobileMonth || previewMode === 'month') && item.label === 'Rendimiento'
            ? { ...item, label: 'Media', value: monthDailyAverage === null ? '' : euro(monthDailyAverage),
                tooltip: 'Facturación mensual dividida entre los días con ventas positivas. El día abierto cuenta si ya registra ventas.' } : item);
    const mobileActiveSelection = crossSelection?.scope === mobileScope ? crossSelection : null;
    // Si se filtra una hora, conservar los datos originales de las horas vecinas
    // para que sigan visibles y atenuadas, como en los widgets del inicio.
    const mobileHoursSource = previewMode === 'month' ? visibleMonthReport?.hours : mobileActiveSelection?.kind === 'hour'
        ? dailyReport?.hours
        : periodBreakdown?.hours ?? dailyReport?.hours;
    const mobileHours = Array.from({ length: 16 }, (_, i) => {
        const hour = i + 7;
        const record = mobileHoursSource?.find(row => Number(row.hour) === hour);
        return { hour, count: Number(record?.count ?? 0), total: Number(record?.total ?? 0) };
    });
    const peakMobile = Math.max(1, ...mobileHours.map(item => item.total));
    const hourPoints = mobileHours.map((item, i) => ({ x: (i + 0.5) * 10, y: 64 - item.total / peakMobile * 55 }));
    const mobileHourlyPath = hourPoints.map((item, i) => `${i === 0 ? 'M' : 'L'}${item.x} ${item.y}`).join(' ');
    const mobileHourlyArea = `${mobileHourlyPath} L${hourPoints[hourPoints.length - 1].x} 64 L${hourPoints[0].x} 64 Z`;
    const currentHour = mobileActiveSelection?.kind === 'hour' ? mobileActiveSelection.hour : null;
    const topMobileHours = mobileHours.filter(item => item.count > 0)
        .sort((a, b) => b.total - a.total || a.hour - b.hour).slice(0, 3);
    const mobileLiveHour = mobileMonth ? null : liveHour;
    const liveMobileSlot = mobileLiveHour !== null ? mobileHours[mobileLiveHour - FIRST_SALES_HOUR] : null;
    const rankedMobileHours = liveMobileSlot
        ? [liveMobileSlot, ...topMobileHours.filter(item => item.hour !== mobileLiveHour).slice(0, 2)]
        : topMobileHours;
    const mobileVisibleHours = currentHour !== null
        ? [mobileHours[currentHour - 8] ?? null, mobileHours[currentHour - 7] ?? null, mobileHours[currentHour - 6] ?? null]
        : [rankedMobileHours[0] ?? null, rankedMobileHours[1] ?? null, rankedMobileHours[2] ?? null];

    const mobileTicketRows = mobileActiveSelection ? (crossResult?.tickets ?? []) :
        mobileMonth ? (mobileMonthTickets.key === monthTicketKey ? mobileMonthTickets.values : []) : tickets;
    const mobileMoreTickets = mobileActiveSelection ? canLoadMore :
        mobileMonth ? (mobileMonthTickets.key === monthTicketKey && mobileMonthTickets.hasMore) : canLoadMore;
    const navigateMobilePeriod = (delta: number) => {
        if (previewMode === 'day') return;
        if (mobileMonth) {
            setMonthTicketPage(0);
            navigateSummaryMonth(delta);
        } else {
            const start = parseISO(delta < 0 ? period.start : period.end);
            selectDate(format(new Date(start.getFullYear(), start.getMonth(), start.getDate() + delta), 'yyyy-MM-dd'));
        }
    };
    if (initializing) return (
        <div className="flex h-full min-h-0 w-full flex-1 items-center justify-center" role="status" aria-label="Cargando ventas y cierres">
            <LoadingSpinner size="lg" className="text-sky-200"/>
        </div>
    );
    return (
        <>
        <div data-component="HistoryMobileWorkspace" data-page="ventas-consolidated" data-presentation={embeddedMode ? 'modal' : 'page'}
            className={cn("mx-auto flex w-full max-w-[640px] min-w-0 flex-col gap-3 px-2 pb-8 pt-2 text-white lg:hidden", previewMode && "!flex !max-w-none !px-2 !pb-3")}>
            {!previewMode && <header className="flex min-w-0 items-center justify-between gap-2 px-1">
                <h1 className="min-w-0 whitespace-nowrap text-base font-extrabold sm:text-lg">Ventas y cierres</h1>
                <div className="flex shrink-0 items-center gap-1 min-[440px]:gap-1.5">
                    <div className="relative">
                        <button type="button" aria-label="Informes TPV" aria-expanded={reportMenuOpen}
                            onClick={() => setReportMenuOpen(value => !value)}
                            className="inline-flex items-center gap-1 rounded-md border border-white/20 px-2 py-2 text-[10px] font-semibold">
                            <FileText size={15}/> <span className="hidden min-[440px]:inline">Informes TPV</span> <ChevronDown size={12}/>
                        </button>
                        {reportMenuOpen && (
                            <div className="absolute right-0 top-full z-[40] mt-1 min-w-[175px] space-y-1 rounded-lg border border-white/25 bg-[#192b52] p-1 shadow-xl">
                                {([
                                    { name: 'Informe TPV', src: photos.bdpUrl, icon: FileText },
                                    { name: 'Datáfonos', src: photos.dataphoneUrl, icon: CreditCard }
                                ] as const).map(item => (
                                    <button key={item.name} type="button" disabled={!item.src}
                                        onClick={() => { if (item.src) setOpenPhoto({ src: item.src, alt: item.name }); setReportMenuOpen(false); }}
                                        className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs hover:bg-white/10 disabled:opacity-40">
                                        <item.icon size={15}/> {item.name}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    <button type="button" aria-label="Filtrar fecha o periodo" onClick={() => setFilterOpen(true)}
                        className="rounded-md border border-white/20 p-2"><Filter size={17}/></button>
                    {activeFilter && <button type="button" aria-label="Quitar filtro" onClick={clearAllFilters}
                        className="rounded-md border border-white/20 p-2"><X size={17}/></button>}
                    {canConsultProductStats && <button type="button" title="Estadísticas de productos" aria-label="Estadísticas de productos" onClick={() => setProductStatsOpen(true)} className="rounded-md p-2 text-white/85 hover:bg-white/10"><ChartNoAxesColumnIncreasing size={18}/></button>}
                </div>
            </header>}
            {embeddedSalesOnly ? (
                <section aria-label="Ventas" className="ventas-kpi-primary flex min-h-[61px] min-w-0 flex-col items-center justify-center rounded-lg border px-2.5 py-1.5" data-kpi-tone="sales">
                    <span className="text-[11px] font-medium text-white/75">Ventas</span>
                    <strong className="text-[clamp(16px,4.8vw,23px)] font-bold leading-tight tabular-nums">
                        {mobileKpisLoading ? <LoadingSpinner size="sm" className="text-white/85"/> : euroNonZero(displayedDaySales) || ' '}
                    </strong>
                </section>
            ) : (
            <section className="rounded-xl border border-white/25 bg-[var(--color-envolvente-bajo)] px-3 pb-2 pt-2">
                <div className="flex min-w-0 items-center justify-between gap-2 border-b border-white/15 pb-2">
                    <div className="flex min-w-0 items-center gap-0.5">
                        {previewMode !== 'day' && <button type="button" onClick={() => navigateMobilePeriod(-1)}
                            aria-label="Fecha anterior" className="shrink-0 rounded p-1 text-white/75"><ChevronLeft size={16}/></button>}
                        <strong className="min-w-0 whitespace-nowrap text-[11px] font-semibold capitalize tabular-nums">
                            {previewMode === 'month' ? monthLabel :
                                isSingleDay ? format(parseISO(period.start), 'EEE d MMM yy', { locale: es }).replace('.', '')
                                : periodTitle}
                        </strong>
                        {previewMode !== 'day' && <button type="button" onClick={() => navigateMobilePeriod(1)}
                            aria-label="Fecha siguiente" className="shrink-0 rounded p-1 text-white/75"><ChevronRight size={16}/></button>}
                        {!previewMode && isSingleDay && selectedClosing?.weather && (
                            <span className="inline-flex min-w-0 items-center gap-1 text-[10px] text-white/65"
                                title={selectedClosing.weather}>
                                {selectedWeatherIcon && <Image src={selectedWeatherIcon} alt="" width={13} height={13} className="h-[13px] w-[13px] shrink-0 object-contain"/>}
                                <span className="max-w-[65px] truncate">{selectedClosing.weather}</span>
                            </span>
                        )}
                    </div>
                    <div className="flex min-w-0 shrink-0 items-center gap-1.5">
                        {!previewMode && <TicketHeaderStats report={mobileMonth ? visibleMonthReport : dailyReport}/>} 
                        {!previewMode && isSingleDay && selectedClosing && selectedClosing.tpv_terminal !== 'HIST_BDP_PDF' && canEditClosings && (
                            <button type="button" aria-label="Editar cierre" title="Editar cierre"
                                onClick={() => setEditingClosingId(selectedClosing.id)}
                                className="ml-0.5 shrink-0 rounded p-1 text-white/75">
                                <Pencil size={15}/>
                            </button>
                        )}
                    </div>
                </div>
                {!mobileMonth && closingTicketDifference !== null && (
                    <p role="status" className="mt-1.5 text-[10px] leading-snug text-amber-100/85">
                        El cierre y los tickets importados difieren en {euroNonZero(Math.abs(closingTicketDifference))}.
                        El detalle conserva los tickets reales.
                    </p>
                )}
                {mobileReport?.historicalCoverage && (
                    <p role="status" className="mt-1.5 text-[10px] leading-snug text-amber-100/85">
                        Ventas históricas BDP recuperadas: sin desglose completo por productos u horas.
                    </p>
                )}
                <div data-element={showLabor ? "sales-kpi-row" : undefined} className={cn("mt-2 grid gap-1.5", showLabor ? "grid-cols-3" : "grid-cols-2")}>
                    {[
                        { label: 'Ventas', value: mobileMonth
                            ? mobileReport ? euroNonZero(mobileReport.summary.totalSales) : ''
                            : euroNonZero(displayedDaySales), tone: 'sales' as const },
                        { label: 'Venta neta',
                          value: mobileMonth
                              ? mobileExtras ? euroNonZero(mobileExtras.net) : ''
                              : euroNonZero(displayedDayNet),
                          tone: 'net' as const },
                    ].map(item => (
                        <div key={item.label} data-kpi-tone={item.tone}
                            className="ventas-kpi-primary flex min-h-[61px] min-w-0 flex-col justify-center rounded-lg border px-2.5 py-1.5">
                            <span className="block text-[11px] font-medium text-white/75">{item.label}</span>
                            <strong className="mt-0.5 flex min-h-[24px] min-w-0 items-center whitespace-nowrap text-[clamp(16px,4.8vw,23px)] font-bold leading-tight tabular-nums">
                                {mobileKpisLoading ? <LoadingSpinner size="sm" className="text-white/85"/> : item.value || ' '}
                            </strong>
                        </div>
                    ))}
                    {showLabor && <SalesLaborKpi instance="ventas-movil-mano-de-obra" insidePreview={Boolean(embeddedMode)} {...(mobileMonth ? monthLabor : periodLabor)}/>}
                </div>
                {(!previewMode || Boolean(embeddedMode)) && <div data-element="financial-kpi-grid" className="mt-1.5 grid grid-cols-3 gap-1.5">
                    {mobileFinancialItems.slice(0, 3).map((item) => {
                        const actionable = item.payment === 'card';
                        const detail = item.label === 'Rendimiento' ? 'performance' : item.label === 'Efectivo' ? 'cash' : null;
                        const selected = mobileActiveSelection?.kind === 'payment' && mobileActiveSelection.payment === item.payment;
                        const tone = cn(
                            'flex min-w-0 justify-center rounded-md border px-1.5 text-left',
                            'min-h-[46px] flex-col py-1',
                            item.tone ?? 'border-white/15 bg-white/[0.04]',
                            selected && 'ring-1 ring-sky-300'
                        );
                        const body = <>
                            <span className="flex min-w-0 items-center justify-between gap-0.5">
                                <span className="min-w-0 truncate text-[10px] text-white/70">{item.label}</span>
                                {(item.payment === 'cash' || item.payment === 'card') && item.ticketPercent != null && (
                                    <span className="shrink-0 text-right text-[9px] tabular-nums text-white/70">
                                        {item.ticketPercent.toLocaleString('es-ES', { maximumFractionDigits: 1 })}%
                                    </span>
                                )}
                            </span>
                            <strong className="mt-0.5 flex min-h-[16px] items-center break-words text-[12px] font-semibold leading-tight tabular-nums">
                                {mobileKpisLoading ? <LoadingSpinner size="sm" className="text-white/85"/> : item.value || ' '}
                            </strong>
                        </>;
                        return actionable || detail ? (
                            <button key={item.label} type="button" data-crossfilter-trigger={actionable}
                                onClick={() => detail ? setMobileInfo(detail) :
                                    item.payment && onChooseCross({ kind: 'payment', payment: item.payment, scope: 'period' })}
                                aria-pressed={actionable ? selected : undefined}
                                className={tone}>{body}</button>
                        ) : <div key={item.label} className={tone}>{body}</div>;
                    })}
                    {mobileFinancialItems.slice(3).map(item => {
                        const pending = item.payment === 'pending';
                        const selected = pending && mobileActiveSelection?.kind === 'payment' &&
                            mobileActiveSelection.payment === 'pending';
                        const content = <>
                            <span className="text-[10px] font-medium leading-tight text-white/75">{item.label}</span>
                            <strong className="mt-0.5 min-h-[16px] min-w-0 text-[12px] font-semibold leading-tight tabular-nums text-white [overflow-wrap:anywhere]">
                                {mobileKpisLoading ? <LoadingSpinner size="sm" className="text-white/85"/> : item.value || ' '}
                            </strong>
                        </>;
                        const cellClass = 'ventas-settlement-kpi flex min-h-[46px] w-full min-w-0 flex-col items-start justify-center rounded-md border px-1.5 py-1 text-left';
                        return pending ? (
                            <button key={item.label} type="button" data-element="financial-settlement-item" data-crossfilter-trigger
                                aria-pressed={selected}
                                onClick={() => onChooseCross({ kind: 'payment', payment: 'pending', scope: mobileScope })}
                                className={cn(cellClass, selected && 'ring-1 ring-inset ring-white/75')}>
                                {content}
                            </button>
                        ) : (
                            <div key={item.label} data-element="financial-settlement-item" className={cellClass}>{content}</div>
                        );
                    })}
                </div>
                }
            </section>
            )}
            <div className="min-w-0">
                <section data-element="mobile-sales-hours-card" className="flex h-[143px] min-w-0 flex-col overflow-hidden rounded-xl border border-white/25 bg-[var(--color-envolvente-bajo)] px-2 py-1.5">
                    <div className="mb-0.5 flex shrink-0 items-center justify-between">
                        <h2 className="text-[11px] font-bold uppercase">Horas</h2>
                        {mobileActiveSelection?.kind === 'hour' && (
                            <button type="button" data-crossfilter-trigger data-mobile-hour-select
                                onClick={() => onChooseCross(mobileActiveSelection)}
                                className="text-[9px] font-semibold text-sky-200 hover:text-white">
                                Quitar filtro <X size={10} className="inline-block"/>
                            </button>
                        )}
                    </div>
                    <div className="relative h-[35px] shrink-0" role="group"
                        aria-label="Gráfica horaria: pulsa un punto para filtrar ventas, productos y tickets">
                        <svg viewBox="0 0 160 70" className="pointer-events-none h-[25px] w-full text-[#70b5ff]"
                            preserveAspectRatio="none" aria-hidden="true">
                            <path d="M0 64 H160" stroke="currentColor" strokeOpacity=".23" strokeWidth="1"/>
                            <path d={mobileHourlyArea} fill="currentColor" fillOpacity=".13"/>
                            <path d={mobileHourlyPath} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
                        </svg>
                        {currentHour !== null && currentHour >= 7 && currentHour <= 22 && (
                            <span aria-hidden="true"
                                className="pointer-events-none absolute z-[1] h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#70b5ff] shadow-sm"
                                style={{
                                    left: `${(currentHour - 7 + 0.5) / mobileHours.length * 100}%`,
                                    top: `${hourPoints[currentHour - 7].y / 70 * 25}px`,
                                }}/>
                        )}
                        {mobileHours.map((hour, index) => (
                            <button key={hour.hour} type="button" data-crossfilter-trigger data-mobile-hour-select
                                onClick={() => onChooseCross({ kind: 'hour', hour: hour.hour, scope: mobileMonth ? 'month' : 'period' })}
                                aria-pressed={currentHour === hour.hour}
                                aria-label={`${hour.hour}:00 a ${hour.hour + 1}:00, ${hour.count} tickets, ${euro(hour.total)}. Pulsar para ${currentHour === hour.hour ? 'quitar el filtro' : 'filtrar ventas, productos y tickets'}`}
                                title={`${hour.hour}:00 - ${hour.hour + 1}:00 · ${euro(hour.total)}`}
                                style={{ left: `${index / mobileHours.length * 100}%`, width: `${100 / mobileHours.length}%` }}
                                className="absolute top-0 z-[2] h-[25px] cursor-pointer touch-manipulation focus-visible:rounded-sm focus-visible:outline focus-visible:outline-1 focus-visible:outline-sky-200"/>
                        ))}
                        <div className="flex justify-between text-[8px] text-white/55"><span>7h</span><span>23h</span></div>
                    </div>
                    <div className="custom-scrollbar mt-1 min-h-0 flex-1 overflow-y-auto">
                        <div className="grid h-[13px] grid-cols-[minmax(0,1.15fr)_minmax(0,0.65fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1 px-1 text-[8px] leading-none text-white/45">
                            <span>Tramo</span>
                            <span className="text-center">Tickets</span>
                            <span className="text-right">Medio</span>
                            <span className="text-right">Importe</span>
                        </div>
                        {mobileVisibleHours.map((hour, index) => hour ? (
                            <button key={hour.hour} type="button" data-crossfilter-trigger data-mobile-hour-select
                                onClick={() => onChooseCross({ kind: 'hour', hour: hour.hour, scope: mobileMonth ? 'month' : 'period' })}
                                aria-pressed={mobileActiveSelection?.kind === 'hour' && mobileActiveSelection.hour === hour.hour}
                                className={cn('grid h-[18px] w-full grid-cols-[minmax(0,1.15fr)_minmax(0,0.65fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1 rounded px-1 text-left text-[9px] leading-none tabular-nums transition-opacity',
                                    mobileActiveSelection?.kind === 'hour' && hour.hour !== mobileActiveSelection.hour && 'opacity-35',
                                    mobileActiveSelection?.kind === 'hour' && hour.hour === mobileActiveSelection.hour && 'font-bold text-white')}
                                title={`${hour.hour}:00 - ${hour.hour + 1}:00 · ${hour.count} tickets · media ${hour.count ? euro(hour.total / hour.count) : '—'} · ${euro(hour.total)}`}>
                                <span className="min-w-0 whitespace-nowrap font-medium"
                                    style={hour.hour === mobileLiveHour ? { color: '#4ade80' } : undefined}>{hour.hour}:00 - {hour.hour + 1}:00</span>
                                <span className="min-w-0 whitespace-nowrap text-center text-white/70">{hour.count}</span>
                                <span className="min-w-0 whitespace-nowrap text-right text-white/70">
                                    {hour.count ? euro(hour.total / hour.count) : '—'}
                                </span>
                                <span className="min-w-0 whitespace-nowrap text-right font-semibold text-teal-200"
                                    style={hour.hour === mobileLiveHour ? { color: '#4ade80' } : undefined}>{Math.round(hour.total).toLocaleString('es-ES', { useGrouping: 'always' })} €</span>
                            </button>
                        ) : <div key={index} className="h-[18px]"/>)}
                    </div>
                </section>
            </div>
            <section data-element="mobile-sales-detail-card" className={cn(
                'relative min-w-0 rounded-xl border border-white/25 bg-[var(--color-envolvente-bajo)] px-2 pb-3 pt-2',
                !previewMode && mobileView !== 'live' && 'min-h-[410px]'
            )}>
                <nav className="mb-2 grid grid-cols-3 gap-1 border-b border-white/15 pb-2" aria-label="Detalle de ventas">
                    {(previewMode && !embeddedShowLive
                    ? ([{ id: 'products', label: 'Productos' }, { id: 'tickets', label: 'Tickets' }] as const)
                    : ([{ id: 'products', label: 'Productos' }, { id: 'tickets', label: 'Tickets' }, { id: 'live', label: 'Live' }] as const)
                ).map(item => (
                        <button key={item.id} type="button" aria-pressed={mobileView === item.id}
                            onClick={() => setMobileView(item.id)}
                            className={cn('rounded-md px-1 py-2 text-[11px] font-semibold',
                                mobileView === item.id ? 'bg-sky-400/20 text-white' : 'text-white/65')}>
                            {item.id === 'live' && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400"/>}{item.label}
                        </button>
                    ))}
                </nav>
                {mobileView === 'live' ? <div data-element="mobile-ventas-live"><RadarSala variant="ventas"/></div>
                  : mobileView === 'products' ? (
                    <div data-element="preview-products-viewport" className="h-[350px] min-w-0">
                        <SalesBreakdown report={previewMode === 'month' ? monthBreakdown : periodBreakdown} baseReport={previewMode === 'month' ? visibleMonthReport : dailyReport} scope={previewMode === 'month' ? 'month' : 'period'}
                            selection={paymentOnly ? null : mobileActiveSelection}
                            onSelect={onChooseCross} productThumbnails={productThumbnails}
                            rangeStart={previewMode === 'month' ? monthStart : period.start} rangeEnd={previewMode === 'month' ? monthEnd : period.end} mobileView="products"/>
                    </div>
                  ) : (
                    <div data-element="preview-tickets-viewport" className="space-y-1">
                        <div className="custom-scrollbar max-h-[390px] space-y-1 overflow-y-auto">
                            {(previewMode ? mobileTicketRows : visibleTickets).map((ticket, index) => (
                                <MobileSalesTicket key={ticket.numero_documento || index} ticket={ticket}
                                    cachedItems={ticket.bdpItems ?? linesByTicket[ticket.numero_documento]} bdpSales={embeddedBdpSales}/>
                            ))}
                            {!(previewMode ? mobileTicketRows : visibleTickets).length && !dayLoading && !crossLoading &&
                                <p className="py-6 text-center text-xs text-white/55">No hay facturas para este periodo.</p>}
                        </div>
                        {(crossSelection ? crossError : dayError) && (
                            <p className="text-center text-xs text-rose-200">No se pudieron cargar los tickets.</p>
                        )}
                        {(crossSelection ? crossLoading : dayLoading) && (
                            <p className="text-center text-xs text-white/60">Cargando tickets…</p>
                        )}
                        {(previewMode ? mobileMoreTickets : canLoadMore) && (
                            <button type="button" onClick={() => previewMode === 'month'
                                ? setMonthTicketPage(current => current + 20)
                                : crossSelection
                                ? setCrossPage(current => current + PAGE_SIZE)
                                : setPage(current => current + PAGE_SIZE)}
                                className="w-full rounded-md border border-white/25 py-2 text-xs">Ver más</button>
                        )}
                    </div>
                )}
                {mobileView !== 'live' && (
                    (mobileMonth ? monthKpisLoading : periodKpisLoading || dayLoading) || crossLoading
                ) && (
                    <div data-element="mobile-sales-loading" role="status" aria-label="Cargando detalle de ventas"
                         className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-[var(--color-envolvente-bajo)]/90">
                        <LoadingSpinner size="lg" className="text-sky-200"/>
                    </div>
                )}
            </section>
        </div>


        <div data-component="HistoryDesktopWorkspace" data-page="ventas-consolidated" data-presentation={embeddedMode ? 'modal' : 'page'} className={cn("history-desktop-workspace mx-auto hidden w-full min-w-0 flex-col px-3 pb-3 pt-1 lg:flex", previewMode && "!hidden")}>
            <div className="mb-3 flex shrink-0 items-baseline justify-between gap-4 text-white">
                <div className="flex min-w-0 items-baseline gap-4">
                    <h1 className="text-xl font-black">Ventas y cierres</h1>
                    <span className="truncate text-xs capitalize text-white/60">{periodTitle}</span>
                </div>
            </div>
            <div className="history-desktop-board grid min-h-0 flex-1 items-start gap-4">
                <div data-element="summary-stack" className="min-h-0 min-w-0">
                    <SummaryCard title="Mensual" dateText={monthLabel} report={visibleMonthReport}
                        breakdownReport={monthBreakdown}
                        extras={visibleMonthClosings.length ? monthTotals : undefined}
                        dailyAverage={monthDailyAverage} ticketPercents={monthTicketPercentages}
                        onNavigateMonth={navigateSummaryMonth}
                        scope="month" selection={crossSelection} onSelect={onChooseCross}
                        productThumbnails={productThumbnails} cashBreakdown={monthCashBreakdown} rangeStart={monthStart} rangeEnd={monthEnd}
                        labor={showLabor && <SalesLaborKpi instance="ventas-mes-mano-de-obra" {...monthLabor}/>}
                        loading={monthKpisLoading}/>
                </div>
                <div data-element="selected-day" className="min-h-0 min-w-0">
                    <section className="history-desktop-day flex h-full min-h-0 flex-col overflow-hidden rounded-[var(--radio-control)] border border-white/40 bg-[var(--color-envolvente-bajo)] text-white">
                        <header data-element="sales-desktop-header"
                            className="relative flex h-[36px] min-h-[36px] shrink-0 items-center justify-between gap-2 border-b border-white/15 px-3">
                            <div data-element="sales-desktop-header-left" className="flex min-w-0 shrink-0 items-center gap-1">
                                {isSingleDay && selectedClosing && (
                                    <button type="button" disabled={!photos.bdpUrl && !photos.dataphoneUrl}
                                        onClick={() => { setReportZoom({ tpv: 0, dataphones: 0 }); setReportsOpen(true); }}
                                        className="shrink-0 rounded border border-white/25 px-2 py-1 text-[10px] font-medium text-white/85 enabled:hover:bg-white/10 disabled:opacity-40">
                                        Informes
                                    </button>
                                )}
                                {isSingleDay && selectedClosing?.weather && (
                                    <span title={selectedClosing.weather}
                                        className="inline-flex min-w-0 shrink-0 items-center text-white/70">
                                        {selectedWeatherIcon ? (
                                            <Image src={selectedWeatherIcon} alt={'Clima: ' + selectedClosing.weather} width={13} height={13} className="h-[13px] w-[13px] shrink-0 object-contain"/>
                                        ) : (
                                            <span className="max-w-[65px] truncate text-[10px]">{selectedClosing.weather}</span>
                                        )}
                                    </span>
                                )}
                                {returnPeriod && (
                                    <button type="button" onClick={restorePeriod}
                                        aria-label={'Volver al periodo ' + periodLabel(returnPeriod)}
                                        className="inline-flex max-w-[140px] shrink-0 items-center gap-0.5 rounded border border-sky-400/35 px-1.5 py-1 text-[10px] text-sky-200 hover:bg-white/10"
                                        title={'Volver a ' + periodLabel(returnPeriod)}>
                                        <ArrowLeft size={12} className="shrink-0"/>
                                        <span data-element="sales-desktop-return-label" className="truncate">Volver al periodo</span>
                                    </button>
                                )}
                            </div>
                            <nav data-element="sales-desktop-header-center"
                                className="absolute left-1/2 flex max-w-[54%] -translate-x-1/2 items-center gap-0.5"
                                aria-label="Navegar por fechas de ventas">
                                <button type="button" onClick={() => {
                                    const day = parseISO(period.start);
                                    selectDate(format(addDays(day, -1), 'yyyy-MM-dd'));
                                }} aria-label="Fecha anterior" className="shrink-0 rounded p-1 text-white/75 hover:bg-white/10">
                                    <ChevronLeft size={16}/>
                                </button>
                                <strong className="min-w-0 truncate whitespace-nowrap text-[11px] font-semibold capitalize"
                                    title={periodTitle}>
                                    {isSingleDay ? format(parseISO(period.start), 'EEE d MMM yy', { locale: es }).replace('.', '') : periodTitle}
                                </strong>

                                <button type="button" onClick={() => {
                                    const day = parseISO(period.end);
                                    selectDate(format(addDays(day, 1), 'yyyy-MM-dd'));
                                }} aria-label="Fecha siguiente" className="shrink-0 rounded p-1 text-white/75 hover:bg-white/10">
                                    <ChevronRight size={16}/>
                                </button>

                            </nav>
                            <div data-element="sales-desktop-header-right" className="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-1.5">
                                <TicketHeaderStats report={dailyReport}/>
                                {isSingleDay && selectedClosing && selectedClosing.tpv_terminal !== 'HIST_BDP_PDF' && canEditClosings && (
                                    <button type="button"
                                        aria-label={'Editar cierre del ' + periodTitle} title="Editar cierre"
                                        onClick={() => setEditingClosingId(selectedClosing.id)}
                                        className="inline-flex h-6 w-4 shrink-0 items-center justify-center border-0 bg-transparent p-0 font-normal text-white/65 shadow-none hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70">
                                        <Pencil size={13} strokeWidth={1.6} aria-hidden="true"/>
                                    </button>
                                )}
                            </div>
                        </header>
                        <div data-element="day-financials" className="shrink-0 border-b border-white/10 px-3 py-3">
                            <FinancialKpiHeader
                                sales={euroNonZero(displayedDaySales)}
                                net={euroNonZero(displayedDayNet)}
                                items={financialSummaryItems(hasClosingData ? periodTotals : undefined, periodPerformance, periodTicketPercentages, performanceTooltip)}
                                scope="period" selection={crossSelection} onSelect={onChooseCross} cashBreakdown={periodCashBreakdown}
                                labor={showLabor && <SalesLaborKpi instance="ventas-periodo-mano-de-obra" {...periodLabor}/>}
                                loading={periodKpisLoading}/>
                        </div>
                        {closingTicketDifference !== null && (
                            <p role="status" className="border-b border-amber-300/20 px-3 py-1.5 text-[10px] text-amber-100/85">
                                El cierre y los tickets importados difieren en {euroNonZero(Math.abs(closingTicketDifference))}.
                                El detalle conserva los tickets reales.
                            </p>
                        )}
                        {dailyReport?.historicalCoverage && (
                            <p role="status" className="border-b border-amber-300/20 px-3 py-1.5 text-[10px] text-amber-100/85">
                                {dailyReport.historicalCoverage.days} jornadas históricas BDP: ventas y número de documentos recuperados.
                                No consta el detalle completo de productos, horas o tickets.
                            </p>
                        )}
                        <div data-element="day-breakdown" className="relative min-h-0 flex-1 overflow-hidden px-3 pb-4 pt-2">
                            <SalesBreakdown report={periodBreakdown} baseReport={dailyReport} scope="period"
                                selection={paymentOnly ? null : crossSelection} onSelect={onChooseCross}
                                productThumbnails={productThumbnails} rangeStart={period.start} rangeEnd={period.end}
                                liveHour={liveHour}/>
                            {(periodKpisLoading || (crossLoading && crossSelection?.scope === 'period')) && (
                                <div role="status" aria-label="Actualizando detalle de ventas"
                                    className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--color-envolvente-bajo)]/90">
                                    <LoadingSpinner size="lg" className="text-sky-200"/>
                                </div>
                            )}
                        </div>
                    </section>
                </div>
                <div data-element="calendar-column" className="flex min-h-0 min-w-0 flex-col">
                    <nav data-element="calendar-navigation" className="relative flex shrink-0 items-center justify-between gap-1 text-white" aria-label="Cambiar mes de ventas">
                        <div className="flex min-w-0 flex-1 items-center justify-center gap-0.5"><button type="button" onClick={() => navigateMonth(-1)} aria-label="Mes anterior" className="rounded p-1.5 hover:bg-white/10"><ChevronLeft size={19}/></button>
                        <strong className="min-w-0 truncate text-center text-xs font-semibold capitalize xl:text-sm" title={calendarMonthLabel}>{calendarMonthLabel}</strong>
                        <button type="button" onClick={() => navigateMonth(1)} aria-label="Mes siguiente" className="rounded p-1.5 hover:bg-white/10"><ChevronRight size={19}/></button></div>
                        <div className="relative inline-flex shrink-0 items-center gap-1 pr-1">
                            {canConsultProductStats && <button type="button" onClick={() => setProductStatsOpen(true)} className="rounded border border-white/30 px-2 py-1 text-[11px] hover:bg-white/10" aria-label="Estadísticas de productos">Producto</button>}
                            <button type="button" onClick={() => setFilterOpen(true)}
                                className="inline-flex items-center gap-1 rounded border border-white/30 px-2 py-1 text-[11px] hover:bg-white/10"
                                aria-label="Filtrar por fecha">
                                <Filter size={13}/> Filtro
                            </button>
                            {activeFilter !== null && (
                                <button type="button" onClick={clearAllFilters}
                                    className="absolute right-0 top-0 z-10 flex h-[17px] w-[17px] items-center justify-center rounded-full border border-white bg-red-600 text-white shadow-sm transition-colors hover:bg-red-700"
                                    title="Quitar todos los filtros"
                                    aria-label="Quitar todos los filtros">
                                    <X size={11} strokeWidth={3}/>
                                </button>
                            )}
                        </div>
                    </nav>
                    <section data-element="calendar" className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radio-control)] border border-zinc-200 bg-white text-zinc-900">
                        <MonthCalendarFrame flush className="history-desktop-month-cal-chrome">
                            <div className="month-cal-weeks history-desktop-cal-weeks" style={{ gridTemplateRows: 'repeat(' + calendarWeeks.length + ',minmax(0,1fr))' }}>
                                {calendarWeeks.map((week, index) => {
                                    const chart = calendarWeekChart(calendarWeekSeries[index], calendarChartFloor, calendarChartCeil);
                                    return (
                                        <div key={index} className="month-cal-week relative grid min-h-0 grid-cols-7 overflow-hidden border-b border-gray-100 last:border-0">
                                            {chart.length > 0 && (
                                                <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full"
                                                    viewBox="0 0 700 100" preserveAspectRatio="none">
                                                    {chart.map((segment, chartIndex) => (
                                                        <g key={chartIndex}>
                                                            {segment.area && <path d={segment.area} fill="#60a5fa" fillOpacity="0.13"/>}
                                                            {segment.line && <path d={segment.line} fill="none" stroke="#60a5fa" strokeWidth="2"
                                                                strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>}
                                                        </g>
                                                    ))}
                                                </svg>
                                            )}
                                            {week.map((day, dayIndex) => {
                                                const iso = format(day, 'yyyy-MM-dd');
                                                const closing = byDate.get(iso);
                                                const isLiveToday = iso === currentSalesDate && calendarLiveToday !== null;
                                                const net = isLiveToday ? calendarLiveToday
                                                    : closing?.net_sales == null ? null : Number(closing.net_sales);
                                                const visibleNet = net !== null && Number.isFinite(net) && net !== 0;
                                                const expectedNet = visibleNet && !isLiveToday && calendarHistoricalNet
                                                    ? historicalExpectedNet(iso, calendarHistoricalNet) : null;
                                                const calendarImproved = expectedNet !== null && net !== null && net > expectedNet + 0.005;
                                                const calendarDeclined = expectedNet !== null && net !== null && net < expectedNet - 0.005;
                                                const performanceDescription = calendarImproved
                                                    ? ', por encima de la media de días equivalentes'
                                                    : calendarDeclined ? ', por debajo de la media de días equivalentes' : '';
                                                const selected = iso >= period.start && iso <= period.end;
                                                // El rango forma una sola superficie por fila, sin un relieve separado en cada importe.
                                                const rangeStart = selected && (dayIndex === 0 || format(week[dayIndex - 1], 'yyyy-MM-dd') < period.start);
                                                const rangeEnd = selected && (dayIndex === week.length - 1 || format(week[dayIndex + 1], 'yyyy-MM-dd') > period.end);
                                                const rangePosition = !selected ? undefined
                                                    : rangeStart && rangeEnd ? 'single'
                                                        : rangeStart ? 'start' : rangeEnd ? 'end' : 'middle';
                                                return (
                                                    <button key={iso} type="button" onClick={() => selectDate(iso)}
                                                        aria-pressed={selected}
                                                        data-sales-range={rangePosition}
                                                        aria-label={'Seleccionar ' + iso + (visibleNet ? (isLiveToday ? ', ventas de hoy en curso ' : ', venta neta ') + euro(net) : '') + performanceDescription}
                                                        className={cn(
                                                            'month-cal-cell relative z-[1] flex min-h-0 min-w-0 flex-col border-r border-gray-100 bg-transparent p-0.5 last:border-r-0 transition-colors hover:bg-sky-50/40',
                                                            !isSameMonth(day, month) && !selected && 'opacity-35'
                                                        )}>
                                                        <span data-element="sales-calendar-day-heading" className="flex h-[17px] w-full shrink-0 items-start justify-end pr-0.5">
                                                            <span data-element="sales-calendar-day-number" className={cn(
                                                                'inline-block min-w-[12px] text-center text-[10px] font-medium leading-[14px] tabular-nums',
                                                                selected ? 'border-b-2 border-[#3976ae] font-bold text-[#225787]' : 'text-slate-400'
                                                            )}>{format(day, 'd')}</span>
                                                        </span>
                                                        {visibleNet && (
                                                            <div data-element="sales-calendar-amount-slot" className="flex min-h-0 w-full flex-1 items-center justify-center px-0.5 text-center">
                                                                <span title={(isLiveToday ? 'Ventas de hoy (en curso): ' : '') + euro(net) + performanceDescription} className={cn(
                                                                    'inline-flex w-max max-w-none items-center justify-center gap-1 whitespace-nowrap rounded-md border px-1 py-1 text-[clamp(9px,0.78vw,12px)] font-semibold leading-none tracking-[-0.025em] text-zinc-900 tabular-nums',
                                                                    calendarSalesTone(net)
                                                                )}>
                                                                    {isLiveToday ? <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" /> : null}
                                                                    {(calendarImproved || calendarDeclined) && (
                                                                        <span aria-hidden="true" className={cn(
                                                                            'inline-block h-0 w-0 shrink-0 border-x-[3px] border-x-transparent',
                                                                            calendarImproved
                                                                                ? 'border-b-[5px] border-b-emerald-600'
                                                                                : 'border-t-[5px] border-t-rose-600'
                                                                        )}/>
                                                                    )}
                                                                    <span className="shrink-0 whitespace-nowrap">{formatNumberSpanish(Math.round(net))}€</span>
                                                                </span>
                                                            </div>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    );
                                })}
                            </div>
                        </MonthCalendarFrame>
                    </section>
                    <section data-element="invoices" className="sales-desktop-invoices mt-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radio-control)] border border-white/25 bg-[var(--color-envolvente-bajo)] px-2 pb-2 pt-2 text-white">
                        <div className="mb-2 flex shrink-0 items-center justify-between gap-2 px-1">
                            <strong className="text-[11px] font-bold">{invoiceLive ? 'Mesas abiertas' : 'Facturas simplificadas'}</strong>
                            {crossSelection && (
                                <span className="min-w-0 flex-1 truncate text-right text-[10px] text-sky-200"
                                    title={`${crossScopeStart} – ${crossScopeEnd} · ${crossLabel(crossSelection)}`}>
                                    {crossScopeStart !== crossScopeEnd ? format(parseISO(crossScopeStart),'dd/MM') + '–' + format(parseISO(crossScopeEnd),'dd/MM') + ' · ' : ''}
                                    {crossLabel(crossSelection)}
                                </span>
                            )}
                            <button type="button" aria-pressed={invoiceLive}
                                onClick={() => setInvoiceLive(value => !value)}
                                className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-semibold transition-colors',
                                    invoiceLive ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-100'
                                        : 'border-emerald-400/30 text-emerald-200 hover:bg-emerald-500/10')}>
                                {!invoiceLive && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-400"/>}
                                {invoiceLive ? 'Facturas' : 'Live'}
                            </button>
                            {!invoiceLive && <span className="shrink-0 text-[10px] text-white/60">
                                {visibleTickets.length.toLocaleString('es-ES', { useGrouping: 'always' })} de {crossSelection
                                    ? (crossResult?.summary.count ?? 0).toLocaleString('es-ES', { useGrouping: 'always' })
                                    : (dailyReport?.summary.count ?? tickets.length).toLocaleString('es-ES', { useGrouping: 'always' })}
                            </span>}
                        </div>
                        {invoiceLive ? (
                            <div data-element="invoices-live" className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-1 pb-2">
                                <RadarSala variant="ventas"/>
                            </div>
                        ) : (
                            <>
                        <div className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pb-1">
                            {visibleTickets.map((ticket, i) => (
                                <SalesTicket key={ticket.numero_documento || i} ticket={ticket} items={ticket.bdpItems ?? linesByTicket[ticket.numero_documento] ?? EMPTY_ITEMS}
                                    expanded={expandedTicket === ticket.numero_documento}
                                    onToggle={() => setExpandedTicket(current => current === ticket.numero_documento ? null : ticket.numero_documento)}
                                    loadingItems={linesLoading && !Object.prototype.hasOwnProperty.call(linesByTicket, ticket.numero_documento)} />
                            ))}
                            {(crossSelection ? crossError : dayError) && (
                                <p className="py-3 text-center text-xs text-rose-300">No se pudieron cargar las facturas simplificadas.</p>
                            )}
                            {crossSelection?.kind === 'payment' && crossSelection.payment === 'collections' && !crossLoading && (
                                <p className="py-3 text-center text-[11px] leading-relaxed text-amber-200">
                                    Los cobros de deudas son movimientos de caja sin identificador de factura.
                                    No pueden asignarse con precisión a productos, horas ni tickets.
                                </p>
                            )}
                            {crossSelection ? (!crossLoading && !crossError && crossResult && !visibleTickets.length &&
                                !(crossSelection.kind === 'payment' && crossSelection.payment === 'collections') &&
                                <p className="py-3 text-center text-xs text-white/55">No hay facturas para esta selección.</p>)
                                : (!dayLoading && !dayError && loadedPeriod === periodKey && tickets.length === 0 &&
                                    <p className="py-3 text-center text-xs text-white/55">No hay facturas simplificadas en este periodo.</p>)}
                            {(crossSelection ? crossLoading : dayLoading) && <p className="py-3 text-center text-[10px] text-white/50">Cargando facturas simplificadas…</p>}
                        </div>
                        {canLoadMore && (
                            <button type="button" data-crossfilter-trigger={crossSelection ? true : undefined}
                                onClick={() => crossSelection
                                    ? setCrossPage(current => current + PAGE_SIZE)
                                    : setPage(current => current + PAGE_SIZE)}
                                className="mt-1 shrink-0 rounded-md border border-white/25 px-3 py-1.5 text-center text-[11px] text-white/85 hover:bg-white/10">
                                <ChevronDown size={13} className="mr-1 inline-block"/> Ver más
                            </button>
                        )}
                            </>
                        )}
                    </section>
                </div>
            </div>
        </div>
        <Modal open={mobileInfo !== null} onClose={() => setMobileInfo(null)}
            scheme="dark" variant="compact" title={mobileInfo === 'cash' ? 'Billetes y monedas' : 'Cómo se calcula'}
            instance="ventas-mobile-kpi-details">
            {mobileInfo && <FinancialInfoBody
                kind={mobileInfo}
                tooltip={performanceTooltip}
                cashBreakdown={periodCashBreakdown}
            />}
        </Modal>
        <Modal open={reportsOpen} onClose={() => setReportsOpen(false)}
            instance="ventas-desktop-reports" title="Informes" scheme="dark" variant="work"
            scrollContent={false}>
            <div data-element="sales-dual-reports"
                className="grid h-[min(70dvh,660px)] min-h-[300px] min-w-0 grid-cols-2 gap-3 pb-3">
                {([
                    { key: 'tpv' as const, label: 'Informe TPV', src: photos.bdpUrl },
                    { key: 'dataphones' as const, label: 'Totales datáfonos', src: photos.dataphoneUrl }
                ]).map(item => (
                    <section key={item.key} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-white/20">
                        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-white/15 px-2.5">
                            <strong className="min-w-0 truncate text-[12px] font-semibold text-white">{item.label}</strong>
                            {item.src && <div className="inline-flex shrink-0 gap-1">
                                <button type="button" aria-label={'Alejar ' + item.label}
                                    className="rounded-md p-1.5 text-white/85 hover:bg-white/10"
                                    onClick={() => setReportZoom(old => ({ ...old, [item.key]: -(Math.abs(old[item.key]) + 1) }))}>
                                    <Minus size={16}/>
                                </button>
                                <button type="button" aria-label={'Ampliar ' + item.label}
                                    className="rounded-md p-1.5 text-white/85 hover:bg-white/10"
                                    onClick={() => setReportZoom(old => ({ ...old, [item.key]: Math.abs(old[item.key]) + 1 }))}>
                                    <Plus size={16}/>
                                </button>
                            </div>}
                        </div>
                        {item.src ? (
                            <PinchZoomViewport resetKey={item.src} minScale={0.5} maxScale={8}
                                captureGestures trackpadGestures zoomStep={reportZoom[item.key]}
                                className="min-h-0 min-w-0 flex-1 bg-black/15">
                                {/* eslint-disable-next-line @next/next/no-img-element -- URLs firmadas de Storage */}
                                <img src={item.src} alt={item.label} draggable={false}
                                    className="block h-[min(61dvh,580px)] w-full object-contain"/>
                            </PinchZoomViewport>
                        ) : (
                            <div className="flex min-h-0 flex-1 items-center justify-center px-2 text-center text-xs text-white/55">
                                Informe no disponible
                            </div>
                        )}
                    </section>
                ))}
            </div>
        </Modal>
        {productStatsOpen && canConsultProductStats && <ProductSalesModal onClose={() => setProductStatsOpen(false)} initial={{ start: period.start === period.end ? format(startOfMonth(parseISO(period.start)), 'yyyy-MM-dd') : period.start, end: period.end > currentSalesDate ? currentSalesDate : period.end }} latestDate={currentSalesDate} thumbnails={productThumbnails}/>}
        <VentasClosingEditor closingId={editingClosingId} onClose={() => setEditingClosingId(null)}
            onSaved={() => setClosingRefresh(value => value + 1)}/>
        <TimeFilterModal
                isOpen={filterOpen}
                onClose={() => setFilterOpen(false)}
                allowedKinds={['date', 'range', 'week', 'month', 'year']}
                initialValue={initialTimeFilter}
                defaultKind={activeFilter?.kind ?? 'date'}
                salesDesktop={desktopSalesCalendar}
                calendarDayAmounts={Object.fromEntries(calendarClosings
                    .filter(row => row.net_sales != null)
                    .map(row => [row.closing_date, Number(row.net_sales)]) )}
                onCalendarMonthChange={setMonth}
                onApply={applyFilter}
            />
            <ImageLightbox
                open={openPhoto !== null}
                onClose={() => setOpenPhoto(null)}
                src={openPhoto?.src}
                alt={openPhoto?.alt}
                scheme="dark"
                variant="work"
                zoomable
                zoomControls
                imageOnly
                instance="ventas-consolidated-photo-preview"
            />
        </>
    );
}
