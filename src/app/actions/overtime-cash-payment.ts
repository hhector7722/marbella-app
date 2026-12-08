'use server';

import { revalidatePath } from 'next/cache';
import { isSandboxRequest } from '@/lib/sandbox/server';
import { createClient } from '@/utils/supabase/server';

export async function registerOvertimeCashPayment(input: {
    movementId: string;
    weekStart: string;
    boxId: string;
    concept: string;
    payments: Record<string, Record<number, number>>;
}) {
    if (await isSandboxRequest()) {
        return { ok: false as const, error: 'El modo de simulación no registra salidas de caja.' };
    }
    const supabase = await createClient();
    const { error } = await supabase.rpc('register_overtime_cash_payment', {
        p_movement_id: input.movementId,
        p_week_start: input.weekStart,
        p_box_id: input.boxId,
        p_payments: input.payments,
        p_concept: input.concept,
    });
    if (error) {
        console.error('[registerOvertimeCashPayment]', error);
        return {
            ok: false as const,
            error: error.code === 'P0001' ? error.message : 'No se pudo confirmar la salida. Inténtalo de nuevo.',
        };
    }

    revalidatePath('/dashboard');
    revalidatePath('/master/dashboard');
    revalidatePath('/dashboard/overtime');
    revalidatePath('/dashboard/movements');
    return { ok: true as const };
}


export async function renameOvertimeCashPayment(movementId: string, concept: string) {
    if (await isSandboxRequest()) {
        return { ok: false as const, error: 'El modo de simulación no modifica salidas de caja.' };
    }
    const notes = typeof concept === 'string' ? concept.trim() : '';
    if (!notes) return { ok: false as const, error: 'Introduce un concepto para la salida.' };

    const supabase = await createClient();
    const linked = await supabase.from('overtime_cash_payments').select('movement_id')
        .eq('movement_id', movementId).limit(1).maybeSingle();
    if (linked.error || !linked.data) {
        return { ok: false as const, error: 'La salida de horas extra no está disponible.' };
    }
    // El cliente de sesión conserva los permisos de edición de Tesorería (RLS).
    // No se modifican el importe, la fecha, la caja ni el reparto del pago.
    const { data, error } = await supabase.from('treasury_log').update({ notes })
        .eq('id', movementId).eq('type', 'OUT').select('notes').maybeSingle();
    if (error || !data?.notes) {
        return { ok: false as const, error: 'No se pudo guardar el concepto. Comprueba tus permisos e inténtalo de nuevo.' };
    }

    revalidatePath('/dashboard/movements');
    return { ok: true as const, notes: data.notes };
}
