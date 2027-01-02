'use strict'
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto')
const wire=require('../direct-supplements-stage/wire.cjs'),native=require('../native.cjs')
const {assignHabitual,customerContext}=require('./habitual.cjs')
const {safeSnapshot,verifyDelta,parseSubRows,parseHeader,rawHeader,compareExtras,expectedExtra,extraAck}=require('../direct-supplements-stage/supplements.cjs')
const CAPABILITY='[direct-pack-v1]'
const MIX_CAPABILITY='[direct-pack-mix-v1]'
const MODIFIERS_CAPABILITY='[direct-modifiers-v1]'
const norm=s=>String(s??'').normalize('NFC').trim().replace(/\s+/gu,' ').toUpperCase()
const cents=n=>Math.round(Number(n)*100)
const key=(plu,n)=>JSON.stringify([Number(plu),norm(n)])
const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort())
function packRequest(op,arg,command,note){
 const text=op===56&&command&&arg==='0'&&typeof note==='string'&&/^[\x20-\x7e]{1,40}$/.test(note)&&!note.includes('%')
 const valid=text||note===undefined&&(([52,170,171].includes(op)&&!command&&arg==='')||([54,172].includes(op)&&command&&arg==='')||([40,174,175].includes(op)&&command&&/^[1-9]\d{0,5}$/.test(arg)))
 if(!valid)throw Error('Unsupported pack command')
 const token=crypto.randomInt(33,127)
 return new Promise((resolve,reject)=>{
  const socket=net.createConnection({host:'192.168.1.100',port:50000,localAddress:'10.254.254.2'})
  let b=Buffer.alloc(0),settled=false,answered=!text
  const timer=setTimeout(()=>fail(Error('BDP pack reply timed out')),3000)
  function fail(e){if(settled)return;settled=true;clearTimeout(timer);socket.destroy();reject(e)}
  socket.on('error',fail)
  socket.on('connect',()=>socket.write(Buffer.concat([Buffer.from([token,op]),Buffer.from(arg,'ascii')])))
  socket.on('data',d=>{if(settled)return;try{
   b=Buffer.concat([b,d])
   if(!answered){
    const prompt=Buffer.concat([Buffer.from([0,13]),Buffer.from('COMENTARIO LIBRE|','ascii')])
    if(b.length<prompt.length&&prompt.subarray(0,b.length).equals(b))return
    if(!b.equals(prompt))throw Error('BDP did not request a free-text comment')
    b=Buffer.alloc(0);answered=true
    socket.write(Buffer.concat([Buffer.from([0,1]),Buffer.from(note+'\n','ascii')]))
    return
   }
   const length=wire.packetSize(b,token,command)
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
async function configureNotes(id, notes, send){
 checkAck(wire.ack(await send(40,String(id),true)),[true],[])
 const expected=new Map()
 const read=async()=>compareExtras(parseSubRows(await send(52,'',false)),expected)
 await read()
 for(const note of notes){
  const a=wire.ack(await send(56,'0',true,note))
  if(a.flags.length!==1||!a.flags[0]||a.strings.length!==3||!/^\d+$/.test(a.strings[0])||!/^1(?:[.,]0{1,4})?$/.test(a.strings[1])||norm(a.strings[2])!==norm(note))throw Error('BDP did not acknowledge the exact comment')
  const k=norm(note);expected.set(k,(expected.get(k)??0)+1);await read()
 }
 // On this editor, native Back is save; the Cancel button is different.
 checkAck(wire.ack(await send(54,'',true)),[false],[])
}
async function configureExtras(id,item,session,header){
 const expected=new Map();let total=0
 const open=()=>session.send(41,String(id),true)
 const read=async()=>compareExtras(parseSubRows(await session.send(132,'',false)),expected)
 checkAck(wire.ack(await open()),[true],[])
 parseHeader(await header(),item.nativeLabel,0);await read()
 for(const e of item.extras)for(let i=0;i<e.quantity;i++){
  total+=cents(e.unitPrice)
  extraAck(wire.ack(await session.send(136,String(e.plu),true)),total)
  const k=norm(e.name);expected.set(k,(expected.get(k)??0)+1)
  await read();parseHeader(await header(),item.nativeLabel,total)
 }
 checkAck(wire.ack(await session.send(134,'',true)),[],[])
 checkAck(wire.ack(await open()),[true],[])
 parseHeader(await header(),item.nativeLabel,total);await read()
 checkAck(wire.ack(await session.send(134,'',true)),[],[])
 return total
}
function distinctParent(previous,current,item){
 const old=new Map(previous.lines.map(x=>[x.id,x])),next=new Map(current.lines.map(x=>[x.id,x]))
 if(previous.lines.some(x=>JSON.stringify(next.get(x.id))!==JSON.stringify(x)))throw Error('BDP merged a previous line; cannot attach modifiers safely')
 const fresh=current.lines.filter(x=>!old.has(x.id))
 if(fresh.length!==1||fresh[0].plu!==item.plu||fresh[0].name!==norm(item.nativeLabel)||fresh[0].qty!==1)throw Error('Cannot identify the new line for modifiers')
 return fresh[0].id
}
function readOrder(frame){
 const fields=wire.fields(wire.body(frame,false)),get=(r,n)=>r.find(([id])=>id===n)?.[1]
 const mesa=String(get(fields,2)),amount=String(get(fields,1)),bag=new Map(),lines=[],ids=new Set()
 if(!/^\d+$/.test(mesa)||!/^\d+(?:[,.]\d{1,2})?$/.test(amount))throw Error('Invalid BDP table or total')
 for(const [,value] of fields.filter(([id])=>id===4)){
  if(!Buffer.isBuffer(value))throw Error('Invalid BDP row')
  const row=wire.fields(value),raw=String(get(row,2)),kind=get(row,6)??0
  if([1,2,3,4,5,6].includes(kind))continue // native modifier subrows are reconciled on the parent and in SQL
  const plu=Number(String(get(row,5))),name=String(get(row,3)??''),id=get(row,1)
  if(!(kind===0||kind===7&&get(row,4)===9&&plu===136)||!/^\d+(?:[,.]0{1,4})?$/.test(raw)||!Number.isSafeInteger(plu)||plu<1||!name.trim())throw Error('Unexpected BDP row kind')
  const n=Number(raw.replace(',','.'))
  if(!Number.isSafeInteger(n)||n<1)throw Error('Invalid BDP units')
  if(!Number.isSafeInteger(id)||id<1||ids.has(id))throw Error('Unclear BDP line identity')
  ids.add(id);lines.push({id,plu,name:norm(name),qty:n})
  const k=key(plu,name);bag.set(k,(bag.get(k)??0)+n)
 }
 return {mesa:Number(mesa),total:cents(amount.replace(',','.')),bag,lines}
}
function makePackExecutor({snapshot,session,packSend=packRequest,header=rawHeader,enableMix=false,enableHabitual=false,enableStandaloneModifiers=false,assignCustomer=assignHabitual,journalPath=path.join(__dirname,'..','direct-execution.json')}){
 return async job=>{
  let started=false
  try{
   if(fs.existsSync(journalPath))return {status:'uncertain',detail:'Existe una comanda pendiente de conciliar.'}
   native.checkedNativeJob(job)
   const {table_number:mesa}=job
   const general=job.items[0]?.generalNote
   const customer=job.items[0]?.habitual
   if(customer){if(!enableHabitual)throw Error('Envío a cliente habitual no habilitado.');customerContext(customer,mesa)}
   const standaloneModifiers=enableStandaloneModifiers&&!!(general||job.items.some(x=>x.notes.length))
   if(!customer&&!job.items.some(x=>x.pack)&&!standaloneModifiers||!enableMix&&job.items.some(x=>x.generalNote||x.notes.length||x.extras.length)||job.items.some(x=>x.pack&&x.extras.length))throw Error('El TPV no admite esta combinación de modificadores del pack.')

   const before=await snapshot(mesa)
   if(!safeSnapshot(before))throw Error('No se puede conciliar la cuenta actual.')
   if(customer&&before.headers.length&&Number(before.headers[0].customerCode)!==customer.code)throw Error('Hay una cuenta de esa mesa con otra ficha o sin ficha. Comprueba BDP.')

   if(customer&&(!Number.isInteger(customer.tier)||customer.tier<1||customer.tier>5||customer.tier!==before.habitualTier))throw Error('La tarifa activa del cliente en BDP ha cambiado. No se ha enviado la comanda.')
   const pricedBefore=customer&&customer.tier!==1?{...before,catalog:before.catalog.map(p=>({...p,price:p['price'+customer.tier],halfPrice:p['half'+customer.tier],thirdPrice:p['third'+customer.tier]}))}:before
   native.validateCatalog(pricedBefore,job.items)
   // Prefer an ordinary line per route to carry any general note. Do not send a separate aviso.
   const ordered=general?[...job.items].sort((a,b)=>Number(!!a.pack)-Number(!!b.pack)):job.items
   const proposed=native.planGeneralNote(before,ordered,general)
   if(general&&!proposed.inline)throw Error('No hay una línea nueva inequívoca para el comentario general.')
   const items=proposed.items

   const products=new Map(before.catalog.map(p=>[p.plu,p]))
   for(const x of items){
    if(!x.pack&&!['1','2'].includes(String(products.get(x.plu)?.printRoute??'').trim()))throw Error('Destino de impresión no verificado.')
    if(x.extras.some(e=>expectedExtra(e.plu,x.plu,x.portion)!==e.plu||!['1','2'].includes(String(products.get(e.plu)?.printRoute??'').trim()))||new Set(x.extras.map(e=>norm(e.name))).size!==x.extras.length)throw Error('Suplemento o destino de impresión no verificado.')
   }
   const salon=await session.ready()
   let state
   try{state=wire.tableState(salon,mesa)}catch(e){if(!customer||e.message!=='Table not present in BDP salon')throw e}
   if(state&&(state.joined||state.reserved||state.principal!==mesa||state.code!==(before.headers.length?1:0)))throw Error('Mesa no disponible.')

   const expected=new Map();let total=cents(before.headers[0]?.total??0)
   const add=(plu,name,q)=>{const k=key(plu,name);expected.set(k,(expected.get(k)??0)+q)}
   for(const l of before.lines)add(l.plu,l.name,Number(l.qty))
   const marker={jobId:job.id,mesa,operation:'direct-pack',stage:'opening',startedAt:new Date().toISOString()}
   fs.writeFileSync(journalPath,JSON.stringify(marker),{flag:'wx',flush:true});started=true
   const stage=value=>{marker.stage=value;fs.writeFileSync(journalPath,JSON.stringify(marker),{flush:true})}
   const read=async()=>{const p=readOrder(await session.send(22,'0',false));if(p.mesa!==mesa||p.total!==total||!same(p.bag,expected))throw Error('Comanda distinta de lo solicitado.');return p}
   checkAck(wire.ack(await session.send(17,'1,'+mesa,true)),[true,false],['1'])
   let previous=await read()
   if(native.inspection(await snapshot(mesa)).fingerprint!==native.inspection(before).fingerprint)throw Error('La mesa cambió después de abrirla.')
   if(customer&&!before.headers.length){
    stage('assigning-customer')
    await assignCustomer(customer,total)
    previous=await read()
   }

   for(const x of items)for(let i=0;i<x.quantity;i++){
    stage(x.pack?'configuring-pack':'adding-product')
    const p=products.get(x.plu)
    const raw=x.portionDialog?await session.send(47,String(x.plu),true,(f,t)=>wire.portionReply(f,t,native.catalogPortionLabels(p,x),x)):await session.send(25,String(x.plu),true)
    total+=cents(x.unitPrice)
    const flags=Array(9).fill(false);if(x.pack)flags[6]=true
    checkAck(wire.ack(raw),flags,[...amounts(total),'','0'])
    if(x.pack)await configurePack(x,packSend)
    add(x.plu,x.nativeLabel,1);let current=await read()
    if(x.extras.length||x.notes.length){
     const id=distinctParent(previous,current,x)
     if(x.extras.length){stage('adding-supplements');total+=await configureExtras(id,x,session,header);current=await read()}
     if(x.notes.length){stage('adding-notes');await configureNotes(id,x.notes,packSend);current=await read()}
    }
    previous=current
   }
   stage('sending-to-kitchen')
   checkAck(wire.ack(await session.send(24,'',true)),[],[])
   const after=await snapshot(mesa)
   if(!safeSnapshot(after)||customer&&(Number(after.headers[0]?.customerCode)!==customer.code||after.habitualTier!==customer.tier)||!verifyDelta(before,after,items)||cents(after.headers[0]?.total)!==total)throw Error('No coincide la conciliación de los platos en BDP.')
   if(JSON.parse(fs.readFileSync(journalPath,'utf8')).jobId!==job.id)throw Error('El registro de operación cambió.')
   fs.unlinkSync(journalPath)
   return {status:'confirmed',detail:customer?'Comanda, mesa y ficha del cliente conciliadas en BDP.':job.items.some(x=>x.pack)?'Plato Marbella y sus elecciones conciliados en BDP.':'Comanda, suplementos y comentarios conciliados en BDP.'}
  }catch(e){
   // Closing/resetting an incomplete BDP session may itself print. Retain the journal
   // and do not send a reset, accept, cancel, or automatic retry when in doubt.
   console.error('Direct pack:',String(e.message).slice(0,200))
   return {status:started?'uncertain':'rejected',detail:started?'Revisar el envío en BDP. No se repite automáticamente.':String(e.message)}
  }
 }
}
module.exports={CAPABILITY,MIX_CAPABILITY,MODIFIERS_CAPABILITY,makePackExecutor,readDefinition,configurePack,configureNotes}
