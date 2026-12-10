'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),{parseHeader,parseSubRows,compareExtras,newParent,expectedExtra,extraAck,aggregateExtras}=require('./supplements.cjs')
test('actual BDP supplement header and detail',()=>{parseHeader('1,000 * 1/2.BIKINI|8|1,10 €|1|1','1/2.BIKINI',110);assert.throws(()=>parseHeader('1,000 * BIKINI|8|1,10 €|1|1','1/2.BIKINI',110));const rows=parseSubRows(Buffer.from('3b1c0a1a08011204312c30301a10312f32205355502e464f524d41544745','hex'));compareExtras(rows,new Map([['1/2 SUP.FORMATGE',1]]));assert.throws(()=>compareExtras(rows,new Map([['SUP.FORMATGE',1]])));extraAck({flags:[true,false],strings:['1','1,00','1/2 SUP.FORMATGE','1,10 €']},110)})
test('new parent is a distinct line and cannot overwrite a sent unit',()=>{const l={id:1,plu:80,label:'1/2.BIKINI',quantity:1},item={plu:80,nativeLabel:'1/2.BIKINI'};assert.equal(newParent({lines:[l]},{lines:[l,{...l,id:2}]},item),2);assert.throws(()=>newParent({lines:[l]},{lines:[{...l,quantity:2}]},item))})
test('whole and half PLU and single milk',()=>{assert.equal(expectedExtra(115,80,'medio'),122);assert.equal(expectedExtra(122,80,'entero'),115);assert.equal(expectedExtra(216,80,'medio'),216);assert.equal(expectedExtra(115,21,'medio'),115)})

test('BDP may persist duplicate equal supplements as separate native rows',()=>{const rows=parseSubRows(Buffer.from('67300a1608011204312c30301a0c5355502e464f524d415447450a1608021204312c30301a0c5355502e464f524d41544745','hex'));compareExtras(rows,new Map([['SUP.FORMATGE',2]]));const e={parent:2,line:1,plu:115,name:'SUP.FORMATGE',qty:1,price:1.2,total:1.2,kind:0,subline:0};const merged=aggregateExtras({extras:[e,{...e,line:2}]});assert.equal(merged.extras.length,1);assert.equal(merged.extras[0].qty,2);assert.equal(merged.extras[0].total,2.4)})

test('append plain products to the rejected table 40 shape while preserving its Marbella pack',()=>{
 const {safeSnapshot,verifyDelta}=require('./supplements.cjs')
 const beer={line:1,plu:44,name:'ESTRELLA DAMM',qty:1,price:2.8,total:2.8,portion:1,printed:1}
 const plate={line:3,plu:136,name:'PLAT MARBELLA',qty:1,price:12.9,total:12.9,portion:1,printed:1}
 const before={paymentCount:0,headers:[{reference:40,terminal:2,total:21.3}],lines:[beer,{...beer,line:2},plate,{...beer,line:4}],notes:[],extras:[],menus:[],packs:[142,146,203].map((plu,i)=>({parent:3,line:i+1,plu,name:String(plu),qty:1,groupIndex:i+1,price:0,supplement:0,addPrice:false,printed:1}))}
 const items=[{plu:1,portion:'entero',unitPrice:1.6,quantity:1,notes:[],extras:[]},{plu:7,portion:'entero',unitPrice:4.2,quantity:2,notes:[],extras:[]}]
 const after=structuredClone(before);after.headers[0].total=31.3
 after.lines.push({line:5,plu:1,name:'CAFÉ',qty:1,price:1.6,total:1.6,portion:1,printed:1},{line:6,plu:7,name:'COPA BAILEYS GEL',qty:2,price:4.2,total:8.4,portion:1,printed:2})
 assert.equal(safeSnapshot(before),true);assert.equal(safeSnapshot(after),true);assert.equal(verifyDelta(before,after,items),true)
 for(const field of ['plu','groupIndex','parent','name']){const changed=structuredClone(after);changed.packs[0][field]=field==='name'?'OTRO':999;assert.equal(verifyDelta(before,changed,items),false)}
 const removed=structuredClone(after);removed.packs.pop();assert.equal(verifyDelta(before,removed,items),false)
 const wrong=structuredClone(after);wrong.headers[0].total+=1;assert.equal(verifyDelta(before,wrong,items),false)
 const paid=structuredClone(before);paid.paymentCount=1;assert.equal(safeSnapshot(paid),false)
 const surcharge=structuredClone(before);surcharge.packs[0].supplement=1;assert.equal(safeSnapshot(surcharge),false)
 const unprinted=structuredClone(before);unprinted.packs[0].printed=0;assert.equal(safeSnapshot(unprinted),false)
})
