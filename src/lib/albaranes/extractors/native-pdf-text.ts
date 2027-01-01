import PDFParser from 'pdf2json'

type TextItem = {x:number;y:number;R:Array<{T:string}>}
type Parsed = {Pages:Array<{Texts:TextItem[]}>}

/** Bounded, read-only native text extraction in the existing Node runtime.
 * Preserve page breaks and group text by baseline, not extractor item order.
 */
export async function nativePdfLayout(bytes:Buffer):Promise<string> {
  if(bytes.length>10*1024*1024 || bytes.subarray(0,5).toString('ascii')!=='%PDF-')
    throw Error('native_pdf_invalid')
  const parsed=await new Promise<Parsed>((resolve,reject)=>{
    const parser=new PDFParser(null,false)
    parser.on('pdfParser_dataReady',data=>resolve(data as unknown as Parsed))
    parser.on('pdfParser_dataError',()=>reject(Error('native_pdf_parse_failed')))
    parser.parseBuffer(bytes)
  })
  if(!Array.isArray(parsed.Pages)||!parsed.Pages.length||parsed.Pages.length>50)throw Error('native_pdf_pages')
  const pages=parsed.Pages.map(page=>{
    const tokens=(page.Texts??[]).map(t=>({x:t.x,y:t.y,text:t.R.map(r=>{
      try{return decodeURIComponent(r.T)}catch{return r.T}
    }).join('').trim()})).filter(t=>t.text&&Number.isFinite(t.x)&&Number.isFinite(t.y)).sort((a,b)=>a.y-b.y||a.x-b.x)
    const lines:Array<{y:number;tokens:typeof tokens}>=[]
    for(const t of tokens){
      const last=lines.at(-1)
      if(last&&Math.abs(t.y-last.y)<=0.15)last.tokens.push(t)
      else lines.push({y:t.y,tokens:[t]})
    }
    return lines.map(l=>l.tokens.sort((a,b)=>a.x-b.x).map(t=>t.text).join(' ')).join('\n')
  })
  const result=pages.join('\f')
  if(!result.trim()||result.length>2000000)throw Error('native_pdf_text_size')
  return result
}
