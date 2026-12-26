// Minimal, standalone Supabase Edge data feed. No general SQL or caller-provided queries.
// This key is PUBLIC SPKI only, derived from the previously restricted report writer key.
const PUBLIC_SPKI='MCowBQYDK2VwAyEACS3c0pFeNGBLKNJg5i+fS+VPL/Ubz30RbivRJixHaEE=';
const SERVER_SPKI='MCowBQYDK2VwAyEAuesdCvjkGJVAQn900VTjggITPSGoRwBXfa/xuOlscaI=';
const ORIGIN='https://feqjbwxkelpgzsdiphei.supabase.co';
const TZ='Europe/Madrid';
const fmtDay=new Intl.DateTimeFormat('sv-SE',{timeZone:TZ});
const fmtTime=new Intl.DateTimeFormat('en-GB',{timeZone:TZ,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const enc=new TextEncoder();
const shiftDays=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
export const previousDay=(now=new Date())=>shiftDays(fmtDay.format(now),-1);
export const signingMessage=(day,stamp)=>`marbella-audit-data-v1\n${day}\n${stamp}`;
export const scopedDay=(request,now,maxAge=3)=>{
 const url=new URL(request.url);const params=[...url.searchParams];
 const value=url.searchParams.get('dia');
 const yesterday=previousDay(now);
 return params.length===1 && params[0][0]==='dia' && /^\d{4}-\d{2}-\d{2}$/.test(value??'') &&
  value<=yesterday && value>=shiftDays(yesterday,1-maxAge) ? value : null;
};
const bytesBase64=x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0));
const bytesHex=x=>Uint8Array.from(x.match(/.{2}/g),c=>parseInt(c,16));
export async function verifyRequest(request,day,now,publicSpki=PUBLIC_SPKI){
 const stamp=request.headers.get('x-audit-time')??'';const signature=request.headers.get('x-audit-signature')??'';
 if(!/^\d{10}$/.test(stamp)||Math.abs(Math.floor(now.getTime()/1000)-Number(stamp))>180||!(/^[a-f0-9]{128}$/.test(signature)))return false;
 try {
  const key=await crypto.subtle.importKey('spki',bytesBase64(publicSpki),{name:'Ed25519'},false,['verify']);
  return await crypto.subtle.verify('Ed25519',key,bytesHex(signature),enc.encode(signingMessage(day,stamp)));
 }catch{return false;}
}
export function midnightIso(day){
 const z=new Date(day+'T00:00:00Z');
 const p=new Intl.DateTimeFormat('en-US',{timeZone:TZ,timeZoneName:'longOffset'}).formatToParts(z).find(x=>x.type==='timeZoneName')?.value;
 const m=/^GMT([+-])(\d\d):(\d\d)$/.exec(p??'');if(!m)throw Error('timezone');
 const mins=(m[1]==='+'?1:-1)*(60*+m[2]+ +m[3]);return new Date(+z-mins*60000).toISOString();
}
function num(v){if(v===null||v===undefined||typeof v==='boolean'||v==='')throw Error('invalid-number');const n=Number(v);if(!Number.isFinite(n))throw Error('invalid-number');return n;}
function cents(v){return Math.round(num(v)*100);}
function safeName(v){return String(v??'').replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,75);}
function publicPhoto(v){try{const u=new URL(String(v));if(u.origin!==ORIGIN || u.username||u.password||u.search||u.hash || !/^\/storage\/v1\/object\/public\/(recipes|carta_items)\//.test(u.pathname) || !/\.(?:png|webp|jpg|jpeg)$/i.test(u.pathname))return null;return u.href;}catch{return null;}}
function localTime(v,day){if(typeof v!=='string'||!Number.isFinite(Date.parse(v))||!/(Z|[+-]\d\d(?::?\d\d)?)$/.test(v))return null;const t=new Date(v);return fmtDay.format(t)===day?fmtTime.format(t):null;}
export function json(status,data){return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
function getRest(origin,token,fetcher){
 if(origin!==ORIGIN||typeof token!=='string'||!token)throw Error('configuration');
 return async (table,params,max=5000)=>{
  const url=new URL(`${origin}/rest/v1/${table}`);for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  const rows=[];const size=500;
  for(let offset=0;offset<=max;offset+=size){
   url.searchParams.set('offset',String(offset));url.searchParams.set('limit',String(size));
   const res=await fetcher(url,{headers:{'apikey':token,'Authorization':`Bearer ${token}`,'Accept':'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!res.ok)throw Error('source-unavailable');const part=await res.json();if(!Array.isArray(part)||part.length>size)throw Error('source-format');
   rows.push(...part);if(rows.length>max)throw Error('source-limit');if(part.length<size)return rows;
  }throw Error('source-limit');
 };
}
export async function buildData(day,rest){
 const history=Array.from({length:4},(_,i)=>shiftDays(day,-7*(i+1)));
 const ticketQuery=(d,select)=>rest('tickets_marbella',{select,fecha:`eq.${d}`,order:'numero_documento.asc'},5000);
 const [today,...past]=await Promise.all([ticketQuery(day,'hora_cierre,total_documento'),...history.map(d=>ticketQuery(d,'total_documento'))]);
 const gross=today.reduce((sum,row)=>sum+cents(row.total_documento),0);
 const tickets=today.map(row=>{const t=localTime(row.hora_cierre,day);if(!t)throw Error('ticket-time-unavailable');return[t,cents(row.total_documento)/100];}).sort((a,b)=>a[0].localeCompare(b[0]));
 const sameWeekday=history.flatMap((d,i)=>past[i].length?[{fecha:d,gross:past[i].reduce((sum,r)=>sum+cents(r.total_documento),0)/100,tickets:past[i].length}]:[]);
 // No mixing weekdays or treating missing source data as zero sales. Search at most eight weeks.
 for(let week=5;week<=8&&sameWeekday.length<4;week++){
  const d=shiftDays(day,-7*week);const rows=await ticketQuery(d,'total_documento');
  if(rows.length)sameWeekday.push({fecha:d,gross:rows.reduce((sum,r)=>sum+cents(r.total_documento),0)/100,tickets:rows.length});
 }
 const previous_mondays=sameWeekday.reverse();
 const [lines,logs,closings]=await Promise.all([
  rest('ticket_lines_marbella',{select:'articulo_id,nombre,unidades,importe_total',fecha_negocio:`eq.${day}`,order:'numero_documento.asc,linea.asc'},20000),
  rest('time_logs',{select:'user_id,clock_in,clock_out,event_type,clock_out_show_no_registrada,is_manual_entry',clock_in:`gte.${midnightIso(day)}`,and:`(clock_in.lt.${midnightIso(shiftDays(day,1))})`,order:'clock_in.asc,id.asc'},500),
  rest('cash_closings',{select:'net_sales,tpv_sales,tickets_count,weather',closing_date:`eq.${day}`,order:'closed_at.desc.nullslast,id.desc'},100),
 ]);
 const groups=new Map();for(const line of lines){const id=num(line.articulo_id);if(!Number.isSafeInteger(id)||id<0)throw Error('invalid-product');const entry=groups.get(id)??{articulo_id:id,name:'',qty:0,amt:0};const n=safeName(line.nombre);if(n>entry.name)entry.name=n;entry.qty+=num(line.unidades);entry.amt+=cents(line.importe_total);groups.set(id,entry);}
 const products=[...groups.values()].filter(x=>x.qty>0).sort((a,b)=>b.qty-a.qty||b.amt-a.amt||a.articulo_id-b.articulo_id).slice(0,6).map(x=>({...x,qty:Math.round(x.qty*1000)/1000,amt:x.amt/100,name:x.name||`Artículo ${x.articulo_id}`}));
 const productRows=products.length?await rest('v_public_menu_items',{select:'articulo_id,photo_url',articulo_id:`in.(${products.map(x=>x.articulo_id).join(',')})`,photo_url:'not.is.null',order:'articulo_id.asc,photo_url.asc'},500):[];
 const photoMap=new Map();for(const row of productRows){const url=publicPhoto(row.photo_url);if(url&&!photoMap.has(row.articulo_id))photoMap.set(row.articulo_id,url);}
 const photos=products.flatMap(p=>photoMap.has(p.articulo_id)?[{articulo_id:p.articulo_id,photo_url:photoMap.get(p.articulo_id)}]:[]);
 const ids=[...new Set(logs.map(x=>x.user_id))];if(ids.length>100||ids.some(x=>typeof x!=='string'||!(/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(x))))throw Error('shift-scope');
 const profiles=ids.length?await rest('profiles',{select:'id,first_name',id:`in.(${ids.join(',')})`,order:'id.asc'},100):[];
 const names=new Map(profiles.map(x=>[x.id,safeName(x.first_name).split(' ')[0]||'Sin nombre']));
 const shifts=[];let incomplete_shifts=0;
 for(const row of logs){const a=localTime(row.clock_in,day);const b=row.clock_out_show_no_registrada?null:localTime(row.clock_out,day);if(!a||!b||b<=a){incomplete_shifts++;continue;}
  shifts.push({first_name:names.get(row.user_id)??'Sin nombre',a,b,manual:row.is_manual_entry===true||row.event_type==='no_registered'});
 }
 const latest=closings[0]; const netValid=!!latest&&latest.net_sales!==null&&latest.tpv_sales!==null&&latest.tickets_count!==null&&cents(latest.tpv_sales)===gross&&num(latest.tickets_count)===tickets.length;
 const net_sales=netValid?cents(latest.net_sales)/100:null;
 return {version:1,day,ticket_count:tickets.length,gross:gross/100,tickets,previous_same_weekdays:previous_mondays,comparison_status:previous_mondays.length===4?'complete':'insufficient-history',products,product_status:lines.length?'available':'no-lines',photos,shifts,incomplete_shifts,net_sales,net_status:netValid?'closing-reconciled':'missing-or-not-reconciled',weather:latest?safeName(latest.weather):'',labor_cost:null,labor_status:'not-verified-current-ssot'};
}
// Read only the aggregate from the same signed, previous-day scope as this feed.
export async function fillOperationalLabor(data, request, fetcher) {
 if (data.net_status !== 'closing-reconciled' || !Number.isFinite(data.net_sales) || data.net_sales <= 0) return data;
 try {
  const url = new URL('https://marbella-app.vercel.app/api/master/auditoria/mano-de-obra');
  url.searchParams.set('dia', data.day);
  const response = await fetcher(url, {headers: {
   'x-audit-time': request.headers.get('x-audit-time') ?? '',
   'x-audit-signature': request.headers.get('x-audit-signature') ?? '',
  }, redirect:'error', signal:AbortSignal.timeout(25000)});
  if (!response.ok) return data;
  const labor = await response.json();
  if (labor.day !== data.day || !['verified-current-ssot','estimated-current-ssot'].includes(labor.labor_status) ||
      !Number.isFinite(labor.labor_cost) || labor.labor_cost < 0 || !Number.isFinite(labor.labor_pct) || labor.labor_pct < 0 ||
      !Number.isFinite(labor.net_sales) || Math.round(labor.net_sales * 100) !== Math.round(data.net_sales * 100)) return data;
  return {...data, labor_cost:labor.labor_cost, labor_pct:labor.labor_pct, labor_status:labor.labor_status};
 } catch { return data; }
}
export function createHandler({getEnv,fetcher=fetch,now=()=>new Date(),publicSpkis=[PUBLIC_SPKI,SERVER_SPKI],build=buildData}){
 return async req=>{
  if(req.method!=='GET')return json(405,{result:'method-not-allowed'});
  const date=now();const day=scopedDay(req,date);if(!day)return json(400,{result:'invalid-day'});
  if(!(await Promise.all(publicSpkis.map(key=>verifyRequest(req,day,date,key)))).some(Boolean))return json(403,{result:'not-authorized'});
  try {const rest=getRest(getEnv('SUPABASE_URL'),getEnv('SUPABASE_SERVICE_ROLE_KEY'),fetcher);return json(200,await fillOperationalLabor(await build(day,rest),req,fetcher));}
  catch{return json(503,{result:'data-unavailable'});}
 };
}
