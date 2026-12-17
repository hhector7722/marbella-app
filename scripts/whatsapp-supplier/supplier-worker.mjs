// Production sender on the Marbella mini-PC. No polling: a signed wake drains the queue.
import { createClient } from '@supabase/supabase-js';
import { createPrivateKey, sign, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';

const PATH='/api/orders/whatsapp-supplier-agent';
const WAKE_TOPIC=/^marbella-wa-wake-[a-f0-9]{32}$/;
const APP='https://marbella-app.vercel.app';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const E164=/^\+[1-9]\d{7,14}$/;
const SAFE_ID=/^[A-Za-z0-9-]{1,64}$/;
const MAX_PNG=2*1024*1024;
const normalized=s=>s.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim();
const string=(v,max)=>typeof v==='string' && normalized(v).length>0 && v.length<=max;
export function validateJob(j){
  return j && UUID.test(j.id) && UUID.test(j.claim_token) &&
    typeof j.supplier_id==='string' && SAFE_ID.test(j.supplier_id) &&
    typeof j.recipient==='string' && E164.test(j.recipient) &&
    typeof j.order_number==='string' && /^[A-Z0-9-]{3,48}$/.test(j.order_number) &&
    string(j.supplier_name,150) && typeof j.created_at==='string' &&
    /^\d{4}-\d{2}-\d{2}T/.test(j.created_at) && Number.isFinite(Date.parse(j.created_at)) &&
    Array.isArray(j.items) && j.items.length>=1 && j.items.length<=200 &&
    j.items.every(i=>i && string(i.name,200) && string(i.unit,50) &&
      typeof i.quantity==='number' && Number.isFinite(i.quantity) && i.quantity>0 && i.quantity<=1e6);
}
export function render(j){
  if(!validateJob(j))throw Error('invalid_snapshot');
  const W=850, M=48, TOP=153, ROW=32, H=TOP+ROW*j.items.length+52;
  const c=createCanvas(W,H), a=c.getContext('2d');
  a.fillStyle='#fff';a.fillRect(0,0,W,H);
  a.fillStyle='#17334e';a.fillRect(0,0,W,100);
  a.fillStyle='#fff';a.font='bold 30px sans-serif';a.fillText('Pedido · Bar La Marbella',M,44);
  a.font='17px sans-serif';a.fillText(j.order_number,M,75);
  const date=new Intl.DateTimeFormat('es-ES',{dateStyle:'medium',timeZone:'Europe/Madrid'}).format(new Date(j.created_at));
  a.textAlign='right';a.fillText(date,W-M,75);a.textAlign='left';
  a.fillStyle='#17334e';a.font='bold 19px sans-serif';
  a.fillText(normalized(j.supplier_name),M,127,W-2*M);
  a.fillStyle='#245a72';a.fillRect(M,TOP,W-2*M,ROW);
  a.fillStyle='#fff';a.font='bold 15px sans-serif';
  a.fillText('Producto',M+10,TOP+22);
  a.textAlign='right';a.fillText('Cantidad',W-M-170,TOP+22);
  a.fillText('Unidad',W-M-10,TOP+22);
  const fmt=new Intl.NumberFormat('es-ES',{maximumFractionDigits:12});
  for(const [index,i] of j.items.entries()){
    const y=TOP+(index+1)*ROW;
    a.fillStyle=index%2===0?'#edf4f7':'#fff';a.fillRect(M,y,W-2*M,ROW);
    a.fillStyle='#142e46';a.font='16px sans-serif';
    a.textAlign='left';a.fillText(normalized(i.name),M+10,y+22,W-2*M-285);
    a.textAlign='right';a.fillText(fmt.format(i.quantity),W-M-170,y+22,85);
    a.fillText(normalized(i.unit),W-M-10,y+22,145);
  }
  const b=c.toBuffer('image/png');if(b.length>MAX_PNG)throw Error('image_too_large');
  return b;
}
function deliver(j,png){
  // The operating system admits only the local bridge account via its mode-0600 socket.
  const parser='import json,socket,sys\nwith socket.socket(socket.AF_UNIX) as s:\n s.settimeout(36);s.connect("/var/lib/whatsapp-bridge/order-supplier.sock");s.sendall(sys.stdin.buffer.read());s.shutdown(socket.SHUT_WR);print(s.makefile("rb").readline(4096).decode().strip())';
  return new Promise((ok,fail)=>{
    const p=execFile('/usr/sbin/pct',['exec','103','--','/usr/bin/python3','-c',parser],
      {timeout:40000,maxBuffer:16384},(err,out)=>{if(err)return fail(err);try{ok(JSON.parse(out))}catch(e){fail(e)}});
    p.stdin.on('error',()=>{});
    p.stdin.end(JSON.stringify({id:j.id,supplier_id:j.supplier_id,recipient:j.recipient,png:png.toString('base64')})+'\n');
  });
}
export async function processJob(job,{deliverOnce=deliver,renderImage=render,finish}){
  if(!job || !UUID.test(job.id) || !UUID.test(job.claim_token))throw Error('invalid_claim');
  let status='failed', provider_message_id;
  if(validateJob(job)){
    let image;
    try{image=renderImage(job)}catch{/* Nothing transmitted yet. */}
    if(image){
      status='uncertain';
      try{
        const result=await deliverOnce(job,image);
        if(result.status==='sent' && typeof result.messageId==='string' && /^[A-Za-z0-9_-]{8,100}$/.test(result.messageId)){
          status='sent';provider_message_id=result.messageId;
        }else if(['invalid','not_allowlisted','offline','upload_failed'].includes(result.status))status='failed';
      }catch{/* Ambiguous delivery is never retried. */}
    }
  }
  await finish({action:'finish',id:job.id,token:job.claim_token,status,...(provider_message_id?{provider_message_id}:{})});
  return status;
}
export function validWake({time,nonce,signature},topic,secret,seen,now=Date.now()){
  if(!WAKE_TOPIC.test(topic) || !/^\d{13}$/.test(time||'') || Math.abs(now-Number(time))>30000 || !UUID.test(nonce||'') ||
    !/^[a-f0-9]{64}$/.test(signature||''))return false;
  const expected=createHmac('sha256',secret).update([topic,time,nonce].join('\n')).digest();
  if(!timingSafeEqual(expected,Buffer.from(signature,'hex')))return false;
  for(const [key,until] of seen)if(until<now)seen.delete(key);
  if(seen.has(nonce)||seen.size>=2000)return false;
  seen.set(nonce,now+60000);
  return true;
}
async function main(){
  if(process.env.WHATSAPP_ORDER_DISPATCH_WORKER_ENABLED!=='1')throw Error('worker_disabled');
  const secret=process.env.WHATSAPP_ORDER_DISPATCH_WAKE_SECRET;
  const topic=process.env.WHATSAPP_ORDER_DISPATCH_WAKE_TOPIC??'';
  const project=process.env.WHATSAPP_ORDER_DISPATCH_REALTIME_URL??'';
  const publicKey=process.env.WHATSAPP_ORDER_DISPATCH_REALTIME_KEY??'';
  const keypath=process.env.WHATSAPP_ORDER_DISPATCH_AGENT_PRIVATE_KEY_FILE;
  if(!keypath || keypath[0]!=='/' || !secret || Buffer.byteLength(secret)<32 || !WAKE_TOPIC.test(topic) ||
     !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(project) || !publicKey || typeof WebSocket==='undefined')
    throw Error('missing_config');
  const meta=await lstat(keypath);
  if(!meta.isFile()||meta.uid!==process.getuid()||(meta.mode&0o077))throw Error('unsafe_key_file');
  const key=createPrivateKey(await readFile(keypath));if(key.asymmetricKeyType!=='ed25519')throw Error('wrong_key');
  const call=async input=>{
    const time=String(Date.now()),raw=JSON.stringify({...input,nonce:randomUUID()});
    const signature=sign(null,Buffer.from(['POST',PATH,time,raw].join('\n')),key).toString('base64');
    const r=await fetch(APP+PATH,{method:'POST',headers:{'content-type':'application/json','x-santateresa-time':time,'x-santateresa-signature':signature},
      redirect:'error',signal:AbortSignal.timeout(10000),body:raw});
    if(!r.ok)throw Error('agent_request_failed');
    return r.json();
  };
  let busy=false,requested=false;
  async function drain(){
    if(busy)return;busy=true;
    try{
      while(requested){
        requested=false;
        for(let i=0;i<16;i++){
          const {job}=await call({action:'claim'});
          if(!job)break;
          const status=await processJob(job,{finish:async input=>{const r=await call(input);if(r.ok!==true)throw Error('finish_unverified')}});
          console.info('supplier_dispatch',status);
          if(i===15)requested=true;
        }
      }
    }catch{console.error('supplier_dispatch agent unavailable; inspect queue before attempting delivery again');}
    finally{busy=false;if(requested)void drain();}
  }
  const seen=new Map();
  const client=createClient(project,publicKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  let lastRecovery=0;
  client.channel(topic,{config:{private:false}})
    .on('broadcast',{event:'wake'},({payload})=>{
      if(!payload || !validWake(payload,topic,secret,seen))return;
      requested=true;void drain();
    })
    .subscribe(status=>{
      if(status==='SUBSCRIBED'){
        // Drain once on reconnect for a wake missed during a network outage.
        // Never poll Vercel while idle.
        if(Date.now()-lastRecovery>=60_000){
          lastRecovery=Date.now();requested=true;void drain();
        }
      } else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
        console.error('supplier_dispatch wake subscription unavailable');
      }
    });
}
if(process.argv[1]&&resolve(process.argv[1])===new URL(import.meta.url).pathname)
  main().catch(()=>{console.error('WhatsApp supplier worker not started');process.exitCode=1;});
