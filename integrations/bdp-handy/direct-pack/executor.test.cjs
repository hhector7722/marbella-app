'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {configurePack,makePackExecutor}=require('./executor.cjs')
const native=require('../native.cjs')
const v=n=>{const out=[];while(n>127){out.push(128+(n&127));n=n>>>7}return Buffer.from([...out,n])}
const c=(...args)=>Buffer.concat(args)
const f=(i,x)=>Number.isInteger(x)?c(v(i*8),v(x)):c(v(i*8+2),v(Buffer.byteLength(x)),Buffer.from(x))
const frame=(x,ack=false)=>c(Buffer.from(ack?[41,1]:[41]),v(x.length),x)
const ack=(flags=[],strings=[])=>frame(c(...flags.map(x=>f(2,Number(x))),...strings.map(x=>f(1,x))),true)
const groups=['','PLAT 1','PLAT 2','GUARNICIO']
const item=(two=false)=>({native:2,plu:136,quantity:1,unitPrice:12.9,name:'PLAT MARBELLA',nativeLabel:'PLAT MARBELLA',portion:'entero',portionDialog:false,notes:[],extras:[],pack:[{plu:141,group:1,name:'PASTA PESTO'},two?{plu:142,group:1,name:'PASTA CARBONARA'}:{plu:147,group:2,name:'PIT DE POLLASTRE'},{plu:197,group:3,name:'VERDURES FORN'}]})
const element=(id,name)=>c(f(1,id),f(2,name))
function packTransport(i,wrong=false){
 const rows=new Map([[1,[]],[2,[]],[3,[]]]);let group,accepted=false
 const def=c(...[1,2,3].map(g=>f(3,c(f(1,element(g,groups[g])),f(3,c(f(1,element(9,'')),...i.pack.filter(x=>x.group===g).map(x=>f(2,element(x.plu,x.name)))))))))
 const send=async(op,arg)=>{
  if(op===170)return frame(def)
  if(op===175){group=Number(arg);return ack([],['12,90€ ('+rows.get(group).length+'/99)',groups[group]])}
  if(op===171)return frame(c(...rows.get(group).map((x,n)=>f(1,c(f(1,n+1),f(2,'1'),f(3,wrong?'OTRO PLATO':x.name))))))
  if(op===174){const x=i.pack.find(p=>p.plu===Number(arg)&&p.group===group);assert(x);const n=rows.get(group).push(x);return ack([true],[String(n),'1',x.name,'12,90€ ('+n+'/99)','12,90'])}
  if(op===172){accepted=true;return ack([true],[''])}
  throw Error('Unexpected simulated command')
 }
 return {send,accepted:()=>accepted}
}
for(const two of [false,true])test(two?'two starters and one side':'starter, main and side',async()=>{
 const i=item(two),p=packTransport(i)
 await configurePack(i,p.send);assert(p.accepted())
})
test('unverified dishes never accepted',async()=>{
 const i=item(),p=packTransport(i,true)
 await assert.rejects(configurePack(i,p.send),/readback/);assert(!p.accepted())
})
function executorFixture(t,wrong=false) {
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'pack-exec-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}))
 const journalPath=path.join(temp,'journal'),i=item(),job={id:'fixture',table_number:206,items:[i]},p=packTransport(i,wrong)
 const before={mesa:206,headers:[],lines:[],packs:[],notes:[],extras:[],menus:[],paymentCount:0,catalog:[{plu:136,packCode:1,price:12.9,name:i.name},...i.pack],packOptions:i.pack.map(x=>({packCode:1,groupIndex:x.group,plu:x.plu,addPrice:false}))}
 let closed=0,added=false
 const after={...before,headers:[{reference:206,terminal:1,total:12.9}],lines:[{line:1,plu:136,qty:1,name:i.name,price:12.9,total:12.9,portion:1,printed:1}],packs:i.pack.map((x,n)=>({parent:1,line:n+1,plu:x.plu,groupIndex:x.group,qty:1,price:0,supplement:0,addPrice:false,printed:1}))}
 const session={async ready(){return frame(f(1,f(1,206)))},async send(op){
  if(op===17)return ack([true,false],['1'])
  if(op===22)return frame(c(f(1,added?'12,90':'0'),f(2,'206'),...(added?[f(4,c(f(1,1),f(2,'1,000'),f(3,i.name),f(4,9),f(5,'136'),f(6,7)))]:[])))
  if(op===25){added=true;const flags=Array(9).fill(false);flags[6]=true;return ack(flags,['12,90','','0'])}
  if(op===24){closed++;return ack()}
  throw Error('Unexpected simulated command')
 }}
 return {journalPath,job,closed:()=>closed,run:makePackExecutor({snapshot:async()=>native.validateSnapshot(closed?after:before,206),session,packSend:p.send,journalPath})}
}
test('table accepted exactly once and grouped lines independently reconciled',async t=>{
 const x=executorFixture(t);assert.equal((await x.run(x.job)).status,'confirmed');assert.equal(x.closed(),1);assert(!fs.existsSync(x.journalPath))
})
test('failure leaves journal, never closes or retries',async t=>{
 const x=executorFixture(t,true);assert.equal((await x.run(x.job)).status,'uncertain');assert.equal(x.closed(),0);assert(fs.existsSync(x.journalPath));assert.equal((await x.run(x.job)).status,'uncertain');assert.equal(x.closed(),0)
})
test('free comment is read back and saved using native back, not cancellation', async()=>{
 const {configureNotes}=require('./executor.cjs')
 const events=[]
 await configureNotes(17,['PRUEBA NO PREPARAR'],async(op,arg,cmd,note)=>{
  events.push(op)
  if(op===40){assert.equal(arg,'17');return ack([true])}
  if(op===52)return frame(events.includes(56)?f(1,c(f(1,1),f(2,'1,00'),f(3,'PRUEBA NO PREPARAR'))):Buffer.alloc(0))
  if(op===56){assert.equal(note,'PRUEBA NO PREPARAR');return ack([true],['1','1,00',note])}
  if(op===54)return ack([false])
  throw Error('Wrong command')
 })
 assert.deepEqual(events,[40,52,56,52,54])
})
test('a verified virtual customer table sends a normal product and reconciles the linked customer',async t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'habitual-exec-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}))
 const journalPath=path.join(temp,'journal'),customer={code:2,tier:2,name:'Albert Test'},mesa=502
 const i={native:2,plu:1,quantity:1,unitPrice:1.1,name:'CAFÉ',nativeLabel:'CAFÉ',portion:'entero',portionDialog:false,notes:[],extras:[],habitual:customer}
 const before={mesa,headers:[],lines:[],packs:[],notes:[],extras:[],menus:[],paymentCount:0,habitualTier:2,catalog:[{plu:1,price:1.6,price2:1.1,name:i.name,printRoute:'1'}],packOptions:[]}
 let sent=false,added=false,assigned=false
 const after={...before,headers:[{reference:502,terminal:1,total:1.1,customerCode:2}],lines:[{line:1,plu:1,qty:1,name:i.name,price:1.1,total:1.1,portion:1,printed:1}]}
 const session={async ready(){return frame(f(1,f(1,10)))},async send(op,arg){
  if(op===17){assert.equal(arg,'1,502');return ack([true,false],['1'])}
  if(op===22)return frame(c(f(1,added?'1,10':'0'),f(2,'502'),...(added?[f(4,c(f(1,1),f(2,'1,000'),f(3,i.name),f(5,'1')))]:[])))
  if(op===25){assert(assigned);added=true;return ack(Array(9).fill(false),['1,10','','0'])}
  if(op===24){assert(assigned);sent=true;return ack()}
  throw Error('Unexpected simulated command')
 }}
 const run=makePackExecutor({snapshot:async()=>native.validateSnapshot(sent?after:before,mesa),session,enableMix:true,enableHabitual:true,journalPath,async assignCustomer(p,total){assert.deepEqual(p,customer);assert.equal(total,0);assigned=true}})
 const stale=await run({id:'stale',table_number:mesa,items:[{...i,habitual:{...customer,tier:1}}]})
 assert.equal(stale.status,'rejected');assert(!fs.existsSync(journalPath));assert(!added)
 assert.equal((await run({id:'fixture',table_number:mesa,items:[i]})).status,'confirmed')
 assert(sent);assert(!fs.existsSync(journalPath))
})

