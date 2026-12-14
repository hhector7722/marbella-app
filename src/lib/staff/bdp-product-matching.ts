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
