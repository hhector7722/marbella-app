'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const native=require('./native.cjs'),wire=require('./direct-supplements-stage/wire.cjs')
const labels=['TORRADES OLI','TORRADES TOMÀQ','TORRADES PERNIL TOMAQ']
const item={native:2,plu:21,name:'TORRADES',quantity:1,portion:'jamon',portionDialog:true,nativeLabel:labels[2],unitPrice:3.5,notes:[],extras:[]}
const p={plu:21,name:'TORRADES',price:2.5,halfPrice:2.6,thirdPrice:3.5,whole:labels[0],half:labels[1],third:labels[2],halfEnabled:true,thirdEnabled:true,menu:0}
const b=(field,value)=>{const a=Buffer.from(value);return Buffer.concat([Buffer.from([field*8+2,a.length]),a])}
const frame=(names,codes=names.map((_,i)=>i+1))=>{const data=Buffer.concat([b(1,'Proporciones'),Buffer.from([16,1,24,0]),...names.map((n,i)=>b(4,Buffer.concat([b(1,[8,codes[i]]),b(2,n)])))]);return Buffer.concat([Buffer.from([42,data.length]),data])}
test('third BDP wire option, strict labels and indices, all toast options',()=>{
 const f=frame(labels)
 assert.deepEqual(wire.portionReply(f,42,labels,item),Buffer.from([0,50,10]))
 assert.deepEqual(wire.portionReply(f,42,labels,{...item,portion:'entero',nativeLabel:labels[0]}),Buffer.from([0,48,10]))
 assert.deepEqual(wire.portionReply(f,42,labels,{...item,portion:'medio',nativeLabel:labels[1]}),Buffer.from([0,49,10]))
 assert.throws(()=>wire.portionReply(frame(labels,[1,3,2]),42,labels,item))
 assert.throws(()=>wire.portionReply(frame(labels.slice(0,2)),42,labels,item))
 assert.throws(()=>wire.portionReply(f,42,labels,{...item,plu:80}))
})
test('actual live catalogue must match the third price and exact preparation',()=>{
 assert.doesNotThrow(()=>native.checkedNativeJob({id:'fixture',table_number:10,items:[item]}))
 assert.doesNotThrow(()=>native.validateCatalog({catalog:[p]},[item]))
 assert.throws(()=>native.validateCatalog({catalog:[{...p,thirdEnabled:false}]},[item]))
 assert.throws(()=>native.validateCatalog({catalog:[{...p,thirdPrice:3.6}]},[item]))
 assert.throws(()=>native.validateCatalog({catalog:[{...p,third:'OTHER'}]},[item]))
 assert.throws(()=>native.checkedNativeJob({id:'fixture',table_number:10,items:[{...item,plu:80}]}))
})
test('SQL reconciliation checks native proportion 3 and exact price',()=>{
 const before={mesa:10,headers:[],lines:[],notes:[],extras:[],menus:[],packs:[]}
 const after={...before,headers:[{reference:1,terminal:1,total:3.5}],lines:[{line:1,plu:21,qty:1,price:3.5,portion:3,name:labels[2],total:3.5}]}
 assert.equal(native.verifyNativeDelta(before,after,[item]),true)
 assert.equal(native.verifyNativeDelta(before,{...after,lines:[{...after.lines[0],portion:2}]},[item]),false)
 assert.equal(native.verifyNativeDelta(before,{...after,lines:[{...after.lines[0],price:2.6}]},[item]),false)
})
test('third variant survives complete account preflight and never accepts another PLU at proportion 3',()=>{
 const {safeSnapshot}=require('./direct-supplements-stage/supplements.cjs')
 const before={mesa:10,headers:[{total:3.5}],lines:[{line:1,plu:21,name:labels[2],qty:1,price:3.5,portion:3,printed:1,total:3.5,isPortion:true}],notes:[],extras:[],menus:[],packs:[],paymentCount:0}
 assert.equal(safeSnapshot(before),true)
 assert.equal(wire.plainSnapshot(before,true),true)
 assert.equal(safeSnapshot({...before,lines:[{...before.lines[0],plu:80}]}),false)
 assert.equal(safeSnapshot({...before,lines:[{...before.lines[0],name:'OTHER'}]}),false)
})
