import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseClosingAmountDraft } from './closing-amount-draft.ts';

describe('closing amount drafts', () => {
  it('keeps the existing numeric amount when a decimal separator is appended', () => {
    for (const raw of ['123,', '123.']) assert.deepEqual(parseClosingAmountDraft(raw), { amount: 123 });
  });
  it('accepts both decimal separators and trailing zeros', () => {
    for (const raw of ['123,45', '123.45']) assert.deepEqual(parseClosingAmountDraft(raw), { amount: 123.45 });
    for (const raw of ['0,05', '0.05', ',05', '.05']) assert.deepEqual(parseClosingAmountDraft(raw), { amount: 0.05 });
    assert.deepEqual(parseClosingAmountDraft('25,00'), { amount: 25 });
  });
  it('allows incomplete separators and sign without coercing them to zero', () => {
    for (const raw of [',', '.', '-', '-,', '-.']) assert.deepEqual(parseClosingAmountDraft(raw), { amount: undefined });
  });
  it('preserves explicit zero and numeric negatives', () => {
    for (const raw of ['', '0', '0,00']) assert.deepEqual(parseClosingAmountDraft(raw), { amount: 0 });
    assert.deepEqual(parseClosingAmountDraft('-12,50'), { amount: -12.5 });
  });
  it('rejects invalid text and more than two cents without silently truncating', () => {
    for (const raw of ['12,3,4', '12.3,4', '12.345', '1e3', 'abc', '12€', '9'.repeat(400)]) assert.equal(parseClosingAmountDraft(raw), null);
  });
});
