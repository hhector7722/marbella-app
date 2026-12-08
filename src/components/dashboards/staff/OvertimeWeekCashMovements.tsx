'use client';

import { useEffect, useState } from 'react';
import { OvertimeCashConceptForm } from '@/components/cash/OvertimeCashConceptForm';
import { Button } from '@/components/ui/button';
import { createClient } from '@/utils/supabase/client';
import type { Tables } from '@/types/supabase';

type CashMovement = Pick<Tables<'treasury_log'>, 'id' | 'notes' | 'amount' | 'created_at'>;
const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const date = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeZone: 'Europe/Madrid' });

export function OvertimeWeekCashMovements({ weekStart, canEdit }: { weekStart: string; canEdit: boolean }) {
    const [movements, setMovements] = useState<CashMovement[] | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);

    useEffect(() => {
        let active = true;
        async function load() {
            try {
                const supabase = createClient();
                const payments = await supabase.from('overtime_cash_payments')
                    .select('movement_id').eq('week_start', weekStart);
                if (payments.error) throw payments.error;
                const ids = [...new Set((payments.data ?? []).map((payment) => payment.movement_id))];
                if (!ids.length) {
                    if (active) setMovements([]);
                    return;
                }
                const result = await supabase.from('treasury_log').select('id, notes, amount, created_at')
                    .in('id', ids).eq('type', 'OUT').order('created_at', { ascending: false });
                if (result.error) throw result.error;
                if (active) setMovements(result.data ?? []);
            } catch {
                if (active) setLoadError(true);
            }
        }
        void load();
        return () => { active = false; };
    }, [weekStart]);

    if (loadError) return <p role="alert" className="my-3 text-sm">No se pudieron cargar las salidas registradas.</p>;
    if (!movements) return <p role="status" className="my-3 text-sm">Cargando salidas…</p>;
    if (!movements.length) return null;

    return (
        <section aria-label="Salidas registradas" className="my-3 space-y-2">
            <h3 className="text-sm font-semibold">Salidas registradas</h3>
            {movements.map((movement) => (
                <div key={movement.id} className="space-y-2 rounded-[var(--radio-superficie)] border border-current/15 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                            <p className="break-words text-sm font-medium">{movement.notes || 'Salida de horas extra'}</p>
                            <p className="text-xs opacity-75">
                                {euro.format(movement.amount)}{movement.created_at ? ` · ${date.format(new Date(movement.created_at))}` : ''}
                            </p>
                        </div>
                        {canEdit && !editingId && (
                            <Button instance="overtime-week-edit-cash-concept" type="button" variant="secondary"
                                onClick={() => setEditingId(movement.id)}>Editar concepto</Button>
                        )}
                    </div>
                    {canEdit && editingId === movement.id && (
                        <OvertimeCashConceptForm movementId={movement.id} initialNotes={movement.notes}
                            onCancel={() => setEditingId(null)}
                            onSaved={(notes) => {
                                setMovements((previous) => previous?.map((row) => row.id === movement.id ? { ...row, notes } : row) ?? null);
                                setEditingId(null);
                            }} />
                    )}
                </div>
            ))}
        </section>
    );
}
