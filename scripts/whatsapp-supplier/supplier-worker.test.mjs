import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac,randomUUID } from 'node:crypto';
import { processJob,render,validWake,validateJob } from './supplier-worker.mjs';

const fixture=()=>({
  id:randomUUID(),claim_token:randomUUID(),supplier_id:'1',recipient:'+34600000000',
  order_number:'ORD-123456',supplier_name:'Proveedor ficticio',created_at:'2026-12-17T10:00:00Z',
  items:[{name:'Producto ficticio',quantity:4,unit:'cajas'}],
});
test('authenticates wake and rejects replays, invalid HMAC and stale timestamps',()=>{
 const topic='marbella-wa-wake-0123456789abcdef0123456789abcdef';
 const time=Date.now().toString(),nonce=randomUUID(),secret='fixture-no-real-destination-012345';
 const signature=createHmac('sha256',secret).update([topic,time,nonce].join('\n')).digest('hex');
 const seen=new Map();
 assert.equal(validWake({time,nonce,signature},topic,secret,seen),true);
 assert.equal(validWake({time,nonce,signature},topic,secret,seen),false);
 assert.equal(validWake({time,nonce,signature},topic,secret,new Map(),Number(time)+31000),false);
 assert.equal(validWake({time,nonce,signature:'0'.repeat(64)},topic,secret,new Map()),false);
});
test('renders the structured order to PNG before the only transport call',async()=>{
 const j=fixture(), completions=[];
 assert(validateJob(j));
 let attempts=0;
 const status=await processJob(j,{
  renderImage:render,
  deliverOnce:async(snapshot,png)=>{
   attempts++;
   assert.equal(snapshot,j);
   assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
   assert(png.length<2*1024*1024);
   return {status:'sent',messageId:'ACK_TEST012345'};
  },
  finish:async record=>completions.push(record),
 });
 assert.equal(status,'sent');assert.equal(attempts,1);
 assert.deepEqual(completions,[{action:'finish',id:j.id,token:j.claim_token,status:'sent',provider_message_id:'ACK_TEST012345'}]);
});
test('does not repeat ambiguous delivery or send invalid jobs',async()=>{
 const events=[];let calls=0;
 const ops={renderImage:()=>Buffer.from('fixture'),deliverOnce:async()=>{calls++;throw Error('timeout')},finish:async j=>events.push(j)};
 assert.equal(await processJob(fixture(),ops),'uncertain');
 assert.equal(await processJob({...fixture(),recipient:'invalid'},ops),'failed');
 assert.equal(calls,1);
 assert(events.every(e=>e.provider_message_id===undefined));
});
