import {NextResponse} from 'next/server'
import {createClient} from '@supabase/supabase-js'
import {parseTpv2AgentAction,tpv2Enabled,validTpv2Signature} from '@/lib/staff/bdp-tpv2-panel'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const TPV2_PUBLIC_KEY = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAYeDDcK7GGjb2S2EJlgXYSC0xAv8XxgLWDJ3pphQK0Vg=\n-----END PUBLIC KEY-----'
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}})
export async function POST(req:Request) {
  if(!tpv2Enabled())return reply({error:'TPV2 no habilitado'},503)
  try {
    const raw=await req.text()
    if(raw.length>1024 || !validTpv2Signature(req,raw,TPV2_PUBLIC_KEY))return reply({error:'No autorizado'},401)
    const p=parseTpv2AgentAction(JSON.parse(raw))
    if(!p) return reply({error:'Acción no válida'},400)
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{autoRefreshToken:false,persistSession:false}})
    if(p.action==='poll'){
      const {data,error}=await db.rpc('bdp_tpv2_panel_poll',{p_ready:p.ready})
      if(error)throw error
      const found=data?.[0]
      return reply({job:found?{id:found.id,clientCode:found.client_code,clientName:found.client_name,table:found.table_number,pager:found.pager}:null})
    }
    const {data,error}=await db.from('bdp_tpv2_panel_jobs').update({status:p.status,finished_at:new Date().toISOString()})
      .eq('id',p.id).eq('status','executing').select('id').maybeSingle()
    if(error)throw error
    if(data)return reply({ok:true})
    const previous=await db.from('bdp_tpv2_panel_jobs').select('status').eq('id',p.id).maybeSingle()
    if(previous.error)throw previous.error
    return previous.data?.status===p.status?reply({ok:true}):reply({error:'Estado incompatible'},409)
  }catch{return reply({error:'No se pudo procesar la petición'},503)}
}
