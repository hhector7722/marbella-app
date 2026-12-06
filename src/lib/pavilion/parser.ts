// src/lib/pavilion/parser.ts
// ------------------------------------------------------------
// Parser de PDFs del pabellón usando Mistral Document QnA.
// El PDF contiene una cuadrícula rasterizada: necesitamos comprensión
// visual/documental, no solo OCR de texto.
// ------------------------------------------------------------

import { compareGridCoverage, extractCourtGrid } from './grid-image.ts';

export interface Occupation {
  activity: string;
  start_time: string;
  end_time: string;
  venues: string[];
  date: string;
  color?: string;
  form_start_time?: string | null;
  form_end_time?: string | null;
  preferred_start_time?: 'pdf' | 'form';
  preferred_end_time?: 'pdf' | 'form';
  total_participants?: number | null;
  occurrence_groups?: { category_id: string; name: string }[];
}

export interface ParsePdfResult {
  occupations: Occupation[];
  date: string;
  warnings: string[];
}

interface MistralOccupationsResult {
  date: string;
  occupations: Array<Omit<Occupation, 'date'>>;
  warnings: string[];
}

interface MistralChatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
}

const MISTRAL_MODEL = 'mistral-medium-3-5';
const MISTRAL_CHAT_URL = 'https://api.mistral.ai/v1/chat/completions';
const MAX_REASONABLE_OCCUPATIONS = 120;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const RELEVANT_PAVILION_VENUES = new Set(['P1', 'P2', 'P3', 'P4']);

function getMistralKey(): string {
  const key = process.env.MISTRAL_API_KEY;
  if (!key) {
    throw new Error(
      'MISTRAL_API_KEY no configurada. Añádela a las variables de entorno.',
    );
  }
  return key;
}

function extractDateFromFilename(filename?: string): string | null {
  if (!filename) return null;
  const match = filename.match(/(\d{2})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const [, dd, mm, yy] = match;
  const yyyy = Number(yy) > 50 ? `19${yy}` : `20${yy}`;
  return `${yyyy}-${mm}-${dd}`;
}

function cleanActivityName(value: string): string {
  return value
    .trim()
    .replace(/^\s*(?:\(\s*\d+\s*\)|\[\s*\d+\s*\]|\d+)\s*[-.:)]?\s*/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getChatContent(data: MistralChatResponse): string {
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;

  if (Array.isArray(content)) {
    return content
      .filter((part) => part?.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('');
  }

  throw new Error('Mistral no devolvió contenido en la respuesta.');
}

function parseAndValidateResult(raw: string): MistralOccupationsResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`JSON inválido de Mistral: ${raw.slice(0, 1000)}`);
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Mistral devolvió un objeto vacío o inválido.');
  }

  const candidate = parsed as {
    date?: unknown;
    occupations?: unknown;
  };

  if (!Array.isArray(candidate.occupations)) {
    throw new Error('Mistral no devolvió el array "occupations".');
  }

  if (candidate.occupations.length > MAX_REASONABLE_OCCUPATIONS) {
    throw new Error(
      `Extracción sospechosa: ${candidate.occupations.length} ocupaciones (máximo permitido ${MAX_REASONABLE_OCCUPATIONS}).`,
    );
  }

  const deduped = new Map<string, Omit<Occupation, 'date'>>();
  const warnings: string[] = [];

  candidate.occupations.forEach((item, index) => {
    // Mistral puede incluir una celda gris o vacía como fila.
    // Nunca dejamos que una de estas filas anule todas las ocupaciones válidas.
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      warnings.push(`Fila ${index + 1}: objeto inválido; requiere revisión.`);
      return;
    }

    const row = item as {
      activity?: unknown;
      start_time?: unknown;
      end_time?: unknown;
      venues?: unknown;
    };

    if (
      typeof row.activity !== 'string' ||
      typeof row.start_time !== 'string' ||
      typeof row.end_time !== 'string' ||
      !Array.isArray(row.venues) ||
      !row.venues.every((venue) => typeof venue === 'string')
    ) {
      warnings.push(`Fila ${index + 1}: campos incompletos; requiere revisión.`);
      return;
    }

    const activity = cleanActivityName(row.activity);
    const startTime = row.start_time.trim();
    const endTime = row.end_time.trim();
    // Solo nos interesan las pistas polideportivas: nunca importar PEIX,
    // TATAMI, ATL, GESPA u otras columnas de la hoja.
    const venues = [...new Set(
      row.venues
        .map((venue) => venue.trim().toUpperCase())
        .filter((venue) => RELEVANT_PAVILION_VENUES.has(venue)),
    )].sort();

    if (venues.length === 0) {
      // Registro situado fuera de P1-P4; no es un error de extracción.
      return;
    }

    if (!activity) {
      warnings.push(`Fila ${index + 1}: nombre vacío; requiere revisión.`);
      return;
    }
    if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime) || startTime >= endTime) {
      warnings.push(`Fila ${index + 1}: horario inválido; requiere revisión.`);
      return;
    }
    const key = [
      activity.toLocaleUpperCase('ca-ES'),
      startTime,
      endTime,
      venues.join('|'),
    ].join('::');

    deduped.set(key, {
      activity,
      start_time: startTime,
      end_time: endTime,
      venues,
    });
  });

  return {
    date: typeof candidate.date === 'string' ? candidate.date.trim() : '',
    occupations: [...deduped.values()],
    warnings,
  };
}

