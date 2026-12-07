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
