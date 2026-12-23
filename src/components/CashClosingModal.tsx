'use client';

import { useState, useEffect, useRef } from 'react';
import { createClient } from "@/utils/supabase/client";
import { X, Calendar, Check } from 'lucide-react';
import { QuickCashTools, type QuickCashTool } from '@/components/ui/QuickCalculatorModal';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { sendClosingNotification } from '@/app/actions/notifications';
import { uploadCashClosingPhotoAction } from '@/app/actions/cash-closing-photos';
import {
    weatherLabelFromId,
    weatherIdFromLabel,
    type ClosingWeatherId,
} from '@/lib/cash-closing-weather';
import {
    closingMagnitudesFromBreakdown,
    computeCashClosingBalance,
} from '@/lib/cash-closing-balance';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { DenominationCountGrid } from '@/components/cash/DenominationCountGrid';
import { CashCountFooter } from '@/components/cash/CashCountFooter';
import { randomId } from '@/lib/random-id';
import {
    ClosingStepRow,
    ClosingSummaryRow,
    ClosingReadonlyValue,
    ClosingPetrolInput,
    ClosingPetrolInputWithAdjust,
    ClosingWeatherPicker,
    ClosingPhotoField,
} from '@/components/cash-closing/ClosingStep1Parts';

// export const FIXED_CASH_FUND = 100; // ELIMINADO: Se simplifica la lógica sin fondo fijo
export const BILLS = [100, 50, 20, 10, 5];
export const COINS = [2, 1, 0.50, 0.20, 0.10, 0.05, 0.02, 0.01];
const CLOSING_DENOMS = [...BILLS, ...COINS];

function parseDateTimeLocal(value: string): Date {
    // TIMEZONE IMMUNITY: no Date('YYYY-MM-DD...') parsing.
    // datetime-local comes as "YYYY-MM-DDTHH:mm"
    const [datePart, timePart] = value.split('T');
    const [yStr, mStr, dStr] = (datePart || '').split('-');
    const [hhStr, mmStr] = (timePart || '').split(':');
    const y = Number(yStr);
    const m = Number(mStr);
    const d = Number(dStr);
    const hh = Number(hhStr ?? 0);
    const mm = Number(mmStr ?? 0);
    if (!y || !m || !d) return new Date();
    return new Date(y, m - 1, d, Number.isFinite(hh) ? hh : 0, Number.isFinite(mm) ? mm : 0);
}

