import {NextResponse} from 'next/server'
import {createClient as createAdminClient} from '@supabase/supabase-js'
import {createClient} from '@/utils/supabase/server'
import {resolveBdpAccess} from '@/lib/staff/bdp-access-server'
import {bdpAccessMessage} from '@/lib/staff/bdp-access-policy'
import {bdpSalesRequest} from '@/lib/staff/bdp-sales-request'
import {formatYmdInMadrid} from '@/lib/madrid-date-bounds'
export const dynamic='force-dynamic'
const response=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}})
export async function POST(req:Request){
  try{
    const access=await resolveBdpAccess(await createClient())
    if(!access.user)return response({error:'No autorizado'},401)
    if(access.reason)return response({error:bdpAccessMessage(access.reason)},403)
    const input=await req.json()
    if(!input||typeof input!=='object'||!input.args||typeof input.args!=='object'||Array.isArray(input.args))return response({error:'Consulta inválida'},400)
    const today=formatYmdInMadrid(new Date())
    let query:ReturnType<typeof bdpSalesRequest>
    try{query=bdpSalesRequest(input.fn,input.args,today)}catch{return response({error:'Consulta inválida'},400)}
    const database=createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{autoRefreshToken:false,persistSession:false}})
    if(query.fn==='get_ticket_lines'){
      const ticket=await database.from('tickets_marbella').select('numero_documento').eq('numero_documento',query.args.p_numero_documento).eq('fecha',today).maybeSingle()
      if(ticket.error)throw ticket.error
      if(!ticket.data)return response({error:'El ticket no pertenece al día actual'},403)
    }
    const {data,error}=await database.rpc(query.fn,query.args)
    if(error)throw error
    return response({data})
  }catch(e){console.error('BDP daily sales',e);return response({error:'No se pudieron consultar las ventas del día'},503)}
}
