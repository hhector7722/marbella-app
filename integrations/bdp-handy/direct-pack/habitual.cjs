'use strict'
const net=require('node:net')
const crypto=require('node:crypto')
const wire=require('../direct-supplements-stage/wire.cjs')
const HABITUAL_ORDER_CAPABILITY='[habitual-pricing-v1]'
const decode=new TextDecoder('utf-8',{fatal:true})
const fold=s=>String(s).normalize('NFC').trim().replace(/\s+/gu,' ').toUpperCase()
const numPrompt=Buffer.concat([Buffer.from([0,12,6,0,0,1]),Buffer.from('Inserte Código de Cliente|','utf8')])
const escaped=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
function customerContext(x,mesa){
 if(!x||!Number.isSafeInteger(x.code)||x.code<1||x.code>499||mesa!==500+x.code||typeof x.name!=='string'||x.name.trim()!==x.name||!x.name||x.name.length>180||/[\u0000-\u001f\u007f]/u.test(x.name))throw Error('Ficha habitual no válida para esa mesa.')
 return x
}
function customerDialog(buffer,stage,customer){
 if(stage===0){
  if(buffer.length<numPrompt.length&&numPrompt.subarray(0,buffer.length).equals(buffer))return null
  if(!buffer.equals(numPrompt))throw Error('BDP no pidió el código del cliente esperado.')
  return Buffer.concat([Buffer.from([0,1]),Buffer.from(String(customer.code)+'\n','ascii')])
 }
 if(buffer.length<3)return null
 if(buffer[0]!==0||buffer[1]!==10)throw Error('Aviso de cliente no reconocido.')
 if(stage===1){
  const wanted=Buffer.concat([Buffer.from([0,10,4]),Buffer.from("¿ Desea asignar el Cliente '"+customer.name+"' a la mesa ?",'utf8')])
  if(buffer.length<wanted.length&&wanted.subarray(0,buffer.length).equals(buffer))return null
  if(!wanted.equals(buffer))throw Error('BDP no solicitó asociar la ficha seleccionada.')
  return Buffer.from([0,1])
 }
 // Exact, informational balance notice for this selected customer only.
 // Never approve payments, changes of tariff, discounts or other dialogs.
 if(stage===2&&buffer[2]===0){
  let text;try{text=decode.decode(buffer.subarray(3))}catch(e){if(buffer.length<500)return null;throw e}
  if(!text.endsWith('.')&&buffer.length<500)return null
  const allowed=new RegExp('^EL CLIENTE '+escaped(fold(customer.name))+' TIENE (?:[0-9]+|[0-9]{1,3}(?:\\.[0-9]{3})+),[0-9]{2} € PENDIENTES EN DOCUMENTOS DEL TPV\\.$','u')
  if(!allowed.test(fold(text)))throw Error('BDP muestra un aviso distinto del saldo informativo del cliente.')
  return Buffer.from([0,1])
 }
 throw Error('Confirmación de cliente fuera de alcance.')
}
function assignHabitual(customer,total){
 const token=crypto.randomInt(33,127)
 return new Promise((resolve,reject)=>{
  const socket=net.createConnection({host:'192.168.1.100',port:50000,localAddress:'10.254.254.2'})
  let b=Buffer.alloc(0),phase=0,done=false
  const fail=e=>{if(done)return;done=true;clearTimeout(t);socket.destroy();reject(e)}
  const t=setTimeout(()=>fail(Error('BDP no terminó de asignar el cliente.')),3200)
  socket.on('error',fail);socket.on('close',()=>fail(Error('BDP cerró la asignación del cliente.')))
  socket.on('connect',()=>socket.write(Buffer.concat([Buffer.from([token,169]),Buffer.from(String(customer.code),'ascii')])))
  socket.on('data',d=>{
   try{
    b=Buffer.concat([b,d]);if(b.length>1024)throw Error('Respuesta de cliente demasiado larga.')
    if(b[0]===0){
     const result=customerDialog(b,phase,customer)
     if(result){phase++;b=Buffer.alloc(0);socket.write(result)}
     return
    }
    const size=wire.packetSize(b,token,true)
    if(size===null||b.length<size)return
    if(b.length!==size||phase<2)throw Error('BDP no confirmó la ficha seleccionada.')
    const a=wire.ack(b)
    if(a.flags.length||a.strings.length!==1||!/^\d+(?:[,.]\d{1,2})?$/.test(a.strings[0])||Math.round(Number(a.strings[0].replace(',','.'))*100)!==total)throw Error('Cambió el importe al asignar la ficha.')
    done=true;clearTimeout(t);socket.end();resolve()
   }catch(e){fail(e)}
  })
 })
}
module.exports={HABITUAL_ORDER_CAPABILITY,assignHabitual,customerContext,customerDialog}
