import type { createClient } from '@/utils/supabase/client';
import { generateOrderPDF } from '@/utils/orders/pdf-generator';

export type OrderOutputLine = { id: string; name: string; quantity: number; unit: string; image_url: string | null };
type OutputDocument = { orderId: string; orderNumber: string; blob: Blob };
type OrderClient = ReturnType<typeof createClient>;

export interface OrderOutput {
    key: string;
    ready: OutputDocument | null;
    generate: (client: OrderClient) => Promise<OutputDocument>;
}

/** Stable identities across retries and between the three actions on a reviewed order. */
export function createOrderOutput(
    key: string,
    userId: string,
    supplier: { id: string; name: string },
    items: OrderOutputLine[],
): OrderOutput {
    const orderId = crypto.randomUUID();
    const orderNumber = `ORD-${Date.now().toString().slice(-6)}`;
    const objectName = `${orderNumber}-${orderId}.pdf`;
    const lines = items.map(item => ({
        id: crypto.randomUUID(),
        purchase_order_id: orderId,
        ingredient_id: item.id,
        ingredient_name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        unit_price: 0,
    }));
    let document: Blob | null = null;
    let uploaded = false;
    let pending: Promise<OutputDocument> | null = null;

    const output: OrderOutput = {
        key,
        ready: null,
        generate(client) {
            if (output.ready) return Promise.resolve(output.ready);
            if (pending) return pending;
            pending = (async () => {
                document ??= await generateOrderPDF({
                    supplierName: supplier.name,
                    orderNumber,
                    items: items.map(item => ({ ...item, price: 0, image: item.image_url })),
                });
                if (!uploaded) {
                    const { error } = await client.storage.from('orders').upload(objectName, document, {
                        contentType: 'application/pdf',
                        upsert: false,
                    });
                    // The path includes our random ID. A duplicate means the same upload
                    // already succeeded, e.g. after a connection loss on the way back.
                    if (error && !('statusCode' in error && String(error.statusCode) === '409')) throw error;
                    uploaded = true;
                }
                const { data: { publicUrl } } = client.storage.from('orders').getPublicUrl(objectName);
                const { error: orderError } = await client.from('purchase_orders').upsert({
                    id: orderId,
                    order_number: orderNumber,
                    created_by: userId,
                    supplier_id: supplier.id,
                    supplier_name: supplier.name,
                    total_items: items.length,
                    // Existing database enum convention. Only dispatched_at denotes
                    // a real transmission, and this document action never sets it.
                    status: 'SENT',
                    pdf_url: publicUrl,
                }, { onConflict: 'id', ignoreDuplicates: true });
                if (orderError) throw orderError;
                const { error: lineError } = await client.from('purchase_order_items')
                    .upsert(lines, { onConflict: 'id', ignoreDuplicates: true });
                if (lineError) throw lineError;
                output.ready = { orderId, orderNumber, blob: document };
                return output.ready;
            })().finally(() => { pending = null; });
            return pending;
        },
    };
    return output;
}
