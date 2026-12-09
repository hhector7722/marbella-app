'use client';

import { useRef, useState } from 'react';
import { addDays, format, getISOWeek, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { Check, Circle } from 'lucide-react';
import { toast } from 'sonner';
import { registerOvertimeCashPayment } from '@/app/actions/overtime-cash-payment';
import { DenominationCountGrid } from '@/components/cash/DenominationCountGrid';
import { WorkerPersonRow } from '@/components/staff/WorkerPersonRow';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { QuickCashTools } from '@/components/ui/QuickCalculatorModal';
import { DENOMINATIONS } from '@/lib/constants';
import { greedyCashBreakdown } from '@/lib/greedy-cash-breakdown';
import { randomId } from '@/lib/random-id';
import { firstGivenName } from '@/lib/utils';
import { createClient } from '@/utils/supabase/client';
import { OvertimeWeekCashMovements } from './OvertimeWeekCashMovements';

type Worker = {
    id: string;
    name: string;
    cost: number;
    isPaid: boolean;
    cashPaidCents?: number;
};

type Counts = Record<number, number>;
type Draft = { amount: string; counts: Counts };
type PaymentBox = { id: string; name: string; stock: Counts };

const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const money = (cents: number) => euro.format(cents / 100);
const costCents = (worker: Worker) => Math.round(worker.cost * 100);
const pending = (worker: Worker) => worker.isPaid ? 0 : Math.max(0, costCents(worker) - (worker.cashPaidCents ?? 0));
const amountInput = (cents: number) => (cents / 100).toFixed(2);
const breakdownCents = (counts: Counts) =>
    DENOMINATIONS.reduce((sum, denomination) => sum + Math.round(denomination * 100) * (counts[denomination] ?? 0), 0);
const amountCents = (raw: string) =>
    /^(?:\d+(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(raw) ? Math.round(Number(raw.replace(',', '.')) * 100) : 0;

export function OvertimeWeekDetailModal({
    instance, weekStart, workers, canPay, onClose, onWorker, onTogglePaid, onRecorded,
}: {
    instance: string;
    weekStart: string;
    workers: Worker[];
    canPay: boolean;
    onClose: () => void;
    onWorker: (id: string) => void;
    onTogglePaid: (event: React.MouseEvent, id: string, paid: boolean) => void;
    onRecorded: () => void;
}) {
    const [box, setBox] = useState<PaymentBox | null>(null);
    const [concept, setConcept] = useState('');
    const [drafts, setDrafts] = useState<Record<string, Draft>>({});
    const [loadingBox, setLoadingBox] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [retryLocked, setRetryLocked] = useState(false);
    const inFlight = useRef(false);
    const movementId = useRef('');
    const monday = parseISO(weekStart);
    const period = `${format(monday, 'd MMM', { locale: es })} – ${format(addDays(monday, 6), 'd MMM yyyy', { locale: es })}`;
    const eligible = workers.filter((worker) => pending(worker) > 0);
    const total = workers.reduce((sum, worker) => sum + costCents(worker), 0);
    const outstanding = workers.reduce((sum, worker) => sum + pending(worker), 0);
    const selected = eligible.filter((worker) => drafts[worker.id]);
    const paymentTotal = selected.reduce((sum, worker) => sum + amountCents(drafts[worker.id]!.amount), 0);

    const countsReservedByOthers = (id: string, denomination: number) =>
        selected.reduce((sum, worker) => sum + (worker.id === id ? 0 : drafts[worker.id]!.counts[denomination] ?? 0), 0);
    const stockFor = (id: string): Counts => Object.fromEntries(DENOMINATIONS.map((denomination) => [
        denomination, Math.max(0, (box?.stock[denomination] ?? 0) - countsReservedByOthers(id, denomination)),
    ]));
    const valid = concept.trim().length > 0 && selected.length > 0 && selected.every((worker) => {
        const { amount, counts } = drafts[worker.id]!;
        const cents = amountCents(amount);
        const stock = stockFor(worker.id);
        return cents > 0 && cents <= pending(worker) && cents === breakdownCents(counts)
            && DENOMINATIONS.every((denomination) => (counts[denomination] ?? 0) <= stock[denomination]!);
    });

    async function openPayment() {
        setLoadingBox(true);
        setError('');
        try {
            const supabase = createClient();
            const statusResult = await supabase.rpc('get_operational_box_status');
            const status = statusResult.data?.[0];
            if (statusResult.error || !status?.box_id) throw new Error('No se pudo cargar la caja operativa.');
            const inventory = await supabase.from('cash_box_inventory')
                .select('denomination, quantity').eq('box_id', status.box_id).gt('quantity', 0);
            if (inventory.error) throw new Error('No se pudo cargar el efectivo disponible.');
            movementId.current = randomId();
            setRetryLocked(false);
            setDrafts({});
            setConcept(`M Obra - semana ${getISOWeek(monday)}`);
            setBox({
                id: status.box_id,
                name: status.box_name,
                stock: Object.fromEntries((inventory.data ?? []).map((row) => [row.denomination, row.quantity ?? 0])),
            });
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'No se pudo abrir la salida.');
        } finally {
            setLoadingBox(false);
        }
    }

    function toggleWorker(worker: Worker) {
        setDrafts((previous) => {
            const next = { ...previous };
            if (next[worker.id]) delete next[worker.id];
            else next[worker.id] = { amount: amountInput(pending(worker)), counts: {} };
            return next;
        });
    }

    function updateDraft(id: string, update: Partial<Draft>) {
        setDrafts((previous) => ({ ...previous, [id]: { ...previous[id]!, ...update } }));
    }

    function suggestBreakdown(worker: Worker, draft: Draft) {
        const stock = stockFor(worker.id);
        const inventory = DENOMINATIONS.map((denomination) => ({ denomination, quantity: stock[denomination]! }));
        const { breakdown, remaining } = greedyCashBreakdown(amountCents(draft.amount) / 100, inventory);
        updateDraft(worker.id, { counts: breakdown });
        if (remaining > 0.005) toast.warning('Revisa el desglose. La sugerencia no cubre todo el importe.');
    }

    async function submit(event: React.FormEvent) {
        event.preventDefault();
        if (!box || !valid || inFlight.current) return;
        inFlight.current = true;
        setSaving(true);
        setError('');
        try {
            const result = await registerOvertimeCashPayment({
                movementId: movementId.current,
                boxId: box.id,
                weekStart,
                concept: concept.trim(),
                payments: Object.fromEntries(selected.map((worker) => [
                    worker.id, Object.fromEntries(Object.entries(drafts[worker.id]!.counts).filter(([, count]) => count > 0)),
                ])),
            });
            if (!result.ok) {
                setError(result.error);
                return;
            }
            toast.success(`Salida de ${money(paymentTotal)} registrada en Movements.`);
            onRecorded();
        } catch {
            setRetryLocked(true);
            setError('No se recibió la confirmación. Reintenta la misma salida para comprobar si se guardó.');
        } finally {
            setSaving(false);
            inFlight.current = false;
        }
    }

    const formId = `${instance}-payment`;
    const close = () => {
        if (inFlight.current) return;
        if (!box || retryLocked) {
            onClose();
            return;
        }
        setBox(null);
        setError('');
    };

    return (
        <Modal
            open
            onClose={close}
            variant="standard"
            scheme="dark"
            instance={instance}
            usageLabel={box ? 'Salida de horas extra' : 'Detalle semana horas extras'}
            title={box ? 'Salida de horas extra' : `Semana ${getISOWeek(monday)}`}
            subtitle={box ? `${box.name} · ${period}` : period}
            headerTrailing={!box && canPay ? (
                <Button instance={`${instance}-create`} variant="primary" onClick={openPayment} disabled={loadingBox || !outstanding}>
                    Crear salida
                </Button>
            ) : undefined}
            footer={box ? (
                <div className="flex w-full items-center justify-between gap-2">
                    <Button instance={`${instance}-cancel`} variant="secondary" onClick={close} disabled={saving}>Volver</Button>
                    <Button instance={`${instance}-confirm`} variant="primary" type="submit" form={formId} disabled={!valid || saving}>
                        {saving ? 'Registrando…' : `Confirmar · ${money(paymentTotal)}`}
                    </Button>
                </div>
            ) : undefined}
        >
            {error && <p className="mb-3 text-sm text-rose-200" role="alert">{error}</p>}
            {box ? (
                <form id={formId} onSubmit={submit} className="space-y-3">
                    <label className="flex flex-col gap-1 text-sm">
                        Concepto
                        <input type="text" required className="min-h-12 w-full rounded-lg bg-ds-superficie px-3 text-ds-texto-fuerte"
                            value={concept} disabled={saving || retryLocked}
                            onChange={(event) => setConcept(event.target.value)} />
                    </label>
                    <Button instance={`${instance}-all`} variant="secondary" disabled={saving || retryLocked}
                        onClick={() => setDrafts((previous) => Object.fromEntries(eligible.map((worker) => [
                            worker.id, { amount: amountInput(pending(worker)), counts: previous[worker.id]?.counts ?? {} },
                        ])))}>
                        Seleccionar todos
                    </Button>
                    <fieldset disabled={saving || retryLocked} className="space-y-2">
                        <legend className="sr-only">Pagos por trabajador</legend>
                        {eligible.map((worker) => {
                            const draft = drafts[worker.id];
                            const counted = draft ? breakdownCents(draft.counts) : 0;
                            const difference = draft ? amountCents(draft.amount) - counted : 0;
                            const stock = stockFor(worker.id);
                            const updateCount = (denomination: number, raw: number) => {
                                if (!draft) return;
                                const count = Math.max(0, Math.min(stock[denomination]!, Math.floor(raw) || 0));
                                updateDraft(worker.id, { counts: { ...draft.counts, [denomination]: count } });
                            };
                            return (
                                <div key={worker.id} className="rounded-[var(--radio-superficie)] bg-white/10 px-3">
                                    <label className="flex min-h-12 cursor-pointer items-center gap-3">
                                        <input type="checkbox" checked={!!draft} onChange={() => toggleWorker(worker)} className="size-5 shrink-0" />
                                        <span className="flex-1">{firstGivenName(worker.name, "—")}</span>
                                        <span className="text-sm tabular-nums text-white/75">{money(pending(worker))}</span>
                                    </label>
                                    {draft && (
                                        <details className="border-t border-white/15 pb-2">
                                            <summary className="min-h-12 cursor-pointer py-3 text-sm">
                                                Desglose · {money(counted)}
                                                {difference !== 0 && <span className="ml-2 text-amber-200">{difference > 0 ? 'Faltan' : 'Sobran'} {money(Math.abs(difference))}</span>}
                                            </summary>
                                            <div className="mb-3 flex flex-wrap items-end gap-2">
                                                <label className="flex flex-col gap-1 text-sm">
                                                    Importe a pagar
                                                    <input className="min-h-12 w-28 rounded-lg bg-ds-superficie px-3 text-ds-texto-fuerte"
                                                        inputMode="decimal" value={draft.amount}
                                                        onChange={(event) => updateDraft(worker.id, { amount: event.target.value })} />
                                                </label>
                                                <Button instance={`${instance}-suggest`} variant="secondary"
                                                    onClick={() => suggestBreakdown(worker, draft)} disabled={amountCents(draft.amount) <= 0}>
                                                    Sugerir desglose
                                                </Button>
                                            </div>
                                            {amountCents(draft.amount) > pending(worker) && <p className="mb-2 text-sm text-amber-200">El importe supera el pendiente.</p>}
                                            <div className="rounded-[var(--radio-superficie)] bg-ds-superficie p-2">
                                                <DenominationCountGrid counts={draft.counts} availableStock={stock} showAvailable
                                                    onAdjust={(denomination, delta) => updateCount(denomination, (draft.counts[denomination] ?? 0) + delta)}
                                                    onChange={(denomination, raw) => updateCount(denomination, Number(raw))} />
                                            </div>
                                        </details>
                                    )}
                                </div>
                            );
                        })}
                    </fieldset>
                </form>
            ) : (
                <>
                    <dl data-element="overtime-summary" className="mb-3 grid grid-cols-3 items-stretch gap-2">
                        {[
                            { label: 'Total', amount: total, tone: 'sales' },
                            { label: 'Pagado', amount: total - outstanding, tone: 'net' },
                            { label: 'Pendiente', amount: outstanding, tone: 'pending' },
                        ].map(({ label, amount, tone }) => (
                            <div key={label} data-kpi-tone={tone} className="ventas-kpi-primary flex min-w-0 flex-col items-center justify-center rounded-lg border px-2 py-2">
                                <div className="flex w-fit max-w-full min-w-0 flex-col items-start text-left">
                                    <dt className="text-xs font-medium leading-tight text-white">{label}</dt>
                                    <dd className="max-w-full break-words text-[clamp(14px,1.35vw,24px)] font-bold leading-tight tracking-tight tabular-nums text-white">{money(amount)}</dd>
                                </div>
                            </div>
                        ))}
                    </dl>
                    <OvertimeWeekCashMovements key={weekStart} weekStart={weekStart} canEdit={canPay} onSaved={onRecorded} />
                    <div data-element="overtime-workers">
                        {workers.map((worker) => (
                            <div key={worker.id} data-element="overtime-worker-row">
                                <WorkerPersonRow
                                    name={firstGivenName(worker.name, "—")}
                                    value={money(costCents(worker))}
                                    subtitle={pending(worker) === 0 ? 'Pagado' : worker.cashPaidCents ? `Pendiente ${money(pending(worker))}` : undefined}
                                    onClick={() => onWorker(worker.id)}
                                    trailing={canPay && !worker.cashPaidCents ? (
                                        <button type="button" className="grid min-h-12 min-w-12 place-items-center text-white"
                                            aria-label={worker.isPaid ? 'Marcar como pendiente' : 'Marcar como pagado sin crear salida'}
                                            onClick={(event) => onTogglePaid(event, worker.id, !worker.isPaid)}>
                                            {worker.isPaid ? <Check size={18} /> : <Circle size={18} />}
                                        </button>
                                    ) : undefined}
                                />
                            </div>
                        ))}
                        {workers.length === 0 && <p className="py-3 text-sm text-white/75">Sin importes esta semana</p>}
                    </div>
                    <QuickCashTools calculator breakdown />
                </>
            )}
        </Modal>
    );
}
