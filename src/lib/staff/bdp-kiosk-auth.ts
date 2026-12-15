import 'server-only'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { cookies } from 'next/headers'
import { createClient } from '@supabase/supabase-js'

const derive = promisify(scrypt)
export const KIOSK_COOKIE = '__Host-marbella-panel'
export const KIOSK_SESSION_SECONDS = 30 * 24 * 60 * 60
export const kioskCookieOptions = { httpOnly: true, secure: true, sameSite: 'strict' as const, path: '/' }
const emptyPasswordHash = '0'.repeat(32) + ':' + '0'.repeat(64)

export function kioskDatabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw Error('Panel not configured')
  return createClient(url, key, {auth: {autoRefreshToken: false, persistSession: false}})
}

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')

export async function kioskSession() {
  const token = (await cookies()).get(KIOSK_COOKIE)?.value
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null
  const {data,error} = await kioskDatabase().from('bdp_kiosk_accounts').select('id,terminal')
    .eq('session_hash', tokenHash(token)).eq('active',true)
    .gt('session_expires_at',new Date().toISOString()).maybeSingle()
  if (error || (data?.terminal !== 1 && data?.terminal !== 2)) return null
  return {id: data.id as string, terminal: data.terminal as 1 | 2}
}

export async function startKioskSession(username: string, password: string) {
  if (!/^[a-z0-9][a-z0-9-]{2,31}$/.test(username) || password.length < 20 || password.length > 128) return null
  const db = kioskDatabase()
  const {data,error} = await db.from('bdp_kiosk_accounts').select('id,password_hash')
    .eq('username',username).eq('active',true).maybeSingle()
  if (error) throw error
  const [salt,expected] = (data?.password_hash ?? emptyPasswordHash).split(':')
  const actual = await derive(password, Buffer.from(salt,'hex'), 32) as Buffer
  if (!timingSafeEqual(actual,Buffer.from(expected,'hex')) || !data) return null
  const token = randomBytes(32).toString('hex')
  const saved = await db.from('bdp_kiosk_accounts')
    .update({session_hash:tokenHash(token),session_expires_at:new Date(Date.now()+KIOSK_SESSION_SECONDS*1000).toISOString()})
    .eq('id',data.id).eq('password_hash',data.password_hash).eq('active',true)
    .select('id').maybeSingle()
  if (saved.error) throw saved.error
  return saved.data ? token : null
}

export async function endKioskSession() {
  const token = (await cookies()).get(KIOSK_COOKIE)?.value
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return
  const {error} = await kioskDatabase().from('bdp_kiosk_accounts')
    .update({session_hash:null,session_expires_at:null}).eq('session_hash',tokenHash(token))
  if (error) throw error
}

export function sameKioskOrigin(req: Request) {
  return req.headers.get('origin') === new URL(req.url).origin
}