async function callMistralDocumentQna(
  pdfBase64: string,
  options: { imageBase64?: string; review?: string } = {},
): Promise<MistralOccupationsResult> {
  const apiKey = getMistralKey();

  const prompt = `Analitza visualment aquest PDF "Plantilla d'Ocupació del Recurs" del CEM La Mar Bella.

IMPORTANT: la graella principal és una IMATGE dins del PDF. No et limitis al text OCR del títol: has d'interpretar visualment tota la graella.

ESTRUCTURA:
- NOMÉS s'han d'extreure ocupacions de les QUATRE columnes amb capçalera P1, P2, P3 i P4. Ignora totalment les altres columnes encara que continguin blocs amb activitats. No extreguis PEIX, TATAMI, ATL, GESPA, ANNEX ni cap altre espai.
- Cada COLUMNA P1, P2, P3, P4 és una pista diferent. Segueix els límits visuals verticals de cadascuna sense traslladar les activitats d'una columna a les altres.
- Revisa P1, P2, P3 i P4 per separat, de dalt a baix, i no barregis textos de blocs adjacents.
- Cada FILA representa una franja horària, normalment en intervals de 30 minuts.
- Els blocs amb text són ocupacions, també els blocs grans de color gris clar amb text. Només s’han d’ignorar la graella grisa sense text i les caselles en blanc. Un bloc amb color i text com BLOQUEIG o TANCAT representa un bloqueig real i s'ha de conservar, no confondre amb les cel·les grises.
- Usa l'hora impresa a l'esquerra per fixar les vores de cada bloc. L'altura de les files varia. Si dins del bloc hi ha un horari imprès, transcriu-lo quan correspongui als límits del bloc.
- Dues reserves contigües amb el mateix nom i color poden ser diferents si hi ha una línia separadora entre els blocs. No les fusionis.
- Un bloc vertical que cobreix diverses franges representa UNA sola ocupació desde la seva hora inicial fins a la seva hora final.
- No generis una ocupació por cada cel·la de 30 minuts.
- Si exactament la mateixa activitat ocupa diversos espais simultàniament amb la mateixa hora inicial i final, retorna UNA sola ocupació amb tots aquests espais en venues.
- venues ha de contenir EXCLUSIVAMENT P1, P2, P3 o P4, quan la pista correspongui realment al bloc visual; mai noms d'activitats.

EXTREU totes les ocupacions reals de P1, P2, P3 i P4, ni més ni menys. La resta de la graella és irrellevant.

NETEJA DEL NOM:
- Elimina només el codi numèric inicial entre parèntesis o delante del nombre.
- Conserva el resto del nombre tal como aparece.
- Exemple: "(8287) KRAV MAGA" -> "KRAV MAGA".

Retorna EXCLUSIVAMENT JSON vàlid:
{
  "date": "YYYY-MM-DD",
  "occupations": [
    {
      "activity": "string",
      "start_time": "HH:MM",
      "end_time": "HH:MM",
      "venues": ["P1"]
    }
  ]
}

REGLES CRÍTIQUES:
1. No inventis activitats, espais ni hores.
2. No converteixis textos de capçalera en activitats.
3. No fragmentis un bloc continu en múltiples files horàries.
4. start_time i end_time han de reflectir els límits visuals del bloc.
5. Si un bloc acaba a 23:59, usa "23:59".
6. Si no pots determinar alguna ocupació amb prou certesa, omet-la abans d'inventar-la.
7. No afegeixis explicacions, markdown ni camps extra.
8. No retornis mai una fila amb activity buit, sense horari o sense espai. No incloguis espais diferents de P1, P2, P3 i P4.
9. Si de debò no hi ha ocupacions reals, retorna occupations: [] sense inventar res.`;

  const additions = [
    options.imageBase64 ? "La imatge adjunta està ampliada i NOMÉS mostra l'escala horària i P1–P4." : '',
    options.review ? `Segona lectura: revisa sobretot aquestes discrepàncies. No les corregeixis si el document no ho confirma. ${options.review}` : '',
  ].filter(Boolean).join('\n');

  const res = await fetch(MISTRAL_CHAT_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(90_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MISTRAL_MODEL,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `${prompt}\n\n${additions}` },
            options.imageBase64
              ? { type: 'image_url', image_url: `data:image/png;base64,${options.imageBase64}` }
              : { type: 'document_url', document_url: `data:application/pdf;base64,${pdfBase64}` },
          ],
        },
      ],
      response_format: { type: 'json_object' },
      temperature: 0,
      random_seed: 0,
      max_tokens: 12000,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Mistral Document QnA error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as MistralChatResponse;
  return parseAndValidateResult(getChatContent(data));
}

