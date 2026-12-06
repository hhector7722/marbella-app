import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

type Profile = { id: string; first_name: string | null; last_name: string | null; dni: string | null; codigo_empleado: string | null };
const norm = (value: string | null | undefined) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cleanDni = (value: string) => value.toUpperCase().replace(/[\s.-]/g, '');

function dniCandidates(text: string): string[] {
    const result = new Set<string>();
    const matches = text.toUpperCase().match(/\b(?:[XYZ][\s.-]?\d{7,8}|\d{7,8})[\s.-]?[A-Z]\b/g) || [];
    for (const raw of matches) {
        let dni = cleanDni(raw);
        if (/^[XYZ]0\d{7}[A-Z]$/.test(dni)) dni = dni[0] + dni.slice(2);
        if (/^\d{7}[A-Z]$/.test(dni)) dni = '0' + dni;
        if (!/^(?:\d{8}|[XYZ]\d{7})[A-Z]$/.test(dni)) continue;
        const digits = dni.slice(0, -1).replace(/^X/, '0').replace(/^Y/, '1').replace(/^Z/, '2');
        if ('TRWAGMYFPDXBNJZSQVHLCKE'[Number(digits) % 23] === dni.slice(-1)) result.add(dni);
    }
    return [...result];
}

function containsFullName(text: string, profile: Profile): boolean {
    const first = norm(profile.first_name), last = norm(profile.last_name);
    if (!first || !last) return false;
    const padded = ' ' + norm(text) + ' ';
    return padded.includes(' ' + first + ' ' + last + ' ') || padded.includes(' ' + last + ' ' + first + ' ');
}

/** Require name and DNI close to an employee-role label when filename does not identify the worker. */
function hasEmployeeIdentity(text: string, profile: Profile): boolean {
    const flat = norm(text);
    const markers = /\b(?:datos (?:del|de la) (?:trabajador|trabajadora|empleado|empleada|treballador|treballadora)|(?:del|de la) (?:trabajador|trabajadora|empleado|empleada)|persona trabajadora|datos (?:del|de la) afiliad[oa])\b/g;
    for (const match of flat.matchAll(markers)) {
        const span = flat.slice(match.index!, match.index! + 220);
        if (containsFullName(span, profile) && profile.dni && dniCandidates(span).includes(cleanDni(profile.dni))) return true;
    }
    return false;
}

function resolveProfile(profiles: Profile[], filename: string, text: string): Profile | null {
    const candidates = dniCandidates(text);
    const verified = profiles.filter(p => p.dni && candidates.includes(cleanDni(p.dni)) && containsFullName(text, p));
    const named = verified.filter(p => containsFullName(filename, p));
    const roleMatches = verified.filter(p => hasEmployeeIdentity(text, p));
    if (named.length > 1 || roleMatches.length > 1) return null;
    if (named.length === 1) {
        if (roleMatches.length && roleMatches[0].id !== named[0].id) return null;
        return named[0];
    }
    return roleMatches.length === 1 ? roleMatches[0] : null;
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
        const candidates = dniCandidates(ocrText);
        if (!candidates.length) return errorResponse('Revisión de identidad: no hay DNI/NIE válido en el documento', 422);
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
        if (!url || !key) return errorResponse('Configuración del servidor incompleta', 500);
        const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: profiles, error: profileError } = await supabase.from('profiles')
            .select('id, first_name, last_name, dni, codigo_empleado').in('dni', candidates);
        if (profileError) return errorResponse('Fallo consultando perfiles', 500);
        const profile = resolveProfile((profiles || []) as Profile[], filename, ocrText);
        if (!profile) return errorResponse('Revisión de identidad: no se pudo identificar al trabajador sin ambigüedad', 422);

        const hash = createHash('sha256').update(pdf).digest('hex');
        const folder = tipo === 'contrato' ? 'contratos' : 'comunicados';
        const prefix = profile.id + '/' + folder + '/';
        const path = prefix + hash + '.pdf';
        const id = deterministicId(path);
        const bucket = supabase.storage.from('employee-documents');

        // Reuse manually uploaded identical files when the original name also matches.
        const { data: sameName, error: existingError } = await supabase.from('employee_documents')
            .select('id, storage_path').eq('user_id', profile.id).eq('tipo', tipo).eq('filename', filename);
        if (existingError) return errorResponse('Fallo comprobando documentos existentes', 500);
        for (const row of sameName || []) {
            if (!row.storage_path.startsWith(prefix) || row.storage_path === path) continue;
            const { data, error } = await bucket.download(row.storage_path);
            if (error || !data) return errorResponse('Fallo comprobando un PDF existente', 500);
            if (createHash('sha256').update(Buffer.from(await data.arrayBuffer())).digest('hex') === hash) {
                return NextResponse.json({ success: true, skipped: true });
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