// Ordinary tables must use the exact same guarded native comment/extra protocol.
// The transport is simulated; no physical BDP command is sent by these tests.
function modifierFixture(t,{withExtra=false,general=false,enable=true,wrongReadback=false}={}){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'modifier-exec-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}))
 const journalPath=path.join(temp,'journal'),mesa=206
 const i={native:2,plu:1,quantity:1,unitPrice:1.6,name:'CAFE',nativeLabel:'CAFE',portion:'entero',portionDialog:false,notes:general?[]:['En got'],extras:withExtra?[{plu:216,quantity:1,name:'SUP LLET',unitPrice:.2}]:[],...(general?{generalNote:'Para llevar'}:{})}
 const note=general?'GENERAL: Para llevar':'En got'
 const before={mesa,headers:[],lines:[],packs:[],notes:[],extras:[],menus:[],paymentCount:0,catalog:[{plu:1,name:'CAFE',price:1.6,printRoute:'1'},{plu:216,name:'SUP LLET',price:.2,printRoute:'1'}],packOptions:[]}
 let added=false,extra=false,comment=false,sends=0,opens=0
 const amount=()=>added?(extra?'1,80':'1,60'):'0'
 const extraRows=()=>frame(extra?f(1,c(f(1,1),f(2,'1,00'),f(3,'SUP LLET'))):Buffer.alloc(0))
 const session={async ready(){return frame(f(1,f(1,mesa)))},async send(op,arg){
  if(op===17){opens++;assert.equal(arg,'1,206');return ack([true,false],['1'])}
  if(op===22)return frame(c(f(1,amount()),f(2,String(mesa)),...(added?[f(4,c(f(1,1),f(2,'1,000'),f(3,'CAFE'),f(5,'1')))]:[])))
  if(op===25){added=true;return ack(Array(9).fill(false),['1,60','','0'])}
  if(op===41){assert.equal(arg,'1');return ack([true])}
  if(op===132)return extraRows()
  if(op===136){assert.equal(arg,'216');extra=true;return ack([true,false],['1','1,00','SUP LLET','0,20 €'])}
  if(op===134)return ack()
  if(op===24){sends++;return ack()}
  throw Error('Unexpected mocked command '+op)
 }}
 const packSend=async(op,arg,cmd,n)=>{
  if(op===40){assert.equal(arg,'1');return ack([true])}
  if(op===52)return frame(comment?f(1,c(f(1,1),f(2,'1,00'),f(3,wrongReadback?'OTHER':note))):Buffer.alloc(0))
  if(op===56){assert.equal(n,note);comment=true;return ack([true],['1','1,00',note])}
  if(op===54)return ack([false])
  throw Error('Unexpected mocked comment command')
 }
 const total=withExtra?1.8:1.6
 const after={...before,headers:[{reference:206,terminal:1,total}],lines:[{line:1,plu:1,qty:1,name:'CAFE',price:1.6,total,portion:1,printed:1}],notes:[{parent:1,line:1,code:0,name:note,qty:1,kind:0,subline:0}],extras:withExtra?[{parent:1,line:1,plu:216,name:'SUP LLET',qty:1,price:.2,total:.2,kind:0,subline:0}]:[]}
 return {job:{id:'fixture',table_number:mesa,items:[i]},journalPath,sends:()=>sends,opens:()=>opens,run:makePackExecutor({snapshot:async()=>native.validateSnapshot(sends?after:before,mesa),session,packSend,header:async()=>`1,000 * CAFE|8|${extra?'0,20':'0,00'} €|1|1`,enableMix:true,enableStandaloneModifiers:enable,journalPath})}
}
for(const options of [{},{withExtra:true},{general:true}]){
 test('ordinary table '+JSON.stringify(options)+' confirms exact native modifiers',async t=>{
  const x=modifierFixture(t,options);const r=await x.run(x.job)
  assert.equal(r.status,'confirmed',r.detail);assert.equal(x.sends(),1);assert(!fs.existsSync(x.journalPath))
 })
}
test('ordinary modifiers require explicit executor capability',async t=>{
 const x=modifierFixture(t,{enable:false});assert.equal((await x.run(x.job)).status,'rejected');assert.equal(x.opens(),0)
})
test('wrong comment readback never prints or retries',async t=>{
 const x=modifierFixture(t,{withExtra:true,wrongReadback:true})
 assert.equal((await x.run(x.job)).status,'uncertain');assert.equal(x.sends(),0);assert(fs.existsSync(x.journalPath))
 assert.equal((await x.run(x.job)).status,'uncertain');assert.equal(x.opens(),1)
})