/**
 * Parsea un PDF desde una ruta de archivo.
 */
export async function parsePdfFromFile(pdfPath: string): Promise<ParsePdfResult> {
  const fs = await import('fs');
  const path = await import('path');
  const pdfBase64 = fs.readFileSync(pdfPath).toString('base64');
  const filename = path.basename(pdfPath);
  return parsePdf(pdfBase64, filename);
}

/**
 * Parsea un PDF desde base64.
 */
export async function parsePdf(
  pdfBase64: string,
  filename?: string,
): Promise<ParsePdfResult> {
  const grid = await extractCourtGrid(pdfBase64).catch((error: unknown) => {
    console.warn('[pavilion/parser] No se pudo ampliar la cuadrícula:', error instanceof Error ? error.message : 'error desconocido');
    return null;
  });
  const imageBase64 = grid?.imageBase64;
  let result = await callMistralDocumentQna(pdfBase64, { imageBase64 }).catch((error: unknown) => {
    if (!imageBase64) throw error;
    return callMistralDocumentQna(pdfBase64);
  });

  const differences = (candidate: MistralOccupationsResult) =>
    grid ? compareGridCoverage(grid.occupied, candidate.occupations) : [];
  const score = (candidate: MistralOccupationsResult) =>
    (candidate.occupations.length === 0 ? 1000 : 0) + differences(candidate).length * 2 + candidate.warnings.length;

  // A second reading is useful for incomplete as well as empty results.
  // Never pick a reading merely because it contains more entries.
  const firstDifferences = differences(result);
  if (!result.occupations.length || result.warnings.length || firstDifferences.length) {
    const review = firstDifferences.length
      ? firstDifferences.slice(0, 20).join('; ')
      : 'La primera lectura es buida o parcial; comprova les quatre pistes amb els horaris de l’esquerra.';
    const second = await callMistralDocumentQna(pdfBase64, { imageBase64, review }).catch(() => null);
    if (second && score(second) < score(result)) result = second;
  }
  const remaining = differences(result);
  if (remaining.length) {
    result.warnings.push(`Cuadrícula P1–P4: ${remaining.length} tramos no coinciden (${remaining.slice(0, 8).join('; ')}).`);
  }

  // La fecha del nombre del archivo es la fuente autoritativa cuando existe.
  const filenameDate = extractDateFromFilename(filename);
  const resolvedDate = filenameDate || result.date;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(resolvedDate)) {
    throw new Error(`No se pudo resolver una fecha válida para ${filename ?? 'el PDF'}.`);
  }

  const occupations: Occupation[] = result.occupations.map((occ) => ({
    ...occ,
    date: resolvedDate,
  }));

  return {
    occupations,
    date: resolvedDate,
    warnings: result.warnings,
  };
}
