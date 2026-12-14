import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buildProductSyncRows,PRODUCT_SYNC_SOURCES,setProductMemberships,visibleProductCategories} from './bdp-product-matching.ts'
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

test('la matriz representa todas las combinaciones no vacías, sin inventar vínculos',()=>{
  const results=buildProductSyncRows(
    Array.from({length:15},(_,i)=>i+1).filter(mask=>mask&1).map(id=>({id,nombre:'TPV '+id,departamento:null})),
    Array.from({length:15},(_,i)=>i+1).filter(mask=>mask&2).map(id=>({id:'r'+id,name:'Receta '+id})),
    Array.from({length:15},(_,i)=>i+1).filter(mask=>(mask&2)&&mask!==2)
      .map(id=>({articulo_id:id,recipe_id:'r'+id,factor_porcion:0.5,recipeName:null})),
    new Map(Array.from({length:15},(_,i)=>i+1).filter(mask=>mask&4).map(id=>[id,{label:'Carta '+id}])),
    new Map(Array.from({length:15},(_,i)=>i+1).filter(mask=>mask&8).map(id=>[id,{label:'Comandero '+id}])),
  )
  assert.equal(results.length,15)
  for(const row of results){
    const mask=row.plu??2
    assert.deepEqual(PRODUCT_SYNC_SOURCES.map(source=>!!row[source]),[1,2,4,8].map(bit=>!!(mask&bit)))
  }
  assert.equal(results.find(row=>row.plu===15)?.factor,0.5)
  assert.equal(results.find(row=>row.plu===null)?.recipe?.label,'Receta 2')
})

test('dos fichas con el mismo nombre no se vinculan sin identidad compartida',()=>{
  const rows=buildProductSyncRows([{id:1,nombre:'Café',departamento:'Cafetería'}],[{id:'r1',name:'Café'}],[],new Map(),new Map())
  assert.equal(rows.length,2)
  assert.equal(rows.find(row=>row.plu===1)?.recipe,undefined)
  assert.equal(rows.find(row=>row.recipeId==='r1')?.tpv,undefined)
})
