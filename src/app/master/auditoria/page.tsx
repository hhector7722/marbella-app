import Link from 'next/link';
import './auditoria-theme.css';
import { AuditReportImage } from './AuditReportImage';
import { AuditWorkspace } from './AuditWorkspace';
import { ArrowUpRight, CalendarDays, ClipboardList, Download, Video } from 'lucide-react';
import { notFound } from 'next/navigation';
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout';
import { Surface } from '@/components/ui/Surface';
import CameraIncidents from '@/app/camaras/CameraIncidents';
import { auditTab, isAuditDay } from '@/lib/audit/archive';
import { archivedAuditExists, canReadAudit, listAuditArchive, readRecordingSummary } from '@/lib/audit/server';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Auditoría · Marbella', robots: { index: false, follow: false } };
const path = '/master/auditoria';
const dateFormat = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'full', timeZone: 'Europe/Madrid',
});
const label = (day: string) => dateFormat.format(new Date(day + 'T12:00:00Z'));
function durationLabel(seconds: number) {
  const count = Math.floor(seconds);
  const h = Math.floor(count / 3600), m = Math.floor(count / 60) % 60, s = count % 60;
  return [h && `${h} h`, m && `${m} min`, (s || (!h && !m)) && `${s} s`].filter(Boolean).join(' ');
}

