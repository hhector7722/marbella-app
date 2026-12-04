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
