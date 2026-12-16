import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function previewEnabled() {
  return process.env.SANTATERESA_PREVIEW_ENABLED === '1'
}
export function response(data: unknown, status=200) {
  return NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}})
}
export function queueDb() {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY
  if(!url||!key) throw new Error('Queue unavailable')
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})
}
