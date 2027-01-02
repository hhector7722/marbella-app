'use strict'
// Direct BDP protocol from the separately authorized local Handy 5. No screen input.
// Ordinary orders and the verified single half-bikini pilot.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {spawn}=require('node:child_process')
const native=require('../native.cjs')
const money=n=>Math.round(Number(n)*100)
const name=s=>String(s??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleUpperCase('es-ES')
const key=(plu,label)=>JSON.stringify([Number(plu),name(label)])
const sameMap=(a,b)=>a.size===b.size&&[...a].every(([k,v])=>b.get(k)===v)
function vi(b,p){
 let n=0,f=1
 for(let i=0;i<5;i++){if(p>=b.length)return null;const x=b[p++];n+=(x&127)*f;if(!(x&128))return {n,p};f*=128}
 throw Error('Invalid BDP varint')
}
function fields(b){
 let p=0;const out=[]
 while(p<b.length){const tag=vi(b,p);if(!tag||!Math.floor(tag.n/8))throw Error('Invalid field');p=tag.p;const id=Math.floor(tag.n/8),wire=tag.n%8
  if(wire!==0&&wire!==2)throw Error('Unsupported BDP field')
  const v=vi(b,p);if(!v)throw Error('Truncated field');p=v.p
  if(wire===0)out.push([id,v.n]);else{if(p+v.n>b.length)throw Error('Truncated value');out.push([id,b.subarray(p,p+v.n)]);p+=v.n}
 }
 return out
}
function packetSize(b,token,command){
 if(b.length&&b[0]!==token)throw Error('Mismatched BDP token')
 if(command&&b.length>=2&&b[1]!==1)throw Error('BDP requires an unsupported dialog or returned an error')
 const h=vi(b,command?2:1);if(!h)return null
 if(h.n>1048576)throw Error('Oversize BDP response')
 return h.p+h.n
}
function body(b,command){const h=vi(b,command?2:1);if(!h||h.p+h.n!==b.length)throw Error('Invalid BDP frame');return b.subarray(h.p)}
function ack(b){
 const f=fields(body(b,true))
 if(f.some(([k,v])=>k!==1&&k!==2||k===1&&!Buffer.isBuffer(v)))throw Error('Unexpected ACK field')
 const flags=f.filter(x=>x[0]===2).flatMap(x=>Buffer.isBuffer(x[1])?[...x[1]]:[x[1]])
 if(flags.some(x=>x!==0&&x!==1))throw Error('Invalid BDP flags')
 return {flags:flags.map(Boolean),strings:f.filter(x=>x[0]===1).map(x=>String(x[1]))}
}
function portionReply(buffer, token, labels, item) {
 if(packetSize(buffer,token,false)!==buffer.length)throw Error('Incomplete portion dialogue')
 const record=fields(body(buffer,false))
 const all=record.filter(([id])=>id===4)
 if(String(record.find(([id])=>id===1)?.[1])!=='Proporciones'||record.find(([id])=>id===2)?.[1]!==1||record.find(([id])=>id===3)?.[1]!==0||all.length!==labels.length||!(labels.length===2||item.plu===21&&labels.length===3))throw Error('Unexpected BDP portion dialogue')
 for(const [index,[,raw]] of all.entries()){
  if(!Buffer.isBuffer(raw))throw Error('Invalid BDP portion option')
  const row=fields(raw)
  const code=row.find(([id])=>id===1)?.[1]
  const label=row.find(([id])=>id===2)?.[1]
  if(!Buffer.isBuffer(code)||!Buffer.isBuffer(label)||code.toString('hex')!=='080'+(index+1)||name(String(label))!==name(labels[index]))throw Error('BDP portion choices differ from catalogue')
 }
 const index=item.portion==='jamon'?2:item.portion==='medio'?1:0
 if(index>=labels.length||index===2&&item.plu!==21)throw Error('Unsupported BDP portion')
 if(name(labels[index])!==name(item.nativeLabel))throw Error('Selected portion label differs from catalogue')
 return Buffer.from([0,48+index,10])
}
function amount(s){if(!/^\d+(?:[.,]\d{1,2})?$/.test(s))throw Error('Invalid BDP amount');return money(s.replace(',','.'))}
function cancellationReasonReply(frame, reason) {
 if (!['Error', 'Proba'].includes(reason) || packetSize(frame, 11, false) !== frame.length) {
  throw Error('Invalid BDP cancellation dialogue')
 }
 const messages = fields(body(frame, false))
 const title = messages.filter(([field]) => field === 1)
 const cancelable = messages.filter(([field]) => field === 2)
 const multiselect = messages.filter(([field]) => field === 3)
 if (messages.some(([field]) => field > 4)
    || title.length !== 1 || !Buffer.isBuffer(title[0][1])
    || !/^SELECCI[OÓ]N (?:DE )?MOTIVOS$/.test(name(String(title[0][1])))
    || cancelable.length > 1 || cancelable.some(([,value]) => value !== 0 && value !== 1)
    || multiselect.length > 1 || multiselect.some(([,value]) => value !== 0)) {
  throw Error('Unexpected BDP cancellation dialogue')
 }
 const rows = messages.filter(([field]) => field === 4)
 if (!rows.length || rows.length > 100) throw Error('Invalid cancellation reason count')
 const labels = rows.map(([,value]) => {
  if (!Buffer.isBuffer(value)) throw Error('Invalid BDP reason')
  const row = fields(value)
  const ids = row.filter(([field]) => field === 1)
  const labels = row.filter(([field]) => field === 2)
  if (row.length !== 2 || ids.length !== 1 || labels.length !== 1 || !Buffer.isBuffer(labels[0][1])) {
   throw Error('Invalid BDP reason row')
  }
  const id = ids[0][1]
  const code = Buffer.isBuffer(id) ? fields(id) : [[1,id]]
  if (code.length !== 1 || code[0][0] !== 1 || !Number.isSafeInteger(code[0][1]) || code[0][1] <= 0) {
   throw Error('Invalid BDP reason identifier')
  }
  return name(new TextDecoder('utf-8', { fatal: true }).decode(labels[0][1]))
 })
 const matches = labels.flatMap((label,index) => label === name(reason) ? [index] : [])
 if (matches.length !== 1) throw Error('Cancellation reason missing or ambiguous')
 return Buffer.from('\u0000' + matches[0] + '\n', 'ascii')
}

function verifyCancelAcknowledgement(buffer, token, expectedTotal, protocolLineId) {
 const result = ack(buffer)
 if (packetSize(buffer, token, true) !== buffer.length
    || result.flags.length !== 1 || result.flags[0] !== true
    || result.strings.length !== 2 || amount(result.strings[0]) !== expectedTotal
    || result.strings[1] !== String(protocolLineId)) {
  throw new Error('BDP did not confirm the requested line cancellation')
 }
}

function preview(b){
 const f=fields(body(b,false)),get=n=>f.find(x=>x[0]===n)?.[1]
 const mesa=String(get(2)??''),total=amount(String(get(1)??''))
 if(!/^\d+$/.test(mesa))throw Error('Unexpected table identity')
 const bag=new Map()
 for(const [id,value] of f.filter(x=>x[0]===4)){
  if(!Buffer.isBuffer(value))throw Error('Invalid line')
  const r=fields(value),g=n=>r.find(x=>x[0]===n)?.[1]
  const qty=amount(String(g(2)??''))
  const plu=Number(String(g(5)??'')),label=String(g(3)??'')
  if(!Number.isSafeInteger(plu)||plu<=0||qty<=0||qty%100||!label.trim())throw Error('Nonordinary or ambiguous line')
  const k=key(plu,label);bag.set(k,(bag.get(k)||0)+qty/100)
 }
 return {mesa:Number(mesa),total,bag}
}
function cancellationAcknowledgement(buffer, token, protocolLineId) {
 if (packetSize(buffer,token,true) !== buffer.length) throw Error('Confirmación de BDP incompleta.')
 const result = ack(buffer)
 if (result.flags.length !== 1 || result.flags[0] !== true || result.strings.length !== 2
     || result.strings[1] !== String(protocolLineId)) throw Error('BDP no confirmó la línea solicitada.')
 return amount(result.strings[0])
}

function cancellationPreview(buffer) {
 const values = fields(body(buffer,false))
 const once = (fields, field, fallback) => {
  const found = fields.filter(([key]) => key === field)
  if (found.length === 0 && fallback !== undefined) return fallback
  if (found.length !== 1) throw Error('Campo ambiguo en la vista previa de BDP.')
  return found[0][1]
 }
 const table = String(once(values,2))
 if (!/^\d+$/.test(table)) throw Error('Identificador de mesa o submesa no admitido.')
 const total = amount(String(once(values,1)))
 const seen = new Set()
 const lines = []
 for (const [,value] of values.filter(([key]) => key === 4)) {
  if (!Buffer.isBuffer(value)) throw Error('Línea BDP inválida.')
  const row = fields(value)
  const kind = once(row,6,0)
  if (!Number.isInteger(kind) || kind < 0 || kind > 7) throw Error('Tipo de desglose BDP no admitido.')
  if (kind !== 0) continue
  const id = once(row,1)
  const quantity = String(once(row,2))
  const plu = Number(String(once(row,5)))
  const label = name(String(once(row,3)))
  if (!Number.isSafeInteger(id) || id < 1 || seen.has(id) || !/^\d+(?:[.,]\d{1,4})?$/.test(quantity)
      || Number(quantity.replace(',','.')) <= 0 || !Number.isSafeInteger(plu) || plu < 1 || !label) {
   throw Error('Línea de la cuenta ambigua o inválida.')
  }
  seen.add(id)
  lines.push({id,quantity:Number(quantity.replace(',','.')),plu,label})
 }
 return {mesa:Number(table),total,lines}
}

function tableState(b,mesa){
 const f=fields(body(b,false));let result=null
 for(const [id,value] of f){if(id!==1||!Buffer.isBuffer(value))continue;const r=Object.fromEntries(fields(value));if(r[1]===mesa){if(result)throw Error('Duplicate table state');result={code:r[2]??0,principal:r[3]??mesa,joined:!!r[4],reserved:!!r[5]}}}
 if(!result)throw Error('Table not present in BDP salon')
 return result
}
function plainSnapshot(s,allowPortions=false){
 if(s.paymentCount!==0||s.notes.length||s.extras.length||s.menus.length||(s.packs??[]).length)return false
 if(s.headers.length>1||(!s.headers.length&&s.lines.length))return false
 let sum=0
 for(const l of s.lines){const q=Number(l.qty);if(!Number.isSafeInteger(q)||q<=0||!(l.isPortion&&allowPortions?(Number(l.plu)===21&&name(l.name)===name("TORRADES PERNIL TOMAQ")?[1,2,3]:[1,2]):[0,1]).includes(Number(l.portion))||l.isPortion&&!allowPortions||money(l.price)<=0||money(l.total)!==q*money(l.price)||Number(l.printed)<q||!String(l.name).trim())return false;sum+=money(l.total)}
 return sum===money(s.headers[0]?.total??0)
}
function sqlBag(s){const out=new Map();for(const l of s.lines){const k=key(l.plu,l.name);out.set(k,(out.get(k)||0)+Number(l.qty))}return out}
// Android base64 output avoids the Windows ADB shell's CRLF conversion of binary bytes.
function exchange(adb,serial,token,opcode,arg,isCommand){
 if(!Number.isInteger(token)||token<33||token>126||![17,19,22,24,25].includes(opcode)||!/^[0-9,]*$/.test(arg))throw Error('Unsupported request')
 const req=Buffer.concat([Buffer.from([token,opcode]),Buffer.from(arg,'ascii')])
 return new Promise((resolve,reject)=>{
  const p=spawn(adb,['-s',serial,'shell','-T','toybox nc -w 2 -W 2 192.168.1.100 50000 | toybox base64'],{stdio:['pipe','pipe','pipe'],windowsHide:true})
  let encoded='',complete=false,done=false,stderr=false
  const timer=setTimeout(()=>fail(Error('BDP response timeout')),5500)
  function fail(e){if(done)return;done=true;clearTimeout(timer);try{p.stdin.destroy();p.kill()}catch{}reject(e)}
  p.on('error',fail);p.stdin.on('error',e=>{if(!complete)fail(e)})
  p.stderr.on('data',()=>{stderr=true})
  p.stdout.on('data',d=>{
   if(done)return
   try{
    encoded+=d.toString('ascii').replace(/\s+/g,'')
    if(encoded.length>1400000||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw Error('Invalid Android transport')
    const b=Buffer.from(encoded.slice(0,encoded.length-encoded.length%4),'base64'),size=packetSize(b,token,isCommand)
    if(size!==null&&b.length>size)throw Error('Trailing BDP data')
    if(size!==null&&b.length===size&&!complete){complete=true;p.stdin.end()}
   }catch(e){fail(e)}
  })
  p.on('close',code=>{
   if(done)return
   try{const b=Buffer.from(encoded,'base64');if(code!==0||stderr||!complete||b.toString('base64')!==encoded||packetSize(b,token,isCommand)!==b.length)throw Error('Incomplete or ambiguous Android response');done=true;clearTimeout(timer);resolve(b)}
   catch(e){fail(e)}
  })
  p.stdin.write(req)
 })
}

const net=require('node:net')
const LOCAL_BDP_IP='10.254.254.2'
function localExchange(token,opcode,arg,isCommand,choosePortion){
 const valid=opcode===2?arg==='38.05|0':[1,101,202,24,130,132,134,135].includes(opcode)?arg==='':opcode===19?arg==='1':opcode===22?arg==='0':opcode===17?/^1,[1-9][0-9]{0,3}$/.test(arg):[25,36,47,41,136].includes(opcode)?/^[1-9][0-9]{0,5}$/.test(arg):false
 if(!Number.isInteger(token)||token<33||token>126||!valid||[36,47].includes(opcode)!==(typeof choosePortion==='function'))throw Error('Unsupported local BDP request')
 const req=Buffer.concat([Buffer.from([token,opcode]),Buffer.from(arg,'ascii')])
 return new Promise((resolve,reject)=>{
  const socket=net.createConnection({host:'192.168.1.100',port:50000,localAddress:LOCAL_BDP_IP})
  let b=Buffer.alloc(0),done=false,chosen=false
  const timer=setTimeout(()=>fail(Error('Local BDP timeout')),3000)
  function fail(e){if(done)return;done=true;clearTimeout(timer);socket.destroy();reject(e)}
  socket.on('error',fail)
  socket.on('connect',()=>socket.write(req))
  socket.on('data',d=>{
   if(done)return
   try{
    b=Buffer.concat([b,d])
    if([36,47].includes(opcode)&&!chosen){
     if(!b.length||b[0]!==0||b.length>4096)throw Error('Unexpected BDP portion frame')
     if(b.length<2)return
     const frame=b.subarray(1)
     // BDP uses a fixed dialogue tag; the subsequent ACK echoes the request token.
     const size=packetSize(frame,11,false)
     if(size===null||frame.length<size)return
     if(frame.length!==size)throw Error('Unexpected trailing portion data')
     const reply=choosePortion(frame,11)
     const validReply = Buffer.isBuffer(reply) && (opcode === 47
      ? reply.length === 3 && reply[0] === 0 && [48,49].includes(reply[1]) && reply[2] === 10
      : /^\x00(?:0|[1-9][0-9]?)\n$/.test(reply.toString('latin1')))
     if (!validReply) throw Error('Invalid BDP list response')
     chosen=true
     b=Buffer.alloc(0)
     socket.write(reply)
     return
    }
    if(b.length>1048584||b[0]!==token)throw Error('Invalid local BDP response')
    const n=opcode===2?1:packetSize(b,token,isCommand)
    if(n!==null&&b.length>n)throw Error('Unexpected local BDP response')
    if(n!==null&&b.length===n)socket.end()
   }catch(e){fail(e)}
  })
  socket.on('close',hadError=>{
   if(done)return
   try{
    if(hadError||!b.length||b[0]!==token||(opcode===2?b.length!==1:packetSize(b,token,isCommand)!==b.length))throw Error('Incomplete local BDP response')
    done=true;clearTimeout(timer);resolve(b)
   }catch(e){fail(e)}
  })
 })
}
function makeLocalSession(){
 let token=crypto.randomInt(33,127)
 const send=(op,arg,cmd,choosePortion)=>{token=token===126?33:token+1;return localExchange(token,op,arg,cmd,choosePortion)}
 const query=async()=>{const r=await send(19,'1',false);const f=fields(body(r,false));if(!f.length||f.some(([k,v])=>k!==1||!Buffer.isBuffer(v)))throw Error('Missing salon data');tableState(r,10);return r}
 async function ready(){
  try{return await query()}catch{
   // Reset only this explicitly registered client and only before a new operation.
   for(const [op,arg] of [[202,''],[2,'38.05|0'],[1,''],[101,'']]){
    const r=await send(op,arg,op!==2)
    if(op!==2){const a=ack(r);if(a.flags.length||a.strings.length)throw Error('Unexpected initialization dialogue')}
   }
   return query()
  }
 }
 return {send,ready}
}

function makeDirectExecutor({run,checkedJob,session=makeLocalSession()}){
 const journal=path.join(__dirname,'direct-execution.json')
 const {send,ready}=session
 const snap=mesa=>native.validateSnapshot(JSON.parse(run(process.execPath,[path.join(__dirname,'native-snapshot.cjs'),String(mesa)],30000).trim()),mesa)
 return async function direct(job){
  if(!Array.isArray(job?.items))return null
  const hasNative=job.items.some(x=>x.native!==undefined)
  if(hasNative&&job.items.some(x=>x.native!==2||x.pack||x.generalNote||x.notes?.length||x.extras?.length))return null
  if(hasNative&&(job.items.length!==1||job.items[0].plu!==80||job.items[0].portion!=='medio'||job.items[0].quantity!==1))return null
  let started=false
  try{
   if(fs.existsSync(journal))return {status:'uncertain',detail:'Existe una operaciÃƒÂ³n directa pendiente de conciliaciÃƒÂ³n. No se repite.'}
   if(hasNative)native.checkedNativeJob(job)
   else checkedJob(job)

   const mesa=job.table_number,before=snap(mesa)
   if(!plainSnapshot(before)||hasNative&&before.headers.length)return null
   const items=hasNative?job.items:job.items.map(x=>({...x,native:2,unitPrice:x.price,portion:'entero',portionDialog:false,nativeLabel:x.name,notes:[],extras:[]}))
   try{native.validateCatalog(before,items)}catch{return null}
   const cat=new Map(before.catalog.map(p=>[p.plu,p]))
   if(items.some(x=>!['1','2'].includes(String(cat.get(x.plu)?.printRoute??'').trim())))return null
   let state
   try{state=tableState(await ready(),mesa)}catch(e){console.error(new Date().toISOString(),'Local BDP preflight:',String(e.message).slice(0,120));return null}
   if(state.joined||state.reserved||state.principal!==mesa||(!before.headers.length&&state.code!==0)||(before.headers.length&&state.code!==1))return null
   const expected=sqlBag(before);let total=money(before.headers[0]?.total??0)
   fs.writeFileSync(journal,JSON.stringify({jobId:job.id,mesa,stage:'selecting'}),{flag:'wx'})
   started=true
   const open=ack(await send(17,'1,'+mesa,true))
   if(open.flags.length!==2||!open.flags[0]||open.flags[1]||open.strings.length!==1||open.strings[0]!=='1')throw Error('Unexpected table selection')
   const initial=preview(await send(22,'0',false))
   if(initial.mesa!==mesa||initial.total!==total||!sameMap(initial.bag,expected))throw Error('Selected order differs from BDP baseline')
   for(const x of items)for(let i=0;i<x.quantity;i++){
    const product=cat.get(x.plu)
    const a=ack(x.portionDialog
     ?await send(47,String(x.plu),true,(frame,token)=>portionReply(frame,token,native.catalogPortionLabels(product,x),x))
     :await send(25,String(x.plu),true));total+=money(x.unitPrice)
    if(a.flags.length!==9||a.flags.some(Boolean)||a.strings.length!==3||amount(a.strings[0])!==total||a.strings[1]!==''||a.strings[2]!=='0')throw Error('Unexpected product response')
    const k=key(x.plu,x.nativeLabel);expected.set(k,(expected.get(k)||0)+1)
   }
   const final=preview(await send(22,'0',false))
   if(final.mesa!==mesa||final.total!==total||!sameMap(final.bag,expected))throw Error('Final order differs from expected')
   const a=ack(await send(24,'',true))
   if(a.flags.length||a.strings.length)throw Error('Unexpected acceptance dialogue')
   const after=snap(mesa)
   if(!plainSnapshot(after,hasNative)||!native.verifyNativeDelta(before,after,items)||!sameMap(sqlBag(after),expected)||money(after.headers[0]?.total)!==total)throw Error('Independent BDP reconciliation mismatch')
   fs.unlinkSync(journal)
   return {status:'confirmed',detail:'Comanda directa local aceptada por BDP y conciliada sin Android ni pulsaciones.'}
  }catch(e){
   console.error(new Date().toISOString(),'Direct BDP:',String(e.message).slice(0,180))
   return {status:started?'uncertain':'rejected',detail:started?'Revisar la mesa en BDP; no se repetirÃƒÂ¡ la operaciÃƒÂ³n directa.':'No se iniciÃƒÂ³ la comanda directa.'}
  }
 }
}
module.exports={fields,body,cancellationAcknowledgement,cancellationPreview,cancellationReasonReply,verifyCancelAcknowledgement,makeDirectExecutor,makeLocalSession,localExchange,exchange,preview,tableState,ack,plainSnapshot,packetSize,portionReply}
