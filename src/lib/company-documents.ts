export type CompanyPdfDocumentKind = 'convenio' | 'conducta';

export const COMPANY_DOCUMENTS: Record<CompanyPdfDocumentKind, { title: string; path: string; thumb: string; usageLabel: string }> = {
    convenio: {
        title: 'Convenio',
        path: '/docs/convenio.pdf',
        thumb: '/docs/convenio-thumb.png',
        usageLabel: 'Convenio',
    },
    conducta: {
        title: 'Código de Conducta',
        path: '/docs/codigo_conducta.pdf',
        thumb: '/docs/codigo_conducta-thumb.png',
        usageLabel: 'Código de Conducta',
    },
};
