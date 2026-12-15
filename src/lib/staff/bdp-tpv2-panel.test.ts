import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {parseTpv2AgentAction,tpv2AgentPath,tpv2Ready,validTpv2Signature} from './bdp-tpv2-panel.ts'

test('TPV2 signatures are bound to body, path, freshness and a separate key',()=>{
  const keys=generateKeyPairSync('ed25519'),wrong=generateKeyPairSync('ed25519')
  const ms=Date.now(), raw='{"action":"poll","ready":true}'
  const payload=['BDP-TPV2-PANEL-V1','POST',tpv2AgentPath,ms,raw].join('\n')
  const request=(path:string,signature:string)=>new Request('https://example.test'+path,{method:'POST',
    headers:{'x-bdp-tpv2-timestamp':String(ms),'x-bdp-tpv2-signature':signature}})
  const signature=sign(null,Buffer.from(payload),keys.privateKey).toString('base64')
  const pem=keys.publicKey.export({format:'pem',type:'spki'}).toString()
  assert.equal(validTpv2Signature(request(tpv2AgentPath,signature),raw,pem,ms),true)
  assert.equal(validTpv2Signature(request('/api/staff/bdp/agent',signature),raw,pem,ms),false)
  assert.equal(validTpv2Signature(request(tpv2AgentPath,signature),raw+' ',pem,ms),false)
  assert.equal(validTpv2Signature(request(tpv2AgentPath,signature),raw,pem,ms+11_000),false)
  assert.equal(validTpv2Signature(request(tpv2AgentPath,signature),raw,wrong.publicKey.export({format:'pem',type:'spki'}).toString(),ms),false)
})
test('TPV2 accepts only poll/result and requires fresh readiness',()=>{
  assert.equal(parseTpv2AgentAction({action:'sale'}),null)
  assert.equal(parseTpv2AgentAction({action:'poll',ready:true,terminal:1}),null)
  assert.equal(parseTpv2AgentAction({action:'result',id:'bad',status:'confirmed'}),null)
  assert.deepEqual(parseTpv2AgentAction({action:'poll',ready:false}),{action:'poll',ready:false})
  const now=Date.now()
  assert.equal(tpv2Ready({enabled:true,ready:true,checked_at:new Date(now-12_000).toISOString()},now),false)
  assert.equal(tpv2Ready({enabled:true,ready:true,checked_at:new Date(now+5).toISOString()},now),false)
  assert.equal(tpv2Ready({enabled:true,ready:true,checked_at:new Date(now).toISOString()},now),true)
})
