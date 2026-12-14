import assert from 'node:assert/strict'
import {test} from 'node:test'
import {setProductMemberships,visibleProductCategories} from './bdp-product-matching.ts'
const categories=[
 {id:'a',parentId:null,sourceId:null,name:'A',hidden:false,products:[79,84,86]},
 {id:'b',parentId:'a',sourceId:null,name:'B',hidden:false,products:[30,31]},
 {id:'c',parentId:null,sourceId:null,name:'C',hidden:true,products:[]},
 {id:'d',parentId:'c',sourceId:null,name:'D',hidden:false,products:[84,999]},
]
test('published membership requires a visible subcategory and parent',()=>{
 assert.deepEqual(visibleProductCategories(categories).map(c=>c.id),['a','b'])
})
test('editing one PLU preserves other products, order, and choice of zero or several memberships',()=>{
 const next=setProductMemberships(categories,84,['b','d'])
 assert.deepEqual(next.map(c=>c.products),[[79,86],[30,31,84],[],[84,999]])
 assert.deepEqual(setProductMemberships(next,84,[]).map(c=>c.products),[[79,86],[30,31],[],[999]])
 assert.deepEqual(categories[0].products,[79,84,86])
 assert.throws(()=>setProductMemberships(categories,84,['removed']))
})
