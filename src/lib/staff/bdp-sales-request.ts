export const BDP_TICKET_PAGE_SIZE=7

/** Only today's operational sales are exposed by the Bdp server endpoint. */
export function bdpSalesRequest(fn: unknown, args: Record<string, unknown>, today: string) {
  const integer=(value:unknown,min:number,max:number,fallback:number)=>{
    if(value===undefined||value===null)return fallback
    if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)throw Error('Filtro de ventas inválido')
    return value
  }
  if(fn==='get_daily_sales_stats')return {fn,args:{target_date:today}}
  if(fn==='get_tickets_marbella_page')return {fn,args:{p_start_date:today,p_end_date:today,p_limit:Math.min(BDP_TICKET_PAGE_SIZE,integer(args.p_limit,1,200,BDP_TICKET_PAGE_SIZE)),p_offset:integer(args.p_offset,0,100000,0),p_start_time:null,p_end_time:null}}
  if(fn==='get_ventas_crossfilter'){
    const payment=args.p_payment??null
    if(payment!==null&&!['card','cash','pending','collections'].includes(String(payment)))throw Error('Filtro de ventas inválido')
    return {fn,args:{p_start_date:today,p_end_date:today,p_hour:args.p_hour==null?null:integer(args.p_hour,0,23,0),p_product_id:args.p_product_id==null?null:integer(args.p_product_id,1,999999,1),p_payment:payment,p_offset:integer(args.p_offset,0,100000,0),p_limit:Math.min(BDP_TICKET_PAGE_SIZE,integer(args.p_limit,1,200,BDP_TICKET_PAGE_SIZE))}}
  }
  if(fn==='get_ticket_lines'&&typeof args.p_numero_documento==='string'&&args.p_numero_documento.length>0&&args.p_numero_documento.length<=128)return {fn,args:{p_numero_documento:args.p_numero_documento}}
  throw Error('Consulta de ventas inválida')
}
