import test from 'node:test'
import assert from 'node:assert/strict'
import { habitualDesktopReady, habitualProductionEnabled, parseHabitualPreparation } from './bdp-habitual-pilot.ts'
const requestKey='318b291b-9ba9-46e6-9caf-080b2a1e45c1'
test('accepts a pager or an explicit null, not a table or customer code from the browser',()=>{
  assert.deepEqual(parseHabitualPreparation({requestKey,client:'albert',pager:7}),{requestKey,pager:7})
  assert.deepEqual(parseHabitualPreparation({requestKey,client:'albert',pager:null}),{requestKey,pager:null})
  const base={requestKey,client:'albert',pager:7}
  for(const p of [{...base,tableNumber:9},{...base,client:'otro'},{...base,pager:0},{...base,pager:41},{...base,pager:'7'},{...base,pager:undefined}]){
    assert.equal(parseHabitualPreparation(p),null)
  }
})
test('does not queue against a stale or older agent',()=>{
  const now=Date.now()
  const fresh={ready:true,checked_at:new Date(now-300).toISOString(),detail:'TPV1 [habitual-desktop-v1]'}
  assert.equal(habitualDesktopReady(fresh,now),true)
  assert.equal(habitualDesktopReady(fresh,now+20000),false)
  assert.equal(habitualDesktopReady({...fresh,detail:'TPV1 [direct-local-v1]'},now),false)
  assert.equal(habitualDesktopReady({...fresh,ready:false},now),false)
})

test('production enables owner pilot by default, with opt-out and no preview default',()=>{
  assert.equal(habitualProductionEnabled(undefined,'production'),true)
  assert.equal(habitualProductionEnabled('0','production'),false)
  assert.equal(habitualProductionEnabled(undefined,'preview'),false)
  assert.equal(habitualProductionEnabled(undefined,undefined),false)
  assert.equal(habitualProductionEnabled('1','preview'),true)
})
