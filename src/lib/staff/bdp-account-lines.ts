export type BdpAccountLine={id:number;plu:number;name:string;quantity:number;total:number;printed:boolean;details:string[]}
export type BdpAccountGroup={line:BdpAccountLine;lines:BdpAccountLine[];ids:number[];quantity:number;total:number}

/** Group only confirmed BDP lines with identical native name, price and modifiers.
 * Keep actual native line IDs for operations; pending drafts never enter this function.
 */
export function groupBdpAccountLines(lines:readonly BdpAccountLine[]):BdpAccountGroup[]{
 const groups:BdpAccountGroup[]=[]
 const equivalent=new Map<string,BdpAccountGroup>()
 for(const line of lines){
   const key=line.quantity>0?JSON.stringify([line.plu,line.name,Math.round(line.total*100)/line.quantity,line.details]):null
   const existing=key===null?undefined:equivalent.get(key)
   if(existing){
     existing.lines.push(line);existing.ids.push(line.id)
     existing.quantity+=line.quantity;existing.total=Math.round((existing.total+line.total)*100)/100
   }else{
     const group={line,lines:[line],ids:[line.id],quantity:line.quantity,total:line.total}
     groups.push(group)
     if(key!==null)equivalent.set(key,group)
   }
 }
 return groups
}

// Native bocadillo portions use 1/2. or ENT. in BDP. Only the display
// label is normalized; native grouping and operations keep the original name.
export function isBdpAccountSandwich(plu:number):boolean{
 return (plu>=79&&plu<=84&&plu!==82)||(plu>=94&&plu<=104)
}
export function bdpAccountDisplayName(plu:number,name:string,portion?:'entero'|'medio'|'jamon'):string{
 if(!isBdpAccountSandwich(plu))return name
 const half=portion==='medio'||(portion===undefined&&/^\s*1\s*\/\s*2(?:[.\s]|$)/.test(name))
 const clean=name.replace(/^\s*(?:1\s*\/\s*2[.\s]*|ENT(?:ERO)?[.\s]+)\s*/i,'').trim()
 return half?'1/2 '+clean:clean
}
