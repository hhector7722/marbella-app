import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildBdpUnifiedTickets,type BdpPrintBatch} from './bdp-unified-ticket.ts'
const batch:BdpPrintBatch={table:10,date:'30/11/2026',time:'17:10:01',generalNote:'PROVA NO PREPARAR MESA 10',lines:[
  {destination:'kitchen',quantity:1,name:'1/2.BIKINI',comments:['PROVA NO PREPARAR'],extras:[{name:'SUP.QUESO',quantity:1}]},
  {destination:'tpv1',quantity:2,name:'AGUA',comments:[],extras:[]},
]}
test('one ticket per destination with general observations before products',()=>{
 const jobs=buildBdpUnifiedTickets(batch)
 assert.equal(jobs.length,2)
 for(const job of jobs){
  assert.equal(job.layout.filter(x=>x.text==='PROVA NO PREPARAR MESA 10').length,1)
  assert.ok(job.layout.findIndex(x=>x.text==='PROVA NO PREPARAR MESA 10')<job.layout.findIndex(x=>x.kind==='item'))
 }
 const kitchen=jobs.find(j=>j.printerId==='kitchen')!
 assert.equal(kitchen.layout.filter(x=>x.kind==='item').length,1)
 assert.ok(kitchen.layout.some(x=>x.text==='    + 1 SUP.QUESO'))
 assert.ok(kitchen.layout.some(x=>x.text==='    PROVA NO PREPARAR'))
 assert.ok(!kitchen.layout.some(x=>x.text==='AGUA'))
})
test('no separate alert and no empty destination',()=>{
 const jobs=buildBdpUnifiedTickets({...batch,lines:batch.lines.slice(0,1)})
 assert.equal(jobs.length,1)
 assert.equal(jobs[0].printerId,'kitchen')
 assert.ok(!buildBdpUnifiedTickets({...batch,generalNote:''})[0].layout.some(x=>x.text==='OBSERVACIONES GENERALES'))
})
test('unknown destination, quantity and empty batch rejected',()=>{
 assert.throws(()=>buildBdpUnifiedTickets({...batch,lines:[]}))
 assert.throws(()=>buildBdpUnifiedTickets({...batch,lines:[{...batch.lines[0],destination:'other' as never}]}))
 assert.throws(()=>buildBdpUnifiedTickets({...batch,lines:[{...batch.lines[0],quantity:0}]}))
})
