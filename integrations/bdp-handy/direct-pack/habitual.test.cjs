'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {customerDialog,customerContext}=require('./habitual.cjs')
const c={code:2,name:"Cliente d'Exemple"}
const f=(header,text)=>Buffer.concat([Buffer.from(header),Buffer.from(text,'utf8')])
test('only the directory customer and its assigned fixed table are accepted',()=>{
 assert.deepEqual(customerContext(c,502),c)
 assert.throws(()=>customerContext(c,503))
 assert.throws(()=>customerContext({code:999999,name:'Pasante'},1000499))
})
test('numeric input is sent only after the known customer prompt, including fragmented data',()=>{
 const prompt=f([0,12,6,0,0,1],'Inserte Código de Cliente|')
 assert.equal(customerDialog(prompt.subarray(0,10),0,c),null)
 assert.deepEqual(customerDialog(prompt,0,c),Buffer.from([0,1,50,10]))
 assert.throws(()=>customerDialog(f([0,12,6,0,0,1],'Importe del pago|'),0,c))
})
test('asks only to link the selected name; no tariff or balance change is accepted',()=>{
 const prompt=f([0,10,4],"¿ Desea asignar el Cliente 'Cliente d'Exemple' a la mesa ?")
 assert.deepEqual(customerDialog(prompt,1,c),Buffer.from([0,1]))
 assert.throws(()=>customerDialog(prompt,1,{code:3,name:'Cliente distinto'}))
 assert.deepEqual(customerDialog(f([0,10,0],"EL CLIENTE Cliente d'Exemple TIENE 158,60 € PENDIENTES EN DOCUMENTOS DEL TPV."),2,c),Buffer.from([0,1]))
 assert.throws(()=>customerDialog(f([0,10,4],"¿Confirma cobrar el saldo?"),2,c))
})
