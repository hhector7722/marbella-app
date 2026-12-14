import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bdpOrderSections,validateMobileCategories,visibleIds,unassignedIds,searchableIds,resolveMobileChild,emptyBdpMarbellaChoices,toggleBdpMarbellaChoice,isBdpMarbellaComplete,UNASSIGNED,type MobileCategory,type MobileCatalogProduct} from './bdp-mobile-catalog.ts'
const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',c='10000000-0000-4000-8000-000000000003'
const products:MobileCatalogProduct[]=[1,2,3,4,5].map(id=>({id,nombre:'PLU '+id,precio_base:id,departamento_id:1}))
const cats:MobileCategory[]=[
 {id:a,parentId:null,sourceId:null,name:'A',hidden:false,products:[2,1]},
 {id:b,parentId:a,sourceId:null,name:'B',hidden:false,products:[3,2]},
 {id:c,parentId:null,sourceId:null,name:'C',hidden:true,products:[4,2]},
]
test('orden, duplicados entre categorías y filtro por subcategoría',()=>{
 assert.deepEqual(visibleIds(cats,products,a,null),[2,1,3])
 assert.deepEqual(visibleIds(cats,products,a,b),[3,2])
 assert.deepEqual(visibleIds(cats,products,c,null),[])
 assert.deepEqual(unassignedIds(cats,products),[5])
 assert.deepEqual(visibleIds(cats,products,UNASSIGNED,null),[5])
 assert.deepEqual([...searchableIds(products)],[1,2,3,4,5])
})
test('validación de identidad y jerarquía, sin copiar precios',()=>{
 const known=new Set(products.map(p=>p.id))
 assert.deepEqual(validateMobileCategories(cats,known),cats)
 assert.throws(()=>validateMobileCategories([...cats,{...cats[0]}],known))
 assert.throws(()=>validateMobileCategories([{...cats[0],parentId:b}],known))
 assert.throws(()=>validateMobileCategories([{...cats[0],products:[99]}],known))
 const safe=validateMobileCategories([{...cats[0],price:0,products:[2,2,1]}],known)
 assert.deepEqual(safe,[cats[0]])
})

test('el TPV selecciona siempre una subsección visible si existe',()=>{
 const second={...cats[1],id:'second',products:[1]}
 const hidden={...cats[1],id:'hidden',hidden:true}
 assert.equal(resolveMobileChild([hidden,cats[1],second],null),b)
 assert.equal(resolveMobileChild([cats[1],second],'second'),'second')
 assert.equal(resolveMobileChild([hidden,cats[1]],'hidden'),b)
 assert.equal(resolveMobileChild([cats[1]],'stale'),b)
 assert.equal(resolveMobileChild([],null),null)
 assert.equal(resolveMobileChild([hidden],null),null)
 assert.deepEqual(visibleIds(cats,products,a,resolveMobileChild([cats[1]],null)),[3,2])
})

test('Plato Marbella exige una guarnición y dos entrantes o un entrante y un principal',()=>{
 const config={launcherId:136,options:{entrante:[1,2,3],principal:[4,5],guarnicion:[6,7]},componentIds:[1,2,3,4,5,6,7]}
 let choice=emptyBdpMarbellaChoices()
 assert.equal(isBdpMarbellaComplete(choice,config),false)
 choice=toggleBdpMarbellaChoice(choice,'entrante',1)
 choice=toggleBdpMarbellaChoice(choice,'entrante',2)
 assert.equal(toggleBdpMarbellaChoice(choice,'entrante',3),choice)
 assert.equal(toggleBdpMarbellaChoice(choice,'principal',4),choice)
 assert.equal(isBdpMarbellaComplete({...choice,principal:[4]},config),false)
 assert.equal(isBdpMarbellaComplete(choice,config),false)
 choice=toggleBdpMarbellaChoice(choice,'guarnicion',6)
 assert.equal(isBdpMarbellaComplete(choice,config),true)
 choice=toggleBdpMarbellaChoice(choice,'guarnicion',7)
 assert.deepEqual(choice.guarnicion,[7])
 choice=toggleBdpMarbellaChoice(choice,'entrante',2)
 choice=toggleBdpMarbellaChoice(choice,'principal',4)
 assert.equal(isBdpMarbellaComplete(choice,config),true)
 choice=toggleBdpMarbellaChoice(choice,'principal',5)
 assert.deepEqual(choice.principal,[5])
 assert.equal(isBdpMarbellaComplete({...choice,guarnicion:[99]},config),false)
 assert.equal(isBdpMarbellaComplete({entrante:[],principal:[4,5],guarnicion:[7]},config),false)
})

const cooked=(id:string,parentId:string|null,name:string,products:number[],hidden=false):MobileCategory=>({id,parentId,name,products,hidden,sourceId:null})
test('conserva los PLU y orden del catálogo al unir especiales con calientes',()=>{
  const root=cooked('sandwich',null,'Bocadillos',[])
  const children=[
    cooked('hot','sandwich','Bocadillos - Calientes',[79,84]),
    cooked('cold','sandwich','Bocadillos - Fríos',[102]),
    cooked('special','sandwich','Bocadillos - Especiales',[85,84]),
    cooked('hidden','sandwich','Especiales',[99],true),
  ]
  const grouped=bdpOrderSections([root,...children],root)
  assert.deepEqual(grouped.children.map(c=>c.products),[[79,84,85],[102]])
  assert.deepEqual(grouped.compactGrid,{id:'hot',columns:3})
  assert.deepEqual(children[0].products,[79,84])
})
test('refrescos quedan separados y las cervezas siguen al bloque de vinos',()=>{
  const root=cooked('drinks',null,'Bebidas',[])
  const categories=[root,cooked('beer','drinks','Bebidas - Cervezas',[48,44]),
    cooked('sodas','drinks','Bebidas - Refrescos',[30]),
    cooked('wine','drinks','Bebidas - Aperitivos',[60,50])]
  const result=bdpOrderSections(categories,root)
  assert.equal(result.children[1].name,'Cervezas y vinos')
  assert.deepEqual(result.compactGrid,{id:'wine',columns:4})
  assert.deepEqual(result.children.map(c=>c.products),[[30],[60,50,48,44]])
})
