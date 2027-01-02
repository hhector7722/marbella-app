'use strict'
// Native operations verified against BDP Android Handy 38.05 on TPV1.
const path=require('node:path')
const {createHash}=require('node:crypto')
const PKG='ibernyx.bdp.androidhandy:id/'
const MONEY=n=>Math.round(Number(n)*100)
const norm=s=>String(s??'').normalize('NFC').trim().replace(/\s+/g,' ')
const same=(a,b)=>norm(a).toLocaleUpperCase('es-ES')===norm(b).toLocaleUpperCase('es-ES')
const portionNumber=p=>Number(p)===0?1:Number(p)
const textOK=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&/^[\x20-\x7e]+$/.test(s)&&!s.includes('%')
const sortRows=a=>a.sort((x,y)=>JSON.stringify(x).localeCompare(JSON.stringify(y)))
const requestedPortion=x=>x.portion==='jamon'?3:x.portion==='medio'?2:1
const expectedKey=(x)=>JSON.stringify([x.plu,requestedPortion(x),MONEY(x.unitPrice),sortRows((x.notes??[]).map(n=>[0,n,1,0,0])),sortRows((x.extras??[]).map(e=>[e.plu,MONEY(e.unitPrice),e.quantity,0,0])),[],sortRows((x.pack??[]).map(p=>[p.plu,p.group,0,0,false,1]))])
function actualKey(l,s){
 const q=Number(l.qty)
 if(!Number.isFinite(q)||q<=0)throw Error('Invalid BDP quantity')
 return JSON.stringify([Number(l.plu),portionNumber(l.portion),MONEY(l.price),
  sortRows(s.notes.filter(n=>n.parent===l.line).map(n=>[Number(n.code),norm(n.name),Number(n.qty)/q,Number(n.kind)||0,Number(n.subline)||0])),
  sortRows(s.extras.filter(e=>e.parent===l.line).map(e=>[Number(e.plu),MONEY(e.price),Number(e.qty)/q,Number(e.kind)||0,Number(e.subline)||0])),
  sortRows(s.menus.filter(e=>e.parent===l.line).map(e=>[Number(e.plu),Number(e.groupIndex),MONEY(e.price),Number(e.qty)/q])),sortRows((s.packs??[]).filter(e=>e.parent===l.line).map(e=>[Number(e.plu),Number(e.groupIndex),MONEY(e.price),MONEY(e.supplement),!!e.addPrice,Number(e.qty)/q]))])
}
function validateSnapshot(s,mesa){
 if(s.mesa!==mesa||!Array.isArray(s.headers)||s.headers.length>1||!['lines','notes','extras','menus'].every(k=>Array.isArray(s[k])))throw Error('Invalid native snapshot')
 if(!s.headers.length&&s.lines.length)throw Error('Orphan table lines')
 const ids=new Set(s.lines.map(l=>l.line))
 if(ids.size!==s.lines.length||[...s.notes,...s.extras,...s.menus,...(s.packs??[])].some(n=>!ids.has(n.parent)))throw Error('Ambiguous native line linkage')
 return s
}
const total=s=>MONEY(s.headers[0]?.total??0)
function catalogPortionLabels(p,item){
 if(item.plu===21&&p.thirdEnabled){
  if(!p.halfEnabled||!same(p.whole,'TORRADES OLI')||!same(p.half,'TORRADES TOMÀQ')||!same(p.third,'TORRADES PERNIL TOMAQ'))throw Error('Variantes de tostadas BDP desactualizadas')
  return [p.whole,p.half,p.third]
 }
 return [p.whole,p.half]
}
function validateCatalog(s,items){
 if(!Array.isArray(s.catalog))throw Error('Missing live BDP catalog')
 const byId=new Map(s.catalog.map(p=>[Number(p.plu),p]))
 for(const item of items){
  const p=byId.get(item.plu)
  if(!p||!same(p.name,item.name)||Number(p.menu)>0)throw Error('Artículo BDP distinto del catálogo: '+item.name)
  if(item.pack){if(Number(p.packCode)!==1||item.plu!==136||!Array.isArray(s.packOptions))throw Error('Pack BDP desactualizado');for(const e of item.pack){const a=byId.get(e.plu);if(!a||!same(a.name,e.name)||!s.packOptions.some(r=>r.packCode===1&&r.groupIndex===e.group&&r.plu===e.plu&&!r.addPrice))throw Error('Componente de pack BDP desactualizado: '+e.name)}}else if(Number(p.packCode)>0||Number(p.fastfoodCode)>0)throw Error('Artículo requiere configuración de pack o fastfood: '+item.name)
  const half=item.portion==='medio',third=item.portion==='jamon'
  const labels=catalogPortionLabels(p,item)
  const label=item.portionDialog?(third?labels[2]:half?labels[1]:(String(labels[0]??'').trim()||p.name)):p.name
  if(third&&(item.plu!==21||!p.thirdEnabled)||half&&!p.halfEnabled||item.portionDialog!==!!p.halfEnabled||!same(label,item.nativeLabel)||MONEY(third?p.thirdPrice:half?p.halfPrice:p.price)!==MONEY(item.unitPrice))throw Error('Precio o proporción de BDP desactualizado: '+item.name)
  for(const e of item.extras){const x=byId.get(e.plu);if(!x||!same(x.name,e.name)||MONEY(x.price)!==MONEY(e.unitPrice))throw Error('Precio de suplemento BDP desactualizado: '+e.name)}
 }
}
// Use a genuine BDP line comment on one unambiguous NEW unit per print
// destination. This preserves the native kitchen print on table acceptance.
// Never attach an observation to an existing line or a different product.
// When that is impossible, preserve Handy's existing separate AVS.
function planGeneralNote(before,items,note){
 if(!note)return {items,inline:false}
 const byId=new Map(before.catalog.map(p=>[Number(p.plu),p]))
 const routes=items.map(x=>String(byId.get(x.plu)?.printRoute??'').trim())
 if(routes.some(r=>r!=='1'&&r!=='2'))return {items,inline:false}
 const chunks=[]
 let rest='GENERAL: '+note
 while(rest.length>40){const p=rest.lastIndexOf(' ',40),cut=p>0?p:40;chunks.push(rest.slice(0,cut));rest=rest.slice(cut).trim()}
 if(rest)chunks.push(rest)
 const picked=[]
 for(const route of new Set(routes)){
  const index=items.findIndex((x,i)=>routes[i]===route&&x.quantity===1&&x.notes.length+chunks.length<=10&&
   !before.lines.some(l=>same(l.name,x.nativeLabel))&&items.filter(y=>same(y.nativeLabel,x.nativeLabel)).reduce((q,y)=>q+y.quantity,0)===1)
  if(index<0)return {items,inline:false}
  picked.push(index)
 }
 return {items:items.map((x,i)=>picked.includes(i)?{...x,notes:[...chunks,...x.notes]}:x),inline:true}
}
function bag(s){
 const m=new Map()
 for(const l of s.lines){const key=actualKey(l,s);m.set(key,(m.get(key)||0)+Number(l.qty))}
 return m
}
function equivalent(a,b){
 return [...new Set([...a.keys(),...b.keys()])].every(k=>Math.abs((a.get(k)||0)-(b.get(k)||0))<0.00001)
}
function verifyNativeDelta(before,after,items){
 try{
  if(after.headers.length!==1)return false
  if(before.headers.length&&(before.headers[0].reference!==after.headers[0].reference||before.headers[0].terminal!==after.headers[0].terminal))return false
  const expected=bag(before)
  for(const x of items){const k=expectedKey(x);expected.set(k,(expected.get(k)||0)+x.quantity)}
  const delta=items.reduce((sum,x)=>sum+x.quantity*(MONEY(x.unitPrice)+(x.extras??[]).reduce((n,e)=>n+e.quantity*MONEY(e.unitPrice),0)),0)
  return equivalent(expected,bag(after))&&total(after)-total(before)===delta
 }catch{return false}
}
const modified=x=>(x.notes??[]).length>0||(x.extras??[]).length>0
function checkedNativeJob(j){
 if(!j||typeof j.id!=='string'||!Number.isSafeInteger(j.table_number)||j.table_number<1||j.table_number>9999||!Array.isArray(j.items)||!j.items.length||j.items.length>20)throw Error('Invalid native job')
 let units=0
 const names=new Set()
 for(const [i,x] of j.items.entries()){
  if(x.native!==2||'price' in x||!Number.isSafeInteger(x.plu)||x.plu<1||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>20||!Number.isFinite(x.unitPrice)||x.unitPrice<=0||typeof x.name!=='string'||!x.name.trim()||typeof x.nativeLabel!=='string'||!x.nativeLabel.trim()||(!['entero','medio'].includes(x.portion)&&!(x.portion==='jamon'&&x.plu===21))||!Array.isArray(x.notes)||x.notes.length>10||x.notes.some(n=>!textOK(n,40))||!Array.isArray(x.extras)||x.extras.length>20)throw Error('Invalid native item')
  if(x.plu===136){if(!Array.isArray(x.pack)||x.quantity!==1||x.portion!=='entero'||x.pack.length!==3||new Set(x.pack.map(p=>p.plu)).size!==3||x.pack.filter(p=>p.group===3).length!==1||x.pack.filter(p=>p.group===1).length<1||x.pack.filter(p=>p.group===2).length>1||x.pack.some(p=>![1,2,3].includes(p.group)||!Number.isSafeInteger(p.plu)||typeof p.name!=='string'||!p.name.trim()))throw Error('Invalid Marbella pack')}else if(x.pack!==undefined)throw Error('Unexpected pack')
  if(x.portion!=='entero'&&!x.portionDialog)throw Error('Half without native proportion')
  if(x.generalNote!==undefined&&(i!==0||!textOK(x.generalNote,120)))throw Error('Invalid general note')
  const ids=new Set()
  for(const e of x.extras){if(![115,116,117,118,119,120,122,123,124,125,126,127,216].includes(e.plu)||ids.has(e.plu)||!Number.isInteger(e.quantity)||e.quantity<1||e.quantity>20||!Number.isFinite(e.unitPrice)||e.unitPrice<=0||typeof e.name!=='string'||!e.name.trim())throw Error('Invalid supplement');ids.add(e.plu)}
  if(modified(x)){
   const key=norm(x.nativeLabel).toUpperCase()
   // Do not guess which indistinguishable row to modify. The first supervised
   // version supports a single modified unit of each native article label.
   if(x.quantity!==1||names.has(key))throw Error('Ambiguous modified units')
   names.add(key)
  }
  units+=x.quantity*(1+x.extras.reduce((n,e)=>n+e.quantity,0))
 }
 for(const name of names)if(j.items.filter(x=>norm(x.nativeLabel).toUpperCase()===name).reduce((q,x)=>q+x.quantity,0)!==1)throw Error('Ambiguous mixed modified and plain units')
 if(units>20)throw Error('Too many units')
}
function uiRows(ui){
 const list=PKG+'listViewComanda'
 return ui.filter(n=>n['resource-id']===PKG+'descripcion'&&n.ancestors.includes(list)&&n.bounds!=='[0,0][0,0]').map(n=>{
  const y=n.bounds.match(/\d+/g)?.map(Number)
  const q=ui.filter(a=>a['resource-id']===PKG+'uds'&&a.ancestors.includes(list)&&a.bounds!=='[0,0][0,0]'&&a.bounds.match(/\d+/g)?.map(Number)[1]===y?.[1])
  if(q.length!==1)throw Error('Cannot identify order row quantity')
  const qty=Number(q[0].text.trim().replace(',','.'))
  if(!Number.isFinite(qty)||qty<=0)throw Error('Invalid UI quantity')
  return {node:n,name:n.text,qty}
 })
}
// A read-only view with a fingerprint of all persisted lines and associations.
// Changes made on any other terminal invalidate destructive operations.
function inspection(s){
 const fingerprint=createHash('sha256').update(JSON.stringify([s.headers,s.lines,s.notes,s.extras,s.menus,s.packs??[]])).digest('hex')
 const lines=s.lines.map(l=>({id:l.line,plu:l.plu,name:l.name,quantity:Number(l.qty),total:Number(l.total),printed:Number(l.printed)>0,
  details:[...s.notes.filter(n=>n.parent===l.line).map(n=>n.name),...s.extras.filter(n=>n.parent===l.line).map(n=>n.qty+'× '+n.name),...(s.packs??[]).filter(n=>n.parent===l.line).map(n=>n.name)]}))
 const view={fingerprint,total:total(s)/100,lines}
 if(lines.length>30||JSON.stringify(view).length>6000)throw Error('Mesa demasiado grande para esta versión de Handy')
 return view
}
function checkedManagementJob(job){
 if(!job||typeof job.id!=='string'||!Number.isSafeInteger(job.table_number)||job.table_number<1||job.table_number>9999||!Array.isArray(job.items)||job.items.length!==1)throw Error('Invalid management job')
 const x=job.items[0]
 if(x.native!==3||!['inspect','cancel-line','cancel-all','change-quantity','transfer-line','print-account'].includes(x.operation))throw Error('Invalid management action')
 if(x.operation!=='inspect'&&!/^[a-f0-9]{64}$/.test(x.fingerprint))throw Error('Invalid table fingerprint')
 if(['cancel-line','cancel-all'].includes(x.operation)&&!['Error','Proba'].includes(x.reason))throw Error('Invalid cancellation reason')
 if(['cancel-line','change-quantity','transfer-line'].includes(x.operation)&&(!Number.isSafeInteger(x.lineId)||x.lineId<1))throw Error('Invalid line')
 if(x.operation==='change-quantity'&&(![-1,1].includes(x.delta)||typeof x.printChange!=='boolean'))throw Error('Invalid quantity adjustment')
 if(x.operation==='transfer-line'&&(!Number.isSafeInteger(x.destination)||x.destination<1||x.destination>9999||x.destination===job.table_number||!/^[a-f0-9]{64}$/.test(x.destinationFingerprint)))throw Error('Invalid destination')
 return x
}
function verifyRemoval(before,after,ids){
 try{
  const kept=before.lines.filter(l=>!ids.includes(l.line))
  const reduced={...before,lines:kept,notes:before.notes.filter(x=>!ids.includes(x.parent)),extras:before.extras.filter(x=>!ids.includes(x.parent)),menus:before.menus.filter(x=>!ids.includes(x.parent)),packs:(before.packs??[]).filter(x=>!ids.includes(x.parent))}
  const amount=total(before)-before.lines.filter(l=>ids.includes(l.line)).reduce((n,l)=>n+MONEY(l.total),0)
  return equivalent(bag(reduced),bag(after))&&total(after)===amount&&(!kept.length||after.headers.length===1&&before.headers[0].reference===after.headers[0].reference&&before.headers[0].terminal===after.headers[0].terminal)
 }catch{return false}
}
function lineMatches(s,target){return s.lines.filter(l=>same(l.name,target.name)&&Number(l.qty)===Number(target.qty))}
function safeEquivalentRows(s,target){return lineMatches(s,target).every(l=>actualKey(l,s)===actualKey(target,s)&&MONEY(l.total)===MONEY(target.total)&&Number(l.printed)===Number(target.printed))}
function verifyQuantity(before,after,target,delta){
 try{
  const k=actualKey(target,before),expected=bag(before)
  const amount=MONEY(target.total)/Number(target.qty)
  if(!Number.isInteger(amount)||Number(target.qty)+delta<=0)return false
  expected.set(k,(expected.get(k)||0)+delta)
  return equivalent(expected,bag(after))&&total(after)===total(before)+amount*delta&&after.headers.length===1&&before.headers[0].reference===after.headers[0].reference&&before.headers[0].terminal===after.headers[0].terminal
 }catch{return false}
}
function verifyTransfer(before,after,destBefore,destAfter,target){
 try{
  const k=actualKey(target,before),expected=bag(destBefore)
  expected.set(k,(expected.get(k)||0)+Number(target.qty))
  return verifyRemoval(before,after,[target.line])&&equivalent(expected,bag(destAfter))&&total(destAfter)===total(destBefore)+MONEY(target.total)&&destAfter.headers.length===1&&(!destBefore.headers.length||destBefore.headers[0].reference===destAfter.headers[0].reference&&destBefore.headers[0].terminal===destAfter.headers[0].terminal)
 }catch{return false}
}
function makeExecutor(ctx){
 const {adb,screen,click,tableUi,digits,readiness,focus,run,sleep,cents}=ctx
 function tap(n){
  const b=n?.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/)
  if(!b||+b[3]<=+b[1]||+b[4]<=+b[2]||n.enabled!=='true')throw Error('Invalid native control')
  adb('shell','input','tap',String(Math.floor((+b[1]+ +b[3])/2)),String(Math.floor((+b[2]+ +b[4])/2)))
 }
 const visible=n=>n.enabled==='true'&&n.bounds!=='[0,0][0,0]'
 function exact(ui,text,predicate=()=>true){
  const rows=ui.filter(n=>visible(n)&&same(n.text,text)&&predicate(n))
  if(rows.length!==1)throw Error('Expected unique text: '+text)
  return rows[0]
 }
 function id(ui,name){const rows=ui.filter(n=>visible(n)&&n['resource-id']===PKG+name);if(rows.length!==1)throw Error('Expected unique native id '+name);return rows[0]}
 const has=(ui,name)=>ui.some(n=>n['resource-id']===PKG+name&&visible(n))
 const snap=mesa=>validateSnapshot(JSON.parse(run(process.execPath,[path.join(__dirname,'native-snapshot.cjs'),String(mesa)],30000).trim()),mesa)
 function open(mesa,amount){
  let ui=screen();click(ui,'btn_AbrirMesa');ui=screen();exact(ui,'Apertura de Mesa');ui=digits(ui,mesa);click(ui,'btn_dialog_ok');ui=screen()
  if(tableUi(ui,mesa)!==amount)throw Error('Native table total differs from baseline')
  return ui
 }
 async function finish(mesa,amount){
  const ui=screen();if(tableUi(ui,mesa)!==amount||has(ui,'LinearLayoutEntradaPLU'))throw Error('Final native preview mismatch')
  adb('shell','input','keyevent','KEYCODE_BACK')
  await sleep(600)
  if(!focus('PpalActivity'))throw Error('Native acceptance not acknowledged')
 }
 function typeFree(ui,title,note){
  exact(ui,title)
  const fields=ui.filter(n=>visible(n)&&n.class==='android.widget.EditText'&&n.text==='Escriba texto')
  if(fields.length!==1)throw Error('Free comment input missing')
  tap(fields[0])
  // ADB shell passes arguments through Android sh. Single quote the complete
  // literal and escape apostrophes; % is disallowed by textOK.
  const quoted="'"+note.replace(/ /g,'%s').replace(/'/g,"'\\''")+"'"
  adb('shell','input','text',quoted)
  ui=screen()
  if(!ui.some(n=>n.class==='android.widget.EditText'&&n.text===note))throw Error('Native comment text mismatch')
  click(ui,'btn_yes')
  return screen()
 }
 function selectRow(ui,label){
  const rows=uiRows(ui).filter(r=>same(r.name,label)&&r.qty===1)
  if(rows.length!==1||uiRows(ui).filter(r=>same(r.name,label)).length!==1)throw Error('Modified row not uniquely identified')
  tap(rows[0].node);return screen()
 }
 function checkTarget(ui,title,label){
  exact(ui,title)
  const head=id(ui,'tv_Cabecera').text
  if(!same(head,'1,000 * '+label))throw Error('Native modifier target mismatch')
 }
 function addNotes(ui,item,mesa,amount){
  ui=selectRow(ui,item.nativeLabel);click(ui,'btn_lincomanda_comentarios');ui=screen();checkTarget(ui,'Comentarios',item.nativeLabel)
  for(const note of item.notes){
   click(ui,'btn_comentario_libre');ui=typeFree(screen(),'COMENTARIO LIBRE',note)
   checkTarget(ui,'Comentarios',item.nativeLabel)
  }
  const texts=uiRows(ui).map(r=>[norm(r.name),r.qty])
  const counts=new Map()
  for(const note of item.notes)counts.set(note,(counts.get(note)||0)+1)
  for(const [name,q] of counts)if(texts.filter(r=>r[0]===name).reduce((n,r)=>n+r[1],0)!==q)throw Error('Native comment preview mismatch')
  click(ui,'btn_aceptar');ui=screen()
  if(tableUi(ui,mesa)!==amount)throw Error('Comment changed order amount')
  return ui
 }
 function findExtra(ui,name){
  // The actual Handy supplement screen opens with the supplement catalog.
  // Search only the right-hand article list, never click a similarly named order line.
  for(let i=0;i<7;i++){
   const rows=ui.filter(n=>visible(n)&&n['resource-id']?.endsWith('/text1')&&n.ancestors.includes(PKG+'listViewArticulos')&&same(n.text,name))
   if(rows.length===1)return {ui,node:rows[0]}
   if(rows.length>1)throw Error('Ambiguous supplement')
   const b=id(ui,'listViewArticulos').bounds.match(/\d+/g).map(Number),x=Math.floor((b[0]+b[2])/2),y1=Math.floor(b[1]+(b[3]-b[1])*.82),y2=Math.floor(b[1]+(b[3]-b[1])*.24)
   adb('shell','input','swipe',String(x),String(y1),String(x),String(y2),'350');ui=screen()
  }
  throw Error('Supplement unavailable in native catalog: '+name)
 }
 function addExtras(ui,item,mesa,amount){
  ui=selectRow(ui,item.nativeLabel);click(ui,'btn_lincomanda_suplemento');ui=screen();checkTarget(ui,'Suplementos',item.nativeLabel)
  let delta=0
  for(const e of item.extras)for(let k=0;k<e.quantity;k++){
   const row=findExtra(ui,e.name);tap(row.node);ui=screen();delta+=MONEY(e.unitPrice)
   if(cents(id(ui,'tv_total').text)!==delta)throw Error('Native supplement price mismatch')
  }
  const rows=uiRows(ui)
  for(const e of item.extras)if(rows.filter(r=>same(r.name,e.name)).reduce((n,r)=>n+r.qty,0)!==e.quantity)throw Error('Native supplement quantity mismatch')
  click(ui,'btn_aceptar');ui=screen()
  if(tableUi(ui,mesa)!==amount+delta)throw Error('Supplement total mismatch')
  return {ui,amount:amount+delta}
 }
 function addPack(ui,item){
  if(!same(id(ui,'tv_nombre_pack').text,'1 * '+item.nativeLabel))throw Error('Wrong native pack')
  for(const group of [1,2,3]){
   const button='RadioButton0'+group
   if(id(ui,button).checked!=='true'){click(ui,button);ui=screen()}
   if(id(ui,button).checked!=='true')throw Error('Wrong pack group')
   const selected=item.pack.filter(e=>e.group===group)
   if(uiRows(ui).length)throw Error('Pack group not empty')
   for(const e of selected){const row=findExtra(ui,e.name);tap(row.node);ui=screen()}
   const rows=uiRows(ui)
   if(rows.length!==selected.length||selected.some(e=>rows.filter(r=>same(r.name,e.name)).reduce((q,r)=>q+r.qty,0)!==1))throw Error('Pack components mismatch')
   const price=id(ui,'tv_platos_y_suplementos').text.split('€')[0].trim()
   if(cents(price)!==MONEY(item.unitPrice))throw Error('Pack price mismatch')
  }
  click(ui,'btn_aceptar')
  return screen()
 }
 function addArticle(ui,item,mesa,amount){
  click(ui,'btn_comanda_plu');ui=screen()
  if(!has(ui,'LinearLayoutEntradaPLU'))throw Error('Missing native PLU keypad')
  if(id(ui,'textViewCalculadora').text.trim()!=='')click(ui,'ButtonBorrar')
  ui=digits(screen(),item.plu);click(ui,'btn_dialog_ok');ui=screen()
  if(item.pack){ui=addPack(ui,item)}else if(item.portionDialog){
   exact(ui,'Proporciones')
   tap(exact(ui,item.nativeLabel,n=>n['resource-id']==='android:id/text1'&&n.ancestors.includes(PKG+'contenedorVistasAnyadidasEnElAire')));ui=screen()
  }else if(ui.some(n=>same(n.text,'Proporciones')))throw Error('Unconfigured native proportions')
  if(tableUi(ui,mesa)!==amount+MONEY(item.unitPrice))throw Error('Native product price mismatch')
  if(has(ui,'LinearLayoutEntradaPLU')){click(ui,'btn_comanda_plu');ui=screen()}
  if(tableUi(ui,mesa)!==amount+MONEY(item.unitPrice)||!uiRows(ui).some(r=>same(r.name,item.nativeLabel)))throw Error('Native product not visible')
  return ui
 }
 async function generalAlert(mesa,note,amount){
  let ui=open(mesa,amount);click(ui,'btn_comanda_aviso_cocina');ui=screen();exact(ui,'DESTINOS AVISO')
  for(const dest of ['Barra 1','IMPRESORA 6']){
   let row=exact(ui,dest)
   if(row.checked!=='true'){tap(row);ui=screen()}
   if(exact(ui,dest).checked!=='true')throw Error('Native alert destination not selected')
  }
  const selected=ui.filter(n=>n.checked==='true'&&n['resource-id']?.endsWith('/text1')).map(n=>norm(n.text))
  if(selected.length!==2||!['Barra 1','IMPRESORA 6'].every(n=>selected.includes(n)))throw Error('Unexpected alert destination')
  tap(exact(ui,'ACEPTAR',n=>n['resource-id']?.endsWith('/button1')));ui=screen();exact(ui,'AVISOS')
  const free=exact(ui,'*COMENTARIO LIBRE*')
  if(free.checked!=='true'){tap(free);ui=screen()}
  if(exact(ui,'*COMENTARIO LIBRE*').checked!=='true')throw Error('Free alert not selected')
  tap(exact(ui,'ACEPTAR',n=>n['resource-id']?.endsWith('/button1')))
  ui=typeFree(screen(),'*COMENTARIO LIBRE*',note)
  if(tableUi(ui,mesa)!==amount)throw Error('General alert changed total')
  await finish(mesa,amount)
 }
 async function executeNative(job){
  let opened=false,accepted=false
  try{
   checkedNativeJob(job)
   if(!readiness().ready)return {status:'rejected',detail:'Handy no disponible antes de iniciar'}
   const mesa=job.table_number,before=snap(mesa)
   validateCatalog(before,job.items)
   const general=job.items[0].generalNote
   const planned=planGeneralNote(before,job.items,general)
   const items=[...planned.items].sort((a,b)=>Number(modified(b))-Number(modified(a)))
   // Reject before opening if there is already an indistinguishable product.
   for(const x of items.filter(modified))if(before.lines.some(l=>same(l.name,x.nativeLabel)))throw Error('Ya existe una línea indistinguible: '+x.nativeLabel)
   let amount=total(before)
   opened=true
   let ui=open(mesa,amount)
   for(const item of items)for(let i=0;i<item.quantity;i++){
    if(modified(item)&&uiRows(ui).some(r=>same(r.name,item.nativeLabel)))throw Error('Ambiguous target before addition')
    ui=addArticle(ui,item,mesa,amount);amount+=MONEY(item.unitPrice)
    if(item.notes.length)ui=addNotes(ui,item,mesa,amount)
    if(item.extras.length){const result=addExtras(ui,item,mesa,amount);ui=result.ui;amount=result.amount}
    // Plain units may not merge into a modified unit previously added by this job.
    for(const x of items.filter(modified))if(uiRows(ui).some(r=>same(r.name,x.nativeLabel)&&r.qty>1))throw Error('Native merge would misassociate modifiers')
   }
   await finish(mesa,amount);accepted=true
   const after=snap(mesa)
   if(!verifyNativeDelta(before,after,items))throw Error('Native BDP reconciliation mismatch')
   if(general&&!planned.inline){
    await generalAlert(mesa,general,amount)
    const final=snap(mesa)
    if(!verifyNativeDelta(before,final,items))throw Error('Order changed after general alert')
   }
   return {status:'confirmed',detail:planned.inline?'Comanda conciliada en BDP; observación GENERAL incorporada a las líneas nuevas por destino.':general?'Comanda conciliada en BDP; aviso general separado enviado a barra y cocina (papel no verificado).':'Comanda y modificadores conciliados en BDP'}
  }catch(e){
   console.error(new Date().toISOString(),'Native order:',e.message)
   return {status:opened?'uncertain':'rejected',detail:opened?(accepted?'Comanda posiblemente aceptada; revisar BDP y avisos. No reenviar.':'Revisar Handy y BDP antes de reenviar. '+String(e.message).slice(0,200)):String(e.message).slice(0,300)}
  }
 }
 async function executeManagement(job){
  let opened=false,changed=false,baseline=null,amount=0
  try{
   const action=checkedManagementJob(job),mesa=job.table_number
   const before=snap(mesa),view=inspection(before)
   baseline=view
   if(action.operation==='inspect')return {status:'confirmed',detail:'Mesa consultada en BDP',inspection:view}
   if(!readiness().ready)throw Error('Handy no disponible')
   if(action.fingerprint!==view.fingerprint)throw Error('La mesa ha cambiado. Consulta nuevamente antes de anular.')
   if(['change-quantity','transfer-line','print-account'].includes(action.operation)){
    const target=before.lines.find(l=>l.line===action.lineId)
    if(!before.lines.length)throw Error('Mesa vacía')
    if(action.operation!=='print-account'&&(!target||!safeEquivalentRows(before,target)))throw Error('Líneas indistinguibles con distintas modificaciones')
    let destBefore=null
    if(action.operation==='change-quantity'){
     if(!Number.isInteger(Number(target.qty))||Number(target.qty)+action.delta<1||Number(target.qty)+action.delta>20)throw Error('Cantidad no válida; usa anular para eliminar la última unidad.')
     if([...before.notes,...before.extras,...before.menus,...(before.packs??[])].some(n=>n.parent===target.line))throw Error('Ajuste de cantidad de una línea con modificadores aún no validado; anula o añade otra unidad.')
     if(!Number.isInteger(MONEY(target.total)/Number(target.qty)))throw Error('Precio de línea no divisible')
    }
    if(action.operation==='transfer-line'){
     destBefore=snap(action.destination)
     if(inspection(destBefore).fingerprint!==action.destinationFingerprint)throw Error('La mesa de destino ha cambiado. Consulta nuevamente.')
    }
    amount=total(before);opened=true
    let ui=open(mesa,amount)
    if(inspection(snap(mesa)).fingerprint!==view.fingerprint)throw Error('La mesa ha cambiado al abrirla')
    if(action.operation==='print-account'){
      click(ui,'btn_comanda_ticket');ui=screen()
      const title=ui.filter(n=>n['resource-id']===PKG+'tituloAlertDialog'&&n.text.startsWith('TOTAL: '))
      if(title.length!==1||cents(title[0].text.slice(7))!==amount)throw Error('Total de comprobante inesperado')
      const option=exact(ui,'Comprobante',n=>n['resource-id']?.endsWith('/text1'))
      changed=true;tap(option);await sleep(600)
      if(!focus('PpalActivity'))throw Error('Comprobante no aceptado por Handy')
      const after=snap(mesa)
      if(!equivalent(bag(before),bag(after))||total(after)!==amount||after.headers.length!==1||before.headers[0].reference!==after.headers[0].reference||before.headers[0].terminal!==after.headers[0].terminal)throw Error('La cuenta cambió al solicitar comprobante')
      return {status:'confirmed',detail:'Comprobante solicitado a BDP; impresión física no comprobada',inspection:inspection(after)}
    }
    const rows=uiRows(ui).filter(r=>same(r.name,target.name)&&r.qty===Number(target.qty))
    if(rows.length!==lineMatches(before,target).length)throw Error('No se pueden identificar todas las líneas equivalentes en Handy')
    tap(rows[0].node);ui=screen()
    if(action.operation==='change-quantity'){
      changed=true
      click(ui,action.delta===1?'btn_lincomanda_mas':'btn_lincomanda_menos');ui=screen()
      if(!ui.some(n=>n['resource-id']===PKG+'textoAlertDialog'&&same(n.text,'¿DESEA ENVIAR A LAS IMPRESORAS AUXILIARES ESTE CAMBIO EN LAS UNIDADES DE LA LÍNEA?')))throw Error('Diálogo de impresión de cambio inesperado')
      click(ui,action.printChange?'btn_yes':'btn_no');ui=screen()
      amount+=MONEY(target.total)/Number(target.qty)*action.delta
      if(tableUi(ui,mesa)!==amount)throw Error('Importe de ajuste inesperado')
      await finish(mesa,amount)
      const after=snap(mesa)
      if(!verifyQuantity(before,after,target,action.delta))throw Error('Ajuste de cantidad no conciliado')
      return {status:'confirmed',detail:'Cantidad actualizada en BDP',inspection:inspection(after)}
    }
    const button=id(ui,'btn_lincomanda_traspaso')
    const bounds=button.bounds.match(/\d+/g).map(Number),y=String(Math.floor((bounds[1]+bounds[3])/2))
    const scroll=ui.filter(n=>n['resource-id']===PKG+'HorizontalScrollView1'&&n.bounds.match(/\d+/g)?.map(Number)[1]<=Number(y)&&n.bounds.match(/\d+/g)?.map(Number)[3]>=Number(y))
    if(scroll.length!==1)throw Error('No se puede identificar el menú de traspaso')
    const b=scroll[0].bounds.match(/\d+/g).map(Number)
    adb('shell','input','swipe',String(b[2]-40),y,String(b[0]+40),y,'300');ui=screen()
    click(ui,'btn_lincomanda_traspaso');ui=screen();exact(ui,'Traspasar a mesa:')
    ui=digits(ui,action.destination)
    if(inspection(snap(action.destination)).fingerprint!==action.destinationFingerprint)throw Error('La mesa de destino ha cambiado')
    changed=true;click(ui,'btn_dialog_ok');ui=screen()
    const whole=ui.find(n=>n['resource-id']===PKG+'textoAlertDialog'&&n.text.includes('TRASPASAR TODA LA COMANDA'))
    if(whole){
      if(before.lines.length!==1||!same(whole.text,'¿DESEA TRASPASAR TODA LA COMANDA A LA MESA '+action.destination+' DEL SALÓN 1?'))throw Error('Confirmación de traspaso completo inesperada')
      if(inspection(snap(action.destination)).fingerprint!==action.destinationFingerprint)throw Error('La mesa de destino ha cambiado')
      click(ui,'btn_yes');ui=screen()
    }
    amount-=MONEY(target.total)
    if(!focus('PpalActivity')){if(tableUi(ui,mesa)!==amount)throw Error('Importe de traspaso inesperado');await finish(mesa,amount)}
    const after=snap(mesa),destAfter=snap(action.destination)
    if(!verifyTransfer(before,after,destBefore,destAfter,target))throw Error('Traspaso no conciliado entre ambas mesas')
    return {status:'confirmed',detail:'Producto traspasado a mesa '+action.destination,inspection:inspection(after)}
   }
   const targets=action.operation==='cancel-all'?[...before.lines]:before.lines.filter(l=>l.line===action.lineId)
   if(!targets.length||targets.length>20)throw Error('No hay líneas anulables o hay más de 20 líneas')
   if(targets.some(l=>!safeEquivalentRows(before,l)))throw Error('Hay líneas indistinguibles con distintas modificaciones. Utiliza el TPV para anularlas.')
   if(targets.some(l=>!Number.isFinite(Number(l.total))||Number(l.total)<0))throw Error('Importe de línea no compatible')
   amount=total(before)
   opened=true
   let ui=open(mesa,amount)
   // Require the persisted snapshot to remain identical immediately before the first write.
   if(inspection(snap(mesa)).fingerprint!==view.fingerprint)throw Error('La mesa ha cambiado al abrirla')
   // Preflight visibility of every target before the first cancellation. Do not scroll
   // and guess rows after partial writes; larger tables are handled in the native TPV.
   if(targets.some(l=>uiRows(ui).filter(r=>same(r.name,l.name)&&r.qty===Number(l.qty)).length!==lineMatches(before,l).length))throw Error('No se pueden identificar todas las líneas en Handy')
   const remaining=[...before.lines]
   for(const target of targets){
    if(tableUi(ui,mesa)!==amount)throw Error('Unexpected amount before cancellation')
    const rows=uiRows(ui).filter(r=>same(r.name,target.name)&&r.qty===Number(target.qty))
    const expectedCount=remaining.filter(l=>same(l.name,target.name)&&Number(l.qty)===Number(target.qty)).length
    if(rows.length!==expectedCount||!rows.length)throw Error('Cancellation target not unique')
    tap(rows[0].node);ui=screen()
    click(ui,'btn_lincomanda_cancelar');ui=screen()
    exact(ui,'SELECCIÓN MOTIVOS')
    const reason=exact(ui,action.reason,n=>n['resource-id']?.endsWith('/text1'))
    changed=true
    tap(reason);ui=screen()
    amount-=MONEY(target.total)
    if(amount===0&&focus('PpalActivity'))break
    remaining.splice(remaining.findIndex(l=>l.line===target.line),1)
    if(tableUi(ui,mesa)!==amount||uiRows(ui).filter(r=>same(r.name,target.name)&&r.qty===Number(target.qty)).length!==expectedCount-1)throw Error('Native cancellation mismatch')
   }
   if(!focus('PpalActivity'))await finish(mesa,amount)
   const after=snap(mesa)
   if(!verifyRemoval(before,after,targets.map(x=>x.line)))throw Error('Cancellation reconciliation mismatch')
   return {status:'confirmed',detail:'Anulación conciliada en BDP con motivo '+action.reason,inspection:inspection(after)}
  }catch(e){
   if(opened&&!changed&&baseline){try{if(focus('ComandaActivity'))await finish(job.table_number,amount);if(focus('PpalActivity')&&inspection(snap(job.table_number)).fingerprint===baseline.fingerprint)opened=false}catch{}}
   return {status:opened||changed?'uncertain':'rejected',detail:opened?'Revisar Handy y BDP antes de repetir: '+String(e.message).slice(0,200):String(e.message).slice(0,300)}
  }
 }
 return job=>job?.items?.[0]?.native===3?executeManagement(job):executeNative(job)
}
module.exports={catalogPortionLabels,checkedNativeJob,verifyNativeDelta,validateSnapshot,validateCatalog,planGeneralNote,inspection,checkedManagementJob,verifyRemoval,verifyQuantity,verifyTransfer,safeEquivalentRows,uiRows,makeExecutor}
