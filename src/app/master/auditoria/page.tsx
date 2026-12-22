import Link from 'next/link';
import './auditoria-theme.css';
import { AuditReportImage } from './AuditReportImage';
import { AuditDateSelector, AuditWorkspace } from './AuditWorkspace';
import { Download } from 'lucide-react';
import { notFound } from 'next/navigation';
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout';
import { auditTab, auditWeekDays, isAuditDay } from '@/lib/audit/archive';
import { formatYmdInMadrid } from '@/lib/madrid-date-bounds';
import { archivedAuditExists, canReadAudit, listAuditArchive, readRecordingSummary } from '@/lib/audit/server';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Auditoría · Marbella', robots: { index: false, follow: false } };
const path = '/master/auditoria';
const dateFormat = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'full', timeZone: 'Europe/Madrid',
});
const label = (day: string) => dateFormat.format(new Date(day + 'T12:00:00Z'));
const weekLabel = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', timeZone: 'Europe/Madrid' });
const shortLabel = (day: string) => weekLabel.formatToParts(new Date(day + 'T12:00:00Z')).filter(p => p.type === 'weekday' || p.type === 'day').map(p => p.value).join(' ').replace(/^./, c => c.toLocaleUpperCase('es-ES'));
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
  const today = formatYmdInMadrid(new Date());
  const weekDays = auditWeekDays(today);
  const day = isAuditDay(params.dia) && params.dia <= today ? params.dia : (archive.days[0] ?? today);
  const hasReport = day &&
    (archive.days.includes(day) || (!archive.unavailable && await archivedAuditExists(day)));
  const recording = day ? await readRecordingSummary(day) : null;
  const query = day ? '&dia=' + day : '';
  const src = '/api/master/auditoria/informe?dia=' + day;

  return (
    <DashboardDetailLayout title="Auditoría" backHref="/master/dashboard" showBackButton={false} template="detail" className="auditoria-screen" maxWidthClass="max-w-none">
      <AuditWorkspace tab={tab}>
        <nav aria-label="Secciones de auditoría" className="audit-mobile-tabs grid grid-cols-2 text-white">
          {([
            ['diaria', 'Auditoría'],
            ['grabaciones', 'Grabaciones'],
          ] as const).map(([id, text]) => (
            <Link key={id} href={path + '?vista=' + id + query} prefetch={false}
              aria-current={tab === id ? 'page' : undefined}
              className="audit-mobile-tab flex min-h-ds-tactil items-center justify-center px-2 text-center font-black uppercase tracking-wide">
              {text}
            </Link>
          ))}
        </nav>

        <div className="audit-report-toolbar">
          <AuditDateSelector day={day} today={today} tab={tab} />
          <nav aria-label="Días de esta semana" className="audit-week-days">
            {weekDays.map((date) => (
              <Link key={date} href={path + '?vista=' + tab + '&dia=' + date} prefetch={false}
                aria-current={date === day ? 'date' : undefined}
                aria-label={shortLabel(date)}
                className={'audit-week-day first-letter:uppercase' + (date === day ? ' audit-week-day-selected' : '')}>
                <span className="audit-day-label audit-day-label-full" aria-hidden="true">{shortLabel(date)}</span>
                <span className="audit-day-label audit-day-label-short" aria-hidden="true">{shortLabel(date).replace(/^(\S+)/, word => word.slice(0, 3))}</span>
                <span className="audit-day-label audit-day-label-initial" aria-hidden="true">{shortLabel(date).replace(/^(\S+)/, word => word === 'Miércoles' ? 'X' : word[0])}</span>
              </Link>
            ))}
          </nav>
          {hasReport && (
            <a href={src + '&descargar=1'} className="audit-download" aria-label="Descargar auditoría" title="Descargar auditoría">
              <Download size={18} aria-hidden />
            </a>
          )}
        </div>

        <div className="audit-workspace-panels">
          <section aria-label="Histórico de auditorías" className="audit-panel audit-panel-report">
            <div className="audit-report-sheet">
              {archive.unavailable ? <p>El archivo de informes no está disponible en este momento.</p>
              : hasReport ? <AuditReportImage key={src} src={src} alt={'Auditoría diaria del ' + label(day)} />
              : <p>No hay un informe guardado para esta fecha.</p>}
            </div>
          </section>
          <section aria-label="Grabaciones" className="audit-panel audit-panel-recordings space-y-ds-3" data-has-clips={Boolean(recording?.scan?.cuts.length)} tabIndex={0}>
            <div className="space-y-ds-3">
              <h2 className="text-lg font-semibold">Grabaciones</h2>
              {recording?.scan?.cuts.length ? (
                <>
                  {recording.scan.window > 0 && <p className="text-sm opacity-75">
                    {durationLabel(recording.scan.reviewed)} revisados de {durationLabel(recording.scan.window)}
                  </p>}
                  <ul className="space-y-2">
                    {recording.scan.cuts.map((clip) => (
                      <li key={clip.id} className="space-y-2 py-2">
                        <p>{clip.phase} · {clip.start.slice(0, 5)} · {Math.floor(clip.seconds / 60)} min</p>
                        <video controls playsInline preload="metadata"
                          src={'/api/master/auditoria/clip?dia=' + day + '&id=' + clip.id}
                          aria-label={`Clip de ${clip.phase} a las ${clip.start.slice(0, 5)}`}
                          className="aspect-video max-h-72 w-full rounded-lg bg-black" />
                      </li>
                    ))}
                  </ul>
                </>
              ) : <p className="text-sm opacity-75">
                {!recording?.scan?.reviewed ? 'Revisión pendiente'
                  : recording.scan.status === 'partial' || recording.analyzed < recording.indexed
                    ? 'Sin clips en la revisión parcial' : 'Sin clips encontrados'}
              </p>}
            </div>
          </section>
        </div>
      </AuditWorkspace>
    </DashboardDetailLayout>
  );
}
