import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assertClosingUpdate } from './assert-closing-update.ts';
import { displayedGrossSales } from './live-sales-net.ts';

const id = 'closing-test';
const patch = { tpv_sales: 1035.4, net_sales: 1035.4 / 1.1, sales_card: 774, card_payments: 774, sales_pending: 68.6, pending_payments: 68.6, debt_recovered: 0, collections: 0, cash_counted: 216.32, breakdown: {'50': 3, '0.02': 1}, closed_at: '2026-12-22T19:45:00.000Z' };
const row = { ...patch, id, net_sales: '941.27', breakdown: {'0.02': 1, '50': 3, '10': 0}, closed_at: '2026-12-22T20:45:00+01:00' };

describe('closing readback', () => {
    it('confirms exact IDs, numeric rounding and denomination order', () => assert.doesNotThrow(() => assertClosingUpdate(id, patch, row)));
    it('never reports a missing/mismatched row as saved', () => {
        assert.throws(() => assertClosingUpdate(id, patch, null));
        assert.throws(() => assertClosingUpdate(id, patch, {...row, id:'other'}));
    });
    it('rejects stale amounts including historical payment aliases', () => {
        for (const field of ['tpv_sales','card_payments','pending_payments','collections']) assert.throws(() => assertClosingUpdate(id, patch, {...row,[field]:999}));
    });
    it('detects a changed cash breakdown', () => assert.throws(() => assertClosingUpdate(id, patch, {...row,breakdown:{'50':2,'0.02':1}})));
    it('does not silently accept a missing numeric zero', () => assert.throws(() => assertClosingUpdate(id, patch, {...row,collections:null})));
});
describe('displayed gross sales', () => {
    it('shows the saved closing for a closed day, without overriding tickets in the detail', () => assert.equal(displayedGrossSales({ isCurrentDay:false, liveGross:null, closingGross:1035.4, ticketGross:975.5}),1035.4));
    it('keeps live data for today', () => assert.equal(displayedGrossSales({isCurrentDay:true,liveGross:76,closingGross:100,ticketGross:75}),76));
    it('falls back to the report if there is no verified closing', () => assert.equal(displayedGrossSales({isCurrentDay:false,liveGross:null,closingGross:null,ticketGross:975.5}),975.5));
    it('preserves a zero in a verified closing', () => assert.equal(displayedGrossSales({isCurrentDay:false,liveGross:null,closingGross:0,ticketGross:19}),0));
});
