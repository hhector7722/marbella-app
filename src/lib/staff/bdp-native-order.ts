// Native BDP PVP1 and proportion labels, read from TPV1 Articulos on 2026-11-30.
// The Handy executor independently rechecks prices and the persisted SQL lines.
export const NATIVE_VERSION_MARKER='[native-v2] [inline-note-v1]'
export const PACK_VERSION_MARKER='[pack-v1]'
// Verified DefinicionPacks_Lineas (pack 1) and native UI. Excludes seasonally unavailable or price-applying options and cooking modifiers from the three-food count.
export const BDP_PACK_OPTIONS={entrante:[141,142,204,207,139,191,138],principal:[145,147,146,189,144,211],guarnicion:[203,197]} as const
export type NativePackComponent={plu:number;group:1|2|3}
export function parsePackChoices(value:unknown):NativePackComponent[]{
 if(!value||typeof value!=='object')throw Error('Selecciona los componentes del Plato Marbella')
 const row=value as Record<string,unknown>
 const out:NativePackComponent[]=[]
 for(const [slot,group] of [['entrante',1],['principal',2],['guarnicion',3]] as const){
  const raw=row[slot],ids=Array.isArray(raw)?raw:typeof raw==='number'?[raw]:null
  if(!ids||ids.some(id=>typeof id!=='number'||!(BDP_PACK_OPTIONS[slot] as readonly number[]).includes(id))||new Set(ids).size!==ids.length||ids.length>(slot==='entrante'?2:1))throw Error('Composición de Plato Marbella no válida')
  for(const plu of ids)out.push({plu,group})
 }
 if(out.length!==3||!out.some(x=>x.group===1)||out.filter(x=>x.group===3).length!==1)throw Error('Selecciona un entrante y un principal o dos entrantes, siempre con guarnición')
 return out
}
export const BDP_NATIVE_PORTIONS:Readonly<Record<number,{whole:string;half:string;halfPrice:number}>>={
 21:{whole:'TORRADES OLI',half:'TORRADES TOMÀQ',halfPrice:2.6},
 79:{whole:'BACON FORMATGE',half:'1/2.BACON FORM',halfPrice:3.4},
 80:{whole:'BIKINI',half:'1/2.BIKINI',halfPrice:3.4},
 81:{whole:'LLOM PLANXA',half:'1/2.LLOM PLANXA',halfPrice:4.2},
 83:{whole:'TRUITA PATATES',half:'1/2.TRUITA PATATES',halfPrice:4},
 84:{whole:'BACON AMB TOMAQUET',half:'1/2.BACON TOMAQ',halfPrice:3.4},
 94:{whole:'PERNIL SERRÀ',half:'1/2.PERNIL SERRÀ',halfPrice:3.5},
 95:{whole:'PERNIL IBÈRIC',half:'1/2.PERNIL IBÈRIC',halfPrice:7.3},
 96:{whole:'XORIÇO',half:'1/2.XORIÇO',halfPrice:3.5},
 97:{whole:'LLONGANISSA',half:'1/2.LLONGANISSA',halfPrice:3.5},
 98:{whole:'MANXEC',half:'1/2.MANXEC',halfPrice:4.4},
 99:{whole:'HOLANDES',half:'1/2.HOLANDES',halfPrice:3.2},
 100:{whole:'PERNIL DOLÇ',half:'1/2.PERNIL DOLÇ',halfPrice:3.4},
 101:{whole:'MEDITERRANI',half:'1/2.MEDITERRANI',halfPrice:4.6},
 102:{whole:'BOTIFARRA BLANCA',half:'1/2.BOTIFARRA BLANCA',halfPrice:3.4},
 103:{whole:'BIKINI SALAT',half:'1/2.BIKINI SALAT',halfPrice:4},
 104:{whole:'XORIÇO FORM',half:'1/2.XORIÇO FORM',halfPrice:4},
 215:{whole:'GUACAMOLE',half:'1/2 GUACAMOLE',halfPrice:4.2},
}
// PLU 21 uses the same native proportions dialog for flavors, not sizes.
export type NativePortion='entero'|'medio'|'jamon'
export const NATIVE_THIRD_CAPABILITY='[p3-v1]'
export const bdpPortionLabel=(plu:number,portion:NativePortion)=>plu===21?(portion==='jamon'?'Jamón y tomate':portion==='medio'?'Tomate':'Aceite'):(portion==='medio'?'Medio':'Entero')
export const bdpNativePortionNumber=(portion:NativePortion)=>portion==='jamon'?3:portion==='medio'?2:1
// The live BDP PVP1 differs from the older mirrored base price for some extras.
// These are separate BDP articles, not native proportions of the whole PLU.
// Piquillo (114/121) remains out of the unified offer pending its recipe/price review.
export const BDP_EXTRA_HALF_PLU:Readonly<Record<number,number>>={115:122,116:123,117:124,118:125,119:126,120:127}
const extraWholeByHalf=new Map(Object.entries(BDP_EXTRA_HALF_PLU).map(([whole,half])=>[half,Number(whole)]))
export const bdpExtraWholePlu=(plu:number)=>extraWholeByHalf.get(plu)??plu
export const isBdpHalfExtra=(plu:number)=>extraWholeByHalf.has(plu)
export function bdpExtraPluForPortion(plu:number,portion:'entero'|'medio'):number {
 const whole=bdpExtraWholePlu(plu)
 return portion==='medio'?(BDP_EXTRA_HALF_PLU[whole]??whole):whole
}
export function bdpExtraPluForParent(plu:number,parent:number,portion:NativePortion):number {
 // Native PLU 21 uses proportions to choose flavor, not sandwich size.
 if(parent===21||!BDP_NATIVE_PORTIONS[parent])return plu
 return bdpExtraPluForPortion(plu,portion==='medio'?'medio':'entero')
}
export const BDP_NATIVE_EXTRA_PRICES:Readonly<Record<number,number>>={115:1.2,116:1.2,117:1.6,118:1.8,119:5,120:1.9,122:1.1,123:1,124:1.1,125:1,126:2.5,127:1,216:.2}
export const nativeBasePrice=(plu:number,base:number)=>BDP_NATIVE_EXTRA_PRICES[plu]??base
export type NativeDraftExtra={plu:number;quantity:number}
export type NativeDraftLine={plu:number;quantity:number;portion:NativePortion;notes:string[];extras:NativeDraftExtra[];pack?:NativePackComponent[]}
export type NativeDraft={lines:NativeDraftLine[];generalNote:string}
export function normalizeHandyText(raw:string):string{
 return raw.normalize('NFD').replace(/\p{M}/gu,'').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/\s+/g,' ').trim()
}
function supported(s:string){return /^[\x20-\x7e]*$/.test(s)&&!s.includes('%')}
export function splitHandyNotes(raw:string):string[]{
 const out:string[]=[]
 for(const line of raw.split(/\r?\n/)){
  let text=normalizeHandyText(line)
  if(!supported(text))throw Error('Handy solo admite texto compatible sin símbolos especiales ni %.')
  while(text.length>40){
   const last=text.lastIndexOf(' ',40),cut=last>0?last:40
   out.push(text.slice(0,cut));text=text.slice(cut).trim()
  }
  if(text)out.push(text)
 }
 if(out.length>10)throw Error('Demasiados comentarios de línea (máximo 10 fragmentos de 40 caracteres).')
 return out
}
export function parseNativeDraft(items:unknown[],general:unknown):NativeDraft {
 if(general!==undefined&&(typeof general!=='string'||general.length>500))throw Error('Comentario general inválido')
 const generalNote=normalizeHandyText(typeof general==='string'?general.replace(/\r?\n/g,' / '):'')
 if(generalNote.length>120||!supported(generalNote))throw Error('Comentario general: máximo 120 caracteres compatibles con Handy.')
 let units=0
 const modified=new Set<string>()
 const lines=items.map((raw):NativeDraftLine=>{
  if(!raw||typeof raw!=='object')throw Error('Producto inválido')
  const row=raw as Record<string,unknown>
  const plu=row.plu,quantity=row.quantity
  if(typeof plu!=='number'||!Number.isSafeInteger(plu)||plu<1||typeof quantity!=='number'||!Number.isSafeInteger(quantity)||quantity<1||quantity>20)throw Error('Producto o cantidad inválidos')
  const pack=plu===136?parsePackChoices(row.choices):undefined
  if(pack&&quantity!==1||!pack&&row.choices!==undefined)throw Error('Composición o cantidad de pack inválida')
  const portion=row.portion??'entero'
  if(portion!=='entero'&&portion!=='medio'&&!(portion==='jamon'&&plu===21))throw Error('Ración inválida')
  if(portion==='medio'&&!BDP_NATIVE_PORTIONS[plu])throw Error('Media ración no disponible')
  if(row.note!==undefined&&(typeof row.note!=='string'||row.note.length>250))throw Error('Comentario de producto inválido')
  const notes=splitHandyNotes(typeof row.note==='string'?row.note:'')
  if(row.extras!==undefined&&(!Array.isArray(row.extras)||row.extras.length>20))throw Error('Suplementos inválidos')
  const seen=new Set<number>()
  const extras=(Array.isArray(row.extras)?row.extras:[]).map((value:unknown):NativeDraftExtra=>{
   if(!value||typeof value!=='object')throw Error('Suplemento inválido')
   const e=value as Record<string,unknown>
   if(typeof e.plu!=='number'||!Number.isSafeInteger(e.plu)||!BDP_NATIVE_EXTRA_PRICES[e.plu]||e.plu===plu||seen.has(e.plu)||typeof e.quantity!=='number'||!Number.isSafeInteger(e.quantity)||e.quantity<1||e.quantity>20)throw Error('Suplemento inválido')
   if(bdpExtraPluForParent(e.plu,plu,portion)!==e.plu)throw Error('El suplemento no corresponde al formato del bocadillo. Revisa el suplemento antes de enviar.')
   seen.add(e.plu);return {plu:e.plu,quantity:e.quantity}
  }).sort((a,b)=>a.plu-b.plu)
  if(notes.length||extras.length){
   const key=plu+':'+portion
   if(quantity!==1||modified.has(key))throw Error('Handy: envía como máximo una unidad modificada por artículo y ración en cada comanda.')
   modified.add(key)
  }
  units+=quantity*(1+extras.reduce((n,e)=>n+e.quantity,0))
  if(pack&&portion!=='entero')throw Error('El Plato Marbella no admite media ración')
  return {plu,quantity,portion,notes,extras,...(pack?{pack}:{})}
 })
 for(const line of lines){if(modified.has(line.plu+':'+line.portion)&&lines.filter(x=>x.plu===line.plu&&x.portion===line.portion).reduce((n,x)=>n+x.quantity,0)>1)throw Error('Handy: no mezcles unidades idénticas con y sin modificaciones en el mismo envío. Envíalas por separado.')}
 if(units>20)throw Error('Máximo 20 unidades por comanda durante la fase inicial')
 return {lines,generalNote}
}
export const requiresNativeDraft=(draft:NativeDraft)=>!!draft.generalNote||draft.lines.some(x=>!!x.pack||!!BDP_NATIVE_PORTIONS[x.plu]||x.portion==='medio'||x.notes.length>0||x.extras.length>0||BDP_NATIVE_EXTRA_PRICES[x.plu]!==undefined)

// Direct native supplements/portions are verified separately from notes and packs.
export const supportsDirectSupplementDraft=(draft:NativeDraft)=>!draft.generalNote&&draft.lines.every(x=>!x.pack&&!x.notes.length)

// A separate signed agent capability is required for ordinary tables with comments.
export const DIRECT_MODIFIERS_CAPABILITY='[direct-modifiers-v1]'
export const supportsDirectModifierDraft=(draft:NativeDraft)=>!draft.lines.some(x=>x.pack)&&draft.lines.length>0&&(!!draft.generalNote||draft.lines.some(x=>x.notes.length>0))

export const supportsDirectPackDraft=(draft:NativeDraft)=>!draft.generalNote&&draft.lines.some(x=>!!x.pack)&&draft.lines.every(x=>!x.notes.length&&!x.extras.length)

export const supportsMixedDirectPackDraft=(draft:NativeDraft)=>draft.lines.some(x=>!!x.pack)&&draft.lines.every(x=>!x.pack||!x.extras.length)
