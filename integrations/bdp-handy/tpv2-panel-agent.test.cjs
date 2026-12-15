'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {desktop,validJob,turn}=require('./tpv2-panel-agent.cjs')
const job={id:'2f5cd077-92eb-49cd-b6a9-0c8cc691a454',clientCode:4,clientName:'Albert',table:504,pager:7}

test('rejects TPV1, wrong table, invalid pager and anything besides preparing a table',()=>{
  const never=()=>assert.fail('native code called')
  assert.equal(desktop(job,{env:{COMPUTERNAME:'TPV1',BDP_TPV2_NATIVE_LAYOUT_VERIFIED:'1',SystemRoot:'C:\\Windows'},run:never}),null)
  assert.equal(validJob({...job,table:505}),false)
  assert.equal(validJob({...job,pager:41}),false)
  assert.equal(validJob({...job,sale:true}),false)
  assert.equal(validJob({...job,pager:null}),true)
})

test('native mock calls distinct probe-only command; uncertain result is not replayed',async()=>{
  const observed=[]
  await turn(async p=>{observed.push(p);return p.action==='poll'?{job}:{ok:true}},p=>p?{ok:true,result:'ready',table:503}:{ok:true,result:'tpv2-idle'})
  assert.deepEqual(observed,[{action:'poll',ready:true},{action:'result',id:job.id,status:'uncertain'}])
  const env={COMPUTERNAME:'TPV2',BDP_TPV2_NATIVE_LAYOUT_VERIFIED:'1',SystemRoot:'C:\\Windows'}
  const run=(_,args,opts)=>{assert.ok(args.includes('-Tpv2')&&args.includes('-ProbeOnly'));assert.equal(opts.shell,false);return {status:0,stdout:'{"ok":true,"result":"tpv2-idle"}'}}
  assert.equal(desktop(null,{env,run}).result,'tpv2-idle')
})
test('only exact native table, client and pager verification confirms',async()=>{
  for(const pager of [null,7]){
    const sent=[]
    await turn(async p=>{sent.push(p);return p.action==='poll'?{job:{...job,pager}}:{ok:true}},
      p=>p?{ok:true,result:'ready',table:504,code:4,pager:pager??0}:{ok:true,result:'tpv2-idle'})
    assert.equal(sent.at(-1).status,'confirmed')
  }
})
