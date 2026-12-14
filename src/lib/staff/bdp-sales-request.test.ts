import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bdpSalesRequest} from './bdp-sales-request.ts'
import {bdpAccessReason,canBdpOperation} from './bdp-access-policy.ts'
const today='2026-12-10'
test('today is fixed by the server, never by client date parameters',()=>{
 for(const fn of ['get_ventas_crossfilter','get_tickets_marbella_page']){
  const request=bdpSalesRequest(fn,{p_start_date:'2020-01-01',p_end_date:'2099-12-31'},today)
  assert.equal(request.args.p_start_date,today);assert.equal(request.args.p_end_date,today)
 }
 assert.deepEqual(bdpSalesRequest('get_daily_sales_stats',{target_date:'2020-01-01'},today).args,{target_date:today})
})
test('sales endpoint only accepts its read operations and bounded filters',()=>{
 for(const fn of ['bdp_handy_claim','delete','get_financial_statement','get_product_margin_ranking',null])assert.throws(()=>bdpSalesRequest(fn,{},today))
 for(const args of [{p_limit:1000},{p_offset:-1},{p_hour:24},{p_product_id:0},{p_payment:'other'}])assert.throws(()=>bdpSalesRequest('get_ventas_crossfilter',args,today))
 assert.throws(()=>bdpSalesRequest('get_ticket_lines',{p_numero_documento:''},today))
 assert.equal(bdpSalesRequest('get_ticket_lines',{p_numero_documento:'TEST'},today).args.p_numero_documento,'TEST')
})
test('every operational action has the same shift requirement for all non-owner roles',()=>{
 for(const role of ['staff','supervisor','manager','admin']){
  for(const [log,allowed] of [[null,false],[{clock_out:null},true],[{clock_out:'2026-12-10T12:00:00Z'},false]] as const){
   const reason=bdpAccessReason(false,log)
   for(const action of [undefined,'cancel-line','cancel-product','cancel-all','change-quantity','transfer-line','print-account','sales','comment','supplement'])assert.equal(canBdpOperation(reason,action),allowed,role+':'+action)
   assert.equal(canBdpOperation(reason,'inspect'),true)
  }
 }
 assert.equal(bdpAccessReason(true,null),null)
})

test('BDP pages at seven receipts and keeps the selected hour across pages',()=>{
 const first=bdpSalesRequest('get_tickets_marbella_page',{},today)
 assert.equal(first.args.p_limit,7)
 assert.equal(first.args.p_offset,0)
 const next=bdpSalesRequest('get_ventas_crossfilter',{p_hour:19,p_offset:7,p_limit:200,p_include_items:true},today)
 assert.equal(next.args.p_hour,19)
 assert.equal(next.args.p_offset,7)
 assert.equal(next.args.p_limit,7)
 assert.equal('p_include_items' in next.args,false)
})
