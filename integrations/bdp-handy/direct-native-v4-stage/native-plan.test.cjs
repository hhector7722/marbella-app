'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {planDirectNative,findAddedUnit,verifyCommentChange,verifyBaseline,makeDirectNativeExecutor}=require('./native-plan.cjs')
const {verifyNativeDelta}=require('../native.cjs')
const cafe={native:2,plu:1,quantity:1,name:'CAFE',nativeLabel:'CAFE',unitPrice:1.6,portion:'entero',portionDialog:false,notes:[],extras:[]}
const tapa={...cafe,plu:2,name:'BRAVAS',nativeLabel:'BRAVAS',unitPrice:5.2}
const half={...cafe,plu:80,name:'BIKINI',nativeLabel:'1/2.BIKINI',unitPrice:3.4,portion:'medio',portionDialog:true}
const catalog=[{plu:1,name:'CAFE',price:1.6,halfEnabled:false,menu:0,printRoute:'1'},{plu:2,name:'BRAVAS',price:5.2,halfEnabled:false,menu:0,printRoute:'2'},{plu:80,name:'BIKINI',price:4.8,whole:'BIKINI',half:'1/2.BIKINI',halfPrice:3.4,halfEnabled:true,menu:0,printRoute:'2'}]
const baseline={mesa:11,headers:[],lines:[],notes:[],extras:[],menus:[],packs:[],paymentCount:0,catalog}
const job=(items)=>({id:'simulated',table_number:11,items})
const row=(id,quantity=1,notes=[])=>({id,plu:1,name:'CAFE',quantity,notes})
const preview=(lines,totalCents)=>({mesa:11,lines,totalCents})
test('three coffees with two different comments expand into three native units',()=>{
 const units=planDirectNative(job([{...cafe,notes:['Muy caliente']},{...cafe,quantity:2,notes:['En vaso']}]),baseline)
 assert.deepEqual(units.map(u=>u.notes),[['Muy caliente'],['En vaso'],['En vaso']])
 assert.ok(units.every(u=>u.quantity===1))
})
test('general note once per destination and native portions retain live price',()=>{
 const units=planDirectNative(job([{...cafe,quantity:3,generalNote:'Servir juntos'},tapa,half]),baseline)
 assert.equal(units.filter(u=>u.notes.includes('GENERAL: Servir juntos')).length,2)
 assert.equal(units.find(u=>u.plu===80).unitPrice,3.4)
 assert.throws(()=>planDirectNative(job([{...half,unitPrice:3.5}]),baseline))
})
test('supplements, pack, excessive quantity, and protocol separator fail before writing',()=>{
 for(const bad of [{...cafe,extras:[{plu:115,quantity:1}]},{...cafe,pack:[]},{...cafe,quantity:21},{...cafe,notes:['a|b']}])assert.throws(()=>planDirectNative(job([bad]),baseline))
})
test('existing identical line preserved; only fresh native identity receives notes',()=>{
 const before=preview([row(10,2)],320)
 const after=preview([row(10,2),row(51)],480)
 assert.deepEqual(findAddedUnit(before,after,{...cafe,notes:['En vaso']}),{id:51,needsNotes:true})
 assert.throws(()=>findAddedUnit(before,preview([row(10,3)],480),{...cafe,notes:['En vaso']}))
 assert.deepEqual(findAddedUnit(before,preview([row(10,3)],480),cafe),{id:10,needsNotes:false})
 assert.throws(()=>findAddedUnit(before,preview([row(10,2),row(51),row(52)],480),cafe))
})
test('comment readback rejects wrong line and amount changes',()=>{
 const initial=preview([row(10,2),row(51)],480)
 assert.doesNotThrow(()=>verifyCommentChange(initial,preview([row(10,2),row(51,1,['En vaso'])],480),51,['En vaso']))
 assert.throws(()=>verifyCommentChange(initial,preview([row(10,2,['En vaso']),row(51)],480),51,['En vaso']))
 assert.throws(()=>verifyCommentChange(initial,preview([row(10,2),row(51,1,['En vaso'])],481),51,['En vaso']))
})
test('reconciliation checks quantities and actual SQL note parent; grouped equivalent rows accepted',()=>{
 const items=[{...cafe,notes:['Muy caliente']},{...cafe,quantity:2,notes:['En vaso']}]
 const final={...baseline,headers:[{reference:1,terminal:1,total:4.8}],lines:[{line:10,plu:1,name:'CAFE',qty:1,price:1.6,portion:0,total:1.6},{line:11,plu:1,name:'CAFE',qty:2,price:1.6,portion:0,total:3.2}],notes:[{parent:10,line:1,code:0,name:'Muy caliente',qty:1,kind:0,subline:0},{parent:11,line:1,code:0,name:'En vaso',qty:2,kind:0,subline:0}]}
 assert.ok(verifyNativeDelta(baseline,final,items))
 assert.equal(verifyNativeDelta(baseline,{...final,notes:final.notes.map(n=>({...n,parent:10}))},items),false)
 assert.doesNotThrow(()=>verifyBaseline(final,preview([row(100,1,['Muy caliente']),row(101,2,['En vaso'])],480)))
})
function harness({wrong=false,merged=false,wrongSQL=false}={}){
 let state=preview([],0),accepted=0,started=0,finished=0,added=0
 const clone=x=>JSON.parse(JSON.stringify(x))
 const transport={
  open:async()=>{},
  preview:async()=>clone(state),
  addOne:async(item)=>{state.totalCents+=Math.round(item.unitPrice*100);added++;if(merged&&added>1){state.lines[0].quantity++}else state.lines.push(row(100+added))},
  addComments:async(id,notes)=>{const target=wrong?state.lines[0]:state.lines.find(x=>x.id===id);target.notes.push(...notes)},
  accept:async()=>{accepted++}
 }
 const snapshot=async()=>!accepted?clone(baseline):{...clone(baseline),headers:[{reference:1,terminal:1,total:state.totalCents/100}],lines:state.lines.map(l=>({line:l.id,plu:l.plu,name:l.name,qty:l.quantity,price:1.6,portion:0,total:l.quantity*1.6})),notes:state.lines.flatMap(l=>l.notes.map((name,i)=>({parent:wrongSQL?state.lines[0].id:l.id,line:i+1,code:0,name,qty:l.quantity,kind:0,subline:0})))}
 const run=makeDirectNativeExecutor({snapshot,transport,journal:{start:async()=>{started++},finish:async()=>{finished++}}})
 return {run,status:()=>({accepted,started,finished,added})}
}
const comments=job([{...cafe,notes:['Muy caliente']},{...cafe,quantity:2,notes:['En vaso']}])
test('one logical send accepts once and verifies all three units',async()=>{
 const h=harness()
 assert.equal((await h.run(comments)).status,'confirmed')
 assert.deepEqual(h.status(),{accepted:1,started:1,finished:1,added:3})
})
test('wrong association or unsafe merge blocks accept and retains journal',async()=>{
 for(const opt of [{wrong:true},{merged:true}]){
  const h=harness(opt)
  assert.equal((await h.run(comments)).status,'uncertain')
  assert.equal(h.status().accepted,0);assert.equal(h.status().finished,0)
 }
})
test('wrong SQL association after acceptance retains journal, never retries',async()=>{
 const h=harness({wrongSQL:true})
 assert.equal((await h.run(comments)).status,'uncertain')
 assert.equal(h.status().accepted,1);assert.equal(h.status().finished,0)
})