export default async function AuditoriaPage({
  searchParams,
}: { searchParams: Promise<{ dia?: string | string[]; vista?: string | string[] }> }) {
  if (!(await canReadAudit())) notFound();
  const params = await searchParams;
  const tab = auditTab(params.vista);
  const archive = await listAuditArchive();
  const day = isAuditDay(params.dia) ? params.dia : (archive.days[0] ?? null);
  const hasReport = day &&
    (archive.days.includes(day) || (!archive.unavailable && await archivedAuditExists(day)));
  const recording = day ? await readRecordingSummary(day) : null;
  const query = day ? '&dia=' + day : '';
  const src = '/api/master/auditoria/informe?dia=' + day;

  const dateForm = (location: string) => (
    <form action={path} method="get" className={`audit-date-form flex flex-wrap items-end gap-3 ${location}`}>
          <input type="hidden" name="vista" value={tab} />
          <label className="grid gap-1 text-sm font-medium">
            <span className="flex items-center gap-2"><CalendarDays size={16} aria-hidden /> Fecha de auditoría</span>
            <input type="date" name="dia" defaultValue={day ?? undefined} required
              className="min-h-11 rounded-xl border border-slate-400/40 bg-white px-3 text-slate-900" />
          </label>
          <button type="submit" className="min-h-11 rounded-xl bg-[#214775] px-4 text-sm font-medium text-white">Elegir fecha</button>
        </form>
  );
  return (
    <DashboardDetailLayout title="Auditoría" backHref="/master/dashboard" template="detail" className="auditoria-screen" maxWidthClass="max-w-4xl lg:max-w-[76rem]" rightSlot={dateForm('audit-desktop-date')}>
      <AuditWorkspace tab={tab}>
        <nav aria-label="Secciones de auditoría" className="audit-mobile-tabs grid grid-cols-2 gap-2 rounded-2xl bg-[#17375e] p-1.5 text-white">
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

        {dateForm('audit-mobile-date')}


        <div className="audit-workspace-panels">
          <section aria-label="Histórico de auditorías" className="audit-panel audit-panel-report space-y-ds-4">
            <Surface variant="block" instance="auditoria-diaria" className="audit-report-surface space-y-ds-3 p-ds-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold first-letter:uppercase">{day ? label(day) : 'Auditoría diaria'}</h2>
                {hasReport && (
                  <a href={src + '&descargar=1'} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#214775] px-4 text-sm text-white">
                    <Download size={16} aria-hidden /> Descargar
                  </a>
                )}
              </div>
              <div className="audit-report-sheet">
                {archive.unavailable ? <p>El archivo de informes no está disponible en este momento.</p>
                : hasReport ? <AuditReportImage key={src} src={src} alt={'Auditoría diaria del ' + label(day!)} />
                : <p>{day ? 'No hay un informe guardado para esta fecha.' : 'Todavía no hay informes en el histórico.'}</p>}
              </div>
            </Surface>
            {archive.days.length > 1 && <section aria-label="Informes anteriores" className="audit-mobile-history flex flex-wrap gap-2">
              {archive.days.slice(0, 12).map((previous) => (
                <Link key={previous} href={path + '?vista=diaria&dia=' + previous} prefetch={false}
                  aria-current={previous === day ? 'date' : undefined}
                  className="inline-flex min-h-11 items-center rounded-xl border border-current/20 px-3 text-sm first-letter:uppercase">
                  {label(previous)}
                </Link>
              ))}
            </section>}
          </section>
          <section aria-label="Grabaciones" className="audit-panel audit-panel-recordings space-y-ds-3" tabIndex={0}>
            <Surface variant="block" instance="auditoria-grabaciones" className="space-y-ds-3 p-ds-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Revisión de grabaciones</h2>
                <Link href="/camaras" prefetch={false}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#214775] px-4 text-sm text-white">
                  Abrir cámaras <ArrowUpRight size={16} aria-hidden />
                </Link>
              </div>
              {recording ? (
                <div className="space-y-2" aria-label="Estado de revisión de grabaciones">
                  <p className="font-medium">{recording.analyzed} de {recording.indexed} fragmentos analizados</p>
                  <p className="text-sm opacity-75">
                    {recording.scan?.status === 'partial' || recording.analyzed < recording.indexed
                      ? 'Revisión parcial. Los fragmentos pendientes no permiten sacar conclusiones.'
                      : recording.indexed > 0
                        ? 'Este recuento no equivale a incidentes ni a clips confirmados.'
                        : 'Esta revisión no tiene fragmentos indexados. No confirma que no haya vídeo en la cámara.'}
                  </p>
                  {recording.scan && (
                    <div className="space-y-2 border-t border-current/20 pt-3">
                      <h3 className="font-semibold">Tramos sin movimiento visible</h3>
                      {recording.scan.window > 0 && (
                        <p className="text-sm opacity-75">
                          Cobertura: {durationLabel(recording.scan.reviewed)} revisados de {durationLabel(recording.scan.window)} en el periodo previsto.
                        </p>
                      )}
                      {recording.scan.cuts.length > 0 ? (
                        <ul className="space-y-2">
                          {recording.scan.cuts.map((clip) => {
                            const playback = '/api/master/auditoria/clip?dia=' + day + '&id=' + clip.id;
                            return <li key={clip.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-current/20 p-3">
                              <span>{clip.phase} · ~{clip.start.slice(0, 5)} · {Math.floor(clip.seconds / 60)} min</span>
                              <a className="underline underline-offset-4" href={playback} target="_blank" rel="noopener noreferrer">Ver clip</a>
                            </li>;
                          })}
                        </ul>
                      ) : (
                        <p className="text-sm opacity-75">{recording.scan.reviewed > 0
                          ? 'No se detectaron huecos en la parte revisada; no se ha evaluado el resto.'
                          : 'El detector todavía no ha podido revisar vídeo de esta fecha.'}</p>
                      )}
                    </div>
                  )}
                  {recording.errors > 0 && <p className="text-sm opacity-75">{recording.errors === 1 ? '1 tramo no analizado' : `${recording.errors} tramos no analizados`}. Estos tramos quedan fuera de la cobertura.</p>}
                </div>
              ) : (
                <p className="text-sm opacity-75">Todavía no hay una revisión publicada para esta fecha. Eso no significa que no haya grabaciones.</p>
              )}
            </Surface>
            <CameraIncidents day={day} />
          </section>
        </div>
      </AuditWorkspace>
    </DashboardDetailLayout>
  );
}
