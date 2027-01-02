export type MobileCategory = {
  id:string
  parentId:string|null
  sourceId:string|null
  name:string
  hidden:boolean
  products:number[]
}
export type MobileCategoryDisplay = MobileCategory & {coverPhotoUrl?:string|null;coverPhotoScale?:string|null}
export type MobileCatalogProduct = {
  id:number;nombre:string;display_name?:string|null;precio_base:number;departamento_id:number|null
  photo_url?:string|null;carta_photo_scale?:string|null;category_parent_name?:string|null
  sort_order?:number|null;medio_price?:number|null;jamon_price?:number|null;commentOptions?:string[]
}
// Verified BDP price article. The official Handy executor does not yet support its modifiers.
export const BDP_MARBELLA_PLU=136
export const BDP_MARBELLA_SLOTS=['entrante','principal','guarnicion'] as const
export type BdpMarbellaSlot=typeof BDP_MARBELLA_SLOTS[number]
export type BdpMarbellaChoices=Record<BdpMarbellaSlot,number[]>
// Keep old single-selection drafts readable; new selections are arrays.
export type BdpMarbellaStoredChoices=Record<BdpMarbellaSlot,number|number[]>
export const emptyBdpMarbellaChoices=():BdpMarbellaChoices=>({entrante:[],principal:[],guarnicion:[]})
export const bdpMarbellaSelectionCount=(choices:BdpMarbellaChoices)=>BDP_MARBELLA_SLOTS.reduce((sum,slot)=>sum+choices[slot].length,0)
export function toggleBdpMarbellaChoice(choices:BdpMarbellaChoices,slot:BdpMarbellaSlot,id:number):BdpMarbellaChoices {
  const selected=choices[slot]
  if(selected.includes(id))return {...choices,[slot]:selected.filter(value=>value!==id)}
  if(slot!=='entrante'&&selected.length===1)return {...choices,[slot]:[id]}
  if(slot==='guarnicion')return {...choices,guarnicion:[id]}
  if(choices.entrante.length+choices.principal.length>=2||selected.length>=(slot==='entrante'?2:1))return choices
  return {...choices,[slot]:[...selected,id]}
}
export function isBdpMarbellaComplete(choices:BdpMarbellaChoices,config:BdpMarbellaConfig):boolean {
  return choices.guarnicion.length===1&&choices.entrante.length>=1&&choices.entrante.length+choices.principal.length===2&&bdpMarbellaSelectionCount(choices)===3&&BDP_MARBELLA_SLOTS.every(slot=>choices[slot].length<=(slot==='entrante'?2:1)&&new Set(choices[slot]).size===choices[slot].length&&choices[slot].every(id=>config.options[slot].includes(id)))
}
export type BdpMarbellaConfig={launcherId:number;options:Record<BdpMarbellaSlot,number[]>;componentIds:number[]}
export type MobileCatalog = {revision:number;categories:MobileCategoryDisplay[];products:MobileCatalogProduct[];platoMarbella?:BdpMarbellaConfig|null;generalCommentOptions?:string[];habitualPriceRevision?:string}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const UNASSIGNED='unassigned'
export function validateMobileCategories(value:unknown,known:ReadonlySet<number>):MobileCategory[] {
  if(!Array.isArray(value)||value.length>200)throw Error('Categorías inválidas')
  const ids=new Set<string>()
  const rows:MobileCategory[]=value.map(raw=>{
    if(!raw||typeof raw!=='object'||typeof raw.id!=='string'||!uuid.test(raw.id)||ids.has(raw.id)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.trim().length>100||typeof raw.hidden!=='boolean'||!(raw.parentId===null||(typeof raw.parentId==='string'&&uuid.test(raw.parentId)))||!(raw.sourceId===null||(typeof raw.sourceId==='string'&&uuid.test(raw.sourceId)))||!Array.isArray(raw.products)||raw.products.length>2000||raw.products.some((id:unknown)=>typeof id!=='number'||!Number.isSafeInteger(id)||!known.has(id)))throw Error('Categoría o artículo inválido')
    ids.add(raw.id)
    return {id:raw.id,parentId:raw.parentId,sourceId:raw.sourceId,name:raw.name.trim(),hidden:raw.hidden,products:[...new Set<number>(raw.products)]}
  })
  for(const row of rows){
    if(row.parentId!==null&&!rows.some(parent=>parent.id===row.parentId&&parent.parentId===null))throw Error('Subcategoría sin categoría principal')
  }
  return rows
}
export function unassignedIds(categories:MobileCategory[],products:MobileCatalogProduct[]):number[]{
  const assigned=new Set(categories.flatMap(c=>c.products))
  return products.filter(p=>!assigned.has(p.id)).map(p=>p.id)
}
const sectionKey=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()

/** Display groups for the BDP order screen, without changing publication or PLUs. */
export function bdpOrderSections(categories:readonly MobileCategoryDisplay[],root:MobileCategoryDisplay|undefined) {
  const available=categories.filter(c=>c.parentId===root?.id&&!c.hidden)
  if(!root)return {children:[],compactGrid:null}
  const name=sectionKey(root.name)
  const isSandwich=name==='bocadillos'
  if(!isSandwich&&name!=='bebidas')return {children:available,compactGrid:null}
  const label=(c:MobileCategoryDisplay)=>sectionKey(c.name).replace(/^(bocadillos|bebidas)\s*[-–—]\s*/,'')
  const compact=isSandwich?['calientes','especiales']:['aperitivos','vinos','cervezas']
  const groups=compact.flatMap(key=>available.filter(c=>label(c)===key))
  if(!groups.length)return {children:available,compactGrid:null}
  const combined={...groups[0],name:isSandwich?'Calientes':'Cervezas y vinos',products:[...new Set(groups.flatMap(c=>c.products))]}
  const counterpart=available.find(c=>label(c)===(isSandwich?'frios':'refrescos'))
  const others=available.filter(c=>c!==counterpart&&!groups.includes(c))
  return {children:isSandwich?[combined,...(counterpart?[counterpart]:[]),...others]:[...(counterpart?[counterpart]:[]),combined,...others],compactGrid:{id:combined.id,columns:isSandwich?3 as const:4 as const}}
}

/** The order view always selects a visible child if one exists. */
export function resolveMobileChild(children:readonly MobileCategory[],requested:string|null):string|null {
  const visible=children.filter(c=>!c.hidden)
  return visible.find(c=>c.id===requested)?.id??visible[0]?.id??null
}
export function visibleIds(categories:MobileCategory[],products:MobileCatalogProduct[],category:string,child:string|null):number[]{
  if(category===UNASSIGNED)return unassignedIds(categories,products)
  const root=categories.find(c=>c.id===category&&c.parentId===null&&!c.hidden)
  if(!root)return []
  const children=categories.filter(c=>c.parentId===root.id&&!c.hidden)
  return [...new Set(child?children.find(c=>c.id===child)?.products??[]:[...root.products,...children.flatMap(c=>c.products)])]
}
// Ocultar una categoría solo afecta a la navegación, no al catálogo BDP.
export function searchableIds(products:MobileCatalogProduct[]):Set<number>{
  return new Set(products.map(p=>p.id))
}
