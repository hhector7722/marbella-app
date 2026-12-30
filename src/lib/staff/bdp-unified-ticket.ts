import {wrapKitchenTicket,formatKitchenTicketMeta,type TicketPrintLine,type KitchenPrinterId} from '../reservas/kitchen-ticket-layout.ts'

/** Preparación de una comanda unificada. Sin envío ni efectos secundarios.
 * Los destinos deben proceder de la asignación BDP verificada, no del nombre
 * del producto ni de una categoría visual. Solo líneas nuevas de la comanda.
 */
export type BdpPrintLine={
  destination:KitchenPrinterId
  name:string
  quantity:number
  comments:readonly string[]
  extras:readonly {name:string;quantity:number}[]
}
export type BdpPrintBatch={
  table:number
  date:string
  time:string
  generalNote:string
  lines:readonly BdpPrintLine[]
}
export function buildBdpUnifiedTickets(batch:BdpPrintBatch):{printerId:KitchenPrinterId;layout:TicketPrintLine[]}[]{
  if(!Number.isSafeInteger(batch.table)||batch.table<1||batch.table>9999)throw Error('Mesa inválida')
  if(!/^\d{2}\/\d{2}\/\d{4}$/.test(batch.date)||!/^\d{2}:\d{2}:\d{2}$/.test(batch.time))throw Error('Fecha u hora inválida')
  if(!batch.lines.length||batch.lines.length>20)throw Error('Comanda vacía o demasiado larga')
  if(batch.generalNote.length>120)throw Error('Observación demasiado larga')
  for(const line of batch.lines){
    if(!['kitchen','tpv1'].includes(line.destination)||!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>20||!line.name.trim())throw Error('Línea o destino BDP inválido')
    if(line.comments.length>10||line.extras.length>20||line.extras.some(e=>!e.name.trim()||!Number.isSafeInteger(e.quantity)||e.quantity<1||e.quantity>20))throw Error('Modificadores inválidos')
  }
  return (['tpv1','kitchen'] as const).flatMap(printerId=>{
    const items=batch.lines.filter(l=>l.destination===printerId)
    if(!items.length)return []
    const layout:TicketPrintLine[]=[
      {kind:'text',text:String(batch.table).padStart(3,'0'),align:'center',bold:true,doubleHeight:true},
      {kind:'meta',text:formatKitchenTicketMeta(batch.date,batch.time,null)},
      {kind:'rule',text:''},
    ]
    if(batch.generalNote.trim()){
      layout.push({kind:'text',text:'OBSERVACIONES GENERALES',bold:true})
      for(const text of wrapKitchenTicket(batch.generalNote,42))layout.push({kind:'text',text})
      layout.push({kind:'rule',text:''})
    }
    for(const item of items){
      const names=wrapKitchenTicket(item.name,34)
      layout.push({kind:'item',text:names[0],quantity:item.quantity})
      for(const text of names.slice(1))layout.push({kind:'text',text:'    '+text})
      for(const note of item.comments)for(const text of wrapKitchenTicket(note,36))layout.push({kind:'text',text:'    '+text})
      for(const extra of item.extras)for(const text of wrapKitchenTicket('+ '+extra.quantity+' '+extra.name,36))layout.push({kind:'text',text:'    '+text})
    }
    layout.push({kind:'text',text:''},{kind:'text',text:''})
    return [{printerId,layout}]
  })
}
