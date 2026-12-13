import test from 'node:test'
import assert from 'node:assert/strict'
import {bdpCustomerTable,bdpDirectoryFresh,canPrepareDirectoryCustomer,parseBdpCustomerDirectory} from './bdp-customer-directory.ts'

const albert={code:2,name:'Albert',habitual:true,inactive:false}
const company={code:12,name:'Associació Àngel',habitual:false,inactive:false}
const inactive={code:7,name:'Inactiu',habitual:false,inactive:true}
test('includes habitual, other and inactive BDP records without inferring a table',()=>{
  assert.deepEqual(parseBdpCustomerDirectory([albert,company,inactive]),[albert,company,inactive])
  assert.equal(canPrepareDirectoryCustomer(albert),true)
  assert.equal(canPrepareDirectoryCustomer(company),true)
  assert.equal(canPrepareDirectoryCustomer({...albert,inactive:true}),false)
  assert.equal(bdpCustomerTable(2),502)
  assert.equal(bdpCustomerTable(41),541)
  assert.equal(bdpCustomerTable(499),999)
  assert.equal(bdpCustomerTable(999999),null)
  assert.equal(bdpCustomerTable(0),null)
  assert.equal(canPrepareDirectoryCustomer({...company,name:'Albert',code:999999}),false)
})
test('fails closed on duplicated codes, malformed fields or additional private data',()=>{
  for (const value of [[],[albert,albert],[{...albert,code:'2'}],[{...albert,name:'   '}],
    [{...albert,name:'bad\nname'}],[{...albert,phone:'123'}],[{...albert,table:150}],
    [{...albert,inactive:'false'}]]) assert.equal(parseBdpCustomerDirectory(value),null)
})

test('stale or absent directory cannot authorize a new operation',()=>{
  const now=Date.now()
  assert.equal(bdpDirectoryFresh(new Date(now-60000).toISOString(),now),true)
  assert.equal(bdpDirectoryFresh(new Date(now-46*60000).toISOString(),now),false)
  assert.equal(bdpDirectoryFresh(undefined,now),false)
})
