import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseCustomerPriceSnapshot,customerArticlePrice} from './bdp-customer-pricing.ts'

test('customer tariff uses the matching column for full and half portions',()=>{
  const p=parseCustomerPriceSnapshot({customers:{2:2,3:4},products:{80:[4.8,3.4,4,3.1,4,3.4,2.5,2.6,2.3,2.7]}})
  assert.ok(p)
  assert.equal(customerArticlePrice(p,p.customers[2],80),3.4)
  assert.equal(customerArticlePrice(p,p.customers[2],80,true),2.5)
  assert.equal(customerArticlePrice(p,p.customers[3],80),3.1)
  assert.equal(customerArticlePrice(p,2,81),null)
})
test('unverified tariff and malformed article prices are not accepted',()=>{
  assert.equal(parseCustomerPriceSnapshot({customers:{2:0},products:{80:Array(10).fill(1)}}),null)
  assert.equal(parseCustomerPriceSnapshot({customers:{999999:1},products:{80:Array(10).fill(1)}}),null)
  assert.equal(parseCustomerPriceSnapshot({customers:{2:2},products:{80:Array(10).fill(-1)}}),null)
})
