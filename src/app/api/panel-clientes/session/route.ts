import { NextResponse } from 'next/server'
import { endKioskSession, KIOSK_COOKIE, KIOSK_SESSION_SECONDS, kioskCookieOptions, sameKioskOrigin, startKioskSession } from '@/lib/staff/bdp-kiosk-auth'

export const runtime = 'nodejs'
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}})

export async function POST(req: Request) {
  if (!sameKioskOrigin(req)) return reply({error:'Solicitud no válida.'},403)
  try {
    const reader = req.body?.getReader()
    if (!reader) return reply({error:'Solicitud no válida.'},400)
    const decoder = new TextDecoder()
    let bytes = 0
    let body = ''
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > 2048) { await reader.cancel(); return reply({error:'Solicitud no válida.'},400) }
      body += decoder.decode(chunk.value,{stream:true})
    }
    const input = JSON.parse(body+decoder.decode()) as {username?:unknown,password?:unknown} | null
    if (typeof input?.username !== 'string' || typeof input?.password !== 'string')
      return reply({error:'Credenciales no válidas.'},401)
    const token = await startKioskSession(input.username.trim().toLowerCase(),input.password)
    if (!token) return reply({error:'Credenciales no válidas.'},401)
    const res = reply({ok:true})
    res.cookies.set(KIOSK_COOKIE,token,{...kioskCookieOptions,maxAge:KIOSK_SESSION_SECONDS})
    return res
  } catch {
    return reply({error:'No se pudo iniciar sesión.'},503)
  }
}

export async function DELETE(req: Request) {
  if (!sameKioskOrigin(req)) return reply({error:'Solicitud no válida.'},403)
  try {
    await endKioskSession()
    const res = reply({ok:true})
    res.cookies.set(KIOSK_COOKIE,'',{...kioskCookieOptions,maxAge:0})
    return res
  } catch {
    return reply({error:'No se pudo cerrar sesión.'},503)
  }
}
