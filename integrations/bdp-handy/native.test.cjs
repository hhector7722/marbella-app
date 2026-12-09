'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {checkedNativeJob,verifyNativeDelta,validateSnapshot,validateCatalog,planGeneralNote,inspection,checkedManagementJob,verifyRemoval,verifyQuantity,verifyTransfer,safeEquivalentRows,uiRows}=require('./native.cjs')
const item={native:2,plu:79,quantity:1,name:'ENT. BACON FORMATGE',portion:'medio',nativeLabel:'1/2.BACON FORM',portionDialog:true,unitPrice:3.4,notes:['PROVA NO PREPARAR'],extras:[{plu:115,name:'SUP.FORMATGE',unitPrice:1.2,quantity:1}]}
const before={mesa:10,headers:[],lines:[],notes:[],extras:[],menus:[]}
const after={mesa:10,headers:[{reference:10,terminal:1,total:4.6}],lines:[{line:1,plu:79,qty:1,price:3.4,portion:2,name:'1/2.BACON FORM',total:4.6}],notes:[{parent:1,line:1,code:0,name:'PROVA NO PREPARAR',qty:1,kind:0,subline:0}],extras:[{parent:1,line:1,plu:115,qty:1,price:1.2,kind:0,subline:0,total:1.2}],menus:[]}
test('real BDP fixture: half, associated comment and supplement reconcile',()=>{
 assert.equal(verifyNativeDelta(before,after,[item]),true)
 assert.equal(verifyNativeDelta(before,{...after,notes:[]},[item]),false)
 assert.equal(verifyNativeDelta(before,{...after,extras:[]},[item]),false)
 assert.equal(verifyNativeDelta(before,{...after,lines:[{...after.lines[0],portion:1}]},[item]),false)
 assert.equal(verifyNativeDelta(before,{...after,headers:[{...after.headers[0],total:3.4}]},[item]),false)
 assert.throws(()=>validateSnapshot({...after,notes:[{...after.notes[0],parent:2}]},10))
})
test('native order format refuses legacy price, unknown extra and ambiguous variants',()=>{
 const job={id:'test',table_number:10,items:[item]}
 assert.doesNotThrow(()=>checkedNativeJob(job))
 assert.throws(()=>checkedNativeJob({...job,items:[{...item,price:3.4}]}))
 assert.throws(()=>checkedNativeJob({...job,items:[{...item,quantity:2}]}))
 assert.throws(()=>checkedNativeJob({...job,items:[item,item]}))
 assert.throws(()=>checkedNativeJob({...job,items:[{...item,extras:[{...item.extras[0],plu:100}]}]}))
 assert.throws(()=>checkedNativeJob({...job,items:[{...item,notes:['a'.repeat(41)]}]}))
})
test('live catalog preflight rejects stale price before opening a table',()=>{
 const snap={catalog:[{plu:79,name:'ENT. BACON FORMATGE',price:4.8,whole:'BACON FORMATGE',half:'1/2.BACON FORM',halfPrice:3.4,halfEnabled:true,menu:0},{plu:115,name:'SUP.FORMATGE',price:1.2,halfEnabled:false,menu:0}]}
 assert.doesNotThrow(()=>validateCatalog(snap,[item]))
 assert.throws(()=>validateCatalog(snap,[{...item,unitPrice:3.5}]))
 assert.throws(()=>validateCatalog(snap,[{...item,extras:[{...item.extras[0],unitPrice:1.3}]}]))
})
test('preserves old modified line on append and detects wrong association',()=>{
 const plain={native:2,plu:25,quantity:1,portion:'entero',unitPrice:1.5,notes:[],extras:[]}
 const next={...after,headers:[{...after.headers[0],total:6.1}],lines:[...after.lines,{line:2,plu:25,qty:1,price:1.5,portion:0}]}
 assert.equal(verifyNativeDelta(after,next,[plain]),true)
 assert.equal(verifyNativeDelta(after,{...next,notes:[{...next.notes[0],parent:2}]},[plain]),false)
})
test('native UI rows isolate the order pane',()=>{
 const base={ancestors:['ibernyx.bdp.androidhandy:id/listViewComanda'],bounds:'[0,369][146,450]'}
 assert.equal(uiRows([{...base,'resource-id':'ibernyx.bdp.androidhandy:id/uds',text:' 1,00'},{...base,'resource-id':'ibernyx.bdp.androidhandy:id/descripcion',text:'1/2.BACON FORM',bounds:'[146,369][534,450]'}])[0].qty,1)
})

test('general note appears once per destination in native line comments without AVS',()=>{
 const drink={...item,plu:25,nativeLabel:'AIGUA 50CL.',portion:'entero',notes:[],extras:[]}
 const base={...before,catalog:[{plu:79,printRoute:'2'},{plu:25,printRoute:'1'}]}
 const p=planGeneralNote(base,[item,drink],'Servir juntos')
 assert.equal(p.inline,true)
 assert.deepEqual(p.items[0].notes,['GENERAL: Servir juntos','PROVA NO PREPARAR'])
 assert.deepEqual(p.items[1].notes,['GENERAL: Servir juntos'])
 assert.deepEqual(item.notes,['PROVA NO PREPARAR'])
 assert.equal(planGeneralNote(base,[{...item,quantity:2},drink],'Servir juntos').inline,false)
 assert.equal(planGeneralNote({...base,lines:after.lines},[item,drink],'Servir juntos').inline,false)
 assert.equal(planGeneralNote({...base,catalog:[{plu:79,printRoute:''}]},[item],'Servir juntos').inline,false)
 assert.equal(planGeneralNote(base,[item,{...item,notes:[],extras:[]}],'Servir juntos').inline,false)
 assert.throws(()=>checkedNativeJob({id:'test',table_number:10,items:[item,{...item,notes:[],extras:[]}]}))
 const long=planGeneralNote(base,[drink],'A'.repeat(120))
 assert.equal(long.inline,true)
 assert.ok(long.items[0].notes.every(x=>x.length<=40))
})

