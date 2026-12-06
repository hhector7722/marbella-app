import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { importOccupations } from './importer.ts';

const row = { date: '2026-12-10', activity: 'LIGA PEOPLE SL', start_time: '09:00', end_time: '11:00', venues: [' p2 ', 'P2', 'P3', 'PEIX'] };
test('publishes the relevant courts in exactly one guarded atomic call', async () => {
  const calls: unknown[] = [];
  const client = {
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args]);
      return { data: { occurrencesInserted: 1, occurrenceVenuesInserted: 2 }, error: null };
    },
  } as unknown as SupabaseClient;
  assert.equal((await importOccupations(client, [row], 'sheet', { contentHash: 'checked', preserveExisting: true })).occurrenceVenuesInserted, 2);
  assert.deepEqual(calls, [['replace_pavilion_pdf_occupations', {
    p_date: row.date, p_rows: [{ ...row, venues: ['P2', 'P3'] }], p_sheet_id: 'sheet', p_content_hash: 'checked', p_preserve_existing: true,
  }]]);
});
test('does not call storage for empty or mixed-day publication', async () => {
  const client = {} as SupabaseClient;
  assert.equal((await importOccupations(client, [{ ...row, venues: ['PEIX'] }])).occurrencesInserted, 0);
  await assert.rejects(importOccupations(client, [row, { ...row, date: '2026-12-11' }]), /único día/);
});
