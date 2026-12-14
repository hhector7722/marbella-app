import type { MobileCategory } from './bdp-mobile-catalog.ts'

export type ProductChannelData = {
  cartaIds: number[] | null
  cartaHiddenIds: number[] | null
  cartaPlacement: Record<number,string>
  cartaCategories: {id:string;name:string;parent_id:string|null}[]
  command: {revision: number; categories: MobileCategory[]} | null
}

export function visibleProductCategories(categories: readonly MobileCategory[]) {
  const roots=new Set(categories.filter(c=>c.parentId===null&&!c.hidden).map(c=>c.id))
  return categories.filter(c=>!c.hidden&&(c.parentId===null||roots.has(c.parentId)))
}

/** Replace the selected PLU's memberships only; preserve the order of existing items. */
export function setProductMemberships(categories: readonly MobileCategory[], plu: number, categoryIds: readonly string[]) {
  const known=new Set(categories.map(c=>c.id))
  if(!Number.isSafeInteger(plu)||plu<1||categoryIds.some(id=>!known.has(id)))throw new Error('Asignación no válida')
  const selected=new Set(categoryIds)
  return categories.map(category=>{
    const contains=category.products.includes(plu)
    if(contains===selected.has(category.id))return category
    return {...category,products:contains?category.products.filter(id=>id!==plu):[...category.products,plu]}
  })
}

export type ProductSyncEntry = { label: string; detail?: string }
export type ProductSyncRow = {
  key: string
  plu: number | null
  recipeId: string | null
  factor: number
  tpv?: ProductSyncEntry
  recipe?: ProductSyncEntry
  carta?: ProductSyncEntry
  command?: ProductSyncEntry
}
export const PRODUCT_SYNC_SOURCES = ['tpv','recipe','carta','command'] as const
export const PRODUCT_SYNC_LABELS = {tpv:'TPV',recipe:'Receta',carta:'Carta',command:'Comandero'} as const

/** Join by the persisted identity, never by a similar name. Keep unmatched records. */
export function buildProductSyncRows(
  articles: readonly {id:number;nombre:string;departamento:string|null}[],
  recipes: readonly {id:string;name:string}[],
  mappings: readonly {articulo_id:number;recipe_id:string;factor_porcion:number|null;recipeName:string|null}[],
  carta: ReadonlyMap<number,ProductSyncEntry>,
  command: ReadonlyMap<number,ProductSyncEntry>,
): ProductSyncRow[] {
  const byPlu=new Map<number,ProductSyncRow>()
  const get=(plu:number)=>{
    let row=byPlu.get(plu)
    if(!row){row={key:'plu:'+plu,plu,recipeId:null,factor:1};byPlu.set(plu,row)}
    return row
  }
  for(const a of articles)get(a.id).tpv={label:a.nombre,detail:[String(a.id),a.departamento].filter(Boolean).join(' · ')}
  const byRecipe=new Map(recipes.map(r=>[r.id,r.name]))
  const linked=new Set<string>()
  for(const m of mappings){
    const row=get(m.articulo_id)
    row.recipeId=m.recipe_id
    row.recipe={label:byRecipe.get(m.recipe_id)??m.recipeName??'Receta enlazada'}
    row.factor=Number(m.factor_porcion??1)
    linked.add(m.recipe_id)
  }
  for(const [plu,entry] of carta)get(plu).carta=entry
  for(const [plu,entry] of command)get(plu).command=entry
  return [...byPlu.values(),...recipes.filter(r=>!linked.has(r.id)).map(r=>({
    key:'recipe:'+r.id,plu:null,recipeId:r.id,factor:1,recipe:{label:r.name},
  }))].sort((a,b)=>productSyncLabel(a).localeCompare(productSyncLabel(b),'es')||a.key.localeCompare(b.key))
}

export function productSyncLabel(row: ProductSyncRow) {
  return PRODUCT_SYNC_SOURCES.flatMap(source=>row[source]?.label??[])[0]??''
}
