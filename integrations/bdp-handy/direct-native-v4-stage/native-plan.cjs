'use strict'
// Staging only. No sockets or production job registration.
// Transport must demonstrate stable BDP line identities and comment readback
// before this executor is connected to the direct-only agent.
const {validateCatalog,validateSnapshot,verifyNativeDelta,checkedNativeJob}=require('../native.cjs')
const cents=x=>Math.round(Number(x)*100)
const label=x=>String(x??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleUpperCase('es-ES')
const validText=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&/^[\x20-\x7e]+$/.test(s)&&!/[|%]/.test(s)
const normNotes=n=>JSON.stringify([...n].sort())
function chunks(text){
 const result=[]
 while(text.length>40){const p=text.lastIndexOf(' ',40),cut=p>0?p:40;result.push(text.slice(0,cut));text=text.slice(cut).trim()}
 if(text)result.push(text)
 return result
}
function planDirectNative(job,snapshot){
 if(!job||!Array.isArray(job.items)||!job.items.length||job.items.length>20)throw Error('Invalid job')
 validateSnapshot(snapshot,job.table_number)
 if(snapshot.paymentCount!==0||snapshot.headers.length>1)throw Error('Account has payments or ambiguous identity')
 const units=[]
 let general=''
 for(const [index,item] of job.items.entries()){
  if(item.native!==2||item.pack||!Array.isArray(item.extras)||item.extras.length)throw Error('Pack and supplements require separately validated direct protocol')
  if(!Array.isArray(item.notes)||item.notes.length>10||item.notes.some(n=>!validText(n,40)))throw Error('Invalid comment')
  if(item.generalNote!==undefined){if(index!==0||!validText(item.generalNote,120))throw Error('Invalid general note');general=item.generalNote}
  if(!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>20)throw Error('Invalid quantity')
  // Reuse every established single-item validation, not the legacy duplicate-name guard.
  checkedNativeJob({...job,items:[{...item,quantity:1,generalNote:undefined}]})
  for(let n=0;n<item.quantity;n++)units.push({...item,quantity:1,notes:[...item.notes],generalNote:undefined})
 }
 if(units.length>20)throw Error('Too many units')
 validateCatalog(snapshot,units)
 const catalog=new Map(snapshot.catalog.map(x=>[Number(x.plu),x]))
 const routes=units.map(u=>String(catalog.get(u.plu)?.printRoute??'').trim())
 if(routes.some(x=>!['1','2'].includes(x)))throw Error('Unknown print destination')
 // Exactly one general comment per destination; do not attach to an old line.
 if(general){
  const notes=chunks('GENERAL: '+general)
  for(const route of new Set(routes)){
   const index=units.findIndex((u,i)=>routes[i]===route&&u.notes.length+notes.length<=10)
   if(index<0)throw Error('General comment cannot fit on a new unit')
   units[index]={...units[index],notes:[...notes,...units[index].notes]}
  }
 }
 // Modified units first, plain ones last. Existing identical lines remain protected.
 return units.sort((a,b)=>Number(b.notes.length>0)-Number(a.notes.length>0))
}
function checkedPreview(p,mesa){
 if(p?.mesa!==mesa||!Number.isSafeInteger(p.totalCents)||p.totalCents<0||!Array.isArray(p.lines))throw Error('Invalid preview')
 const ids=new Set()
 for(const l of p.lines){
  if(!Number.isSafeInteger(l.id)||l.id<1||ids.has(l.id)||!Number.isSafeInteger(l.plu)||l.plu<1||!Number.isSafeInteger(l.quantity)||l.quantity<1||typeof l.name!=='string'||!l.name.trim()||!Array.isArray(l.notes)||l.notes.some(n=>typeof n!=='string'))throw Error('Invalid line identity')
  ids.add(l.id)
 }
 return p
}
const signature=l=>JSON.stringify([l.plu,label(l.name),l.quantity,normNotes(l.notes)])
function sameLine(a,b){return !!b&&a.id===b.id&&signature(a)===signature(b)}
function findAddedUnit(before,after,item){
 checkedPreview(before,before.mesa);checkedPreview(after,before.mesa)
 if(after.totalCents!==before.totalCents+cents(item.unitPrice))throw Error('Unexpected price delta')
 const prior=new Map(before.lines.map(l=>[l.id,l])),next=new Map(after.lines.map(l=>[l.id,l]))
 const fresh=after.lines.filter(l=>!prior.has(l.id))
 const changed=before.lines.filter(l=>!sameLine(l,next.get(l.id)))
 const matches=l=>l.plu===item.plu&&label(l.name)===label(item.nativeLabel)
 if(fresh.length===1&&changed.length===0&&matches(fresh[0])&&fresh[0].quantity===1&&fresh[0].notes.length===0)return {id:fresh[0].id,needsNotes:item.notes.length>0}
 // Plain additions may merge with an equivalent plain native line; never
 // attach a new comment to a merged line containing previously sent units.
 if(fresh.length===0&&changed.length===1){
  const old=changed[0],now=next.get(old.id)
  if(now&&matches(old)&&matches(now)&&now.quantity===old.quantity+1&&normNotes(now.notes)===normNotes(old.notes)&&normNotes(now.notes)===normNotes(item.notes))return {id:now.id,needsNotes:false}
 }
 throw Error('New unit cannot be identified without modifying an existing line')
}
function verifyCommentChange(before,after,id,notes){
 checkedPreview(before,before.mesa);checkedPreview(after,before.mesa)
 if(after.totalCents!==before.totalCents||after.lines.length!==before.lines.length)throw Error('Comment changed account total or line count')
 const byId=new Map(after.lines.map(l=>[l.id,l]))
 for(const row of before.lines){
  const actual=byId.get(row.id)
  const expected=row.id===id?{...row,notes:[...row.notes,...notes]}:row
  if(!sameLine(expected,actual))throw Error('Comment readback failed or another line changed')
 }
 if(!before.lines.some(x=>x.id===id))throw Error('Comment target missing')
}
function verifyBaseline(snapshot,preview){
 if(snapshot.extras.length||snapshot.menus.length||(snapshot.packs??[]).length)throw Error('Preview adapter cannot independently verify existing non-comment modifiers')
 const before=new Map(),actual=new Map()
 const add=(map,plu,name,qty,notes)=>{
  const k=JSON.stringify([Number(plu),label(name),normNotes(notes)])
  map.set(k,(map.get(k)??0)+qty)
 }
 for(const l of snapshot.lines){
  const qty=Number(l.qty)
  if(!Number.isSafeInteger(qty)||qty<1)throw Error('Unsupported quantity in baseline')
  const rows=snapshot.notes.filter(n=>n.parent===l.line)
  if(rows.some(n=>Number(n.qty)!==qty||Number(n.code)!==0||Number(n.kind)!==0||Number(n.subline)!==0))throw Error('Unsupported existing comment structure')
  add(before,l.plu,l.name,qty,rows.map(n=>n.name))
 }
 for(const l of preview.lines)add(actual,l.plu,l.name,l.quantity,l.notes)
 if(before.size!==actual.size||[...before].some(([k,q])=>actual.get(k)!==q))throw Error('Selected account differs from SQL baseline')
}
function makeDirectNativeExecutor({snapshot,transport,journal}){
 if(!transport||!['open','preview','addOne','addComments','accept'].every(k=>typeof transport[k]==='function'))throw Error('Native comment transport incomplete')
 return async job=>{
  let started=false
  try{
   const before=await snapshot(job.table_number)
   const units=planDirectNative(job,before)
   const mesa=job.table_number
   if(before.extras.length||before.menus.length||(before.packs??[]).length)throw Error('Existing supplements and packs require validated readback')
   // Readback adapter must expose real protocol IDs plus per-unit comments.
   // The transport implementation must also verify initial preview vs SQL.
   await journal.start(job.id,mesa);started=true
   await transport.open(mesa,before)
   let previous=checkedPreview(await transport.preview(),mesa)
   if(previous.totalCents!==cents(before.headers[0]?.total??0))throw Error('Initial balance mismatch')
   verifyBaseline(before,previous)
   for(const unit of units){
    await transport.addOne(unit)
    let current=checkedPreview(await transport.preview(),mesa)
    const target=findAddedUnit(previous,current,unit)
    if(target.needsNotes){
     await transport.addComments(target.id,unit.notes)
     const updated=checkedPreview(await transport.preview(),mesa)
     verifyCommentChange(current,updated,target.id,unit.notes)
     current=updated
    }
    previous=current
   }
   await transport.accept()
   const after=validateSnapshot(await snapshot(mesa),mesa)
   if(!verifyNativeDelta(before,after,units))throw Error('Independent SQL reconciliation failed')
   await journal.finish(job.id)
   return {status:'confirmed',detail:'Native order and modifiers reconciled'}
  }catch(e){return {status:started?'uncertain':'rejected',detail:String(e.message??e)}}
 }
}
module.exports={planDirectNative,checkedPreview,findAddedUnit,verifyCommentChange,verifyBaseline,makeDirectNativeExecutor}