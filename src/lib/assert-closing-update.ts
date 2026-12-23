type ClosingFields = Record<string, unknown>;

/** Compare the persisted row rather than treating an empty UPDATE as success. */
export function assertClosingUpdate(id: string, patch: ClosingFields, saved: ClosingFields | null): asserts saved is ClosingFields {
    if (!saved || saved.id !== id) {
        throw new Error('No se pudo confirmar la actualización del cierre');
    }
    const normalizedBreakdown = (value: unknown) => {
        if (value === null) return [];
        if (typeof value !== 'object' || Array.isArray(value)) return null;
        return Object.entries(value as Record<string, unknown>)
            .filter(([, count]) => Number(count) !== 0)
            .map(([unit, count]) => [String(Number(unit)), Number(count)] as const)
            .sort(([a], [b]) => Number(a) - Number(b));
    };
    for (const [field, expected] of Object.entries(patch)) {
        const actual = saved[field];
        const equal = field === 'breakdown'
            ? JSON.stringify(normalizedBreakdown(actual)) === JSON.stringify(normalizedBreakdown(expected))
            : typeof expected === 'number'
                ? actual != null && Number.isFinite(Number(actual)) && Math.abs(Number(actual) - expected) < 0.005001
                : field === 'closed_at' && typeof expected === 'string'
                    ? typeof actual === 'string' && Date.parse(actual) === Date.parse(expected)
                    : actual === expected;
        if (!equal) {
            throw new Error('El cierre se ha devuelto con datos distintos; vuelve a abrirlo para comprobar los importes');
        }
    }
}
