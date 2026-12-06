/** Identity matching for labour documents. Never identify by name alone. */
export type EmployeeDocumentProfile = { id: string; first_name: string | null; last_name: string | null; dni: string | null; codigo_empleado: string | null };
export type EmployeeDocumentKind = 'contrato' | 'comunicado';

export const normalizeDocumentText = (value: string | null | undefined) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function canonicalDni(value: string): string | null {
    let dni = value.toUpperCase().replace(/[\s.-]/g, '');
    // TGSS uses a padded identification field: 0 + national DNI/NIE.
    if (/^0(?:[XYZ]\d{7}|\d{8})[A-Z]$/.test(dni)) dni = dni.slice(1);
    if (/^[XYZ]0\d{7}[A-Z]$/.test(dni)) dni = dni[0] + dni.slice(2);
    if (/^\d{7}[A-Z]$/.test(dni)) dni = '0' + dni;
    if (!/^(?:\d{8}|[XYZ]\d{7})[A-Z]$/.test(dni)) return null;
    const digits = dni.slice(0, -1).replace(/^X/, '0').replace(/^Y/, '1').replace(/^Z/, '2');
    return 'TRWAGMYFPDXBNJZSQVHLCKE'[Number(digits) % 23] === dni.slice(-1) ? dni : null;
}

export function dniCandidates(text: string): string[] {
    const matches = text.toUpperCase().match(/\b(?:0?[\s.-]*[XYZ][\s.-]?\d{7,8}|\d{7,9})[\s.-]?[A-Z]\b/g) || [];
    const result = new Set<string>();
    for (const raw of matches) {
        const dni = canonicalDni(raw);
        if (dni) result.add(dni);
    }
    return [...result];
}

function containsFullName(text: string, profile: EmployeeDocumentProfile): boolean {
    const first = normalizeDocumentText(profile.first_name), last = normalizeDocumentText(profile.last_name);
    if (!first || !last) return false;
    const padded = ' ' + normalizeDocumentText(text) + ' ';
    return padded.includes(' ' + first + ' ' + last + ' ') || padded.includes(' ' + last + ' ' + first + ' ');
}

/** null = no recognized official template; [] = recognized but identity not unambiguous. */
export function officialWorkerDnis(tipo: EmployeeDocumentKind, text: string): string[] | null {
    const flat = normalizeDocumentText(text);
    if (tipo === 'comunicado' &&
        /\binforme de situacion de (?:alta|baja)\b/.test(flat.slice(0, 1000)) &&
        /\btesoreria general de la seguridad social\b/.test(flat)) {
        const spans = [...flat.matchAll(/\breconocer (?:el alta|la baja) en el regimen general de\b(.{0,450}?)\bcomo trabajador(?:a)? de\b/g)];
        if (spans.length !== 1 || !/\bcomo trabajador(?:a)? de el fogo torrat\b/.test(flat)) return [];
        return dniCandidates(spans[0][1]);
    }
    if (tipo === 'contrato' && /\bcontrato de trabajo (?:temporal|indefinido)\b/.test(flat.slice(0, 1800))) {
        const head = flat.slice(0, 5000);
        const markers = [...head.matchAll(/\bdatos (?:de la persona trabajadora|del de la trabajador a|del trabajador(?: a)?|de la trabajadora|del empleado|de la empleada)\b/g)];
        if (markers.length !== 1) return [];
        const start = markers[0].index! + markers[0][0].length;
        const span = head.slice(start, start + 450).split(/\b(?:nivel formativo|municipio domicilio|municipio del domicilio|datos de la asistencia legal|con la asistencia legal|declaran)\b/)[0];
        return dniCandidates(span);
    }
    return null;
}

/** Generic templates retain the original name + DNI check; official forms use their explicit worker field. */
export function resolveEmployeeDocumentProfile(profiles: EmployeeDocumentProfile[], filename: string, text: string, tipo: EmployeeDocumentKind): EmployeeDocumentProfile | null {
    const candidates = dniCandidates(text);
    const matches = profiles.filter(p => p.dni && candidates.includes(canonicalDni(p.dni) || ''));
    const explicit = officialWorkerDnis(tipo, text);
    if (explicit !== null) {
        if (explicit.length !== 1) return null;
        const identified = matches.filter(p => canonicalDni(p.dni || '') === explicit[0]);
        if (identified.length !== 1) return null;
        // A filename explicitly identifying another DNI-bearing profile is a conflict.
        if (matches.some(p => p.id !== identified[0].id && containsFullName(filename, p))) return null;
        return identified[0];
    }
    const verified = matches.filter(p => containsFullName(text, p));
    const named = verified.filter(p => containsFullName(filename, p));
    const flat = normalizeDocumentText(text);
    const roleMatches = verified.filter(p => {
        const markers = /\b(?:datos (?:del|de la) (?:trabajador|trabajadora|empleado|empleada|treballador|treballadora)|(?:del|de la) (?:trabajador|trabajadora|empleado|empleada)|persona trabajadora|datos (?:del|de la) afiliad[oa])\b/g;
        for (const match of flat.matchAll(markers)) {
            const span = flat.slice(match.index!, match.index! + 220);
            if (containsFullName(span, p) && dniCandidates(span).includes(canonicalDni(p.dni || '') || '')) return true;
        }
        return false;
    });
    if (named.length > 1 || roleMatches.length > 1) return null;
    if (named.length === 1) {
        if (roleMatches.length && roleMatches[0].id !== named[0].id) return null;
        return named[0];
    }
    return roleMatches.length === 1 ? roleMatches[0] : null;
}
