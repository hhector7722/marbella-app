import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight, CalendarDays, ClipboardList, Download, Video } from 'lucide-react';
import { notFound } from 'next/navigation';
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout';
import { Surface } from '@/components/ui/Surface';
import CameraIncidents from '@/app/camaras/CameraIncidents';
import { auditTab, isAuditDay, privateAuditViewer } from '@/lib/audit/archive';
import { archivedAuditExists, canReadAudit, listAuditArchive } from '@/lib/audit/server';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Auditoría · Marbella', robots: { index: false, follow: false } };
const path = '/master/auditoria';
const dateFormat = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'full', timeZone: 'Europe/Madrid',
});
const label = (day: string) => dateFormat.format(new Date(day + 'T12:00:00Z'));

export default async function AuditoriaPage({
  searchParams,
}: { searchParams: Promise<{ dia?: string | string[]; vista?: string | string[] }> }) {
  if (!(await canReadAudit())) notFound();
  const params = await searchParams;
  const tab = auditTab(params.vista);
  const archive = await listAuditArchive();
  const day = isAuditDay(params.dia) ? params.dia : (archive.days[0] ?? null);
  const hasReport = tab === 'diaria' && day &&
    (archive.days.includes(day) || (!archive.unavailable && await archivedAuditExists(day)));
  const viewer = tab === 'grabaciones' ? privateAuditViewer(process.env.AUDIT_PRIVATE_VIEWER_URL, day) : null;
  const query = day ? '&dia=' + day : '';
  const src = '/api/master/auditoria/informe?dia=' + day;

  return (
    <DashboardDetailLayout title="Auditoría" backHref="/master/dashboard" template="detail">
      <div className="space-y-ds-4">
        <nav aria-label="Secciones de auditoría" className="grid grid-cols-2 gap-2 rounded-2xl bg-[#17375e] p-1.5 text-white">
          {([
            ['diaria', ClipboardList, 'Auditoría diaria'],
            ['grabaciones', Video, 'Grabaciones'],
          ] as const).map(([id, Icon, text]) => (
            <Link key={id} href={path + '?vista=' + id + query} prefetch={false}
              aria-current={tab === id ? 'page' : undefined}
              className={'flex min-h-11 items-center justify-center gap-2 rounded-xl px-2 text-sm sm:text-base ' +
                (tab === id ? 'bg-[#2b5080] font-semibold' : 'text-white/75 hover:bg-white/10')}>
              <Icon size={16} aria-hidden />{text}
            </Link>
          ))}
        </nav>

        <form action={path} method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="vista" value={tab} />
          <label className="grid gap-1 text-sm font-medium">
            <span className="flex items-center gap-2"><CalendarDays size={16} aria-hidden /> Fecha de auditoría</span>
            <input type="date" name="dia" defaultValue={day ?? undefined} required
              className="min-h-11 rounded-xl border border-slate-400/40 bg-white px-3 text-slate-900" />
          </label>
          <button type="submit" className="min-h-11 rounded-xl bg-[#214775] px-4 text-sm font-medium text-white">Elegir fecha</button>
        </form>

        {tab === 'diaria' ? (
          <section aria-label="Histórico de auditorías" className="space-y-ds-4">
            <Surface variant="block" instance="auditoria-diaria" className="space-y-ds-3 p-ds-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold first-letter:uppercase">{day ? label(day) : 'Auditoría diaria'}</h2>
                {hasReport && (
                  <a href={src + '&descargar=1'} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#214775] px-4 text-sm text-white">
                    <Download size={16} aria-hidden /> Descargar
                  </a>
                )}
              </div>
              {archive.unavailable ? <p>El archivo de informes no está disponible en este momento.</p>
              : hasReport ? <Image unoptimized src={src} width={1240} height={1754}
                className="mx-auto h-auto max-w-full rounded-xl" alt={'Auditoría diaria del ' + label(day!)} />
              : <p>{day ? 'No hay un informe guardado para esta fecha.' : 'Todavía no hay informes en el histórico.'}</p>}
            </Surface>
            {archive.days.length > 1 && <section aria-label="Informes anteriores" className="flex flex-wrap gap-2">
              {archive.days.slice(0, 12).map((previous) => (
                <Link key={previous} href={path + '?vista=diaria&dia=' + previous} prefetch={false}
                  aria-current={previous === day ? 'date' : undefined}
                  className="inline-flex min-h-11 items-center rounded-xl border border-current/20 px-3 text-sm first-letter:uppercase">
                  {label(previous)}
                </Link>
              ))}
            </section>}
          </section>
        ) : (
          <section aria-label="Grabaciones" className="space-y-ds-3">
            <Surface variant="block" instance="auditoria-grabaciones" className="space-y-ds-3 p-ds-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Revisión de grabaciones</h2>
                {viewer ? <a href={viewer} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#214775] px-4 text-sm text-white">
                  Abrir visor privado <ArrowUpRight size={16} aria-hidden />
                </a> : <Link href="/camaras" prefetch={false}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#214775] px-4 text-sm text-white">
                  Abrir cámaras <ArrowUpRight size={16} aria-hidden />
                </Link>}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {['Apertura', 'Servicio', 'Cierre'].map((name) => (
                  <div key={name} className="rounded-xl border border-current/20 px-3 py-2">
                    <h3 className="font-medium">{name}</h3>
                    <p className="text-sm opacity-75">Detección en pruebas</p>
                  </div>
                ))}
              </div>
            </Surface>
            <CameraIncidents day={day} />
          </section>
        )}
      </div>
    </DashboardDetailLayout>
  );
}
