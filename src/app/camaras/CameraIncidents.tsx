'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/Surface';

type Incident = { id: string; title: string; occurredAt: string; hasClip: boolean };

type WeekState = { incidents: Incident[] } | 'loading' | 'error';

const weekFormat = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Madrid',
});
const incidentFormat = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid',
});

async function loadIncidents<T>(params: string): Promise<T> {
  const response = await fetch('/api/cameras/incidents?' + params, { cache: 'no-store' });
  if (!response.ok) throw new Error('No se pudieron cargar las incidencias');
  return response.json();
}

const madridDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
});

export default function CameraIncidents({ day }: { day?: string | null } = {}) {
  const [weeks, setWeeks] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [openWeek, setOpenWeek] = useState<string>();
  const [weekData, setWeekData] = useState<Record<string, WeekState>>({});
  const [openClip, setOpenClip] = useState<string>();
  const [clipError, setClipError] = useState(false);

  async function loadWeeks() {
    setLoading(true);
    setError(false);
    try {
      const result = await loadIncidents<{ weeks: string[]; hasMore: boolean }>('page=' + page);
      setWeeks((previous) => [...new Set([...previous, ...result.weeks])]);
      setHasMore(result.hasMore);
      setPage(page + 1);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  async function open(week: string) {
    setOpenWeek(openWeek === week ? undefined : week);
    setOpenClip(undefined);
    if (openWeek === week || (weekData[week] && weekData[week] !== 'error')) return;

    setWeekData((previous) => ({ ...previous, [week]: 'loading' }));
    try {
      const result = await loadIncidents<{ incidents: Incident[] }>('week=' + week);
      setWeekData((previous) => ({ ...previous, [week]: result }));
    } catch {
      setWeekData((previous) => ({ ...previous, [week]: 'error' }));
    }
  }

  const selected = openWeek ? weekData[openWeek] : undefined;
  const visibleIncidents = selected && typeof selected === 'object'
    ? selected.incidents.filter((incident) => !day || madridDay.format(new Date(incident.occurredAt)) === day)
    : [];

  return (
    <Surface variant="block" instance="camaras-incidencias" className="mt-ds-4 p-ds-4">
      <section aria-labelledby="camera-incidents-heading" className="space-y-ds-3">
        <h2 id="camera-incidents-heading" className="text-lg font-semibold">Incidencias por revisar</h2>

        {weeks.map((week) => (
          <div key={week} className="space-y-ds-2">
            <Button type="button" variant="secondary" instance="camaras-semana-incidencias"
              aria-expanded={openWeek === week} onClick={() => void open(week)}>
              Semana del {weekFormat.format(new Date(week + 'T12:00:00Z'))}
            </Button>

            {openWeek === week && selected === 'loading' && <p role="status">Cargando incidencias…</p>}
            {openWeek === week && selected === 'error' && (
              <p role="alert">No se pudo cargar esta semana. Ciérrala y vuelve a abrirla para reintentar.</p>
            )}
            {openWeek === week && selected && typeof selected === 'object' && (
              visibleIncidents.length === 0 ? <p>{day ? 'No hay incidencias guardadas para esa fecha en esta semana.' : 'Esta semana no tiene incidencias.'}</p> : (
                <ul className="space-y-ds-3">
                  {visibleIncidents.map((incident) => (
                    <li key={incident.id} className="space-y-ds-2">
                      <div>
                        <p className="font-medium">{incident.title}</p>
                        <time dateTime={incident.occurredAt} className="text-sm">
                          {incidentFormat.format(new Date(incident.occurredAt))}
                        </time>
                      </div>
                      {incident.hasClip && (
                        <Button type="button" variant="secondary" instance="camaras-clip-incidencia"
                          aria-expanded={openClip === incident.id}
                          onClick={() => {
                            setClipError(false);
                            setOpenClip(openClip === incident.id ? undefined : incident.id);
                          }}>
                          {openClip === incident.id ? 'Cerrar clip' : 'Ver clip'}
                        </Button>
                      )}
                      {openClip === incident.id && (
                        <div>
                          <video className="w-full" controls playsInline preload="none"
                            aria-label="Clip de la incidencia"
                            src={`/api/cameras/incidents/clip?week=${week}&id=${incident.id}`}
                            onError={() => setClipError(true)} />
                          {clipError && <p role="alert">No se pudo reproducir el clip.</p>}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>
        ))}

        {error && <p role="alert">No se pudieron cargar las semanas.</p>}
        {page > 0 && !hasMore && weeks.length === 0 && <p>No hay semanas disponibles.</p>}
        {hasMore && (
          <Button type="button" variant="secondary" instance="camaras-cargar-semanas"
            disabled={loading} onClick={() => void loadWeeks()}>
            {loading ? 'Cargando semanas…' : page === 0 ? 'Ver semanas' : 'Cargar más semanas'}
          </Button>
        )}
      </section>
    </Surface>
  );
}
