'use strict'
// Native supplements via the registered local BDP session. No SQL writes or Android.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto')
const native=require('../native.cjs'),wire=require('./wire.cjs')
const cents=n=>Math.round(Number(n)*100)
const label=s=>String(s??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleUpperCase('es-ES')
const amount=s=>{const m=String(s).trim().match(/^(\d+)(?:[,.](\d{1,2}))?(?:\s*€)?$/u);if(!m)throw Error('Invalid BDP amount');return Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'))}
const qty=s=>{if(!/^\d+(?:[,.]\d{1,4})?$/.test(String(s)))throw Error('Invalid BDP quantity');const n=Number(String(s).replace(',','.'));if(!Number.isSafeInteger(n)||n<=0)throw Error('Noninteger BDP quantity');return n}
const pairs=new Map([[115,122],[116,123],[117,124],[118,125],[119,126],[120,127]])
const reverse=new Map([...pairs].map(([a,b])=>[b,a]))
const sandwich=id=>[79,80,81,83,84,94,95,96,97,98,99,100,101,102,103,104,215].includes(id)
function expectedExtra(plu,parent,portion){if(!sandwich(parent))return plu;const whole=reverse.get(plu)??plu;return portion==='medio'?(pairs.get(whole)??whole):whole}
function safeSnapshot(s){
 if(s.paymentCount!==0||s.headers.length>1||s.menus.length)return false
 // Existing zero-supplement pack details and ordinary comments are immutable baseline data.
 const parents=new Map(s.lines.map(l=>[l.line,l]))
 if((s.packs??[]).some(e=>!parents.has(e.parent)||!Number.isSafeInteger(Number(e.qty))||Number(e.qty)<1||Number(e.printed)<Number(e.qty)||!Number.isFinite(Number(e.price))||cents(e.price)!==0||!Number.isFinite(Number(e.supplement))||cents(e.supplement)!==0||e.addPrice))return false
 if(s.notes.some(e=>!parents.has(e.parent)||!Number.isFinite(Number(e.qty))||Number(e.qty)<=0||Number(e.kind)!==0||Number(e.subline)!==0))return false
 let total=0
 for(const l of s.lines){
  const n=Number(l.qty),p=Number(l.portion),es=s.extras.filter(e=>e.parent===l.line)
  if(!Number.isSafeInteger(n)||n<1||(![0,1,2].includes(p)&&!(p===3&&Number(l.plu)===21&&label(l.name)===label("TORRADES PERNIL TOMAQ")))||Number(l.printed)<n||cents(l.price)<=0||es.some(e=>!Number.isSafeInteger(Number(e.qty))||Number(e.qty)<=0||cents(e.price)<=0||cents(e.total)!==Number(e.qty)*cents(e.price)||Number(e.kind)!==0||Number(e.subline)!==0))return false
  if(cents(l.total)!==n*cents(l.price)+es.reduce((sum,e)=>sum+cents(e.total),0))return false
  total+=cents(l.total)
 }
 return total===cents(s.headers[0]?.total??0)
}
const key=(plu,n)=>JSON.stringify([Number(plu),label(n)])
function bag(lines){const b=new Map();for(const l of lines){const k=key(l.plu,l.label??l.name);b.set(k,(b.get(k)??0)+Number(l.quantity??l.qty))}return b}
function sameBag(a,b){return a.size===b.size&&[...a].every(([k,v])=>b.get(k)===v)}
function comparePreview(p,mesa,total,expected){if(p.mesa!==mesa||p.total!==total||!sameBag(bag(p.lines),expected))throw Error('BDP preview differs from expected order');return p}
function newParent(before,after,item){
 const old=new Map(before.lines.map(x=>[x.id,x])),next=new Map(after.lines.map(x=>[x.id,x]))
 if(before.lines.some(x=>{const n=next.get(x.id);return !n||n.plu!==x.plu||n.quantity!==x.quantity||n.label!==x.label}))throw Error('BDP merged or changed a previous line; cannot attach supplement safely')
 const fresh=after.lines.filter(x=>!old.has(x.id))
 if(fresh.length!==1||fresh[0].plu!==item.plu||fresh[0].label!==label(item.nativeLabel)||fresh[0].quantity!==1)throw Error('New supplement parent is ambiguous')
 return fresh[0].id
}
function parseSubRows(b){
 const result=[],ids=new Set()
 for(const [k,v] of wire.fields(wire.body(b,false))){
  if(k!==1||!Buffer.isBuffer(v))throw Error('Invalid supplement rows')
  const rows=wire.fields(v)
  if(rows.length!==3||rows[0][0]!==1||rows[1][0]!==2||rows[2][0]!==3||!Number.isSafeInteger(rows[0][1])||rows[0][1]<1||!Buffer.isBuffer(rows[1][1])||!Buffer.isBuffer(rows[2][1]))throw Error('Invalid supplement row')
  const id=rows[0][1],name=label(new TextDecoder('utf-8',{fatal:true}).decode(rows[2][1])),quantity=qty(String(rows[1][1]))
  if(!name||ids.has(id))throw Error('Ambiguous supplement identity')
  ids.add(id);result.push({id,name,quantity})
 }
 return result
}
function compareExtras(actual,expected){const counts=new Map();for(const e of actual)counts.set(e.name,(counts.get(e.name)??0)+e.quantity);if(!sameBag(counts,expected))throw Error('Supplement readback differs from requested quantities')}
function parseHeader(s,parent,total){
 const p=s.split('|'),m=p[0]?.match(/^(\d+(?:[,.]\d{1,4})?)\s*\*\s*(.+)$/u)
 if(p.length!==5||!m||qty(m[1])!==1||label(m[2])!==label(parent)||!/^\d+$/.test(p[1])||amount(p[2])!==total||!/^\d+$/.test(p[3])||!['0','1'].includes(p[4]))throw Error('Selected supplement parent or price differs')
}
function rawHeader(){
 return new Promise((resolve,reject)=>{
  const token=crypto.randomInt(33,127),s=net.createConnection({host:'192.168.1.100',port:50000,localAddress:'10.254.254.2'})
  let b=Buffer.alloc(0),done=false
  const fail=e=>{if(done)return;done=true;clearTimeout(t);s.destroy();reject(e)}
  const t=setTimeout(()=>fail(Error('BDP supplement header timeout')),3000)
  s.on('connect',()=>s.write(Buffer.from([token,130])))
  s.on('data',d=>{b=Buffer.concat([b,d]);if(b.length>2048)fail(Error('Oversize BDP header'))})
  s.on('error',fail)
  s.on('close',hadError=>{if(done)return;try{if(hadError||b[0]!==token||b.length<2)throw Error('Incomplete supplement header');const h=new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(1));done=true;clearTimeout(t);resolve(h)}catch(e){fail(e)}})
 })
}
function emptyAck(a){if(a.flags.length||a.strings.length)throw Error('Unexpected BDP acknowledgement')}
function extraOpenAck(a){if(a.flags.length!==1||!a.flags[0]||a.strings.length)throw Error('BDP did not open supplement editor')}
function addAck(a,total){if(a.flags.length!==9||a.flags.some(Boolean)||a.strings.length!==3||amount(a.strings[0])!==total||a.strings[1]!==''||a.strings[2]!=='0')throw Error('Unexpected product acknowledgement')}
function extraAck(a,total){if(a.flags.length<2||a.flags.length>3||!a.flags.slice(0,2).some(Boolean)||a.strings.length<3||a.strings.length>4||amount(a.strings[a.strings.length-1])!==total)throw Error('Unexpected supplement acknowledgement')}
function aggregateExtras(snapshot){
 const rows=new Map()
 for(const e of snapshot.extras){
  const k=JSON.stringify([e.parent,e.plu,cents(e.price),Number(e.kind),Number(e.subline)])
  const prior=rows.get(k)
  if(prior){prior.qty=Number(prior.qty)+Number(e.qty);prior.total=(cents(prior.total)+cents(e.total))/100}
  else rows.set(k,{...e})
 }
 return {...snapshot,extras:[...rows.values()]}
}
function verifyDelta(before,after,items){
 // Preserve every association of already persisted products, including pack choices.
 const ids=new Set(before.lines.map(l=>l.line))
 const rows=a=>a.map(x=>JSON.stringify(x)).sort()
 for(const field of ['notes','extras','menus','packs']){
  if(JSON.stringify(rows(before[field]??[]))!==JSON.stringify(rows((after[field]??[]).filter(e=>ids.has(e.parent)))))return false
 }
 for(const l of before.lines.filter(l=>['notes','extras','menus','packs'].some(k=>(before[k]??[]).some(e=>e.parent===l.line)))){
  if(JSON.stringify(after.lines.find(x=>x.line===l.line))!==JSON.stringify(l))return false
 }
 return native.verifyNativeDelta(aggregateExtras(before),aggregateExtras(after),items)
}
function prepare(job,before){
 const isNative=job.items.some(x=>x.native!==undefined)
 const items=isNative?job.items:job.items.map(x=>({...x,native:2,unitPrice:x.price,portion:'entero',nativeLabel:x.name,portionDialog:false,notes:[],extras:[]}))
 const normalized=items.map(({price,...x})=>x)
 native.checkedNativeJob({...job,items:normalized})
 if(normalized.some(x=>x.pack||x.generalNote||x.notes.length))throw Error('Comments and packs require a separately verified executor')
 if(!safeSnapshot(before))throw Error('Existing account requires separate reconciliation')
 native.validateCatalog(before,normalized)
 const cat=new Map(before.catalog.map(p=>[p.plu,p]))
 for(const x of normalized){
  if(!['1','2'].includes(String(cat.get(x.plu)?.printRoute??'').trim()))throw Error('Unknown print route')
  if(x.extras.some(e=>expectedExtra(e.plu,x.plu,x.portion)!==e.plu||!['1','2'].includes(String(cat.get(e.plu)?.printRoute??'').trim())))throw Error('Wrong supplement format or print route')
  if(new Set(x.extras.map(e=>label(e.name))).size!==x.extras.length)throw Error('Ambiguous supplement names')
 }
 return {items:normalized,cat}
}
function makeSupplementExecutor({snapshot,session=wire.makeLocalSession(),header=rawHeader,journalPath=path.join(__dirname,'..','direct-execution.json')}){
 return async job=>{
  let started=false
  try{
   if(fs.existsSync(journalPath))return {status:'uncertain',detail:'Existe una operación pendiente de conciliación.'}
   const mesa=job.table_number,before=await snapshot(mesa),{items,cat}=prepare(job,before)
   const state=wire.tableState(await session.ready(),mesa)
   if(state.joined||state.reserved||state.principal!==mesa||state.code!==(before.headers.length?1:0))throw Error('Mesa no disponible')
   let total=cents(before.headers[0]?.total??0),expected=bag(before.lines)
   fs.writeFileSync(journalPath,JSON.stringify({jobId:job.id,mesa,operation:'supplements',stage:'selecting',startedAt:new Date().toISOString()}),{flag:'wx',flush:true});started=true
   const stage=stage=>fs.writeFileSync(journalPath,JSON.stringify({jobId:job.id,mesa,operation:'supplements',stage}),{flush:true})
   const opened=wire.ack(await session.send(17,'1,'+mesa,true))
   if(opened.flags.length!==2||!opened.flags[0]||opened.flags[1]||opened.strings.length!==1||opened.strings[0]!=='1')throw Error('Unexpected table selection')
   const read=async()=>comparePreview(wire.cancellationPreview(await session.send(22,'0',false)),mesa,total,expected)
   let prev=await read()
   if(native.inspection(await snapshot(mesa)).fingerprint!==native.inspection(before).fingerprint)throw Error('Account changed after opening')
   for(const x of items)for(let n=0;n<x.quantity;n++){
    stage('adding-product')
    const p=cat.get(x.plu),a=wire.ack(x.portionDialog?await session.send(47,String(x.plu),true,(f,t)=>wire.portionReply(f,t,native.catalogPortionLabels(p,x),x)):await session.send(25,String(x.plu),true))
    total+=cents(x.unitPrice);addAck(a,total)
    const k=key(x.plu,x.nativeLabel);expected.set(k,(expected.get(k)??0)+1)
    let current=await read()
    if(x.extras.length){
     const id=newParent(prev,current,x)
     stage('opening-supplement')
     extraOpenAck(wire.ack(await session.send(41,String(id),true)))
     const requested=new Map();let sum=0
     parseHeader(await header(),x.nativeLabel,0)
     compareExtras(parseSubRows(await session.send(132,'',false)),requested)
     for(const e of x.extras)for(let i=0;i<e.quantity;i++){
      stage('adding-supplement')
      sum+=cents(e.unitPrice)
      extraAck(wire.ack(await session.send(136,String(e.plu),true)),sum)
      const name=label(e.name);requested.set(name,(requested.get(name)??0)+1)
      compareExtras(parseSubRows(await session.send(132,'',false)),requested)
      parseHeader(await header(),x.nativeLabel,sum)
     }
     stage('accepting-supplement')
     emptyAck(wire.ack(await session.send(134,'',true)));total+=sum
     current=await read()
     if(!current.lines.some(l=>l.id===id&&l.plu===x.plu&&l.label===label(x.nativeLabel)&&l.quantity===1))throw Error('Supplement parent changed')
     extraOpenAck(wire.ack(await session.send(41,String(id),true)))
     parseHeader(await header(),x.nativeLabel,sum)
     compareExtras(parseSubRows(await session.send(132,'',false)),requested)
     emptyAck(wire.ack(await session.send(134,'',true)))
     current=await read()
    }
    prev=current
   }
   await read();stage('accepting-account')
   emptyAck(wire.ack(await session.send(24,'',true)))
   const after=await snapshot(mesa)
   if(!safeSnapshot(after)||!verifyDelta(before,after,items)||!sameBag(bag(after.lines),expected)||cents(after.headers[0]?.total)!==total)throw Error('BDP SQL reconciliation failed')
   if(JSON.parse(fs.readFileSync(journalPath,'utf8')).jobId!==job.id)throw Error('Journal changed')
   fs.unlinkSync(journalPath)
   return {status:'confirmed',detail:'Comanda y suplementos asociados conciliados directamente en BDP.'}
  }catch(e){console.error(new Date().toISOString(),'Direct supplements:',String(e.message).slice(0,200));return {status:started?'uncertain':'rejected',detail:started?'Comprobar la cuenta en BDP. No se repetirá la operación.':String(e.message)}}
 }
}
module.exports={makeSupplementExecutor,rawHeader,verifyDelta,aggregateExtras,prepare,parseHeader,parseSubRows,compareExtras,newParent,safeSnapshot,expectedExtra,extraAck}
