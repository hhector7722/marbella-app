'use client';

import './order-summary-sales.css';
import { QuickCashTools } from '@/components/ui/QuickCalculatorModal';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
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
    const displayedItems = confirmation && canSend
        ? confirmation.items.map((row, i) => ({
            ...row,
            id: `review-${i}`,
            image_url: items.find(item => item.name === row.name)?.image_url ?? null,
        }))
        : items;
    const reviewOpen = isOpen && !!confirmation && canSend && !sending;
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
                        loading={activeAction === id}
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
                                {displayedItems.map((item) => (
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
            <ConfirmModal
                open={reviewOpen}
                onClose={onCancelSend}
                title="Confirmar envío"
                confirmLabel="Confirmar envío"
                confirmVariant="primary"
                instance="order-summary-send-confirmation"
                parentInstance="order-summary"
                confirming={!!activeAction || !!sending}
                scheme="dark"
                onConfirm={onConfirmSend}
            >
                {confirmation && (
                    <p className="text-sm text-ds-texto-invertido">
                        Se enviarán estas cantidades a {confirmation.supplier} por WhatsApp (número terminado en {confirmation.lastDigits}).
                    </p>
                )}
            </ConfirmModal>
            <QuickCashTools calculator />
        </>
    );
}
