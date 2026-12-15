'use strict'
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {createPrivateKey, sign}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const path='/api/panel-clientes/tpv2-agent'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function validJob(p) {
  return !!p && Object.keys(p).sort().join(',')==='clientCode,clientName,id,pager,table' && typeof p.id==='string' && uuid.test(p.id) &&
    Number.isSafeInteger(p.clientCode)&&p.clientCode>=1&&p.clientCode<=499&&p.table===500+p.clientCode &&
    typeof p.clientName==='string'&&p.clientName.length>=1&&p.clientName.length<=180&&
    p.clientName.trim()===p.clientName&&/^[^-]/u.test(p.clientName)&&!/[\u0000-\u001f\u007f]/u.test(p.clientName)&&
    (p.pager===null||Number.isSafeInteger(p.pager)&&p.pager>=1&&p.pager<=40)
}

function desktop(job,{env=process.env,run=spawnSync}={}) {
  if(env.COMPUTERNAME?.toUpperCase()!=='TPV2'||env.BDP_TPV2_NATIVE_LAYOUT_VERIFIED!=='1'||!env.SystemRoot)return null
  if(job&&!validJob(job))return null
  const p=job??{table:501,clientCode:1,clientName:'Probe',pager:null}
  const out=run(join(env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),[
    '-NoProfile','-NonInteractive','-File',join(__dirname,'prepare-habitual.ps1'),
    '-Tpv2','-ByCode',...(job?[]:['-ProbeOnly']),'-Table',String(p.table),'-CustomerCode',String(p.clientCode),
    '-CustomerName',p.clientName,'-Pager',String(p.pager??0),
  ],{env,encoding:'utf8',timeout:job?45_000:3_000,windowsHide:true,maxBuffer:16384,shell:false})
  if(out.error||out.status!==0)return null
  try{return JSON.parse(out.stdout.trim())}catch{return null}
}

function signedRequest(body,key,now=Date.now()) {
  const ms=String(now), raw=JSON.stringify(body)
  const signature=sign(null,Buffer.from(['BDP-TPV2-PANEL-V1','POST',path,ms,raw].join('\n')),key).toString('base64')
  return {method:'POST',headers:{'content-type':'application/json','x-bdp-tpv2-timestamp':ms,'x-bdp-tpv2-signature':signature},body:raw,redirect:'error',signal:AbortSignal.timeout(8_000)}
}

async function turn(send,ui=desktop) {
  const probe=ui(null)
  const ready=probe?.ok===true&&probe.result==='tpv2-idle'
  const {job}=await send({action:'poll',ready})
  if(!job)return
  let status='uncertain'
  if(ready&&validJob(job)){
    const out=ui(job)
    if(out?.ok===true&&out.result==='ready'&&out.table===job.table&&out.code===job.clientCode&&out.pager===(job.pager??0))status='confirmed'
    else if(out?.ok===false&&out.result==='not-idle')status='rejected'
  }
  await send({action:'result',id:job.id,status})
}

async function main(){
  if(process.platform!=='win32'||process.env.COMPUTERNAME?.toUpperCase()!=='TPV2'||
    process.env.BDP_TPV2_NATIVE_LAYOUT_VERIFIED!=='1'||!process.env.BDP_TPV2_PRIVATE_KEY_FILE)throw Error('TPV2 not authorized')
  const origin=new URL(process.env.BDP_TPV2_PANEL_ORIGIN??'https://marbella-app.vercel.app')
  if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash)throw Error('Invalid origin')
  const key=createPrivateKey(readFileSync(process.env.BDP_TPV2_PRIVATE_KEY_FILE))
  if(key.asymmetricKeyType!=='ed25519')throw Error('Invalid key')
  const send=async body=>{
    const res=await fetch(new URL(path,origin),signedRequest(body,key))
    if(!res.ok)throw Error('TPV2 panel connection unavailable')
    return res.json()
  }
  let priorReady = null
  let failures = 0
  async function sendWhenRelevant(body) {
    if(body.action==='poll' && !body.ready && priorReady===false)return {job:null}
    const result=await send(body)
    if(body.action==='poll')priorReady=body.ready
    return result
  }
  while(true){
    try{await turn(sendWhenRelevant);failures=0}
    catch {
      priorReady=null
      failures=Math.min(5,failures+1)
      console.error('TPV2 panel cycle failed; any claimed job will not replay')
    }
    await new Promise(resolve=>setTimeout(resolve,failures?Math.min(60000,4000*2**failures):4000))
  }
}

if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={desktop,validJob,signedRequest,turn,path}
