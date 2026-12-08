import type { SupabaseClient } from '@supabase/supabase-js';
import type { Occupation } from './parser';

export interface ImportResult {
  date: string;
  activitiesCreated: number;
  venuesCreated: number;
  occurrencesInserted: number;
  occurrenceVenuesInserted: number;
}

/**
 * Regla permanente para la actividad relevante al Bar La Marbella:
 * de los PDF de ocupación, solo P1, P2, P3 y P4.
 *
 * Si una actividad comparte pista con otro recurso, se conservan únicamente
 * las pistas P1-P4. No se alteran los PDF originales.
 */
const PAVILION_BAR_VENUES = new Set(['P1', 'P2', 'P3', 'P4']);

export function filterPavilionBarOccupations(occupations: readonly Occupation[]): Occupation[] {
  return occupations
    .map((occ) => ({
      ...occ,
      venues: [...new Set(
        (occ.venues ?? []).map((venue) => venue.trim().toUpperCase()),
      )].filter((venue) => PAVILION_BAR_VENUES.has(venue)),
    }))
    .filter((occ) => occ.venues.length > 0);
}

/** Publish the entire day's PDF data in one database transaction. */
export async function importOccupations(
  supabase: SupabaseClient,
  occupations: Occupation[],
  sourcePdfId?: string,
  options: { contentHash?: string; preserveExisting?: boolean } = {},
): Promise<ImportResult> {
  const relevant = filterPavilionBarOccupations(occupations);
  const date = occupations[0]?.date ?? '';

  if (relevant.length === 0) {
    return { date, activitiesCreated: 0, venuesCreated: 0, occurrencesInserted: 0, occurrenceVenuesInserted: 0 };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || relevant.some((row) => row.date !== date)) {
    throw new Error('Las ocupaciones deben pertenecer a un único día válido.');
  }

  const { data, error } = await supabase.rpc('replace_pavilion_pdf_occupations', {
    p_date: date,
    p_rows: relevant,
    p_sheet_id: sourcePdfId ?? null,
    p_content_hash: options.contentHash ?? null,
    p_preserve_existing: options.preserveExisting ?? false,
  });
  if (error || !data) {
    throw new Error(`Error al guardar ocupaciones: ${error?.message ?? 'sin confirmación'}`);
  }
  return data as ImportResult;
}
