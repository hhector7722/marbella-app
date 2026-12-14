'use client'

import {useEffect,useRef,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {Button} from '@/components/ui/button'

export function BdpSessionRetry({automatic}:{automatic:boolean}){
  const router=useRouter()
  const [pending,startTransition]=useTransition()
  const tried=useRef(false)
  useEffect(()=>{
    if(!automatic||tried.current)return
    const timeout=setTimeout(()=>{
      if(tried.current)return
      tried.current=true
      startTransition(()=>router.refresh())
    },1500)
    return ()=>clearTimeout(timeout)
  },[automatic,router])
  return <main className="carta-shared-scene flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center text-white">
    <h1 className="text-xl font-semibold">BDP</h1>
    <p role="status">{pending?'Comprobando la sesión…':'No se ha podido verificar tu sesión. Puedes reintentarlo sin salir de BDP.'}</p>
    <Button type="button" variant="primary" instance="bdp-retry-session" disabled={pending} loading={pending}
      onClick={()=>{tried.current=true;startTransition(()=>router.refresh())}}>Reintentar</Button>
  </main>
}
