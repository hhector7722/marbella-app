'use strict'
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto')
const wire=require('../direct-supplements-stage/wire.cjs'),native=require('../native.cjs')
const {safeSnapshot,verifyDelta,parseSubRows}=require('../direct-supplements-stage/supplements.cjs')
const CAPABILITY='[direct-pack-v1]'
const norm=s=>String(s??'').normalize('NFC').trim().replace(/\s+/gu,' ').toUpperCase()
const cents=n=>Math.round(Number(n)*100)
const key=(plu,n)=>JSON.stringify([Number(plu),norm(n)])
const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort())
function packRequest(op,arg,command){
 const valid=([170,171].includes(op)&&!command&&arg==='')||(op===172&&command&&arg==='')||([174,175].includes(op)&&command&&/^[1-9]\d{0,5}$/.test(arg))
 if(!valid)throw Error('Unsupported pack command')
 const token=crypto.randomInt(33,127)
 return new Promise((resolve,reject)=>{
  const socket=net.createConnection({host:'192.168.1.100',port:50000,localAddress:'10.254.254.2'})
  let b=Buffer.alloc(0),settled=false
  const timer=setTimeout(()=>fail(Error('BDP pack reply timed out')),3000)
  function fail(e){if(settled)return;settled=true;clearTimeout(timer);socket.destroy();reject(e)}
  socket.on('error',fail)
  socket.on('connect',()=>socket.write(Buffer.concat([Buffer.from([token,op]),Buffer.from(arg,'ascii')])))
  socket.on('data',d=>{if(settled)return;try{
   b=Buffer.concat([b,d]);const length=wire.packetSize(b,token,command)
   if(b.length>1048584||length!==null&&b.length>length)throw Error('Unexpected BDP pack response')
   if(b.length===length)socket.end()
  }catch(e){fail(e)}})
  socket.on('close',hadError=>{if(settled)return;try{
   if(hadError||!b.length||wire.packetSize(b,token,command)!==b.length)throw Error('Incomplete pack response')
   settled=true;clearTimeout(timer);resolve(b)
  }catch(e){fail(e)}})
 })
}
function readDefinition(frame){
 const get=(buf,k)=>wire.fields(buf).filter(([id])=>id===k).map(([,v])=>v)
 const index=buf=>{if(!Buffer.isBuffer(buf))throw Error('Invalid pack option');const x=get(buf,1);if(x.length!==1||!Number.isSafeInteger(x[0])||x[0]<1)throw Error('Invalid pack code');return x[0]}
 const options=(buf,depth=0)=>{if(depth>4||!Buffer.isBuffer(buf))throw Error('Invalid pack group');return [...get(buf,2).map(index),...get(buf,3).flatMap(b=>options(b,depth+1))]}
 const root=wire.body(frame,false),seen=new Map()
 for(const g of get(root,3)){
  if(!Buffer.isBuffer(g))throw Error('Invalid group')
  const h=get(g,1);if(h.length!==1)throw Error('Incomplete pack header')
  const id=index(h[0]);if(seen.has(id))throw Error('Duplicate pack group')
  const name=get(h[0],2);if(name.length!==1||!Buffer.isBuffer(name[0]))throw Error('Unknown group name')
  const choices=options(g);if(new Set(choices).size!==choices.length)throw Error('Duplicate PLU in pack')
  seen.set(id,{name:norm(name[0]),choices})
 }
 return seen
}
const labels=new Map([[1,'PLAT 1'],[2,'PLAT 2'],[3,'GUARNICIO']])
const amounts=n=>[String(Math.trunc(n/100))+','+String(n%100).padStart(2,'0')]
function checkAck(a,flags,strings){
 if(!same(a.flags.map((f,i)=>i+':'+f),flags.map((f,i)=>i+':'+f))||JSON.stringify(a.strings)!==JSON.stringify(strings))throw Error('Unexpected BDP acknowledgement')
}
async function configurePack(item,packSend) {
 const groups=readDefinition(await packSend(170,'',false)),price=amounts(cents(item.unitPrice))[0]
 const read=async expected=>{
  const rows=parseSubRows(await packSend(171,'',false))
  if(rows.some(r=>r.quantity!==1)||!same(rows.map(r=>r.name),expected.map(x=>norm(x.name))))throw Error('Pack selections do not match BDP readback')
 }
 const select=async(group,count)=>checkAck(wire.ack(await packSend(175,String(group),true)),[],[price+'€ ('+count+'/99)',labels.get(group)])
 const plan=[...labels].map(([group,label])=>{
  const live=groups.get(group),choices=item.pack.filter(x=>x.group===group)
  if(!live||live.name!==label||choices.some(c=>!live.choices.includes(c.plu)))throw Error('Live pack differs from selected dishes')
  return {group,choices}
 })
 for(const {group,choices} of plan){
  await select(group,0);await read([])
  for(const [i,x] of choices.entries()){
   const a=wire.ack(await packSend(174,String(x.plu),true))
   if(a.flags.length!==1||a.flags[0]!==true||a.strings.length!==5||!/^\d+$/.test(a.strings[0])||a.strings[1]!=='1'||norm(a.strings[2])!==norm(x.name)||a.strings[3]!==price+'€ ('+(i+1)+'/99)'||a.strings[4]!==price)throw Error('Unexpected BDP dish confirmation')
   await read(choices.slice(0,i+1))
  }
 }
 for(const {group,choices} of plan){await select(group,choices.length);await read(choices)}
 checkAck(wire.ack(await packSend(172,'',true)),[true],[''])
}
// Type 9 is a native pack parent. The ordinary parser omits such lines or
// rejects BDP's three-decimal unit string (e.g. 1,000).
function readOrder(frame){
 const fields=wire.fields(wire.body(frame,false)),get=(r,n)=>r.find(([id])=>id===n)?.[1]
 const mesa=String(get(fields,2)),amount=String(get(fields,1)),bag=new Map()
 if(!/^\d+$/.test(mesa)||!/^\d+(?:[,.]\d{1,2})?$/.test(amount))throw Error('Invalid BDP table or total')
 for(const [,value] of fields.filter(([id])=>id===4)){
  if(!Buffer.isBuffer(value))throw Error('Invalid BDP row')
  const row=wire.fields(value),raw=String(get(row,2)),kind=get(row,6)??0
  const plu=Number(String(get(row,5))),name=String(get(row,3)??'')
  if(!(kind===0||kind===7&&get(row,4)===9&&plu===136)||!/^\d+(?:[,.]0{1,4})?$/.test(raw)||!Number.isSafeInteger(plu)||plu<1||!name.trim())throw Error('Unexpected BDP row kind')
  const n=Number(raw.replace(',','.'))
  if(!Number.isSafeInteger(n)||n<1)throw Error('Invalid BDP units')
  const k=key(plu,name);bag.set(k,(bag.get(k)??0)+n)
 }
 return {mesa:Number(mesa),total:cents(amount.replace(',','.')),bag}
}
function makePackExecutor({snapshot,session,packSend=packRequest,journalPath=path.join(__dirname,'..','direct-execution.json')}){
 return async job=>{
  let started=false
  try{
   if(fs.existsSync(journalPath))return {status:'uncertain',detail:'Existe una comanda pendiente de conciliar.'}
   native.checkedNativeJob(job)
   const {table_number:mesa,items}=job
   if(!items.some(x=>x.pack)||items.some(x=>x.generalNote||x.notes.length||x.extras.length))throw Error('El pack directo no admite comentarios o suplementos en ese envío.')
   const before=await snapshot(mesa)
   if(!safeSnapshot(before))throw Error('No se puede conciliar la cuenta actual.')
   native.validateCatalog(before,items)
   const products=new Map(before.catalog.map(p=>[p.plu,p]))
   for(const x of items)if(!x.pack&&!['1','2'].includes(String(products.get(x.plu)?.printRoute??'').trim()))throw Error('Destino de impresión no verificado.')
   const state=wire.tableState(await session.ready(),mesa)
   if(state.joined||state.reserved||state.principal!==mesa||state.code!==(before.headers.length?1:0))throw Error('Mesa no disponible.')
   const expected=new Map();let total=cents(before.headers[0]?.total??0)
   const add=(plu,name,q)=>{const k=key(plu,name);expected.set(k,(expected.get(k)??0)+q)}
   for(const l of before.lines)add(l.plu,l.name,Number(l.qty))
   const marker={jobId:job.id,mesa,operation:'direct-pack',stage:'opening',startedAt:new Date().toISOString()}
   fs.writeFileSync(journalPath,JSON.stringify(marker),{flag:'wx',flush:true});started=true
   const stage=value=>{marker.stage=value;fs.writeFileSync(journalPath,JSON.stringify(marker),{flush:true})}
   const read=async()=>{const p=readOrder(await session.send(22,'0',false));if(p.mesa!==mesa||p.total!==total||!same(p.bag,expected))throw Error('Comanda distinta de lo solicitado.')}
   checkAck(wire.ack(await session.send(17,'1,'+mesa,true)),[true,false],['1'])
   await read()
   if(native.inspection(await snapshot(mesa)).fingerprint!==native.inspection(before).fingerprint)throw Error('La mesa cambió después de abrirla.')
   for(const x of items)for(let i=0;i<x.quantity;i++){
    stage(x.pack?'configuring-pack':'adding-product')
    const p=products.get(x.plu)
    const raw=x.portionDialog?await session.send(47,String(x.plu),true,(f,t)=>wire.portionReply(f,t,[p.whole,p.half],x)):await session.send(25,String(x.plu),true)
    total+=cents(x.unitPrice)
    const flags=Array(9).fill(false);if(x.pack)flags[6]=true
    checkAck(wire.ack(raw),flags,[...amounts(total),'','0'])
    if(x.pack)await configurePack(x,packSend)
    add(x.plu,x.nativeLabel,1);await read()
   }
   stage('sending-to-kitchen')
   checkAck(wire.ack(await session.send(24,'',true)),[],[])
   const after=await snapshot(mesa)
   if(!safeSnapshot(after)||!verifyDelta(before,after,items)||cents(after.headers[0]?.total)!==total)throw Error('No coincide la conciliación de los platos en BDP.')
   if(JSON.parse(fs.readFileSync(journalPath,'utf8')).jobId!==job.id)throw Error('El registro de operación cambió.')
   fs.unlinkSync(journalPath)
   return {status:'confirmed',detail:'Plato Marbella y sus elecciones conciliados en BDP.'}
  }catch(e){
   // Closing/resetting an incomplete BDP session may itself print. Retain the journal
   // and do not send a reset, accept, cancel, or automatic retry when in doubt.
   console.error('Direct pack:',String(e.message).slice(0,200))
   return {status:started?'uncertain':'rejected',detail:started?'Revisar el envío del pack en BDP. No se repite automáticamente.':String(e.message)}
  }
 }
}
module.exports={CAPABILITY,makePackExecutor,readDefinition,configurePack}
