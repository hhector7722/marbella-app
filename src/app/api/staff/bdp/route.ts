import { parseCustomerPriceSnapshot, customerArticlePrice } from '@/lib/staff/bdp-customer-pricing'
import { bdpCustomerTable, bdpDirectoryFresh, canPrepareDirectoryCustomer, parseBdpCustomerDirectory } from '@/lib/staff/bdp-customer-directory'
import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { DIRECT_MODIFIERS_CAPABILITY, supportsDirectModifierDraft, NATIVE_THIRD_CAPABILITY, BDP_NATIVE_PORTIONS, BDP_PACK_OPTIONS, BDP_EXTRA_HALF_PLU, bdpExtraWholePlu, isBdpHalfExtra, nativeBasePrice, parseNativeDraft, requiresNativeDraft, supportsDirectPackDraft, supportsMixedDirectPackDraft, supportsDirectSupplementDraft } from '@/lib/staff/bdp-native-order'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { createClient } from '@/utils/supabase/server'
import { resolveBdpAccess } from '@/lib/staff/bdp-access-server'
import { readBdpTableOpenings } from '@/lib/staff/bdp-floorplan-status'
import { bdpAccessMessage, canBdpOperation } from '@/lib/staff/bdp-access-policy'
import { loadEventCartaMenu } from '@/lib/load-event-carta-menu'
import { BDP_MARBELLA_PLU, BDP_MARBELLA_SLOTS, type BdpMarbellaConfig, type MobileCategory } from '@/lib/staff/bdp-mobile-catalog'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const HABITUAL_ORDER='[habitual-pricing-v1]'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function response(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}
function db() {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY
  if(!url || !key) throw new Error('BDP queue backend not configured')
  return createAdminClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}})
}
async function authorize() {
  return resolveBdpAccess(await createClient())
}
function isFresh(state: {ready?:boolean;checked_at?:string;detail?:string|null}|null) {
  const age=Date.now()-Date.parse(state?.checked_at??'')
  return state?.ready===true && state.detail?.split(/\s+/).includes('[direct-only-v1]')===true && Number.isFinite(age) && age>=-5000 && age<15000
}
function tableCapabilities(state: {ready?:boolean;checked_at?:string;detail?:string|null}|null, owner: boolean) {
  const ready=isFresh(state)
  const detail=state?.detail??''
  const manageReady=ready&&detail.includes('[direct-manage-v1]')
  return {
    inspectReady:manageReady||(ready&&detail.includes('[direct-local-v1]')),
    manageReady,
    cancelProductReady: manageReady && detail.split(/\s+/).includes('[direct-cancel-product-v1]'),
    cancelLinePilotReady: ready && detail.split(/\s+/).includes('[direct-cancel-line-pilot-v1]'),
    tableOpsReady:manageReady&&detail.includes('[direct-table-ops-v1]'),
  }
}
type InputLine={plu:number;quantity:number;requestHash?:string;native?:number}
// Read-only snapshot of Tpv_ComentariosPerfil and Articulos.Codigo_Perfil_Comentario, 2026-11-30.
// These suggestions are drafts; they are not yet sent to Handy.
const commentProfile1=["Sense tomaquet","Sense formatge","Sense pebrot","Sense olives","Sense salsa","Para llevar","x emportar","Salsa a part","Amb tomaquet","Extra Salsa brava","Per emportar","Sense gel","Amb gel","Calent","Descafeinat","En got","Curt","Llarg","Sense got / copa","No fer","Amb llimona","Avena","Amg got","Natural","Fred","Poc fet","Punt menys","Punt mes","Molt fet","Sense llimona","Per compartir","Formatge rallat","Sense sal","Sense amanir","Dos gots","Compte taula"]
const commentProfile3=["Amb tomaquet","Extra Salsa brava","Formatge rallat","Molt fet","Punt mes","Punt menys","Poc fet","Salsa a part","Sense amanir","Sense formatge","Sense olives","Sense pebrot","Sense sal","Sense salsa","Para llevar","Sense tomaquet"]
const commentProfile1Ids=new Set([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,92,94,95,96,97,98,99,100,101,102,103,104,114,115,116,117,118,119,120,121,122,123,124,125,126,127,128,129,132,133,134,136,137,138,139,140,141,142,143,144,145,146,147,148,149,150,151,152,153,154,155,156,157,158,159,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,180,181,184,185,186,187,189,190,191,199,200,201,202,203,204])
const commentProfile3Ids=new Set([207,208,210,215])
const generalCommentOptions=['Per Emportar','Salsa a part','Sense salsa']
type CatalogLine={id:number;nombre:string;precio_base:number;departamento_id:number|null}
async function customerPricing(database:ReturnType<typeof db>,code:number){
  const {data,error}=await database.from('bdp_customer_directory').select('clients,captured_at,price_snapshot,prices_captured_at').eq('id',true).maybeSingle()
  if(error||!bdpDirectoryFresh(data?.captured_at,Date.now())||!bdpDirectoryFresh(data?.prices_captured_at,Date.now()))return null
  const client=parseBdpCustomerDirectory(data?.clients)?.find(entry=>entry.code===code&&canPrepareDirectoryCustomer(entry))
  const prices=parseCustomerPriceSnapshot(data?.price_snapshot)
  const tier=prices?.customers[code]
  if(!client||!prices||!tier)return null
  const revision=createHash('sha256').update(JSON.stringify([tier,prices.products])).digest('hex')
  return {client,prices,tier,revision}
}
type CustomerPricing=NonNullable<Awaited<ReturnType<typeof customerPricing>>>
async function freshToastPrices(database:ReturnType<typeof db>){
  const {data,error}=await database.from('bdp_customer_directory').select('price_snapshot,prices_captured_at').eq('id',true).maybeSingle()
  if(error||!bdpDirectoryFresh(data?.prices_captured_at,Date.now()))return null
  return parseCustomerPriceSnapshot(data?.price_snapshot)
}
async function catalog(database:ReturnType<typeof db>,profile?:CustomerPricing) {
  // The visual catalogue and the BDP articles are independent reads.
  const [a,config,carta,toastPrices]=await Promise.all([
    database.from('bdp_articulos').select('id,nombre,precio_base,departamento_id').eq('archivado_en_bdp',false).gt('id',0).order('nombre'),
    database.from('bdp_mobile_catalog').select('revision,categories').eq('id','principal').single(),
    loadEventCartaMenu(database,[]).catch(()=>null),
    profile?Promise.resolve(profile.prices):freshToastPrices(database),
  ])
  if(a.error||config.error||!config.data) throw new Error('BDP catalog unavailable')
  // Read the exact same image catalogue as /pedido; BDP still owns PLUs and prices.
  const menu=carta?.ok?carta.data:null
  const rows=menu?.items??[]
  const byPlu=new Map(rows.map(row=>[row.articulo_id,row]))
  const articles=(a.data??[]) as CatalogLine[]
  const articlesById=new Map(articles.map(p=>[p.id,p]))
  const products=articles.map(p=>{
    const canonical=bdpExtraWholePlu(p.id)
    const row=byPlu.get(canonical)??byPlu.get(p.id)
    // Same product photo as Bacon queso, without changing the identity of Bacon amb tomàquet.
    const photoRow=p.id===84?byPlu.get(79):row
    const halfPlu=BDP_EXTRA_HALF_PLU[p.id]
    const halfArticle=halfPlu?articlesById.get(halfPlu):undefined
    const name=p.id===21?'Tostadas':row?.carta_nombre_es?.trim()||row?.carta_nombre||articlesById.get(canonical)?.nombre||p.nombre
    const toastPrice=(portion:boolean|'jamon')=>p.id===21&&toastPrices?customerArticlePrice(toastPrices,profile?.tier??1,21,portion):null
    return {...p,precio_base:toastPrice(false)??(profile?(customerArticlePrice(profile.prices,profile.tier,p.id)??0):nativeBasePrice(p.id,Number(p.precio_base))),display_name:isBdpHalfExtra(p.id)?name+' · Medio':name,photo_url:photoRow?.photo_url??row?.photo_url??null,carta_photo_scale:photoRow?.carta_photo_scale??row?.carta_photo_scale??null,
      category_parent_name:row?.category_parent_name??null,sort_order:row?.sort_order??null,
      jamon_price:toastPrice('jamon'),medio_price:toastPrice(true)??(profile?(halfArticle?customerArticlePrice(profile.prices,profile.tier,halfArticle.id):BDP_NATIVE_PORTIONS[p.id]?customerArticlePrice(profile.prices,profile.tier,p.id,true):null):halfArticle?nativeBasePrice(halfArticle.id,Number(halfArticle.precio_base)):(BDP_NATIVE_PORTIONS[p.id]?.halfPrice??null)),commentOptions:commentProfile1Ids.has(p.id)?commentProfile1:commentProfile3Ids.has(p.id)?commentProfile3:[]}
  })
  const categories=(config.data.categories as MobileCategory[]).map(category=>{
    const ids=[...category.products,...(config.data.categories as MobileCategory[]).filter(x=>x.parentId===category.id).flatMap(x=>x.products)]
    const ownPhoto=ids.map(id=>products.find(p=>p.id===id)?.photo_url).find(Boolean)
    return {...category,coverPhotoUrl:(category.sourceId?menu?.categoryCoverById[category.sourceId]:null)??ownPhoto??null,
      coverPhotoScale:category.sourceId?menu?.categoryCoverScaleById[category.sourceId]??'m':'m'}
  })
  // Pack 1 is the real BDP definition. The online menu only supplies images and names.
  const available=new Set(products.map(p=>p.id))
  const options={
    entrante:BDP_PACK_OPTIONS.entrante.filter(id=>available.has(id)),
    principal:BDP_PACK_OPTIONS.principal.filter(id=>available.has(id)),
    guarnicion:BDP_PACK_OPTIONS.guarnicion.filter(id=>available.has(id)),
  }
  const platoMarbella:BdpMarbellaConfig|null=available.has(BDP_MARBELLA_PLU)&&BDP_MARBELLA_SLOTS.every(slot=>options[slot].length>0)
    ?{launcherId:BDP_MARBELLA_PLU,options,componentIds:[...new Set(Object.values(options).flat().filter(id=>Number(products.find(p=>p.id===id)?.precio_base)===0))]}
    :null
  return {products,categories,revision:config.data.revision,platoMarbella,generalCommentOptions,...(profile?{habitualPriceRevision:profile.revision}:{})}
}
export async function GET(req:Request) {
  try {
    const {user,reason,owner}=await authorize()
    if(!user) return response({error:'No autorizado'},401)
    const database=db()
    const params=new URL(req.url).searchParams
    if(params.get('catalog')==='1'&&!params.has('requestKey')){
      const code=params.get('cliente')
      if(code===null)return response(await catalog(database))
      if(!owner||!bdpCustomerTable(Number(code)))return response({error:'Cliente no válido'},400)
      const profile=await customerPricing(database,Number(code))
      if(!profile)return response({error:'La tarifa del cliente no está disponible en BDP.'},503)
      return response(await catalog(database,profile))
    }
    if(params.get('tables')==='1'&&!params.has('requestKey')) {
      const {data,error}=await database.from('estado_sala').select('radiografia_completa,ultima_actualizacion').eq('id',1).maybeSingle()
      if(error||!data?.ultima_actualizacion||!Array.isArray(data.radiografia_completa)) {
        return response({error:'Estado de mesas no disponible'},503)
      }
      return response({openings:readBdpTableOpenings(data.radiografia_completa),now:Date.now(),operationAllowed:reason===null})
    }
    const key=params.get('requestKey')
    if(key && !UUID.test(key))return response({error:'Petición inválida'},400)
    const tableParam=params.get('mesa')
    if(tableParam!==null&&!/^[1-9][0-9]{0,3}$/.test(tableParam))return response({error:'Mesa inválida'},400)
    const pending=()=>database.from('bdp_handy_jobs').select('id,status,table_number').in('status',['queued','executing','uncertain'])
    const [state,active,job,tableActive]=await Promise.all([
      database.from('bdp_handy_agent_state').select('*').eq('id',true).maybeSingle(),
      pending().order('status',{ascending:false}).order('created_at').limit(1).maybeSingle(),
      key ? database.from('bdp_handy_jobs').select('id,status,table_number,result,items').eq('request_key',key).eq('created_by',user.id).maybeSingle() : Promise.resolve({data:null,error:null}),
      tableParam!==null?pending().eq('table_number',Number(tableParam)).limit(1).maybeSingle():Promise.resolve({data:null,error:null}),
    ])
    if(state.error||active.error||job.error||tableActive.error)throw new Error('BDP queue unavailable')
    const data={operationAllowed:reason===null,operationMessage:reason?bdpAccessMessage(reason):null,ready:isFresh(state.data),nativeReady:isFresh(state.data)&&String(state.data?.detail??'').includes('[direct-native-v2]'),thirdPortionReady:isFresh(state.data)&&String(state.data?.detail??'').includes(NATIVE_THIRD_CAPABILITY),supplementsReady:isFresh(state.data)&&String(state.data?.detail??'').includes('[direct-supplements-v1]'),modifiersReady:isFresh(state.data)&&String(state.data?.detail??'').split(/\s+/).includes(DIRECT_MODIFIERS_CAPABILITY),packReady:isFresh(state.data)&&String(state.data?.detail??'').includes('[direct-pack-v1]'),habitualOrderReady:isFresh(state.data)&&String(state.data?.detail??'').includes(HABITUAL_ORDER),packMixReady:isFresh(state.data)&&String(state.data?.detail??'').includes('[direct-pack-mix-v1]'),...tableCapabilities(state.data,owner),detail:state.data?.detail??'TPV1 sin conexión directa',active:active.data,tableActive:tableActive.data,queueMultiple:state.data?.multi_order_queue===true,job:job.data}
    if(key||new URL(req.url).searchParams.get('status')==='1') return response(data)
    return response({...data,...await catalog(database)})
  } catch(e) {
    console.error('BDP GET',e)
    return response({error:'No se pudo consultar BDP'},503)
  }
}

