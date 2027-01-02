import PDFParser from 'pdf2json'
type TextItem={x:number;y:number;w:number;R:Array<{T:string}>}
type Parsed={Pages:Array<{Width:number;Height:number;Texts:TextItem[]}>}
export type NativeGlyph={x:number;y:number;w:number;text:string}
export type NativeRow={y:number;items:NativeGlyph[]}
export type NativePage={width:number;height:number;rows:NativeRow[]}
/** Coordinate-preserving extraction for known layouts whose PDF encodes each glyph separately. */
export async function nativePdfPages(bytes:Buffer):Promise<NativePage[]>{
 if(bytes.length>10*1024*1024||bytes.subarray(0,5).toString('ascii')!=='%PDF-')throw Error('native_pdf_invalid')
 const parsed=await new Promise<Parsed>((ok,err)=>{const p=new PDFParser(null,false);p.on('pdfParser_dataReady',d=>ok(d as unknown as Parsed));p.on('pdfParser_dataError',()=>err(Error('native_pdf_parse_failed')));p.parseBuffer(bytes)})
 if(!Array.isArray(parsed.Pages)||!parsed.Pages.length||parsed.Pages.length>50)throw Error('native_pdf_pages')
 return parsed.Pages.map(p=>{
  const tokens=(p.Texts??[]).map(t=>({x:t.x,y:t.y,w:t.w,text:t.R.map(r=>{try{return decodeURIComponent(r.T)}catch{return r.T}}).join('')}))
   .filter(t=>t.text&&Number.isFinite(t.x)&&Number.isFinite(t.y)&&Number.isFinite(t.w)).sort((a,b)=>a.y-b.y||a.x-b.x)
  if(tokens.length>100000)throw Error('native_pdf_glyph_limit')
  const rows:NativeRow[]=[]
  for(const t of tokens){const last=rows.at(-1);if(last&&Math.abs(t.y-last.y)<=.15)last.items.push(t);else rows.push({y:t.y,items:[t]})}
  for(const row of rows)row.items.sort((a,b)=>a.x-b.x)
  return {width:p.Width,height:p.Height,rows}
 })
}
export function glyphCell(row:NativeRow,min=0,max=Infinity):string{
 return row.items.filter(t=>t.x>=min&&t.x<max).map(t=>t.text.replace(/^\s+([^\s])\s+$/,'$1')).join('').trim()
}
