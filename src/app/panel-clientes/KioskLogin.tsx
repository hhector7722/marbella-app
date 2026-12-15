'use client'

import { useState, type FormEvent } from 'react'

export function KioskLogin({ signedIn = false }: {signedIn?: boolean}) {
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/panel-clientes/session',signedIn ? {method:'DELETE'} : {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({username:data.get('username'),password:data.get('password')}),
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        setError(payload?.error || 'No se pudo conectar.')
        return
      }
      window.location.replace('/panel-clientes')
    } catch {setError('No se pudo conectar.')}
    finally {setBusy(false)}
  }
  return <form onSubmit={submit} className={signedIn ? 'text-right' : 'mx-auto my-auto flex w-full max-w-sm flex-col gap-4 rounded-2xl bg-slate-950/25 p-6'}>
    {!signedIn && <>
      <h1 className="text-xl font-semibold">Panel de clientes</h1>
      <label className="flex flex-col gap-1">Usuario
        <input required name="username" autoComplete="username" autoCapitalize="none" maxLength={32} className="min-h-11 rounded-lg bg-white px-3 text-slate-950" />
      </label>
      <label className="flex flex-col gap-1">Contraseña
        <input required name="password" type="password" autoComplete="current-password" maxLength={128} className="min-h-11 rounded-lg bg-white px-3 text-slate-950" />
      </label>
    </>}
    <button disabled={busy} className="min-h-11 rounded-lg border border-white/60 px-3">
      {signedIn ? 'Cerrar sesión' : 'Entrar'}
    </button>
    {error && <p role="alert" className="text-sm">{error}</p>}
  </form>
}
