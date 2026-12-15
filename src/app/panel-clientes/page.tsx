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
      <BdpClientesPanel kioskTerminal={session.terminal} />
      <footer className={styles.panelFooter}><KioskLogin signedIn /></footer>
    </>}
  </main>
}
