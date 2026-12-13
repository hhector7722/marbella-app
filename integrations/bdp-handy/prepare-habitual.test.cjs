'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { executeHabitual } = require('./prepare-habitual.cjs')
const base = {table_number:150,items:[{native:4,operation:'prepare-habitual',client:'albert',pager:7}]}
const env = {BDP_HABITUALES_DESKTOP:'1',BDP_HABITUAL_CLIENT_CODE:'8',BDP_HABITUAL_CLIENT_NAME:'Cliente de prueba'}
const options = {env,systemRoot:'C:\\Windows'}
test('only accepts the fixed pilot table and 1–40 or null',()=>{
  const shouldNotRun=()=>assert.fail('BDP must not be touched')
  for (const job of [{...base,table_number:151},null,...[41,0,undefined,'7',3.2].map(pager=>({...base,items:[{...base.items[0],pager}]}))]) {
    assert.equal(executeHabitual(job,{...options,run:shouldNotRun}).status,'rejected')
  }
  assert.equal(executeHabitual(base,{...options,env:{},run:shouldNotRun}).status,'rejected')
})
test('confirms only the matching result; null explicitly clears the prior pager',()=>{
  for (const pager of [7,null]){
    const job={...base,items:[{...base.items[0],pager}]}
    const result=executeHabitual(job,{...options,run:(binary,args,opts)=>{
      assert.match(binary,/powershell\.exe$/)
      assert.equal(opts.shell,false)
      assert.equal(args.at(-1),String(pager??0))
      assert.ok(args.includes('prepare-habitual.ps1')||args.some(a=>a.endsWith('prepare-habitual.ps1')))
      return {status:0,stdout:JSON.stringify({ok:true,result:'ready',table:150,pager:pager??0})}
    }})
    assert.equal(result.status,'confirmed')
  }
  assert.equal(executeHabitual(base,{...options,run:()=>({status:0,stdout:'{"ok":true,"result":"ready","table":150,"pager":12}'})}).status,'rejected')
})
test('a POS warning is not confirmed or retried',()=>{
  let called=0
  const r=executeHabitual(base,{...options,run:()=>{called++;return {status:0,stdout:'{"ok":false,"result":"confirm-bdp"}'}}})
  assert.equal(called,1)
  assert.equal(r.status,'rejected')
  assert.match(r.detail,/aviso pendiente/)
})
test('candidate generation fails closed if the active agent layout differs',()=>{
  const {stage}=require('./stage-habitual-agent.cjs')
  assert.throws(()=>stage("const native=require('./native.cjs')"),/Unsupported/)
})

test('directory preparation takes exact table 500 plus code and checks the native result',()=>{
  const job={table_number:541,items:[{native:5,operation:'prepare-habitual',clientCode:41,clientName:'Ficha ficticia',pager:7}]}
  assert.equal(executeHabitual(job,{...options,run:(_binary,args)=>{
    assert.ok(args.includes('-ByCode'))
    assert.equal(args[args.indexOf('-CustomerCode')+1],'41')
    return {status:0,stdout:'{"ok":true,"result":"ready","table":541,"pager":7,"code":41}'}
  }}).status,'confirmed')
  for(const invalid of [{...job,table_number:502},{...job,items:[{...job.items[0],clientCode:999999}]}])
    assert.equal(executeHabitual(invalid,{...options,run:()=>assert.fail('wrong or generic customer')}).status,'rejected')
  assert.equal(executeHabitual(job,{...options,run:()=>({status:0,stdout:'{"ok":true,"result":"ready","table":541,"pager":7,"code":42}'})}).status,'rejected')
})