async function management(input:Record<string,unknown>,userId:string,owner:boolean) {
  const operation=input.operation
  if(!['inspect','cancel-line','cancel-all','cancel-product','change-quantity','transfer-line','print-account'].includes(String(operation))||typeof input.requestKey!=='string'||!UUID.test(input.requestKey)||typeof input.tableNumber!=='number'||!Number.isSafeInteger(input.tableNumber)||input.tableNumber<1||input.tableNumber>9999)return response({error:'Operación de mesa inválida'},400)
  const cancelling=operation==='cancel-line'||operation==='cancel-all'||operation==='cancel-product'
  const lineAction=operation==='cancel-line'||operation==='change-quantity'||operation==='transfer-line'
  const extended=operation==='change-quantity'||operation==='transfer-line'||operation==='print-account'
  if(operation!=='inspect'&&(typeof input.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(input.fingerprint)))return response({error:'Cuenta desactualizada'},400)
  if(cancelling&&!['Error','Proba'].includes(String(input.reason)))return response({error:'Motivo inválido'},400)
  if(lineAction&&(typeof input.lineId!=='number'||!Number.isSafeInteger(input.lineId)||input.lineId<1))return response({error:'Línea inválida'},400)
  let lineIds: number[] | undefined
  if(operation==='cancel-product') {
    if(!Array.isArray(input.lineIds)||input.lineIds.length<2||input.lineIds.length>30
       ||input.lineIds.some(id=>typeof id!=='number'||!Number.isSafeInteger(id)||id<1)
       ||new Set(input.lineIds).size!==input.lineIds.length)return response({error:'Líneas de producto inválidas'},400)
    lineIds=[...input.lineIds].sort((a,b)=>a-b)
  }
  if(operation==='change-quantity'&&(input.delta!==1&&input.delta!==-1||typeof input.printChange!=='boolean'))return response({error:'Cambio de cantidad inválido'},400)
  if(operation==='transfer-line'&&(typeof input.destination!=='number'||!Number.isSafeInteger(input.destination)||input.destination<1||input.destination>9999||input.destination===input.tableNumber||typeof input.destinationFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(input.destinationFingerprint)))return response({error:'Destino inválido'},400)
  const payload={native:3,operation,...(operation!=='inspect'?{fingerprint:input.fingerprint}:{}),...(cancelling?{reason:input.reason}:{}),...(lineAction?{lineId:input.lineId}:{}),...(lineIds?{lineIds}:{}),...(operation==='change-quantity'?{delta:input.delta,printChange:input.printChange}:{}),...(operation==='transfer-line'?{destination:input.destination,destinationFingerprint:input.destinationFingerprint}:{})}
  const hash=createHash('sha256').update(JSON.stringify({table:input.tableNumber,payload})).digest('hex')
  const database=db()
  const lookup=()=>database.from('bdp_handy_jobs').select('id,status,table_number,result,items').eq('request_key',input.requestKey).eq('created_by',userId).maybeSingle()
  const existing=await lookup()
  if(existing.error)throw existing.error
  if(existing.data)return existing.data.table_number===input.tableNumber&&existing.data.items?.[0]?.requestHash===hash?response({job:existing.data}):response({error:'Identificador de operación ya utilizado'},409)
  const state=await database.from('bdp_handy_agent_state').select('ready,checked_at,detail').eq('id',true).maybeSingle()
  if(state.error)throw state.error
  const capabilities=tableCapabilities(state.data,owner)
  const pilotAllowed = capabilities.cancelLinePilotReady && operation === 'cancel-line' && input.tableNumber === 11 && input.reason === 'Proba'
  if(operation==='inspect'?!capabilities.inspectReady:!(capabilities.manageReady || pilotAllowed))return response({error:'TPV1 no admite esta operación de mesa por vía directa',code:'BDP_DIRECT_UNAVAILABLE'},503)
  if(operation==='cancel-product'&&!capabilities.cancelProductReady)return response({error:'TPV1 no admite anular el producto agrupado',code:'BDP_DIRECT_UNAVAILABLE'},503)
  if(extended&&!capabilities.tableOpsReady)return response({error:'Agente de operaciones ampliadas no disponible',code:'BDP_DIRECT_UNAVAILABLE'},503)
  const {data,error}=await database.from('bdp_handy_jobs').insert({request_key:input.requestKey,created_by:userId,table_number:input.tableNumber,items:[{...payload,requestHash:hash}]}).select('id,status,table_number,result,items').single()
  if(error?.code==='23505'){
    const retry=await lookup()
    if(retry.data?.table_number===input.tableNumber&&retry.data.items?.[0]?.requestHash===hash)return response({job:retry.data})
    return response({error:'Otra operación ocupa el ejecutor. No se ha registrado esta petición.',code:'BDP_QUEUE_BUSY'},409)
  }
  if(error||!data)throw error??Error('Management queue unavailable')
  return response({job:data},202)
}
export async function POST(req:Request) {
  try {
    const {user,reason,owner}=await authorize()
    if(!user)return response({error:'No autorizado'},401)
    const input=await req.json() as Record<string,unknown>
    if(reason&&!canBdpOperation(reason,input.operation))return response({error:bdpAccessMessage(reason),code:'BDP_CLOCK_REQUIRED'},403)
    if(input.operation!==undefined)return await management(input,user.id,owner)
    if(typeof input.requestKey!=='string'||!UUID.test(input.requestKey)||typeof input.tableNumber!=='number'||!Number.isSafeInteger(input.tableNumber)||input.tableNumber<1||input.tableNumber>9999||!Array.isArray(input.items)||!input.items.length||input.items.length>20)return response({error:'Comanda inválida'},400)
    let draft:ReturnType<typeof parseNativeDraft>
    try{draft=parseNativeDraft(input.items,input.generalNote)}catch(e){return response({error:e instanceof Error?e.message:'Comanda inválida'},400)}
    const clientOrder=input.habitualClientCode!==undefined
    const code=input.habitualClientCode
    if(clientOrder&&(!owner||typeof code!=='number'||bdpCustomerTable(code)!==input.tableNumber))return response({error:'Cliente o mesa fija no válidos.'},400)
    const native=clientOrder||requiresNativeDraft(draft)
    const requestHash=createHash('sha256').update(JSON.stringify({table:input.tableNumber,draft,...(clientOrder?{habitualClientCode:code}:{})})).digest('hex')
    const lines=new Map<number,number>()
    for(const row of draft.lines)lines.set(row.plu,(lines.get(row.plu)??0)+row.quantity)
    const sameRequest=(old:unknown,table:unknown)=>{
      if(table!==input.tableNumber||!Array.isArray(old))return false
      if(native)return old.length>0&&old[0]?.native===2&&old[0]?.requestHash===requestHash
      return old.length===lines.size&&old.every((x:InputLine)=>!x.native&&lines.get(x.plu)===x.quantity)
    }
    const database=db()
    const existing=await database.from('bdp_handy_jobs').select('id,status,table_number,items,result').eq('request_key',input.requestKey).eq('created_by',user.id).maybeSingle()
    if(existing.error)throw existing.error
    if(existing.data) {
      if(!sameRequest(existing.data.items,existing.data.table_number))return response({error:'Esta petición ya está asociada a otra comanda'},409)
      return response({job:existing.data})
    }
    const ids=[...new Set([...lines.keys(),...draft.lines.flatMap(x=>x.extras.map(e=>e.plu))])]
    const [plan,state,products]=await Promise.all([
      database.from('staff_floorplans').select('published').eq('id','principal').maybeSingle(),
      database.from('bdp_handy_agent_state').select('ready,checked_at,detail').eq('id',true).maybeSingle(),
      database.from('bdp_articulos').select('id,nombre,precio_base').eq('archivado_en_bdp',false).in('id',ids).gt('precio_base',0),
    ])
    if(plan.error||state.error||products.error)throw new Error('BDP preflight unavailable')
    const published=plan.data?.published as {tables?:{number?:number}[]}|null
    if(!Array.isArray(published?.tables))return response({error:'Plano no publicado'},400)
    if(!published.tables.some(t=>t.number===input.tableNumber)&&input.tableNumber>999)return response({error:'Número fuera del rango configurado en BDP'},400)
    if(!isFresh(state.data))return response({error:'El agente directo de TPV1 no está disponible. No se ha enviado la comanda.',code:'BDP_DIRECT_UNAVAILABLE'},503)
    const capabilities=String(state.data?.detail??'')
    let habitual:{code:number;name:string;tier:number}|undefined
    let profile:CustomerPricing|null=null
    if(clientOrder){
      if(!capabilities.includes(HABITUAL_ORDER))return response({error:'El envío a mesas de clientes aún no está disponible en TPV1.',code:'BDP_DIRECT_UNAVAILABLE'},503)
      profile=await customerPricing(database,Number(code))
      if(!profile)return response({error:'La tarifa del cliente no está disponible en BDP.',code:'BDP_DIRECT_UNAVAILABLE'},503)
      if(profile.revision!==input.habitualPriceRevision)return response({error:'Cambió la tarifa de BDP. Vuelve a revisar los precios antes de enviar.',code:'BDP_PRICE_CHANGED'},409)
      habitual={code:profile.client.code,name:profile.client.name,tier:profile.tier}
    }
    const needsThird=draft.lines.some(x=>x.portion==='jamon')
    if(needsThird&&!capabilities.includes(NATIVE_THIRD_CAPABILITY))return response({error:'La variante de jamón todavía no está habilitada en TPV1.',code:'BDP_DIRECT_UNAVAILABLE'},503)
    const toastPrices=draft.lines.some(x=>x.plu===21)?profile?.prices??await freshToastPrices(database):null
    if(needsThird&&(!toastPrices||!(Number(customerArticlePrice(toastPrices,profile?.tier??1,21,'jamon'))>0)))return response({error:'Precio de jamón no disponible en BDP. Actualiza la carta.',code:'BDP_PRICE_CHANGED'},409)
    const hasPack=draft.lines.some(x=>x.pack)
    if(hasPack&&!capabilities.includes('[direct-pack-v1]'))return response({error:'TPV1 no admite este pack por vía directa.',code:'BDP_DIRECT_UNAVAILABLE'},503)
    if(hasPack&&!supportsMixedDirectPackDraft(draft))return response({error:'Selecciona los suplementos en su producto, no dentro del Plato Marbella.'},400)
    if(hasPack&&!supportsDirectPackDraft(draft)&&!capabilities.includes('[direct-pack-mix-v1]'))return response({error:'El TPV todavía no admite este envío combinado.',code:'BDP_DIRECT_UNAVAILABLE'},503)
    if(native&&!clientOrder&&!hasPack&&!capabilities.includes('[direct-native-v2]')&&!(supportsDirectSupplementDraft(draft)&&capabilities.includes('[direct-supplements-v1]'))&&!(supportsDirectModifierDraft(draft)&&capabilities.split(/\s+/).includes(DIRECT_MODIFIERS_CAPABILITY)))return response({error:'TPV1 no admite esta combinación por vía directa.',code:'BDP_DIRECT_UNAVAILABLE'},503)
    const componentIds=[...new Set(draft.lines.flatMap(x=>(x.pack??[]).map(e=>e.plu)))]
    const components=componentIds.length?await database.from('bdp_articulos').select('id,nombre').eq('archivado_en_bdp',false).in('id',componentIds):{data:[],error:null}
    if(components.error)throw components.error
    const byComponent=new Map((components.data??[]).map(p=>[p.id,p.nombre]))
    if(componentIds.some(id=>!byComponent.has(id)))return response({error:'Componente del pack no disponible'},400)
    const byId=new Map((products.data??[]).map(p=>[p.id,p]))
    if(ids.some(id=>!byId.has(id)))return response({error:'Uno de los productos no está disponible'},400)
    const validPrice=(p:number)=>Number.isFinite(p)&&p>0
    const toastPrice=(plu:number,portion:boolean|'jamon')=>plu===21&&toastPrices?customerArticlePrice(toastPrices,profile?.tier??1,plu,portion):null
    const basePrice=(plu:number)=>toastPrice(plu,false)??(profile?(customerArticlePrice(profile.prices,profile.tier,plu)??NaN):nativeBasePrice(plu,Number(byId.get(plu)?.precio_base)))
    const halfPrice=(plu:number)=>toastPrice(plu,true)??(profile?(customerArticlePrice(profile.prices,profile.tier,plu,true)??NaN):BDP_NATIVE_PORTIONS[plu]?.halfPrice)
    if(draft.lines.some(line=>line.portion==='medio'&&!validPrice(halfPrice(line.plu))))return response({error:'Precio de media ración no disponible en BDP.'},400)
    if(ids.some(id=>!validPrice(basePrice(id))))return response({error:'Precio BDP inválido'},400)
    // v2 deliberately omits the legacy 'price' field: an old agent will
    // reject before touching Handy, not silently lose modifiers.
    const items=native?draft.lines.map((line,i)=>{
      const p=byId.get(line.plu)!
      const proportions=BDP_NATIVE_PORTIONS[line.plu]
      const unitPrice=line.portion==='jamon'?Number(toastPrice(line.plu,'jamon')):line.portion==='medio'?halfPrice(line.plu):basePrice(line.plu)
      return {native:2,plu:line.plu,quantity:line.quantity,name:p.nombre,portion:line.portion,portionDialog:!!proportions,
        nativeLabel:line.portion==='jamon'?'TORRADES PERNIL TOMAQ':proportions?(line.portion==='medio'?proportions.half:proportions.whole):p.nombre.trim(),unitPrice,
        ...(line.pack?{pack:line.pack.map(e=>({...e,name:byComponent.get(e.plu)!}))}:{}),notes:line.notes,extras:line.extras.map(e=>({plu:e.plu,quantity:e.quantity,name:byId.get(e.plu)!.nombre.trim(),unitPrice:basePrice(e.plu)})),
        ...(i===0?{requestHash,...(habitual?{habitual}:{}),...(draft.generalNote?{generalNote:draft.generalNote}:{})}:{})}
    }):[...lines].sort(([a],[b])=>a-b).map(([plu,quantity])=>({plu,quantity,name:byId.get(plu)!.nombre,price:basePrice(plu)}))
    const {data,error}=await database.from('bdp_handy_jobs').insert({
      request_key:input.requestKey,created_by:user.id,table_number:input.tableNumber,items
    }).select('id,status,table_number,items,result').single()
    if(error?.code==='23505') {
      const retry=await database.from('bdp_handy_jobs').select('id,status,table_number,items,result').eq('request_key',input.requestKey).eq('created_by',user.id).maybeSingle()
      if(retry.error)throw retry.error
      if(retry.data&&sameRequest(retry.data.items,retry.data.table_number))return response({job:retry.data})
      if(retry.data)return response({error:'Esta petición ya está asociada a otra comanda'},409)
      return response({error:'Ya hay una operación para esta mesa o un envío pendiente de revisión. No se registró esta comanda.',code:'BDP_QUEUE_NOT_ADDED'},409)
    }
    if(error||!data)throw error??new Error('Queue insert failed')
    return response({job:data},202)
  }catch(e){
    console.error('BDP POST',e)
    return response({error:'No se pudo registrar la petición. Consulta su estado antes de volver a enviarla.'},503)
  }
}
