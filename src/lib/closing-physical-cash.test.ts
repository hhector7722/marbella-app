import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { editPhysicalCash, physicalCashForClosing } from './closing-physical-cash.ts';

const row = { tpv2_settlement_version:1, tpv2_purchase_total:65.96, cash_withdrawn:84.4, cash_counted:150.36,
    physical_breakdown:{'1':35,'5':3,'10':1,'20':1,'0.2':22},
    tpv2_purchase_breakdown:{'5':1,'10':1,'50':1,'0.2':2,'0.5':1,'0.01':1,'0.05':1},
    breakdown:{'1':35,'5':4,'10':2,'20':1,'50':1,'0.2':24,'0.5':1,'0.01':1,'0.05':1}};
describe('physical closing cash', () => {
    it('separates the cash actually counted from linked purchase denominations', () => {
        const state = physicalCashForClosing(row);
        assert.equal(state?.physicalTotal,84.4);
        assert.equal(state?.purchaseTotal,65.96);
    });
    it('keeps purchase denominations unchanged when a physical count changes', () => {
        const changes = editPhysicalCash(row,'50',1);
        assert.equal(changes?.cash_withdrawn,134.4);
        assert.equal(changes?.cash_counted,200.36);
        assert.equal(changes?.breakdown['50'],2);
        assert.equal(changes?.physical_breakdown['50'],1);
        assert.equal(physicalCashForClosing({...row,...changes})?.purchaseTotal,65.96);
    });
    it('allows zero physical cash without removing purchase cash', () => {
        const current = {...row,physical_breakdown:{'1':1},cash_withdrawn:1,cash_counted:66.96,breakdown:{...row.tpv2_purchase_breakdown,'1':1}};
        const result = editPhysicalCash(current,'1',0);
        assert.equal(result?.cash_withdrawn,0);
        assert.equal(result?.cash_counted,65.96);
    });
    it('fails closed if a purchase or physical count does not match the stored denominations', () => {
        for(const candidate of [{...row,physical_breakdown:null},{...row,cash_withdrawn:150.36},{...row,breakdown:{'50':3}}]) assert.equal(editPhysicalCash(candidate,'1',0),null);
    });
    it('does not infer purchases for unversioned historical records', () => assert.equal(physicalCashForClosing({...row,tpv2_settlement_version:null}),null));
});