function formatDateTimeLocalInput(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type ClosingStep = 'tpv_data' | 'count' | 'summary';

interface CashClosingModalProps {
    isOpen: boolean;
    onClose: () => void;
    onBack?: () => void;
    onSuccess?: () => void;
    initialTotalSales?: number;
    initialTicketsCount?: number;
}

export default function CashClosingModal({ isOpen, onClose, onBack, onSuccess, initialTotalSales = 0, initialTicketsCount = 0 }: CashClosingModalProps) {
    const supabase = createClient();
    const [loading, setLoading] = useState(false);
    const [salesSync, setSalesSync] = useState<{ key: string; ready: boolean } | null>(null);
    const [step, setStep] = useState<ClosingStep>('tpv_data');
    const [cashToolsOpen, setCashToolsOpen] = useState<QuickCashTool | null>(null);
    const [userId, setUserId] = useState<string | null>(null);
    const [userFirstName, setUserFirstName] = useState<string | null>(null);
    const [instructionModal, setInstructionModal] = useState<{
        isOpen: boolean;
        type: 'tpv' | 'tarjeta';
        onContinue: () => void;
    } | null>(null);

    // Fetch user on mount
    useEffect(() => {
        supabase.auth.getUser().then(async ({ data: { user } }) => {
            if (!user) return;
            setUserId(user.id);
            try {
                const { data: profile } = await supabase
                    .from('profiles')
                    .select('first_name')
                    .eq('id', user.id)
                    .single();
                const name = (profile?.first_name || user.user_metadata?.first_name || '').toLowerCase().trim();
                setUserFirstName(name);
            } catch (e) {
                console.error("Error fetching user profile in CashClosingModal:", e);
            }
        });
    }, []);

    // 1. STATE: TPVs
    const [tpvData, setTpvData] = useState({
        totalSales: initialTotalSales || 0,
        cardSales: 0,
        pendingSales: 0,
        debtRecovered: 0,
        ticketsCount: initialTicketsCount || 0,
    });
    const [weatherId, setWeatherId] = useState<ClosingWeatherId | null>(null);
    const [weatherSyncedOpen, setWeatherSyncedOpen] = useState(isOpen);

    // 2. STATE: COUNT
    const [counts, setCounts] = useState<Record<string, number>>({});

    // TPV2 no mueve Caja inicial hasta confirmar el cierre.
    const [tpv2Auto, setTpv2Auto] = useState({ total: 0 });

    // 3. STATE: OPENING CASH
    const [openingCash, setOpeningCash] = useState(0);

    // 4. STATE: DATE/TIME (HIDDEN EDIT)
    const [selectedDateTime, setSelectedDateTime] = useState(() => formatDateTimeLocalInput(new Date()));
    const datePickerRef = useRef<HTMLInputElement>(null);

    // 5. STATE: CLOSING PHOTOS (no se persisten en localStorage draft)
    const [dataphonePhotoFile, setDataphonePhotoFile] = useState<File | null>(null);
    const [bdpTicketPhotoFile, setBdpTicketPhotoFile] = useState<File | null>(null);
    const [dataphonePreviewUrl, setDataphonePreviewUrl] = useState<string | null>(null);
    const [bdpTicketPreviewUrl, setBdpTicketPreviewUrl] = useState<string | null>(null);

    const setDataphonePhoto = (file: File | null) => {
        setDataphonePhotoFile(file);
    };

    const setBdpTicketPhoto = (file: File | null) => {
        setBdpTicketPhotoFile(file);
    };

    const resetClosingPhotos = () => {
        setDataphonePhotoFile(null);
        setBdpTicketPhotoFile(null);
    };

    const photosOptional = ['2026-12-12', '2026-12-13'].includes(format(parseDateTimeLocal(selectedDateTime), 'yyyy-MM-dd'));
    const photosReady = photosOptional || Boolean(dataphonePhotoFile && bdpTicketPhotoFile);

    // Una URL blob por archivo; el efecto la crea y la revoca (setState en callback async)
    useEffect(() => {
        let url: string | null = null;
        let cancelled = false;
        void (async () => {
            if (!dataphonePhotoFile) {
                if (!cancelled) setDataphonePreviewUrl(null);
                return;
            }
            url = URL.createObjectURL(dataphonePhotoFile);
            if (cancelled) {
                URL.revokeObjectURL(url);
                return;
            }
            setDataphonePreviewUrl(url);
        })();
        return () => {
            cancelled = true;
            if (url) URL.revokeObjectURL(url);
        };
    }, [dataphonePhotoFile]);

    useEffect(() => {
        let url: string | null = null;
        let cancelled = false;
        void (async () => {
            if (!bdpTicketPhotoFile) {
                if (!cancelled) setBdpTicketPreviewUrl(null);
                return;
            }
            url = URL.createObjectURL(bdpTicketPhotoFile);
            if (cancelled) {
                URL.revokeObjectURL(url);
                return;
            }
            setBdpTicketPreviewUrl(url);
        })();
        return () => {
            cancelled = true;
            if (url) URL.revokeObjectURL(url);
        };
    }, [bdpTicketPhotoFile]);

    // Clima: siempre sin selección por defecto al abrir.
    // No borramos fotos al salir: deben persistir si reabres el proceso.
    if (isOpen !== weatherSyncedOpen) {
        setWeatherSyncedOpen(isOpen);
        setSalesSync(null);
        if (isOpen) setWeatherId(null);
    }

    // Borrador: se carga una sola vez por apertura, en cuanto se conoce el usuario
    const draftSyncKey = isOpen && userId ? 'open' : null;
    const [syncedDraftKey, setSyncedDraftKey] = useState<string | null>(null);
    if (draftSyncKey !== syncedDraftKey) {
        setSyncedDraftKey(draftSyncKey);
        if (draftSyncKey && userId) {
            // Borrador: restaura campos manuales; ventas y tickets se sincronizan siempre después
            try {
                const draft = localStorage.getItem(`cash_closing_draft_${userId}`);
                if (draft) {
                    const parsed = JSON.parse(draft);
                    if (parsed.tpvData) {
                        const { weather: _legacyWeather, ...rest } = parsed.tpvData as {
                            weather?: string;
                            cardSales?: number;
                            pendingSales?: number;
                            debtRecovered?: number;
                        };
                        setTpvData((prev) => ({
                            ...prev,
                            cardSales: rest.cardSales ?? 0,
                            pendingSales: rest.pendingSales ?? 0,
                            debtRecovered: rest.debtRecovered ?? 0,
                        }));
                        // Clima: siempre sin selección por defecto (no restaurar desde draft)
                    }
                    if (parsed.counts) setCounts(parsed.counts);
                }
            } catch (e) {
                console.error("Error reading draft from localStorage", e);
            }
        }
    }

    // AUTO-SAVE DRAFT
    useEffect(() => {
        if (syncedDraftKey && userId && (Object.keys(counts).length > 0 || tpvData.cardSales > 0 || tpvData.pendingSales > 0 || tpvData.debtRecovered > 0)) {
            const draftKey = `cash_closing_draft_${userId}`;
            localStorage.setItem(draftKey, JSON.stringify({ tpvData, counts, weatherId }));
        }
    }, [tpvData, counts, weatherId, userId, syncedDraftKey]);

    // Autorelleno al abrir o al cambiar la fecha (no en cambios de hora del mismo día)
    const autofillKey = isOpen && userId
        ? `${userId}|${format(parseDateTimeLocal(selectedDateTime), 'yyyy-MM-dd')}`
        : null;

    const salesSyncReady = Boolean(autofillKey && salesSync?.key === autofillKey && salesSync.ready);

    useEffect(() => {
        if (!autofillKey) return;
        let cancelled = false;

        /** Autorellena desde RPC get_closing_sales_breakdown (tickets + cobros de otra fecha). */
        (async () => {
            const dateObj = parseDateTimeLocal(selectedDateTime);
            const dateStr = format(dateObj, 'yyyy-MM-dd');

            setLoading(true);
            try {
                const { data, error } = await supabase.rpc('get_closing_sales_breakdown', {
                    p_date: dateStr,
                });

                if (error || data == null) throw error ?? new Error('Respuesta de cierre vacía');
                if (cancelled) return;

                const magnitudes = closingMagnitudesFromBreakdown((data ?? {}) as {
                    total_bruto?: number
                    total_tarjeta?: number
                    total_pendiente?: number
                    total_cobros?: number
                    total_cobros_deuda?: number
                    recuento_tickets?: number
                });

                setTpvData((prev) => ({
                    ...prev,
                    totalSales: magnitudes.ventas,
                    ticketsCount: magnitudes.tickets,
                    cardSales: magnitudes.tarjeta,
                    pendingSales: magnitudes.pendiente,
                    debtRecovered: magnitudes.cobros,
                }));

                if (magnitudes.ventas === 0 && magnitudes.tarjeta === 0 && magnitudes.tickets === 0) {
                    toast.message('Sin tickets BDP para esta fecha en Supabase');
                }

                // Solo compras TPV2 todavía sin liquidar en un cierre.
                const { data: existingClosings, error: closingCheckError } = await supabase
                    .from('cash_closings').select('id').eq('closing_date', dateStr).limit(1);
                if (closingCheckError) throw closingCheckError;
                if (cancelled) return;
                if ((existingClosings?.length ?? 0) > 0) {
                    setTpv2Auto({ total: 0 });
                } else {
                    const { data: pendingPurchases, error: purchasesError } = await supabase
                        .from('tpv2_pending_purchases').select('amount')
                        .eq('purchase_date', dateStr).is('closing_id', null);
                    if (purchasesError) throw purchasesError;
                    if (cancelled) return;
                    const total = (pendingPurchases ?? []).reduce(
                        (sum, row) => sum + Number(row.amount ?? 0), 0
                    );
                    setTpv2Auto({ total: Math.round(total * 100) / 100 });
                }
                if (!cancelled) setSalesSync({ key: autofillKey, ready: true });
            } catch (error) {
                if (!cancelled) {
                    setSalesSync({ key: autofillKey, ready: false });
                    console.error('Error fetching closing breakdown:', error);
                    toast.error('No se han podido verificar las ventas BDP. Cierre bloqueado.');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [autofillKey]);

    // --- CALCULATIONS ---
    const totalSalesGross = tpvData.totalSales;
    const userCounted = Object.entries(counts).reduce((sum, [val, qty]) => sum + (parseFloat(val) * qty), 0);
    const totalCounted = userCounted + tpv2Auto.total;
    const { esperado: expectedCash, descuadre: difference } = computeCashClosingBalance({
        ventas: tpvData.totalSales,
        pendiente: tpvData.pendingSales,
        cobros: tpvData.debtRecovered,
        tarjeta: tpvData.cardSales,
        efectivoContado: totalCounted,
    });
    const cashToWithdraw = userCounted; // Solo efectivo físico retirado; las compras TPV2 son movimientos separados
    const cashLeft = 0; // No queda nada en caja por defecto

    // --- HANDLERS ---
    const updateCount = (value: number, qty: string) => {
        const quantity = parseInt(qty) || 0;
        setCounts(prev => ({ ...prev, [value]: quantity }));
    };

    const handleAdjustTpv = (field: keyof typeof tpvData, delta: number) => {
        setTpvData(prev => {
            const val = typeof prev[field] === 'number' ? prev[field] as number : 0;
            return { ...prev, [field]: Math.max(0, val + delta) };
        });
    };

    const handleAdjustCount = (value: number, delta: number) => {
        setCounts(prev => ({
            ...prev,
            [value]: Math.max(0, (prev[value] || 0) + delta)
        }));
    };

    const handleAddTpvClick = (triggerCamera: () => void) => {
        const isTargetUser = ['silvia', 'hector', 'héctor', 'pere'].includes(userFirstName || '');
        const hasSeen = localStorage.getItem(`cierre_warn_seen_tpv_v2_${userId}`);
        
        if (isTargetUser && !hasSeen) {
            setCashToolsOpen(null);
            setInstructionModal({
                isOpen: true,
                type: 'tpv',
                onContinue: () => {
                    localStorage.setItem(`cierre_warn_seen_tpv_v2_${userId}`, 'true');
                    setInstructionModal(null);
                    setTimeout(() => {
                        triggerCamera();
                    }, 100);
                }
            });
        } else {
            triggerCamera();
        }
    };

    const handleAddDataphoneClick = (triggerCamera: () => void) => {
        const isTargetUser = ['silvia', 'hector', 'héctor', 'pere'].includes(userFirstName || '');
        const hasSeen = localStorage.getItem(`cierre_warn_seen_dataphone_v2_${userId}`);
        
        if (isTargetUser && !hasSeen) {
            setCashToolsOpen(null);
            setInstructionModal({
                isOpen: true,
                type: 'tarjeta',
                onContinue: () => {
                    localStorage.setItem(`cierre_warn_seen_dataphone_v2_${userId}`, 'true');
                    setInstructionModal(null);
                    setTimeout(() => {
                        triggerCamera();
                    }, 100);
                }
            });
        } else {
            triggerCamera();
        }
    };

    const ensureWeatherSelected = () => {
        if (!weatherId) {
            toast.error('Selecciona el clima');
            return false;
        }
        return true;
    };

    const ensurePhotosAttached = () => {
        if (photosOptional) return true;
        if (!bdpTicketPhotoFile) {
            toast.error('Adjunta el informe TPV en la fila Informe TPV');
            return false;
        }
        if (!dataphonePhotoFile) {
            toast.error('Adjunta los totales del datáfono en la fila Totales datáfono');
            return false;
        }
        return true;
    };

    const handleAdvanceStep = () => {
        if (!salesSyncReady) {
            toast.error('Ventas BDP sin verificar. Reabre el cierre cuando se restablezca la conexión.');
            return;
        }
        if (step === 'tpv_data') {
            if (!ensureWeatherSelected()) return;
            if (!ensurePhotosAttached()) return;
            setStep('count');
            return;
        }
        if (step === 'count') {
            setStep('summary');
            return;
        }
        void handleFinalizeClose();
    };

    const handleFinalizeClose = async () => {
        if (!salesSyncReady || !ensurePhotosAttached()) return;
        setLoading(true);
        try {
            const chosenDate = parseDateTimeLocal(selectedDateTime);
            const closingDateStr = format(chosenDate, "yyyy-MM-dd");

            // Una caída de Supabase o un catch-up BDP posterior invalida un cierre preparado.
            // Comprobar ANTES de subir fotos o escribir movimientos de caja.
            const { data: freshData, error: freshError } = await supabase.rpc('get_closing_sales_breakdown', {
                p_date: closingDateStr,
            });
            if (freshError || freshData == null) {
                setSalesSync({ key: autofillKey!, ready: false });
                throw new Error('No se pueden verificar las ventas actuales de BDP. No se ha guardado el cierre.');
            }
            const fresh = closingMagnitudesFromBreakdown(freshData as Parameters<typeof closingMagnitudesFromBreakdown>[0]);
            if (fresh.ventas !== tpvData.totalSales || fresh.tickets !== tpvData.ticketsCount) {
                setTpvData((prev) => ({
                    ...prev, totalSales: fresh.ventas, ticketsCount: fresh.tickets,
                    cardSales: fresh.tarjeta, pendingSales: fresh.pendiente,
                    debtRecovered: fresh.cobros,
                }));
                setStep('tpv_data');
                throw new Error('Han cambiado las ventas BDP durante el cierre. Revisa los importes actualizados antes de continuar.');
            }

            const { data: { user } } = await supabase.auth.getUser();
            const closingBatchId = randomId();

            const uploadOne = async (file: File, kind: 'dataphone' | 'bdp-ticket') => {
                const formData = new FormData();
                formData.append('file', file);
                formData.append('closing_date', closingDateStr);
                formData.append('closing_id', closingBatchId);
                formData.append('kind', kind);
                const result = await uploadCashClosingPhotoAction(formData);
                if (!result.success) throw new Error(result.error);
                return result.path;
            };

            const [dataphonePath, bdpTicketPath] = await Promise.all([
                dataphonePhotoFile ? uploadOne(dataphonePhotoFile, 'dataphone') : Promise.resolve(null),
                bdpTicketPhotoFile ? uploadOne(bdpTicketPhotoFile, 'bdp-ticket') : Promise.resolve(null),
            ]);

            // Format movement name for treasury: "Cierre Sab 14 Feb"
            const movementName = `Cierre ${format(chosenDate, "EEE d MMM", { locale: es })}`;

            // Calculate Net Sales (Excluding 10% IVA as expected by Dashboard)
            const netSalesCalculated = totalSalesGross / 1.10;

            // CLOSE_ENTRY recibe únicamente los billetes físicos del cierre.
            // El gasto de TPV2 conserva su propio OUT y no se ingresa otra vez.
            const breakdownJson: Record<string, number> = {};
            Object.entries(counts).forEach(([denomination, count]) => {
                if (count > 0) {
                    breakdownJson[denomination] = count;
                }
            });

            const { data: closing, error } = await supabase
                .from('cash_closings')
                .insert({
                    closed_at: chosenDate.toISOString(),
                    closed_by: user?.id,
                    closing_date: format(chosenDate, "yyyy-MM-dd"),
                    tpv_sales: totalSalesGross,
                    net_sales: netSalesCalculated,
                    sales_card: tpvData.cardSales,
                    sales_pending: tpvData.pendingSales,
                    debt_recovered: tpvData.debtRecovered,
                    card_payments: tpvData.cardSales,
                    pending_payments: tpvData.pendingSales,
                    collections: tpvData.debtRecovered,
                    cash_expected: expectedCash,
                    cash_counted: totalCounted,
                    difference: difference,
                    cash_withdrawn: cashToWithdraw,
                    cash_left: cashLeft,
                    weather: weatherId ? weatherLabelFromId(weatherId) : null,
                    tickets_count: tpvData.ticketsCount,
                    notes: movementName, // This will be the name in treasury log
                    status: 'closed',
                    breakdown: breakdownJson,
                    dataphone_totals_photo_path: dataphonePath,
                    bdp_closing_ticket_photo_path: bdpTicketPath,
                })
                .select()
                .single();

            if (error) {
                console.error("Error inserting closing:", error);
                throw new Error(`Error al guardar el cierre: ${error.message}`);
            }

            toast.success("Cierre completado con éxito");

            // Enviar notificación a los managers
            const avgTicket = tpvData.ticketsCount > 0 ? (totalSalesGross / tpvData.ticketsCount) : 0;
            const closingNotifyDateStr = format(chosenDate, "EEEE dd/MM", { locale: es });
            sendClosingNotification({
                dateStr: closingNotifyDateStr,
                totalSales: totalSalesGross,
                netSales: netSalesCalculated,
                avgTicket: avgTicket,
                closingId: closing?.id,
            }).catch(err => console.error("Error sending closing notify:", err));

            if (onSuccess) await onSuccess();
            
            // Clear draft and reset local state only on success
            if (userId) {
                localStorage.removeItem(`cash_closing_draft_${userId}`);
            }
            setTpvData({
                totalSales: 0, cardSales: 0, pendingSales: 0,
                debtRecovered: 0, ticketsCount: 0,
            });
            setWeatherId(null);
            setCounts({});
            resetClosingPhotos();
            setStep('tpv_data');

            onClose();
        } catch (error) {
            console.error("FinalizeClose error:", error);
            toast.error(error instanceof Error ? error.message : "Error desconocido al cerrar caja");
        } finally {
            setLoading(false);
        }
    };

    const instructionOpen = Boolean(isOpen && instructionModal?.isOpen);
    const instructionTitle = instructionModal?.type === 'tpv'
        ? 'Cómo fotografiar el TPV'
        : 'Cómo fotografiar el datáfono';

    return (
        <>
        <Modal
            open={isOpen}
            onClose={onClose}
            onBack={onBack}
            variant="amplify"
            layer="base"
            instance="cash-closing"
            usageId="cash-closing"
            usageLabel="Cierre de caja"
            headerTitleAlign="left"
            closeOnBackdrop={false}
            title={
                <button
                    type="button"
                    className="relative flex min-h-ds-tactil min-w-ds-tactil items-center gap-2 border-0 bg-transparent p-0 text-left outline-none hover:opacity-90"
                    onClick={() => {
                        const el = datePickerRef.current;
                        if (!el) return;
                        const picker = el as HTMLInputElement & { showPicker?: () => void };
                        if (typeof picker.showPicker === 'function') picker.showPicker();
                        else { el.focus(); el.click(); }
                    }}
                >
                    <Calendar size={16} className="shrink-0 text-zinc-500" aria-hidden />
                    <span>
                        {format(parseDateTimeLocal(selectedDateTime), "eeee d 'de' MMMM, HH:mm", { locale: es })}
                    </span>
                    <input
                        ref={datePickerRef}
                        type="datetime-local"
                        value={selectedDateTime}
                        onChange={(e) => setSelectedDateTime(e.target.value)}
                        className="absolute inset-0 min-h-ds-tactil min-w-ds-tactil cursor-pointer opacity-0"
                    />
                </button>
            }
            subtitle={
                <div className="flex items-center gap-3">
                    <span className={step === 'tpv_data' ? 'text-zinc-900' : 'text-zinc-400'}>1. Datos</span>
                    <span className={step === 'count' ? 'text-zinc-900' : 'text-zinc-400'}>2. Arqueo</span>
                    <span className={step === 'summary' ? 'text-zinc-900' : 'text-zinc-400'}>3. Resumen</span>
                </div>
            }
            footer={
                step === 'count' ? (
                    <CashCountFooter
                        total={userCounted}
                        compactAmounts
                        instancePrefix="cash-closing-count"
                        cancelLabel="Atrás"
                        saveLabel="Resumen"
                        onCancel={() => setStep('tpv_data')}
                        onSave={handleAdvanceStep}
                        saveDisabled={loading}
                        saveLoading={loading}
                        extra={
                            <div className="flex items-center gap-1.5">
                                <span className="text-[9px] font-black uppercase tracking-widest text-zinc-400">Esperado</span>
                                <span className="text-xs font-bold tabular-nums text-zinc-500">
                                    {`${expectedCash.toFixed(2)}€`}
                                </span>
                            </div>
                        }
                    />
                ) : (
                    <>
                        {step === 'summary' && (
                            <Button
                                type="button"
                                variant="tertiary"
                                layout="hug"
                                instance="cash-closing-back"
                                onClick={() => setStep('count')}
                            >
                                Atrás
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="primary"
                            instance="cash-closing-advance"
                            onClick={handleAdvanceStep}
                            disabled={loading || !salesSyncReady || (step === 'summary' && !photosReady)}
                            loading={loading}
                        >
                            {step === 'summary' ? 'Confirmar Cierre' : 'Siguiente'}
                        </Button>
                    </>
                )
            }
        >
                {(step === 'tpv_data' || step === 'count') && (
                    <QuickCashTools
                        calculator
                        breakdown
                        open={cashToolsOpen}
                        onOpenChange={setCashToolsOpen}
                    />
                )}

                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    {/* STEP 1: SALES DATA */}
                    {step === 'tpv_data' && (
                        <div className={cashToolsOpen ? 'space-y-2' : 'space-y-5'}>
                            <ClosingWeatherPicker
                                selectedId={weatherId}
                                onSelect={setWeatherId}
                            />

                            <ClosingStepRow title="Ventas">
                                <ClosingPetrolInput
                                    value={tpvData.totalSales}
                                    onChange={(next) => setTpvData({ ...tpvData, totalSales: next })}
                                    showEuro
                                    inputClassName="text-base"
                                />
                            </ClosingStepRow>

                            <ClosingStepRow title="Nº tickets">
                                <ClosingPetrolInputWithAdjust
                                    value={tpvData.ticketsCount}
                                    onChange={(next) => setTpvData({ ...tpvData, ticketsCount: next })}
                                    onAdjust={(delta) => handleAdjustTpv('ticketsCount', delta)}
                                    parseValue={(raw) => parseInt(raw, 10) || 0}
                                />
                            </ClosingStepRow>

                            <ClosingStepRow title="Informe tpv">
                                <ClosingPhotoField
                                    inputId="closing-photo-bdp-ticket"
                                    previewUrl={bdpTicketPreviewUrl}
                                    ariaLabel="Informe TPV"
                                    onSelect={setBdpTicketPhoto}
                                    onClear={() => setBdpTicketPhoto(null)}
                                    onClickAdd={handleAddTpvClick}
                                />
                            </ClosingStepRow>

                            <ClosingStepRow title="Tarjeta">
                                <ClosingPetrolInput
                                    value={tpvData.cardSales}
                                    onChange={(next) => setTpvData({ ...tpvData, cardSales: next })}
                                    showEuro
                                />
                            </ClosingStepRow>

                            <ClosingStepRow title="Totales datáfono">
                                <ClosingPhotoField
                                    inputId="closing-photo-dataphone"
                                    previewUrl={dataphonePreviewUrl}
                                    ariaLabel="Totales datáfono"
                                    onSelect={setDataphonePhoto}
                                    onClear={() => setDataphonePhoto(null)}
                                    onClickAdd={handleAddDataphoneClick}
                                />
                            </ClosingStepRow>

                            <ClosingStepRow title="Pendiente">
                                <ClosingPetrolInput
                                    value={tpvData.pendingSales}
                                    onChange={(next) => setTpvData({ ...tpvData, pendingSales: next })}
                                    showEuro
                                />
                            </ClosingStepRow>

                            <ClosingStepRow title="Cobros">
                                <ClosingPetrolInput
                                    value={tpvData.debtRecovered}
                                    onChange={(next) => setTpvData({ ...tpvData, debtRecovered: next })}
                                    showEuro
                                />
                            </ClosingStepRow>
                        </div>
                    )}

                    {/* STEP 2: COUNT */}
                    {step === 'count' && (
                        <div className="space-y-3">
                            {tpv2Auto.total > 0.005 && (
                                <p className="text-center text-xs text-zinc-600">
                                    Cuenta únicamente el efectivo físico. Compras TPV2: {tpv2Auto.total.toFixed(2)} € (se suman automáticamente).
                                </p>
                            )}
                            <DenominationCountGrid
                                counts={counts}
                                onAdjust={handleAdjustCount}
                                onChange={updateCount}
                                denominations={CLOSING_DENOMS}
                            />
                        </div>
                    )}

                    {/* STEP 3: SUMMARY */}
                    {step === 'summary' && (
                        <div className="space-y-5 animate-in slide-in-from-bottom-4 duration-300">
                            <ClosingSummaryRow title="Ventas">
                                <ClosingReadonlyValue value={tpvData.totalSales} showEuro />
                            </ClosingSummaryRow>

                            <ClosingSummaryRow title="Tarjeta">
                                <ClosingReadonlyValue value={tpvData.cardSales} showEuro />
                            </ClosingSummaryRow>

                            {tpv2Auto.total > 0.005 ? (
                                <>
                                    <ClosingSummaryRow title="Efectivo físico">
                                        <ClosingReadonlyValue value={userCounted} showEuro />
                                    </ClosingSummaryRow>
                                    <ClosingSummaryRow title="Compras TPV2">
                                        <ClosingReadonlyValue value={tpv2Auto.total} showEuro />
                                    </ClosingSummaryRow>
                                </>
                            ) : null}
                            <ClosingSummaryRow title={tpv2Auto.total > 0.005 ? "Efectivo total" : "Efectivo"}>
                                <ClosingReadonlyValue value={totalCounted} showEuro />
                            </ClosingSummaryRow>

                            <ClosingSummaryRow title="Pendiente">
                                <ClosingReadonlyValue value={tpvData.pendingSales} showEuro />
                            </ClosingSummaryRow>

                            <ClosingSummaryRow title="Cobros">
                                <ClosingReadonlyValue value={tpvData.debtRecovered} showEuro />
                            </ClosingSummaryRow>

                            <ClosingSummaryRow title="Descuadre">
                                <ClosingReadonlyValue value={difference} variant="difference" />
                            </ClosingSummaryRow>
                        </div>
                    )}
                </div>
        </Modal>
        <Modal
            open={instructionOpen}
            onClose={() => setInstructionModal(null)}
            variant="amplify"
            layer="derived"
            instance="cash-closing-photo-instruction"
            parentInstance="cash-closing"
            usageId="cash-closing-photo-instruction"
            usageLabel={instructionTitle}
            headerTitleAlign="left"
            closeOnBackdrop={false}
            title={instructionTitle}
            footer={
                <Button
                    type="button"
                    variant="primary"
                    instance="cash-closing-photo-instruction-continue"
                    onClick={() => instructionModal?.onContinue()}
                >
                    continuar
                </Button>
            }
        >
            <div>
                <div className="grid grid-cols-2 gap-4">
                    <div className="flex flex-col items-center">
                        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-zinc-50 border border-zinc-100 flex items-center justify-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={instructionModal?.type === 'tpv' ? '/images/tpv-no.jpeg' : '/images/tarjeta-no.jpeg'}
                                alt="Ejemplo incorrecto"
                                className="object-contain w-full h-full"
                            />
                        </div>
                        <div className="mt-3 flex items-start gap-1.5 text-rose-600">
                            <div className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-500 text-white shrink-0 mt-0.5">
                                <X size={12} strokeWidth={4} />
                            </div>
                            <span className="text-[11px] sm:text-xs font-bold leading-snug">
                                Ejemplo de como NO debe ser.
                            </span>
                        </div>
                    </div>
                    <div className="flex flex-col items-center">
                        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-zinc-50 border border-zinc-100 flex items-center justify-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={instructionModal?.type === 'tpv' ? '/images/tpv-si.jpeg' : '/images/tarjeta-si.jpeg'}
                                alt="Ejemplo correcto"
                                className="object-contain w-full h-full"
                            />
                        </div>
                        <div className="mt-3 flex items-start gap-1.5 text-emerald-600">
                            <div className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500 text-white shrink-0 mt-0.5">
                                <Check size={12} strokeWidth={4} />
                            </div>
                            <span className="text-[11px] sm:text-xs font-bold leading-snug">
                                Ejemplo de como SI debe ser.
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </Modal>
        </>
    );
}
