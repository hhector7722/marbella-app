import assert from 'node:assert/strict';
import test from 'node:test';
import { bdpOrderQueueBlock } from './bdp-order-queue.ts';

test('a different mesa can send while another is executing', () => {
  assert.equal(bdpOrderQueueBlock(true, { status: 'executing' }, null), null);
  assert.equal(bdpOrderQueueBlock(true, { status: 'queued' }, null), null);
});
test('same mesa, uncertain results and legacy versions remain protected', () => {
  assert.equal(bdpOrderQueueBlock(true, { status: 'queued' }, { status: 'queued' }), 'table');
  assert.equal(bdpOrderQueueBlock(true, { status: 'uncertain' }, null), 'reconciliation');
  assert.equal(bdpOrderQueueBlock(false, { status: 'queued' }, null), 'executor');
  assert.equal(bdpOrderQueueBlock(undefined, null, null), null);
});
