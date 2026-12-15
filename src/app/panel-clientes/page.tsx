import { BdpClientesPanel } from '@/components/staff/BdpHabitualesPreview'
import styles from '@/components/staff/BdpHabituales.module.css'
import { kioskSession } from '@/lib/staff/bdp-kiosk-auth'
import { KioskLogin } from './KioskLogin'

export const dynamic = 'force-dynamic'
export const metadata = {title:'Panel de clientes',robots:{index:false,follow:false}}

export default async function PanelClientesKiosk() {
  const session = await kioskSession().catch(() => null)
  return <main className={styles.page+' p-4 text-white'}>
    {!session ? <KioskLogin /> : <>
      <header className="mx-auto mb-2 flex w-full max-w-[1000px] shrink-0 items-center justify-between gap-2">
        <div><h1 className="text-xl font-semibold">Clientes</h1><p className="text-sm">TPV{session.terminal}</p></div>
        <KioskLogin signedIn />
      </header>
      <BdpClientesPanel kioskTerminal={session.terminal} />
    </>}
  </main>
}
