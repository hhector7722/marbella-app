'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {connectionConfig,QUERY}=require('./sync-customers.cjs')

test('selects only the live install and never executes bridge source',()=>{
  const text=`const config = {
    user: 'test',
    password: 'synthetic-only',
    database: 'Bdp-Net_NetHos_38',
    options: {instanceName: 'BDPSOFTWARECF'}
};
throw new Error('do not run me');`
  assert.equal(connectionConfig(text).options.instanceName,'BDPSOFTWARECF')
  assert.throws(()=>connectionConfig(text.replace('_38','_34')))
  assert.throws(()=>connectionConfig(text.replace("password: 'synthetic-only'",'password: process.env.SECRET')))
})
test('collector reads customer directory without SQL writes, contacts or pricing',()=>{
  assert.match(QUERY,/FROM dbo\.Clientes/)
  assert.doesNotMatch(QUERY,/\b(insert|update|delete|merge|exec|select\s+\*)\b|Tel_|Nif|E_Mail|Cuenta_Corriente|Importe|Tarifa/i)
})