test('native pack keeps each child in its correct group, including two starters',()=>{
 const pack={native:2,plu:136,quantity:1,name:'PLAT MARBELLA',nativeLabel:'PLAT MARBELLA',portion:'entero',portionDialog:false,unitPrice:12.9,notes:[],extras:[],pack:[{plu:141,group:1,name:'PASTA PESTO'},{plu:142,group:1,name:'PASTA CARBONARA'},{plu:203,group:3,name:'PANADERA'}]}
 const base={...before,packs:[]}
 const result={...base,headers:[{reference:10,terminal:1,total:12.9}],lines:[{line:5,plu:136,qty:1,price:12.9,portion:1}],packs:pack.pack.map(p=>({parent:5,plu:p.plu,groupIndex:p.group,qty:1,price:0,supplement:0,addPrice:false}))}
 assert.doesNotThrow(()=>checkedNativeJob({id:'pack',table_number:10,items:[pack]}))
 assert.ok(verifyNativeDelta(base,result,[pack]))
 assert.equal(verifyNativeDelta(base,{...result,packs:result.packs.slice(1)},[pack]),false)
 assert.equal(verifyNativeDelta(base,{...result,packs:result.packs.map(p=>({...p,groupIndex:2}))},[pack]),false)
})

test('inspection fingerprint changes for quantity, modifiers or identity; cancellation keeps other lines',()=>{
 const s={...after,packs:[]}
 const view=inspection(s)
 assert.equal(view.lines[0].name,'1/2.BACON FORM')
 assert.equal(view.lines[0].total,4.6)
 assert.notEqual(view.fingerprint,inspection({...s,notes:[]}).fingerprint)
 assert.notEqual(view.fingerprint,inspection({...s,lines:[{...s.lines[0],qty:2}]}).fingerprint)
 assert.doesNotThrow(()=>checkedManagementJob({id:'job',table_number:10,items:[{native:3,operation:'cancel-line',reason:'Proba',lineId:1,fingerprint:view.fingerprint}]}))
 assert.throws(()=>checkedManagementJob({id:'job',table_number:10,items:[{native:3,operation:'cancel-all',reason:'unknown',fingerprint:view.fingerprint}]}))
 assert.equal(verifyRemoval(s,{...before,packs:[]},[1]),true)
 assert.equal(verifyRemoval(s,s,[1]),false)
 const larger={...s,headers:[{...s.headers[0],total:6.1}],lines:[...s.lines,{line:2,plu:25,name:'AIGUA',qty:1,price:1.5,total:1.5,portion:0}]}
 assert.equal(verifyRemoval(larger,s,[2]),true)
 assert.equal(verifyRemoval(larger,{...s,notes:[]},[2]),false)
})

test('quantity changes preserve other lines and exact cents',()=>{
 const line={line:1,plu:25,name:'AIGUA 50CL.',qty:1,price:1.5,total:1.5,portion:1,printed:1}
 const source={...before,headers:[{reference:10,terminal:1,total:3}],lines:[line,{...line,line:2}],packs:[]}
 const updated={...source,headers:[{...source.headers[0],total:4.5}],lines:[{...line,qty:2,total:3,printed:2},{...line,line:2}]}
 assert.ok(safeEquivalentRows(source,line))
 assert.ok(verifyQuantity(source,updated,line,1))
 assert.ok(verifyQuantity(updated,source,updated.lines[0],-1))
 assert.equal(verifyQuantity(source,source,line,1),false)
 assert.equal(safeEquivalentRows({...source,notes:[{parent:2,code:0,name:'Different',qty:1,kind:0,subline:0}]},line),false)
})
test('transfer verifies both accounts, modifiers and exact total',()=>{
 const dest={...before,mesa:11,packs:[]}
 const source={...after,packs:[]}
 const moved={...source,mesa:11,headers:[{reference:11,terminal:1,total:4.6}],lines:[{...source.lines[0],line:7}],notes:source.notes.map(n=>({...n,parent:7})),extras:source.extras.map(n=>({...n,parent:7}))}
 assert.ok(verifyTransfer(source,{...before,packs:[]},dest,moved,source.lines[0]))
 assert.equal(verifyTransfer(source,{...before,packs:[]},dest,{...moved,notes:[]},source.lines[0]),false)
 const fp=inspection(source).fingerprint
 assert.doesNotThrow(()=>checkedManagementJob({id:'job',table_number:10,items:[{native:3,operation:'transfer-line',lineId:1,fingerprint:fp,destination:11,destinationFingerprint:inspection(dest).fingerprint}]}))
 assert.throws(()=>checkedManagementJob({id:'job',table_number:10,items:[{native:3,operation:'change-quantity',lineId:1,fingerprint:fp,delta:0,printChange:true}]}))
})

// Distinct half supplement PLUs must remain valid in native payloads.
{const halfExtra={...item,extras:[{plu:122,name:'1/2 SUP.FORMATGE',unitPrice:1.1,quantity:1}]};assert.doesNotThrow(()=>checkedNativeJob({id:'extra-half',table_number:11,items:[halfExtra]}))}
