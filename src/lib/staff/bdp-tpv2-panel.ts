import {createHash, createPublicKey, verify} from 'node:crypto'

export const tpv2AgentPath = '/api/panel-clientes/tpv2-agent'
const tpv1SpkiHash='c35e7140268cee54ebe219361228952c6247c75aa289130d6d72ce158040816e'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function tpv2Enabled(env = process.env) {
  return env.VERCEL_ENV === 'production'
}

export function validTpv2Signature(req:Request, raw:string, publicKey:string, now=Date.now()) {
  const ms=req.headers.get('x-bdp-tpv2-timestamp')??''
  const signature=req.headers.get('x-bdp-tpv2-signature')??''
  if(req.method!=='POST' || new URL(req.url).pathname!==tpv2AgentPath ||
    !/^\d{13}$/.test(ms) || Math.abs(now-Number(ms))>10_000 ||
    !/^[a-zA-Z0-9+/]{86}==$/.test(signature)) return false
  try {
    const key=createPublicKey(publicKey)
    const fingerprint=createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('hex')
    return key.asymmetricKeyType==='ed25519' && fingerprint!==tpv1SpkiHash &&
      verify(null,Buffer.from(['BDP-TPV2-PANEL-V1','POST',tpv2AgentPath,ms,raw].join('\n')),key,Buffer.from(signature,'base64'))
  } catch {return false}
}

export function parseTpv2AgentAction(value:unknown) {
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const p=value as Record<string,unknown>, keys=Object.keys(p).sort().join(',')
  if(keys==='action,ready'&&p.action==='poll'&&typeof p.ready==='boolean')return {action:'poll' as const,ready:p.ready}
  if(keys==='action,id,status'&&p.action==='result'&&typeof p.id==='string'&&uuid.test(p.id)&&
    (p.status==='confirmed'||p.status==='rejected'||p.status==='uncertain'))return {action:'result' as const,id:p.id,status:p.status}
  return null
}

export function tpv2Ready(state:{enabled?:boolean;ready?:boolean;checked_at?:string}|null,now=Date.now()) {
  const age=now-Date.parse(state?.checked_at??'')
  return state?.enabled===true&&state.ready===true&&age>=0&&age<12_000
}

const descriptions:Record<string,string> = {
  expired:'La solicitud ha caducado sin abrir la mesa en TPV2.',
  rejected:'TPV2 no estaba en Ventas libre.',
  uncertain:'No se pudo verificar el resultado en TPV2. Comprueba el terminal; no se repetirá automáticamente.',
  confirmed:'Mesa, cliente y avisador comprobados en TPV2. Comanda sin enviar.',
}

export function reportTpv2Job(row:{status:string}) {
  return {status:row.status,detail:descriptions[row.status]}
}
