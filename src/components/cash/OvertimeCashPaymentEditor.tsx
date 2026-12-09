'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { editOvertimeCashPayment, getOvertimeCashPaymentEditor, type OvertimeCashPaymentEditorData } from '@/app/actions/overtime-cash-payment';
import { DenominationCountGrid } from '@/components/cash/DenominationCountGrid';
import { Button } from '@/components/ui/button';
import { DENOMINATIONS } from '@/lib/constants';
import { greedyCashBreakdown } from '@/lib/greedy-cash-breakdown';
import { toast } from 'sonner';

type Counts = Record<number, number>;
type Draft = { amount: string; counts: Counts };
const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const money = (cents: number) => euro.format(cents / 100);
const amountText = (cents: number) => (cents / 100).toFixed(2);
const counted = (counts: Counts) => DENOMINATIONS.reduce((sum, d) => sum + Math.round(d * 100) * (counts[d] ?? 0), 0);
const amountCents = (raw: string) =>
    /^(?:\d+(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(raw) ? Math.round(Number(raw.replace(',', '.')) * 100) : 0;

export function OvertimeCashPaymentEditor({ movementId, onCancel, onSaved }: {
    movementId: string;
    onCancel: () => void;
    onSaved: () => void;
}) {
    const [context, setContext] = useState<OvertimeCashPaymentEditorData | null>(null);
    const [drafts, setDrafts] = useState<Record<string, Draft>>({});
    const [concept, setConcept] = useState('');
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [confirmRemoval, setConfirmRemoval] = useState(false);
    const inFlight = useRef(false);

    useEffect(() => {
        let active = true;
        void getOvertimeCashPaymentEditor(movementId).then((result) => {
            if (!active) return;
            if (!result.ok) { setError(result.error); return; }
            const data = result.data;
            setContext(data);
            setConcept(data.concept);
            setDrafts(Object.fromEntries(Object.entries(data.payments).map(([id, counts]) =>
                [id, { amount: amountText(counted(counts)), counts }])));
        }).catch(() => { if (active) setError('No se pudo cargar la salida.'); });
        return () => { active = false; };
    }, [movementId]);

    const selected = (context?.workers ?? []).filter((worker) => drafts[worker.id]);
    const total = selected.reduce((sum, worker) => sum + amountCents(drafts[worker.id]!.amount), 0);
    const stockFor = (id: string): Counts => Object.fromEntries(DENOMINATIONS.map((d) => [
        d, Math.max(0, (context?.stock[d] ?? 0) - selected.reduce((sum, w) => sum + (w.id === id ? 0 : drafts[w.id]!.counts[d] ?? 0), 0)),
    ]));
    const valid = !!context && !!concept.trim() && (selected.length > 0 || confirmRemoval) && selected.every((worker) => {
        const draft = drafts[worker.id]!;
        const amount = amountCents(draft.amount);
        const stock = stockFor(worker.id);
        return amount > 0 && amount <= worker.maxCents && amount === counted(draft.counts)
            && DENOMINATIONS.every((d) => (draft.counts[d] ?? 0) <= stock[d]!);
    });

    function toggle(id: string, maxCents: number) {
        setConfirmRemoval(false);
        setDrafts((previous) => {
            const next = { ...previous };
            if (next[id]) delete next[id];
            else next[id] = { amount: amountText(maxCents), counts: {} };
            return next;
        });
    }
    function update(id: string, patch: Partial<Draft>) {
        setDrafts((previous) => ({ ...previous, [id]: { ...previous[id]!, ...patch } }));
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!context || !valid || inFlight.current) return;
        inFlight.current = true;
        setSaving(true);
        setError('');
        try {
            const result = await editOvertimeCashPayment({
                movementId, concept: concept.trim(), expected: context.revision,
                payments: Object.fromEntries(selected.map((worker) => [
                    worker.id, Object.fromEntries(Object.entries(drafts[worker.id]!.counts).filter(([, qty]) => qty > 0)),
                ])),
            });
            if (!result.ok) { setError(result.error); return; }
            toast.success(selected.length ? 'Salida actualizada' : 'Salida eliminada');
            onSaved();
        } catch {
            setError('No se pudo confirmar el cambio. Vuelve a abrir la salida para comprobarlo.');
        } finally {
            inFlight.current = false;
            setSaving(false);
        }
    }

    return (
        <form className="space-y-3" onSubmit={submit}>
            {error && <p role="alert" className="text-sm">{error}</p>}
            {!context ? (
                <>{!error && <p role="status" className="text-sm">Cargando pagos…</p>}
                    <Button instance="overtime-payment-editor-close" type="button" variant="secondary" onClick={onCancel}>Volver</Button>
                </>
            ) : (
                <>
                    <fieldset disabled={saving} className="space-y-3">
                        <label className="flex flex-col gap-1 text-sm">
                            Concepto
                            <input required type="text" value={concept} className="min-h-12 w-full rounded-lg border border-ds-borde bg-ds-superficie px-3 text-ds-texto-fuerte"
                                onChange={(event) => setConcept(event.target.value)} />
                        </label>
                        <legend className="sr-only">Editar pagos de horas extra</legend>
                        <h3 className="text-sm font-semibold">Pagos por trabajador</h3>
                        {context.workers.map((worker) => {
                            const draft = drafts[worker.id];
                            const stock = stockFor(worker.id);
                            const difference = draft ? amountCents(draft.amount) - counted(draft.counts) : 0;
                            const changeCount = (d: number, raw: number) => {
                                if (!draft) return;
                                const qty = Math.max(0, Math.min(stock[d]!, Math.floor(raw) || 0));
                                update(worker.id, { counts: { ...draft.counts, [d]: qty } });
                            };
                            return (
                                <div key={worker.id} className="rounded-[var(--radio-superficie)] border border-current/15 px-3">
                                    <label className="flex min-h-12 cursor-pointer items-center gap-2">
                                        <input type="checkbox" checked={!!draft} onChange={() => toggle(worker.id, worker.maxCents)} className="size-5 shrink-0" />
                                        <span className="flex-1 text-sm">{worker.name}</span>
                                        <span className="text-sm tabular-nums">{money(draft ? amountCents(draft.amount) : worker.maxCents)}</span>
                                    </label>
                                    {draft && (
                                        <details className="border-t border-current/15 pb-2">
                                            <summary className="min-h-12 cursor-pointer py-3 text-sm">
                                                Desglose · {money(counted(draft.counts))}
                                                {difference !== 0 && <span className="ml-2">{difference > 0 ? 'Faltan' : 'Sobran'} {money(Math.abs(difference))}</span>}
                                            </summary>
                                            <div className="mb-2 flex flex-wrap items-end gap-2">
                                                <label className="flex flex-col gap-1 text-sm">
                                                    Importe (máx. {money(worker.maxCents)})
                                                    <input inputMode="decimal" value={draft.amount}
                                                        className="min-h-12 w-28 rounded-lg border border-ds-borde bg-ds-superficie px-3 text-ds-texto-fuerte"
                                                        onChange={(event) => update(worker.id, { amount: event.target.value })} />
                                                </label>
                                                <Button instance="overtime-payment-editor-suggest" type="button" variant="secondary" disabled={amountCents(draft.amount) <= 0}
                                                    onClick={() => {
                                                        const { breakdown, remaining } = greedyCashBreakdown(amountCents(draft.amount) / 100, DENOMINATIONS.map((d) => ({ denomination: d, quantity: stock[d]! })));
                                                        update(worker.id, { counts: breakdown });
                                                        if (remaining > 0.005) toast.warning('La sugerencia no cubre todo el importe.');
                                                    }}>Sugerir desglose</Button>
                                            </div>
                                            {amountCents(draft.amount) > worker.maxCents && <p role="alert" className="mb-2 text-sm">El importe supera el disponible.</p>}
                                            <div className="rounded-lg bg-ds-superficie p-2">
                                                <DenominationCountGrid counts={draft.counts} availableStock={stock} showAvailable
                                                    onAdjust={(d, delta) => changeCount(d, (draft.counts[d] ?? 0) + delta)}
                                                    onChange={(d, raw) => changeCount(d, Number(raw))} />
                                            </div>
                                        </details>
                                    )}
                                </div>
                            );
                        })}
                        {!selected.length && (
                            <label className="flex items-center gap-2 text-sm">
                                <input type="checkbox" checked={confirmRemoval} onChange={(event) => setConfirmRemoval(event.target.checked)} />
                                Confirmo eliminar la salida y revertir todos sus pagos.
                            </label>
                        )}
                    </fieldset>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button instance="overtime-payment-editor-cancel" type="button" variant="secondary" disabled={saving} onClick={onCancel}>Cancelar</Button>
                        <Button instance="overtime-payment-editor-save" type="submit" variant="primary" disabled={saving || !valid}>
                            {saving ? 'Guardando…' : selected.length ? `Guardar · ${money(total)}` : 'Eliminar salida'}
                        </Button>
                    </div>
                </>
            )}
        </form>
    );
}
