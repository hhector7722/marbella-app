import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

// pdf2json is already used by the payroll importer.
// @ts-ignore
import PDFParser from 'pdf2json';
import { dniCandidates, resolveEmployeeDocumentProfile, type EmployeeDocumentProfile } from '@/lib/staff/employee-document-identity';

async function readEmbeddedText(pdf: Buffer): Promise<string> {
    return await new Promise<string>((resolve) => {
        let done = false;
        const finish = (text: string) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve(text);
        };
        const timer = setTimeout(() => finish(''), 8000);
        try {
            const parser = new PDFParser(null, true);
            parser.on('pdfParser_dataError', () => finish(''));
            parser.on('pdfParser_dataReady', () => {
                try {
                    const raw: string = parser.getRawTextContent();
                    try { finish(decodeURIComponent(raw)); } catch { finish(raw); }
                } catch { finish(''); }
            });
            parser.parseBuffer(pdf);
        } catch { finish(''); }
    });
}

function comparableText(text: string): string {
    return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

function deterministicId(path: string): string {
    const h = createHash('sha256').update('employee-document-v1:' + path).digest('hex');
    return [h.slice(0, 8), h.slice(8, 12), '5' + h.slice(13, 16), '8' + h.slice(17, 20), h.slice(20, 32)].join('-');
}

function errorResponse(error: string, status: number) {
    return NextResponse.json({ success: false, error }, { status });
}

export async function POST(request: Request) {
    const secret = process.env.WEBHOOK_SECRET;
    const supplied = Buffer.from(request.headers.get('authorization') || '');
    const expected = Buffer.from('Bearer ' + (secret || ''));
    if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return errorResponse('Unauthorized', 401);
    }

    try {
        const body = await request.json();
        const { filename, tipo, fileBase64, ocrText } = body || {};
        if ((tipo !== 'contrato' && tipo !== 'comunicado') || typeof filename !== 'string' ||
            !/\.pdf$/i.test(filename) || filename.length > 255 || /[\x00-\x1f/\\]/.test(filename) ||
            typeof fileBase64 !== 'string' || !fileBase64 || typeof ocrText !== 'string' || !ocrText.trim()) {
            return errorResponse('Payload documental inválido', 400);
        }
        // Validate the encoding and PDF header. Do not retain OCR text.
        if (fileBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(fileBase64)) {
            return errorResponse('Base64 inválido', 400);
        }
        const pdf = Buffer.from(fileBase64, 'base64');
        if (pdf.subarray(0, 5).toString('ascii') !== '%PDF-') return errorResponse('No es un PDF válido', 400);
        // Use the original PDF text as a second source when available. OCR can omit
        // padded identifiers or lose the order of official form fields.
        const embeddedText = await readEmbeddedText(pdf);
        const candidates = [...new Set([...dniCandidates(ocrText), ...dniCandidates(embeddedText)])];
        if (!candidates.length) return errorResponse('Revisión de identidad: no hay DNI/NIE válido en el documento', 422);
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!url || !key) return errorResponse('Configuración del servidor incompleta', 500);
        const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: profiles, error: profileError } = await supabase.from('profiles')
            .select('id, first_name, last_name, dni, codigo_empleado').in('dni', candidates);
        if (profileError) return errorResponse('Fallo consultando perfiles', 500);
        const pool = (profiles || []) as EmployeeDocumentProfile[];
        const fromOcr = resolveEmployeeDocumentProfile(pool, filename, ocrText, tipo);
        const fromPdf = resolveEmployeeDocumentProfile(pool, filename, embeddedText, tipo);
        if (fromOcr && fromPdf && fromOcr.id !== fromPdf.id) {
            return errorResponse('Revisión de identidad: OCR y PDF discrepan', 422);
        }
        const profile = fromPdf || fromOcr;
        if (!profile) return errorResponse('Revisión de identidad: no se pudo identificar al trabajador sin ambigüedad', 422);

        const hash = createHash('sha256').update(pdf).digest('hex');
        const folder = tipo === 'contrato' ? 'contratos' : 'comunicados';
        const prefix = profile.id + '/' + folder + '/';
        const path = prefix + hash + '.pdf';
        const { data: existingPath, error: existingPathError } = await supabase.from('employee_documents')
            .select('id').eq('user_id', profile.id).eq('tipo', tipo).eq('storage_path', path).limit(1).maybeSingle();
        if (existingPathError) return errorResponse('Fallo comprobando la huella del documento', 500);
        const id = existingPath?.id ?? deterministicId(path);
        const bucket = supabase.storage.from('employee-documents');

        // Reuse manually uploaded identical files when the original name also matches.
        const { data: sameName, error: existingError } = await supabase.from('employee_documents')
            .select('id, storage_path').eq('user_id', profile.id).eq('tipo', tipo).eq('filename', filename);
        if (existingError) return errorResponse('Fallo comprobando documentos existentes', 500);
        // An already registered hash is safe to retry; restore the object below.
        // An older same-name file with different bytes might be a signed version,
        // so never overwrite or automatically discard it based on extracted text.
        if (!(sameName || []).some(row => row.storage_path === path)) {
            let otherVersion = false;
            let sameText = false;
            for (const row of sameName || []) {
                if (!row.storage_path.startsWith(prefix)) continue;
                const { data, error } = await bucket.download(row.storage_path);
                if (error || !data) return errorResponse('Fallo comprobando un PDF existente', 500);
                const stored = Buffer.from(await data.arrayBuffer());
                if (createHash('sha256').update(stored).digest('hex') === hash) {
                    return NextResponse.json({ success: true, skipped: true });
                }
                otherVersion = true;
                if (embeddedText && comparableText(await readEmbeddedText(stored)) === comparableText(embeddedText)) {
                    sameText = true;
                }
            }
            if (otherVersion) {
                return errorResponse(sameText
                    ? 'Posible duplicado por contenido textual; revisar firmas y versiones antes de archivar'
                    : 'Existe otro documento con el mismo nombre y distinto contenido; revisar versiones antes de archivar', 422);
            }
        }

        // Deterministic path + primary key make repeated imports idempotent.
        // upsert restores storage if a prior execution stopped between storage and metadata.
        const { error: storageError } = await bucket.upload(path, pdf, { contentType: 'application/pdf', upsert: true });
        if (storageError) return errorResponse('Fallo guardando PDF en almacenamiento privado', 500);
        const { error: rowError } = await supabase.from('employee_documents').upsert({
            id, user_id: profile.id, codigo_empleado: profile.codigo_empleado ?? profile.id,
            tipo, mes: null, year: null, filename, storage_path: path,
        }, { onConflict: 'id', ignoreDuplicates: true });
        if (rowError) return errorResponse('Fallo registrando documento; se reintentará', 500);
        return NextResponse.json({ success: true, tipo });
    } catch (error) {
        // No personal identity or PDF content in logs / error responses.
        console.error('employee-documents webhook failed:', error instanceof Error ? error.name : 'unknown');
        return errorResponse('Internal Server Error', 500);
    }
}
