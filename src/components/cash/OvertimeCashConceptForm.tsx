'use client';

import { useRef, useState, type FormEvent } from 'react';
import { renameOvertimeCashPayment } from '@/app/actions/overtime-cash-payment';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

export function OvertimeCashConceptForm({ movementId, initialNotes, onCancel, onSaved }: {
    movementId: string;
    initialNotes: string | null;
    onCancel: () => void;
    onSaved: (notes: string) => void;
}) {
    const [concept, setConcept] = useState(initialNotes ?? '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const inFlight = useRef(false);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!concept.trim() || inFlight.current) return;
        inFlight.current = true;
        setSaving(true);
        setError('');
        try {
            const result = await renameOvertimeCashPayment(movementId, concept);
            if (!result.ok) {
                setError(result.error);
                return;
            }
            toast.success('Concepto actualizado');
            onSaved(result.notes);
        } catch {
            setError('No se pudo confirmar el cambio. Inténtalo de nuevo.');
        } finally {
            inFlight.current = false;
            setSaving(false);
        }
    }

    return (
        <form className="space-y-2" onSubmit={submit}>
            <label className="flex flex-col gap-1 text-sm">
                Concepto
                <input required type="text" value={concept} disabled={saving}
                    className="min-h-12 w-full rounded-lg border border-ds-borde bg-ds-superficie px-3 text-ds-texto-fuerte"
                    onChange={(event) => setConcept(event.target.value)} />
            </label>
            {error && <p role="alert" className="text-sm">{error}</p>}
            <div className="flex flex-wrap gap-2">
                <Button instance="overtime-cash-concept-cancel" type="button" variant="secondary" disabled={saving} onClick={onCancel}>Cancelar</Button>
                <Button instance="overtime-cash-concept-save" type="submit" variant="primary" disabled={saving || !concept.trim() || concept.trim() === initialNotes}>
                    {saving ? 'Guardando…' : 'Guardar concepto'}
                </Button>
            </div>
        </form>
    );
}
