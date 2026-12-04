import {test} from 'node:test'
import assert from 'node:assert/strict'
import {groupBdpAccountLines,type BdpAccountLine} from './bdp-account-lines.ts'
const cafe=(id:number,quantity=1,details:string[]=[],total=quantity*1.6):BdpAccountLine=>({id,plu:1,name:'CAFÉ',quantity,total,printed:true,details})
test('newly confirmed equivalent quantities are grouped with actual native IDs',()=>{
 const groups=groupBdpAccountLines([cafe(1,2),cafe(2)])
 assert.equal(groups.length,1)
 assert.equal(groups[0].quantity,3)
 assert.equal(groups[0].total,4.8)
 assert.deepEqual(groups[0].ids,[1,2])
 assert.deepEqual(groups[0].lines.map(l=>l.quantity),[2,1])
})
test('different notes, prices and native labels stay independent',()=>{
 const groups=groupBdpAccountLines([cafe(1,1,['Muy caliente']),cafe(2,2,['En vaso']),cafe(3,1,['En vaso']),cafe(4,1,['En vaso'],2),{...cafe(5),name:'CAFE DOBLE'}])
 assert.equal(groups.length,4)
 assert.deepEqual(groups.map(g=>g.quantity),[1,3,1,1])
})
