export interface PurchaseChangeSource {
    id: string;
    amount: number;
}

/** Devuelve el cambio junto con la salida neta, nunca como una entrada independiente. */
export function eligiblePurchaseChangeSources<T extends PurchaseChangeSource>(
    sources: T[],
    changeAmount: number,
): T[] {
    const changeCents = Math.round(changeAmount * 100);
    return sources.filter(source =>
        Math.round(source.amount * 100) > changeCents && source.id !== 'tpv1' && source.id !== 'tpv2'
    );
}

export function resolvePurchaseChangeDestination(
    eligibleSources: PurchaseChangeSource[],
    selectedId: string | null
): string | null {
    if (eligibleSources.length === 1) return eligibleSources[0].id;
    return eligibleSources.some(source => source.id === selectedId) ? selectedId : null;
}
