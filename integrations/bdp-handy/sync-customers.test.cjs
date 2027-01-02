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

test('third prices are published only for the three exact enabled BDP toast labels',()=>{
 const {articlePrices}=require('./sync-customers.cjs')
 const item={plu:21,Descripcion_Proporcion_1:'TORRADES OLI',Descripcion_Proporcion_2:'TORRADES TOMÀQ',Descripcion_Proporcion_3:'TORRADES PERNIL TOMAQ',Es_Activar_Proporcion_2:true,Es_Activar_Proporcion_3:true,PVP1_Proporcion_3:3.5,PVP2_Proporcion_3:2.6}
 assert.deepEqual(articlePrices(item).slice(10,12),[3.5,2.6])
 assert.equal(articlePrices({...item,Es_Activar_Proporcion_3:false}).length,10)
 assert.equal(articlePrices({...item,Descripcion_Proporcion_3:'OTRO'}).length,10)
 assert.equal(articlePrices({...item,plu:80}).length,10)
})
