'use client';

import { useEffect, useMemo, useState } from 'react';
import { Calculator, Calendar, Clock, FileText, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { QuickCashTools } from '@/components/ui/QuickCalculatorModal';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import Image from 'next/image';
import { CURRENCY_IMAGES, DENOMINATIONS } from '@/lib/constants';
import { createClient } from "@/utils/supabase/client";
import { toast } from 'sonner';
import { CashDenominationForm, CASH_COUNT_FORM_ID } from './CashDenominationForm';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/EmptyState';
import { OvertimeCashPaymentEditor } from '@/components/cash/OvertimeCashPaymentEditor';
import { CashCountFooter } from '@/components/cash/CashCountFooter';
import { CashCountDateButton, formatCashCountDateInput } from '@/components/cash/CashCountDateButton';
import type { Json, Tables } from '@/types/supabase';
import { invalidateHomeOvertimeCache } from '@/hooks/useOvertimeWeeks';
import { invalidateHomeHistoryWeekCache } from '@/hooks/useEmployeeHistoryWeek';

type CountMap = Record<string, number>;

interface MovementDetail {
    id: string;
    created_at?: string | null;
    amount?: number | null;
    type?: string | null;
    original_type?: string | null;
    notes?: string | null;
    breakdown?: Json | null;
    tpv2_purchase_id?: string | null;
    tpv2_purchase_occurred_at?: string | null;
}

interface MovementDetailModalProps {
    movement: MovementDetail | null;
    onClose: () => void;
    onAfterMutation?: () => Promise<void> | void;
}

function isJsonRecord(value: Json | null | undefined): value is { [key: string]: Json | undefined } {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toCounts(value: Json | null | undefined): CountMap {
    if (!isJsonRecord(value)) return {};
    const counts: CountMap = {};
    for (const [key, raw] of Object.entries(value)) {
        if (typeof raw === 'number') counts[key] = raw;
    }
    return counts;
}

function toNumericCounts(counts: CountMap): Record<number, number> {
    const numeric: Record<number, number> = {};
    for (const [key, value] of Object.entries(counts)) {
        const denomination = Number(key);
        if (!Number.isNaN(denomination)) numeric[denomination] = value;
    }
    return numeric;
}

function errorMessage(error: unknown): string {
    if (error !== null && typeof error === 'object' && 'message' in error) {
        const message = (error as { message?: unknown }).message;
        if (typeof message === 'string' && message) return message;
    }
    return 'Error desconocido';
}

export function MovementDetailModal({ movement, onClose, onAfterMutation }: MovementDetailModalProps) {
    const supabase = useMemo(() => createClient(), []);
    const [paymentDetail, setPaymentDetail] = useState<{
        movementId: string;
        rows: Tables<'overtime_cash_payments'>[] | null;
    } | null>(null);
    const candidateId = movement && (movement.original_type ?? movement.type) === 'OUT'
        && !movement.tpv2_purchase_id ? movement.id : null;
    useEffect(() => {
        if (!candidateId) return;
        let active = true;
        void supabase.from('overtime_cash_payments').select('*').eq('movement_id', candidateId)
            .order('worker_name').then(({ data, error }) => {
                if (active) setPaymentDetail({ movementId: candidateId, rows: error ? null : data ?? [] });
            });
        return () => { active = false; };
    }, [candidateId, supabase]);
    const [editingConcept, setEditingConcept] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [editTotal, setEditTotal] = useState(0);
    const [editDate, setEditDate] = useState(formatCashCountDateInput);
    const [syncedMovementKey, setSyncedMovementKey] = useState<string | null>(null);

    const movementSyncKey = movement
        ? `${movement.id}|${movement.created_at ?? ''}|${movement.amount ?? ''}|${movement.tpv2_purchase_occurred_at ?? ''}`
        : null;
    if (movementSyncKey !== syncedMovementKey) {
        setSyncedMovementKey(movementSyncKey);
        if (movement) {
            setIsEditing(false);
            setEditingConcept(false);
            setIsDeleting(false);
            const d = movement.tpv2_purchase_occurred_at || movement.created_at
                ? new Date(movement.tpv2_purchase_occurred_at ?? movement.created_at ?? '') : new Date();
            setEditDate(Number.isNaN(d.getTime()) ? formatCashCountDateInput() : formatCashCountDateInput(d));
            setEditTotal(Number(movement.amount ?? 0));
        }
    }

    if (!movement) return null;

    const originalType = movement.original_type ?? movement.type;
    const movementDate = new Date(movement.created_at ?? 0);
    const hasValidMovementDate = !Number.isNaN(movementDate.getTime());
    const amountNum = Number(movement.amount ?? 0);

    const isClosingEntry = originalType === 'CLOSE_ENTRY';
    const isIncome = originalType === 'IN' || isClosingEntry || movement.type === 'income';
    const isAdjustment = originalType === 'ADJUSTMENT' || movement.type === 'adjustment';
    const isSwap = originalType === 'SWAP' || movement.type === 'SWAP';
    // Compra conciliada: editar/eliminar su registro y recalcular el cierre
    // mediante la transacción RPC, nunca directamente el asiento contable.
    const isTpv2Purchase = Boolean(movement.tpv2_purchase_id);
    const classification = candidateId && paymentDetail?.movementId === candidateId ? paymentDetail : null;
    const overtimePayments = classification?.rows ?? [];
    const overtimeMovementId = overtimePayments.length > 0 ? candidateId : null;
    const canEdit = !isClosingEntry && !isSwap && (!candidateId || classification?.rows?.length === 0);

    const breakdownValue = movement.breakdown ?? null;
    const breakdown = toCounts(breakdownValue);
    const breakdownIn = isJsonRecord(breakdownValue) ? toCounts(breakdownValue.in) : {};
    const breakdownOut = isJsonRecord(breakdownValue) ? toCounts(breakdownValue.out) : {};
    const hasBreakdown = isJsonRecord(breakdownValue) && Object.keys(breakdownValue).length > 0;
    const physicalClosingAmount = Math.round(Object.entries(breakdown).reduce((sum, [den, qty]) => sum + Number(den) * qty, 0) * 100) / 100;

    const handleDelete = async () => {
        if (isSaving || isClosingEntry) return;
        setIsSaving(true);
        try {
            if (isTpv2Purchase) {
                const { error } = await supabase.rpc('mutate_settled_tpv2_purchase', {
                    p_purchase_id: movement.tpv2_purchase_id!,
                    p_action: 'delete',
                });
                if (error) throw error;
            } else {
                const { data, error } = await supabase.from('treasury_log').delete().eq('id', movement.id).select('id').maybeSingle();
                if (error) throw error;
                if (!data) throw new Error('El movimiento no está disponible o no tienes permiso para eliminarlo.');
                if (overtimeMovementId) {
                    invalidateHomeOvertimeCache();
                    invalidateHomeHistoryWeekCache();
                }
            }
            toast.success(isTpv2Purchase
                ? 'Compra eliminada y cierre de caja recalculado'
                : 'Movimiento eliminado correctamente');
            onClose();
            await onAfterMutation?.();
        } catch (error: unknown) {
            console.error(error);
            toast.error(`Error al eliminar: ${errorMessage(error)}`);
        } finally {
            setIsSaving(false);
        }
    };

    const handleUpdate = async (total: number, newBreakdown: Record<number, number>, newNotes: string, newDate?: string) => {
        if (isSaving || isClosingEntry) return;
        setIsSaving(true);
        try {
            if (isTpv2Purchase) {
                if (total <= 0 || !newNotes.trim()) {
                    toast.error('La compra necesita un concepto y un desglose positivo');
                    return;
                }
                const { error } = await supabase.rpc('mutate_settled_tpv2_purchase', {
                    p_purchase_id: movement.tpv2_purchase_id!,
                    p_action: 'update',
                    p_notes: newNotes.trim(),
                    p_breakdown: newBreakdown,
                    p_occurred_at: newDate ?? movement.tpv2_purchase_occurred_at ?? undefined,
                });
                if (error) throw error;
            } else {
                const updatePayload: {
                    amount: number;
                    breakdown: Json;
                    notes: string;
                    created_at?: string;
                } = {
                    amount: total,
                    breakdown: newBreakdown as unknown as Json,
                    notes: newNotes,
                };
                if (newDate) updatePayload.created_at = newDate;
                const { error } = await supabase.from('treasury_log').update(updatePayload).eq('id', movement.id);
                if (error) throw error;
            }
            toast.success(isTpv2Purchase
                ? 'Compra y cierre de caja actualizados'
                : 'Movimiento actualizado');
            onClose();
            await onAfterMutation?.();
        } catch (error: unknown) {
            console.error(error);
            toast.error(`Error al actualizar: ${errorMessage(error)}`);
        } finally {
            setIsSaving(false);
        }
    };

    const detailTitle = isSwap ? 'Intercambio de Caja' : isAdjustment ? 'Arqueo de Caja' : isIncome ? 'Entrada de Efectivo' : 'Salida de Efectivo';

    if (isEditing) {
        if (!canEdit) {
            return (
                <Modal
                    open
                    onClose={onClose}
                    variant="amplify"
                    layer="base"
                    instance="treasury-movement-edit"
                    usageId="treasury-movement-edit"
                    usageLabel="Edición no disponible"
                    headerTitleAlign="left"
                    title="Edición no disponible"
                    subtitle="Los intercambios (SWAP) requieren editor in/out específico."
                    footer={
                        <Button
                            type="button"
                            variant="secondary"
                            instance="treasury-movement-edit-back"
                            onClick={() => setIsEditing(false)}
                        >
                            Volver
                        </Button>
                    }
                >
                    <div />
                </Modal>
            );
        }

        return (
            <Modal
                open
                onClose={() => setIsEditing(false)}
                variant="amplify"
                layer="base"
                instance="treasury-movement-edit"
                usageId="treasury-movement-edit"
                usageLabel="Editar movimiento"
                title="Editar movimiento"
                ariaLabel="Editar movimiento"
                headerTrailing={<CashCountDateButton value={editDate} onChange={setEditDate} />}
                footer={
                    <CashCountFooter
                        total={editTotal}
                        instancePrefix="treasury-movement-edit"
                        onCancel={() => setIsEditing(false)}
                        saveType="submit"
                        saveForm={CASH_COUNT_FORM_ID}
                    />
                }
            >
                    <CashDenominationForm
                        variant="embedded"
                        type={isAdjustment ? 'audit' : (isIncome ? 'in' : 'out')}
                        boxName={isTpv2Purchase ? "Editando compra TPV2" : "Editando Movimiento"}
                        initialCounts={toNumericCounts(breakdown)}
                        initialNotes={movement.notes ?? undefined}
                        initialDate={movement.tpv2_purchase_occurred_at ?? movement.created_at ?? undefined}
                        submitLabel="Guardar Cambios"
                        onSubmit={handleUpdate}
                        onCancel={() => setIsEditing(false)}
                        isEditing={true}
                        availableStock={{}}
                        onTotalChange={setEditTotal}
                        selectedDate={editDate}
                        onSelectedDateChange={setEditDate}
                    />
            </Modal>
        );
    }

    const renderDenomGrid = (counts: Record<string, number>, title?: string, colorClass?: string) => {
        const activeDenoms = DENOMINATIONS.filter(d => (counts[d.toString()] || counts[d]) > 0);

        if (activeDenoms.length === 0) return null;

        return (
            <div className="space-y-3">
                {title && (
                    <h4 className={cn("text-[10px] font-black uppercase tracking-[0.2em]", colorClass || "text-zinc-400")}>
                        {title}
                    </h4>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {activeDenoms.map(denom => {
                        const count = counts[denom.toString()] || counts[denom];
                        return (
                            <div key={denom} className="flex items-center gap-3 p-2 bg-zinc-50 rounded-xl border border-zinc-100/50">
                                <div className="relative w-8 h-5 flex items-center justify-center shrink-0">
                                    <Image
                                        src={CURRENCY_IMAGES[denom]}
                                        alt={`${denom}€`}
                                        width={40}
                                        height={30}
                                        className="h-full w-auto object-contain drop-shadow-sm"
                                    />
                                </div>
                                <div className="flex flex-col leading-none">
                                    <span className="text-[10px] font-black text-zinc-900">
                                        {count} x {denom >= 1 ? `${denom}€` : `${(denom * 100).toFixed(0)}c`}
                                    </span>
                                    <span className="text-[9px] font-bold text-zinc-400">
                                        {(count * denom) > 0.005 ? `${(count * denom).toFixed(2)}€` : " "}
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    };

    return (
        <Modal
            open
            onClose={onClose}
            variant="standard"
            layer="base"
            instance="treasury-movement-detail"
            usageId="treasury-movement-detail"
            usageLabel={detailTitle}
            headerTitleAlign="left"
            title={detailTitle}
            subtitle="Detalle de movimiento"
            footer={
                isClosingEntry || editingConcept ? undefined : isDeleting ? (
                    <div className="flex w-full items-center justify-between gap-3 rounded-2xl border border-rose-100 bg-rose-50 p-3">
                        <div className="flex items-center gap-3">
                            <AlertTriangle className="text-rose-500" size={20} />
                            <div>
                                <p className="text-[10px] font-black text-rose-600 uppercase tracking-wider">{isTpv2Purchase ? '¿Eliminar compra?' : '¿Eliminar movimiento?'}</p>
                                <p className="text-[9px] text-rose-400 font-bold">{isTpv2Purchase ? 'Se actualizarán también el efectivo y el desglose del cierre' : overtimeMovementId ? 'Se revertirán la salida de caja y los pagos asociados' : 'Esta acción es irreversible'}</p>
                            </div>
                        </div>
                        <div data-element="footer-actions">
                            <Button
                                type="button"
                                variant="secondary"
                                layout="hug"
                                instance="treasury-movement-delete-cancel"
                                onClick={() => setIsDeleting(false)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                type="button"
                                variant="destructive"
                                layout="hug"
                                instance="treasury-movement-delete-confirm"
                                onClick={handleDelete}
                                disabled={isSaving}
                            >
                                Confirmar
                            </Button>
                        </div>
                    </div>
                ) : (
                    <div className="flex w-full justify-end gap-3">
                        <Button
                            type="button"
                            variant="destructive"
                            instance="treasury-movement-delete"
                            onClick={() => setIsDeleting(true)}
                            disabled={isSaving}
                        >
                            Eliminar
                        </Button>
                        {overtimeMovementId && !editingConcept && (
                            <Button type="button" variant="tertiary" instance="treasury-overtime-edit-payment"
                                onClick={() => setEditingConcept(true)} disabled={isSaving}>
                                Editar salida
                            </Button>
                        )}
                        {canEdit && (
                            <Button
                                type="button"
                                variant="tertiary"
                                instance="treasury-movement-edit"
                                onClick={() => setIsEditing(true)}
                                disabled={isSaving}
                            >
                                Editar
                            </Button>
                        )}
                    </div>
                )
            }
        >
                <div className={cn(
                    "text-white",
                    isIncome ? "bg-emerald-600" : isAdjustment ? "bg-orange-500" : "bg-rose-600"
                )}>
                    <div className="flex flex-col items-center justify-center py-2">
                        <span className="text-4xl font-black italic tracking-tight">
                            {isSwap ? '' : isAdjustment ? '' : (isIncome ? '+' : '-')}{Math.abs(amountNum) > 0.005 ? `${Math.abs(amountNum).toFixed(2)}€` : " "}
                        </span>
                        {isAdjustment && (
                            <span className="text-[10px] font-black uppercase tracking-[0.3em] mt-1 opacity-80">
                                {amountNum >= 0 ? 'Sobrante' : 'Faltante'}
                            </span>
                        )}
                    </div>
                </div>

                <div className="p-6 space-y-8">
                    <div className="grid grid-cols-2 gap-2">
                        <div className="flex items-center gap-3 bg-blue-500 p-3 rounded-2xl border border-white/10 shadow-sm transition-all">
                            <Calendar size={16} className="text-white/60" />
                            <span className="text-[11px] font-black text-white uppercase tracking-widest truncate">
                                {hasValidMovementDate ? format(movementDate, 'd MMM yyyy', { locale: es }) : '--'}
                            </span>
                        </div>
                        <div className="flex items-center gap-3 bg-zinc-50 p-3 rounded-2xl border border-zinc-100 shadow-sm transition-all">
                            <Clock size={16} className="text-zinc-400" />
                            <span className="text-[11px] font-black text-zinc-600 uppercase tracking-widest">
                                {hasValidMovementDate ? format(movementDate, 'HH:mm') : '--:--'}
                            </span>
                        </div>
                    </div>

                    {classification?.rows === null && (
                        <p role="alert" className="text-sm">No se pudo comprobar el tipo de salida. Vuelve a abrir el movimiento.</p>
                    )}
                    {editingConcept && overtimeMovementId && (
                        <OvertimeCashPaymentEditor movementId={overtimeMovementId}
                            onCancel={() => setEditingConcept(false)}
                            onSaved={() => {
                                invalidateHomeOvertimeCache();
                                invalidateHomeHistoryWeekCache();
                                onClose();
                                void onAfterMutation?.();
                            }} />
                    )}
                    {movement.notes && !editingConcept && (
                        <div className="flex gap-3 p-4 bg-zinc-50 rounded-2xl border border-zinc-100">
                            <FileText size={18} className="text-zinc-400 shrink-0 mt-0.5" />
                            <div className="flex flex-col">
                                <span className="text-[9px] font-black text-zinc-400 uppercase tracking-widest mb-1">Concepto / Notas</span>
                                <p className="text-[13px] font-bold text-zinc-700 italic leading-snug">{movement.notes}</p>
                            </div>
                        </div>
                    )}

                    {overtimePayments.length > 0 && (
                        <section className="space-y-3">
                            <h3 className="text-sm font-semibold">Pagos por trabajador</h3>
                            {overtimePayments.map((payment) => (
                                <details key={payment.user_id} className="rounded-xl border border-ds-borde px-3">
                                    <summary className="min-h-12 cursor-pointer py-3 text-sm font-medium">
                                        {payment.worker_name} · {Number(payment.amount).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}
                                    </summary>
                                    <div className="pb-3">{renderDenomGrid(toCounts(payment.breakdown))}</div>
                                </details>
                            ))}
                        </section>
                    )}

                    {isClosingEntry && (
                        <p className="text-center text-xs text-zinc-500">Para modificar este asiento, edita el cierre desde Cierres.</p>
                    )}
                    {hasBreakdown ? (
                        <div className="space-y-6 pt-2">
                            <div className="flex items-center gap-2 mb-2">
                                <Calculator size={14} className="text-zinc-400" />
                                <span className="text-[10px] font-black text-zinc-400 uppercase tracking-[0.2em]">{isClosingEntry ? 'Efectivo físico ingresado' : 'Desglose de efectivo'}</span>
                                {isClosingEntry && <span className="ml-auto text-xs font-bold tabular-nums">{physicalClosingAmount.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}</span>}
                            </div>

                            {isSwap ? (
                                <div className="space-y-6">
                                    {renderDenomGrid(breakdownIn, "Entra", "text-emerald-500")}
                                    <div className="border-t border-zinc-100 my-4" />
                                    {renderDenomGrid(breakdownOut, "Sale", "text-rose-500")}
                                </div>
                            ) : (
                                renderDenomGrid(breakdown)
                            )}
                        </div>
                    ) : (
                        <EmptyState instance="movement-detail-none" variant="none" title="Sin desglose disponible" />
                    )}
                </div>
                <QuickCashTools calculator breakdown />
        </Modal>
    );
}
