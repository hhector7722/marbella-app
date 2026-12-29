'use client';

import './order-summary-sales.css';
import { QuickCashTools } from '@/components/ui/QuickCalculatorModal';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { TABLE_COMPONENT_ID } from '@/lib/design-system';
import type { WhatsappSupplierReview } from '@/lib/orders/whatsapp-supplier-client';

export type OrderSummaryAction = 'download' | 'share' | 'send';

interface OrderSummaryModalProps {
    isOpen: boolean;
    onClose: () => void;
    items: { id: string; name: string; image_url: string | null; unit: string; quantity: number }[];
    onAction: (action: OrderSummaryAction) => void;
    activeAction: OrderSummaryAction | null;
    canSend: boolean;
    message?: string | null;
    confirmation?: WhatsappSupplierReview;
    sending?: boolean;
    onCancelSend: () => void;
    onConfirmSend: () => void;
}

const ACTIONS = [
    { id: 'download', label: 'Descargar' },
    { id: 'share', label: 'Compartir' },
    { id: 'send', label: 'Enviar' },
] as const;

export function OrderSummaryModal({ isOpen, onClose, items, onAction, activeAction, canSend, message, confirmation, sending, onCancelSend, onConfirmSend }: OrderSummaryModalProps) {
    // The summary is frozen. If the server review differs, show its actual lines
    // inside the confirmation rather than silently changing the underlying order.
    const reviewKey = (lines: {name:string;unit:string;quantity:number}[]) =>
        JSON.stringify(lines.map(row => JSON.stringify([row.name,row.unit,row.quantity])).sort());
    const reviewChanged = !!confirmation && reviewKey(confirmation.items) !== reviewKey(items);
    const preparing = isOpen && activeAction === 'send' && !sending;
    const reviewOpen = isOpen && !!confirmation && canSend && !sending && !activeAction;
    const locked = !!activeAction || !!sending || reviewOpen;
    return (
        <>
            <Modal
                open={isOpen}
                onClose={() => { if (!locked) onClose(); }}
                title="Pedido"
                variant="amplify"
                layer="base"
                instance="order-summary"
                scheme="dark"
                containerClassName="order-summary-sales-modal"
                usageId="order-summary"
                usageLabel="Resumen de pedido"
                scrollContent
                hideCloseButton={locked}
                closeOnBackdrop={!locked}
                footer={ACTIONS.map(({ id, label }) => (
                    <Button
                        key={id}
                        type="button"
                        variant={id === 'send' ? 'primary' : 'secondary'}
                        instance={`order-summary-${id}`}
                        layout="hug"
                        disabled={locked || items.length === 0 || (id === 'send' && !canSend)}
                        loading={activeAction === id && id !== 'send'}
                        onClick={() => onAction(id)}
                    >
                        {label}
                    </Button>
                ))}
            >
                <div className="px-3 pb-3 pt-1 sm:px-5">
                    <div className="order-summary-sales-table">
                        <table data-component={TABLE_COMPONENT_ID} data-instance="order-summary-lines" className="w-full text-left table-fixed">
                            <thead>
                                <tr>
                                    <th scope="col" className="w-[58%] px-3 py-2">Producto</th>
                                    <th scope="col" className="w-[17%] px-1 py-2 text-center">Cant.</th>
                                    <th scope="col" className="w-[25%] px-3 py-2 text-right">Unidad</th>
                                </tr>
                            </thead>
                            <tbody>
                                {items.map((item) => (
                                    <tr key={item.id}>
                                        <td className="px-3 py-1.5 sm:py-2">
                                            <div className="flex items-center gap-2 sm:gap-3">
                                                {item.image_url ? (
                                                    <img src={item.image_url} className="size-8 shrink-0 object-contain sm:size-11" alt="" />
                                                ) : <span aria-hidden className="size-8 shrink-0 sm:size-11" />}
                                                <span className="min-w-0 break-words text-xs font-semibold sm:text-sm">{item.name}</span>
                                            </div>
                                        </td>
                                        <td className="px-1 text-center text-sm font-bold tabular-nums">{item.quantity}</td>
                                        <td className="break-words px-3 text-right text-xs">{item.unit}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {message && <p className="mt-3 text-sm text-ds-texto-invertido" role="status">{message}</p>}
                </div>
            </Modal>
            <Modal
                open={preparing}
                onClose={() => {}}
                title="Preparando pedido"
                variant="compact"
                layer="system"
                scheme="dark"
                instance="order-summary-preparing"
                containerClassName="order-sending-modal"
                hideHeader
                hideCloseButton
                closeOnBackdrop={false}
                fullBleedBody
            >
                <div className="flex min-h-36 w-full flex-col items-center justify-center gap-5 px-8 py-6 text-white" role="status" aria-live="polite">
                    <LoadingSpinner size="xl" className="text-white" />
                    <p className="text-center text-lg font-semibold">Preparando pedido…</p>
                </div>
            </Modal>
            <ConfirmModal
                open={reviewOpen}
                onClose={onCancelSend}
                title="Confirmar envío"
                confirmLabel="Confirmar"
                cancelLabel="Cancelar"
                hideHeader
                hideCloseButton
                buttonsAlign="center"
                confirmVariant="primary"
                instance="order-summary-send-confirmation"
                confirming={!!activeAction || !!sending}
                scheme="dark"
                onConfirm={onConfirmSend}
            >
                {confirmation && (
                    <div className="space-y-3 text-sm text-ds-texto-invertido">
                        <p className="py-2 text-center text-base font-semibold">Confirmar envío</p>
                        {reviewChanged && (
                            <>
                                <p className="font-semibold">La revisión del servidor difiere del resumen. Comprueba las cantidades que se enviarán:</p>
                                <ul className="max-h-[40vh] overflow-y-auto divide-y divide-white/20">
                                    {confirmation.items.map((row, index) => (
                                        <li key={index} className="flex items-start justify-between gap-3 py-2">
                                            <span>{row.name}</span>
                                            <strong className="shrink-0">{row.quantity} {row.unit}</strong>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}
                    </div>
                )}
            </ConfirmModal>
            <QuickCashTools calculator />
        </>
    );
}
