'use strict'
// Dedicated BDP Handy executor. Default mode is read-only probe.
// The live mode is deliberately NOT installed as a service until a supervised order is verified.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {spawnSync,spawn} = require('node:child_process')
const ROOT = path.join('C:', 'Users','Pos','Desktop','AgenteBDP')
const ADB = path.join(ROOT,'android-remote-tools','platform-tools','adb.exe')
const SNAPSHOT = path.join(ROOT,'android-remote-tools','snapshot-mesa-readonly.cjs')
const SERIAL = '0359b0140404'
const PACKAGE = 'ibernyx.bdp.androidhandy'
const REMOTE_XML = '/sdcard/marbella-handy-agent.xml'
const BASE = 'https://marbella-app.vercel.app'
const API = '/api/staff/bdp/agent'
const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms))
const native=require('./native.cjs')
function run(file,args,timeout=15000){
  const p=spawnSync(file,args,{encoding:'utf8',timeout,windowsHide:true,maxBuffer:4*1024*1024})
  if(p.error||p.status!==0)throw Error('Local command failed: '+path.basename(file))
  return p.stdout
}
let lastInput=0
const waitSync=ms=>{if(ms>0)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms)}
const adb=(...args)=>{const out=run(ADB,['-s',SERIAL,...args]);if(args[0]==='shell'&&String(args[1]).startsWith('input'))lastInput=Date.now();return out}
const decode=s=>s.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g,x=>{
  const map={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}
  if(map[x])return map[x]
  const n=x.startsWith('&#x')?parseInt(x.slice(3,-1),16):parseInt(x.slice(2,-1),10)
  return Number.isFinite(n)?String.fromCodePoint(n):x
})
function nodes(xml){
  if(!xml.includes('<hierarchy')||!xml.includes('</hierarchy>'))throw Error('UI dump incomplete')
  const result=[],stack=[]
  for(const m of xml.matchAll(/<node\b[^>]*>|<\/node>/g)){
    if(m[0]==='</node>'){stack.pop();continue}
    const a={}
    for(const v of m[0].matchAll(/([\w-]+)="([^"]*)"/g))a[v[1]]=decode(v[2])
    const n={...a,ancestors:stack.map(v=>v['resource-id'])}
    result.push(n)
    if(!m[0].endsWith('/>'))stack.push(n)
  }
  return result
}
const FAST_JAR='/data/local/tmp/marbella-handy-fast-ui-v2.jar'
const FAST_CMD='CLASSPATH=/system/framework/uiautomator.jar:'+FAST_JAR+' app_process /system/bin MarbellaHandyScreen 1080 2340'
let fastSession=null,fastEnabled=false
function fastSupported(){
  try{
    const out=adb('shell','test -r '+FAST_JAR+' && wm size && dumpsys input | grep SurfaceOrientation')
    return /Physical size: 1080x2340/.test(out)&&!/Override size:/.test(out)&&/SurfaceOrientation:\s*0\b/.test(out)
  }catch{return false}
}
function endFastSession(){
  const session=fastSession
  fastSession=null
  if(!session)return
  try{
    adb('shell','touch '+session.dir+'/stop; for i in $(seq 1 50); do test -f '+session.dir+'/closed && break; sleep 0.05; done; test -f '+session.dir+'/closed && rm -rf '+session.dir)
  }catch{try{session.child.kill()}catch{}}
}
function startFastSession(){
  fastEnabled=fastSupported()
  if(!fastEnabled)return false
  const dir='/data/local/tmp/marbella-handy-ui-'+crypto.randomBytes(12).toString('hex')
  try{
    adb('shell','mkdir -m 700 '+dir)
    const child=spawn(ADB,['-s',SERIAL,'shell',FAST_CMD+' '+dir],{stdio:'ignore',windowsHide:true})
    child.on('error',()=>{})
    fastSession={dir,child}
    adb('shell','for i in $(seq 1 100); do test -f '+dir+'/ready && exit 0; test -f '+dir+'/closed && exit 1; sleep 0.05; done; exit 1')
    return true
  }catch{endFastSession();fastEnabled=false;return false}
}
function screen(){
  if(fastSession){
    // Android may return the previous accessibility root during its transition.
    waitSync(Math.max(0,350-(Date.now()-lastInput)))
    const dir=fastSession.dir,id=crypto.randomBytes(8).toString('hex')
    const result=dir+'/'+id+'.xml'
    // Publish a unique request atomically. Never reuse a previous snapshot.
    const cmd='printf '+id+' > '+dir+'/request.tmp && mv '+dir+'/request.tmp '+dir+'/request; for i in $(seq 1 100); do if test -f '+result+'; then cat '+result+'; rm '+result+'; exit 0; fi; test -f '+dir+'/closed && exit 1; sleep 0.05; done; exit 1'
    return nodes(adb('shell',cmd))
  }
  if(fastEnabled){
    try{return nodes(adb('shell',FAST_CMD))}catch{fastEnabled=false}
  }
  const out=adb('shell','rm -f '+REMOTE_XML+' && uiautomator dump '+REMOTE_XML+' >/dev/null && cat '+REMOTE_XML)
  return nodes(out)
}
function screenUntil(predicate){
  let ui=screen()
  for(let i=0;i<3&&!predicate(ui);i++){waitSync(150);ui=screen()}
  if(!predicate(ui))throw Error('Handy did not reach expected screen')
  return ui
}
function find(ui,id){
  const full=PACKAGE+':id/'+id
  const matches=ui.filter(n=>n['resource-id']===full&&n.enabled==='true'&&n.bounds!=='[0,0][0,0]')
  if(matches.length!==1)throw Error('Expected unique visible control: '+id)
  return matches[0]
}
function coordinates(ui,id){
  const n=find(ui,id), b=n.bounds.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/)
  if(!b||+b[3]<=+b[1]||+b[4]<=+b[2])throw Error('Invalid button bounds')
  return [String(Math.floor((+b[1]+ +b[3])/2)),String(Math.floor((+b[2]+ +b[4])/2))]
}
function click(ui,id){adb('shell','input','tap',...coordinates(ui,id))}
function cents(raw){
  const s=String(raw).trim().replace(/\s|€/g,'')
  if(!/^\d+(?:[.,]\d{1,2})?$/.test(s))throw Error('Unexpected monetary format')
  return Math.round(Number(s.replace(',','.'))*100)
}
function focus(activity){
  const out=adb('shell','dumpsys','window')
  return out.split(/\r?\n/).some(l=>l.includes('mCurrentFocus=')&&l.includes(PACKAGE+'/'+PACKAGE+'.'+activity+'}'))
}
function readiness(menu){
  try{
    if(adb('get-state').trim()!=='device'||!focus('PpalActivity'))return {ready:false,detail:'Handy fuera del menú principal'}
    const ui=menu??screen()
    find(ui,'btn_AbrirMesa')
    if(find(ui,'textViewSalon').text!=='Terrassa')return {ready:false,detail:'Salón interno Handy inesperado'}
    const tcp=run('netstat.exe',['-ano','-p','tcp'])
    if(!tcp.split(/\r?\n/).some(l=>l.includes('192.168.1.100:50000')&&l.includes('LISTENING')))return {ready:false,detail:'BDP no escucha en el puerto 50000'}
    return {ready:true,detail:fs.existsSync(path.join(__dirname,'native-snapshot.cjs'))?'Handy USB y menú BDP verificados [native-v2] [inline-note-v1] [pack-v1] [manage-v1] [table-ops-v1]':'Handy USB y menú BDP verificados'}
  }catch{return {ready:false,detail:'No se ha podido verificar Handy'}}
}
function snapshot(mesa){
  // Independent SELECT-only reconciliation. Never uses telemetry or writes to BDP SQL.
  const out=run(process.execPath,[SNAPSHOT,'--mesa='+mesa,'--salon=1'],30000)
  const s=JSON.parse(out.slice(out.indexOf('{'),out.lastIndexOf('}')+1))
  if(s.status!=='SNAPSHOT_OK'||s.mesa!==mesa||s.headers>1||!Array.isArray(s.lineSummary)||!Array.isArray(s.totals))throw Error('BDP snapshot ambiguous')
  return s
}
function totals(s){
  const map=new Map()
  for(const l of s.lineSummary){
    const id=Number(l.plu),q=Number(l.qty)
    if(!Number.isSafeInteger(id)||!Number.isFinite(q))throw Error('Invalid BDP lines')
    map.set(id,(map.get(id)||0)+q)
  }
  return map
}
function verifyDelta(before,after,items){
  const a=totals(before),b=totals(after),expected=new Map(items.map(x=>[x.plu,x.quantity]))
  if(after.headers!==1)return false
  for(const k of new Set([...a.keys(),...b.keys(),...expected.keys()])){
    if(Math.abs((b.get(k)||0)-(a.get(k)||0)-(expected.get(k)||0))>0.00001)return false
  }
  const expectedAmount=Math.round(items.reduce((s,x)=>s+x.price*x.quantity,0)*100)
  return Math.round(((Number(after.totals[0]?.total)||0)-(Number(before.totals[0]?.total)||0))*100)===expectedAmount
}
function checkedJob(j){
  if(!j||typeof j.id!=='string'||!Number.isSafeInteger(j.table_number)||j.table_number<1||j.table_number>9999||!Array.isArray(j.items)||!j.items.length||j.items.length>20)throw Error('Invalid job')
  const seen=new Set()
  for(const x of j.items){
    if(!Number.isSafeInteger(x.plu)||x.plu<1||x.plu>999999||seen.has(x.plu)||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>20||typeof x.name!=='string'||!x.name.trim()||!Number.isFinite(x.price)||x.price<=0)throw Error('Invalid item')
    seen.add(x.plu)
  }
  if(j.items.reduce((s,x)=>s+x.quantity,0)>20)throw Error('Too many units')
}
function digits(ui,n){
  if(find(ui,'textViewCalculadora').text.trim()!=='')throw Error('Keypad not empty')
  const taps=String(n).split('').map(d=>'input tap '+coordinates(ui,'Button0'+d).join(' '))
  adb('shell',taps.join(' && '))
  const fresh=screenUntil(ui=>ui.some(x=>x['resource-id']===PACKAGE+':id/textViewCalculadora'&&x.text.trim()===String(n)))
  if(find(fresh,'textViewCalculadora').text.trim()!==String(n))throw Error('Entered value does not match')
  return fresh
}
function tableUi(ui,mesa){
  if(!focus('ComandaActivity')||Number(find(ui,'tv_num_mesa').text)!==mesa)throw Error('Wrong table on Handy')
  return cents(find(ui,'tv_total_mesa').text)
}
function normalize(s){return String(s).normalize('NFKC').toLocaleUpperCase('es-ES').replace(/\s+/g,' ').trim()}
const executeNative=native.makeExecutor({adb,screen,click,tableUi,digits,readiness,focus,run,sleep,cents})
async function execute(job){
  const inspect=job?.items?.[0]?.native===3&&job.items[0].operation==='inspect'
  const started=Date.now()
  const eligible=!inspect&&(!job?.items?.some(x=>x.native===2||x.native===3)||job.items[0]?.native===3&&['cancel-line','cancel-all'].includes(job.items[0].operation))
  const previousFast=fastEnabled
  const fast=eligible&&startFastSession()
  if(!fast)fastEnabled=false
  console.log(new Date().toISOString(),'Execution UI:',inspect?'SQL only':fast?'fast session':'classic reader')
  try{return await executeInner(job)}finally{endFastSession();fastEnabled=previousFast;console.log(new Date().toISOString(),'Execution duration ms:',Date.now()-started)}
}
async function executeInner(job){
  if(job?.items?.some(x=>(x.native===2||x.native===3)))return executeNative(job)
  let opened=false
  let changed=false
  try{
    checkedJob(job)
    if(!focus('PpalActivity'))return {status:'rejected',detail:'Handy no disponible antes de iniciar'}
    let ui=screen()
    if(!readiness(ui).ready)return {status:'rejected',detail:'Handy no disponible antes de iniciar'}
    const mesa=job.table_number,before=snapshot(mesa)
    click(ui,'btn_AbrirMesa')
    ui=screenUntil(u=>u.some(n=>n.text==='Apertura de Mesa'))
    if(!ui.some(n=>n.text==='Apertura de Mesa'))throw Error('Unexpected table keypad')
    ui=digits(ui,mesa)
    opened=true // selection itself may change the session; fail closed from here.
    click(ui,'btn_dialog_ok')
    await sleep(400)
    ui=screenUntil(u=>u.some(n=>n['resource-id']===PACKAGE+':id/tv_num_mesa'&&Number(n.text)===mesa))
    let amount=tableUi(ui,mesa)
    if(amount!==Math.round((Number(before.totals[0]?.total)||0)*100))throw Error('BDP total differs from baseline')
    click(ui,'btn_comanda_plu')
    ui=screenUntil(u=>u.some(n=>n['resource-id']===PACKAGE+':id/LinearLayoutEntradaPLU'))
    for(const item of job.items)for(let i=0;i<item.quantity;i++){
      tableUi(ui,mesa)
      find(ui,'LinearLayoutEntradaPLU')
      if(find(ui,'textViewCalculadora').text.trim()!==''){click(ui,'ButtonBorrar');ui=screen()}
      ui=digits(ui,item.plu)
      changed=true
      click(ui,'btn_dialog_ok')
      await sleep(350)
      const nextAmount=amount+Math.round(item.price*100)
      ui=screenUntil(u=>u.some(n=>n['resource-id']===PACKAGE+':id/tv_total_mesa'&&(()=>{try{return cents(n.text)===nextAmount}catch{return false}})()))
      amount=nextAmount
      if(tableUi(ui,mesa)!==amount)throw Error('Price or quantity mismatch in Handy')
      const productText=ui.filter(n=>n.ancestors.includes(PACKAGE+':id/listViewComanda')).map(n=>normalize(n.text||'')).join(' ')
      if(!productText.includes(normalize(item.name)))throw Error('Product not visible in BDP order')
    }
    if(ui.some(n=>n['resource-id']===PACKAGE+':id/LinearLayoutEntradaPLU')){click(ui,'btn_comanda_plu');ui=screen()}
    if(tableUi(ui,mesa)!==amount||ui.some(n=>n['resource-id']===PACKAGE+':id/LinearLayoutEntradaPLU'))throw Error('Final preview mismatch')
    // Official acceptance path. Never repeat it, even if its response is lost.
    adb('shell','input','keyevent','KEYCODE_BACK')
    await sleep(600)
    if(!focus('PpalActivity'))throw Error('Acceptance not acknowledged by Handy')
    const after=snapshot(mesa)
    if(!verifyDelta(before,after,job.items))throw Error('Independent BDP reconciliation mismatch')
    return {status:'confirmed',detail:'Comanda aceptada por Handy y conciliada con BDP'}
  }catch(e){
    console.error(new Date().toISOString(),'Order execution:',String(e.message).slice(0,200))
    // A possible write or opened session must never be automatically retried or cancelled.
    return {status:opened||changed?'uncertain':'rejected',detail:opened||changed?'Revisar físicamente Handy y BDP antes de otra comanda.':'No se inició la operación en BDP.'}
  }
}
async function signed(body){
  const raw=JSON.stringify(body),time=String(Date.now())
  const key=fs.readFileSync(path.join(__dirname,'agent-private.pem'))
  const sig=crypto.sign(null,Buffer.from(['POST',API,time,raw].join('\n')),key).toString('base64')
  const res=await fetch(BASE+API,{method:'POST',headers:{'Content-Type':'application/json','x-handy-timestamp':time,'x-handy-signature':sig},body:raw,signal:AbortSignal.timeout(10000)})
  if(!res.ok)throw Error('BDP queue HTTP '+res.status)
  return res.json()
}
// Retry transport and result acknowledgements only, never a Handy operation.
async function retryTransport(body){
  let delay=2000
  for(;;){
    try{return await signed(body)}
    catch(e){
      console.error(new Date().toISOString(),'Transport:',e instanceof Error?e.message:'Unknown error')
      await sleep(delay)
      delay=Math.min(delay*2,30000)
    }
  }
}
async function loop(){
  const lock=path.join(__dirname,'handy-agent.lock')
  const fd=fs.openSync(lock,'wx')
  const journal=path.join(__dirname,'unacknowledged-result.json')
  let cached=null,checkedAt=0,lastJobAt=0
  fastEnabled=fastSupported()
  try{
    for(;;){
      if(fs.existsSync(journal)){
        const body=JSON.parse(fs.readFileSync(journal,'utf8'))
        await retryTransport(body)
        fs.unlinkSync(journal)
        if(body.status==='uncertain')return
      }
      let status
      let main=false
      try{main=focus('PpalActivity')}catch{}
      if(cached?.ready&&Date.now()-checkedAt<8000&&main)status=cached
      else{status=readiness();cached=status;checkedAt=Date.now()}
      let response
      try{response=await signed({action:'poll',...status})}
      catch(e){
        console.error(new Date().toISOString(),'Poll:',e instanceof Error?e.message:'Unknown error')
        await sleep(5000)
        continue // A lost claim remains executing on the server; never reclaim it.
      }
      const {job}=response
      if(job){
        const result=await execute(job)
        cached=null;lastJobAt=Date.now()
        const body={action:'result',id:job.id,...result}
        fs.writeFileSync(journal,JSON.stringify(body),{flag:'wx'})
        await retryTransport(body)
        fs.unlinkSync(journal)
        if(result.status==='uncertain')return
      }
      await sleep(Date.now()-lastJobAt<60000?500:2500)
    }
  }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
if(require.main===module){
  if(process.argv.includes('--live')) {
    // No unattended live startup until supervised end-to-end verification.
    if(process.env.BDP_HANDY_SUPERVISED_PILOT!=='1'){console.error('Live mode requires supervised pilot authorization');process.exitCode=2}
    else loop().catch(e=>{console.error(new Date().toISOString(),'Handy agent stopped; inspect queue and local journal:',e instanceof Error?e.message:'Unknown error');process.exitCode=1})
  }else {fastEnabled=fastSupported();console.log(JSON.stringify({mode:'probe',...readiness(),fastUI:fastEnabled,writes:false}))}
}
module.exports={nodes,cents,verifyDelta,checkedJob,readiness,execute}
