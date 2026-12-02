'use client';

import { useEffect, useState } from 'react';
import { getSalesLaborRatio, type SalesLaborRatio } from '@/app/actions/sales-labor-ratio';
import { formatCurrencySpanish, formatNumberSpanish } from '@/lib/cash-closing-metrics';
import { Modal } from '@/components/ui/modal';
import { cn } from '@/lib/utils';

export function useSalesLaborRatio(startDate?: string, endDate?: string, revision?: string | number) {
    const key = startDate && endDate ? `${startDate}:${endDate}:${revision ?? 0}` : null;
    const [snapshot, setSnapshot] = useState<{ key: string; ratio: SalesLaborRatio | null } | null>(null);
    useEffect(() => {
        if (!key || !startDate || !endDate) return;
        let active = true;
        const timer = window.setTimeout(() => {
            void getSalesLaborRatio(startDate, endDate).then(
                ratio => { if (active) setSnapshot({ key, ratio }); },
                () => { if (active) setSnapshot({ key, ratio: null }); },
            );
        }, 0);
        return () => { active = false; window.clearTimeout(timer); };
    }, [key, startDate, endDate]);

    return { ratio: key && snapshot?.key === key ? snapshot.ratio : null, loading: Boolean(key && snapshot?.key !== key) };
}

export function SalesLaborKpi({ ratio, loading, compact = false, plain = false, insidePreview = false, instance }: {
    ratio: SalesLaborRatio | null; loading: boolean; compact?: boolean; plain?: boolean; insidePreview?: boolean; instance: string;
}) {
    const [open, setOpen] = useState(false);
    const value = ratio ? `${formatNumberSpanish(ratio.percent, 1)} %` : loading ? '…' : '—';
    const critical = (ratio?.percent ?? 0) > 35;

    return (
        <>
            <button type="button" disabled={!ratio} onClick={() => setOpen(true)}
                aria-label={`M obra: ${value}${critical ? ', por encima del 35 %' : ''}`}
                title={ratio ? 'Ver coste laboral y venta neta' : 'Porcentaje de mano de obra no disponible'}
                className={cn(
                    'flex min-w-0 flex-col justify-center rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-white',
                    critical ? 'text-rose-100' : 'text-white',
                    !plain && (critical ? 'border border-rose-400/55 bg-rose-500/15' : 'border border-white/20 bg-white/10'),
                    compact ? 'w-fit max-w-full px-1 py-0.5' : 'min-h-[61px] w-full px-2 py-1.5',
                )}>
                <span className={compact ? 'text-[10px] leading-tight text-white/85' : 'text-[11px] leading-tight text-white/80'}>M obra</span>
                <strong className={cn('whitespace-nowrap font-bold leading-tight tabular-nums',
                    compact ? 'text-xs' : 'text-[clamp(15px,3.8vw,28px)]')}>
                    {value}
                </strong>
            </button>
            {open && ratio && (
                <Modal open onClose={() => setOpen(false)} instance={instance} layer={insidePreview ? "derived" : "base"} parentInstance={insidePreview ? "home-sales-preview" : undefined} title="M obra" scheme="dark">
                    <dl className="grid gap-ds-2 p-ds-4">
                        <div className="flex justify-between gap-ds-2"><dt>Coste laboral</dt><dd>{formatCurrencySpanish(ratio.laborCost)}</dd></div>
                        <div className="flex justify-between gap-ds-2"><dt>Venta neta</dt><dd>{formatCurrencySpanish(ratio.netSales)}</dd></div>
                        <div className="flex justify-between gap-ds-2 font-semibold"><dt>M obra</dt><dd>{value}</dd></div>
                    </dl>
                </Modal>
            )}
        </>
    );
}
