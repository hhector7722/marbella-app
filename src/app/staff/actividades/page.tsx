'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isBefore,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { RefreshCcw, Settings } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { DashboardDetailLayout } from '@/components/dashboard/DashboardDetailLayout';
import { PeriodNav } from '@/components/time/PeriodNav';
import { MonthCalendarFrame } from '@/components/time/MonthCalendarFrame';
import { chunkCalendarWeeks } from '@/lib/month-calendar-weeks';
import { PavilionDayModal } from '@/components/pavilion/PavilionDayModal';
import {
  fetchActivitiesForRangeAction,
  type DayCalendarData,
  fetchPavilionProcessingIssuesAction,
  type PavilionProcessingIssue,
} from '@/app/staff/actividades/actions';
import { usePageView } from '@/lib/usage/usePageView';
import { isMasterDashboardUser } from '@/lib/master-dashboard';
import { createClient } from '@/utils/supabase/client';

function fmtHour(time: string): string {
  const parts = time.split(':');
  if (parts.length < 2) return time;
  return `${parseInt(parts[0], 10)}:${parts[1]}`;
}

function groupActivities(
  acts: { activityName: string; activityIcon: string | null; activityColor: string | null; startTime: string; endTime: string; venueCodes: string[] }[],
) {
  if (acts.length === 0) return acts;
  const map = new Map<string, typeof acts[0]>();
  for (const a of acts) {
    const name = a.activityName.trim();
    if (!map.has(name)) {
      map.set(name, { ...a, venueCodes: [...a.venueCodes] });
    } else {
      const existing = map.get(name)!;
      if (a.startTime < existing.startTime) existing.startTime = a.startTime;
      if (a.endTime > existing.endTime) existing.endTime = a.endTime;
      for (const v of a.venueCodes) {
         if (!existing.venueCodes.includes(v)) existing.venueCodes.push(v);
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => a.startTime.localeCompare(b.startTime));
}

function stringToHslColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const h = Math.abs(hash) % 360;
  return `hsl(${h}, 70%, 55%)`;
}

function getContrastForHsl(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const h = Math.abs(hash) % 360;
  
  const l = 0.55;
  const s = 0.70;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; b = 0; }
  else if (h < 120) { r = x; g = c; b = 0; }
  else if (h < 180) { r = 0; g = c; b = x; }
  else if (h < 240) { r = 0; g = x; b = c; }
  else if (h < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }
  
  const r255 = Math.round((r + m) * 255);
  const g255 = Math.round((g + m) * 255);
  const b255 = Math.round((b + m) * 255);
  
  const yiq = ((r255 * 299) + (g255 * 587) + (b255 * 114)) / 1000;
  return (yiq >= 135) ? '#000000' : '#ffffff';
}

function madridTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function parseLocalSafe(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export default function ActividadesPage() {
  usePageView();
  const supabase = createClient();

  const [viewMonth, setViewMonth] = useState<Date>(() => startOfMonth(new Date()));
  const [loading, setLoading] = useState(true);
  const [byDate, setByDate] = useState<Record<string, DayCalendarData>>({});
  const [isMaster, setIsMaster] = useState(false);
  const [retryingFailedPdf, setRetryingFailedPdf] = useState(false);
  const [processingIssues, setProcessingIssues] = useState<PavilionProcessingIssue[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function checkMaster() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (cancelled || !user) return;

        const { data: profile } = await supabase
          .from('profiles')
          .select('email')
          .eq('id', user.id)
          .maybeSingle();

        const email = profile?.email ?? user.email ?? '';
        if (!cancelled) setIsMaster(isMasterDashboardUser(email));
      } catch (err) {
        console.error('Failed to check master status:', err);
      }
    }
    checkMaster();
    return () => { cancelled = true; };
  }, [supabase]);


  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);
  const minSwipeDistance = 50;

  const onTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;

    if (isLeftSwipe) {
      setViewMonth((m) => addMonths(m, 1));
    }
    if (isRightSwipe) {
      setViewMonth((m) => subMonths(m, 1));
    }
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedDayStr, setSelectedDayStr] = useState<string | null>(null);

  const todayStr = useMemo(() => madridTodayIso(), []);
  const today = useMemo(() => startOfDay(new Date()), []);

  const monthStart = useMemo(() => startOfMonth(viewMonth), [viewMonth]);
  const monthEnd = useMemo(() => endOfMonth(viewMonth), [viewMonth]);
  const gridStart = useMemo(() => startOfWeek(monthStart, { weekStartsOn: 1 }), [monthStart]);
  const gridEnd = useMemo(() => endOfWeek(monthEnd, { weekStartsOn: 1 }), [monthEnd]);
  const calendarDays = useMemo(
    () => eachDayOfInterval({ start: gridStart, end: gridEnd }),
    [gridStart, gridEnd],
  );
  const calendarWeeks = useMemo(() => chunkCalendarWeeks(calendarDays), [calendarDays]);

  const rangeStart = format(calendarDays[0]!, 'yyyy-MM-dd');
  const rangeEnd = format(calendarDays[calendarDays.length - 1]!, 'yyyy-MM-dd');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchActivitiesForRangeAction({
        startDate: rangeStart,
        endDate: rangeEnd,
      });
      if (!res.success) {
        toast.error(res.error);
        setByDate({});
        return;
      }
      setByDate(res.byDate);
    } finally {
      setLoading(false);
    }
  }, [rangeStart, rangeEnd]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadProcessingIssues = useCallback(async () => {
    if (!isMaster) {
      setProcessingIssues([]);
      return;
    }
    const result = await fetchPavilionProcessingIssuesAction({
      startDate: rangeStart,
      endDate: rangeEnd,
    });
    if (result.success) {
      setProcessingIssues(result.issues);
    } else {
      toast.error(result.error);
    }
  }, [isMaster, rangeStart, rangeEnd]);

  useEffect(() => {
    void loadProcessingIssues();
  }, [loadProcessingIssues]);

  const retryFailedPdf = async () => {
    if (retryingFailedPdf) return;
    setRetryingFailedPdf(true);
    let totalQueued = 0;
    let totalRecovered = 0;
    let totalFailed = 0;
    let totalSkipped = 0;

    try {
      // El servidor procesa lotes pequeños para respetar el límite de
      // duración de Vercel. Una sola pulsación debe vaciar la cola pendiente.
      for (let batch = 0; batch < 12; batch += 1) {
        const response = await fetch('/api/pavilion/retry-failed', {
          method: 'POST',
          credentials: 'same-origin',
        });
        const data = await response.json() as {
          success?: boolean;
          queued?: number;
          recovered?: number;
          failed?: number;
          skipped?: number;
          error?: string;
        };

        if (!response.ok || !data.success) {
          throw new Error(data.error || 'No se pudo completar la recuperación.');
        }

        const queued = data.queued ?? 0;
        if (queued === 0) break;
        totalQueued += queued;
        totalRecovered += data.recovered ?? 0;
        totalFailed += data.failed ?? 0;
        totalSkipped += data.skipped ?? 0;

        // Una cola compuesta únicamente por registros protegidos no debe
        // repetirse indefinidamente en una única pulsación.
        if (queued === (data.skipped ?? 0)) break;
      }

      if (!totalQueued) {
        toast.success('No hay PDF pendientes que se puedan recuperar ahora.');
      } else {
        toast.success(
          `PDF recuperados: ${totalRecovered}. Fallidos: ${totalFailed}. Protegidos: ${totalSkipped}.`,
          { duration: 6500 },
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Error iniciando OCR.',
      );
    } finally {
      setRetryingFailedPdf(false);
      void loadProcessingIssues();
      void loadData();
    }
  };

  const openDay = (day: Date) => {
    const key = format(day, 'yyyy-MM-dd');
    setSelectedDayStr(key);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setSelectedDayStr(null);
  };

  const navigateDay = (delta: -1 | 1) => {
    if (!selectedDayStr) return;
    const d = parseLocalSafe(selectedDayStr);
    d.setDate(d.getDate() + delta);
    const key = format(d, 'yyyy-MM-dd');
    setSelectedDayStr(key);
    if (!isSameMonth(d, viewMonth)) {
      setViewMonth(startOfMonth(d));
    }
  };

  const getMonthLabel = (date: Date) =>
    date.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

  return (
    <>
    <DashboardDetailLayout
      title="Actividades"
      showBackButton={false}
      template="list"
      work="calendar"
      maxWidthClass="max-w-none"
      className="month-cal-shell"
      cardClassName="month-cal-card"
      contentClassName="p-0 flex flex-col min-h-0"
      periodSlot={
        <PeriodNav
          label={getMonthLabel(viewMonth)}
          onPrev={() => setViewMonth((m) => subMonths(m, 1))}
          onNext={() => setViewMonth((m) => addMonths(m, 1))}
        />
      }
      rightSlot={
        <div className="flex items-center justify-end gap-2">
          {isMaster ? (
            <Button
              variant="tertiary"
              instance="actividades-recuperar-pdf"
              aria-label="Recuperar PDF fallidos"
              icon={<RefreshCcw size={20} strokeWidth={2.5} />}
              loading={retryingFailedPdf}
              disabled={retryingFailedPdf}
              onClick={() => void retryFailedPdf()}
            />
          ) : null}
          {isMaster ? (
            <Button
              variant="tertiary"
              instance="actividades-gestionar"
              aria-label="Gestionar actividades"
              icon={<Settings size={20} strokeWidth={2.5} />}
              onClick={() => {
                window.location.href = '/staff/actividades/gestion';
              }}
            />
          ) : null}
          <a
            href="/horario"
            className="shrink-0 text-[11px] font-black text-ds-texto uppercase tracking-widest hover:opacity-80 transition-colors min-h-[48px] flex items-center"
          >
            Horarios
          </a>
        </div>
      }
    >
          {isMaster && processingIssues.length > 0 && (
            <div className="mx-2 mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">
              <p className="text-xs font-bold">Documentos pendientes de revisión ({processingIssues.length})</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {processingIssues.map((issue) => (
                  <a
                    key={issue.activityDate}
                    href={`/staff/actividades/revision?date=${issue.activityDate}`}
                    title={issue.details}
                    className="rounded-md border border-amber-300 bg-white/80 px-2 py-1 text-xs font-semibold hover:bg-white"
                  >
                    {issue.activityDate.split('-').reverse().join('/')} · {issue.status === 'error' ? 'Error de importación' : 'Extracción parcial'}
                  </a>
                ))}
              </div>
            </div>
          )}
          {/* ── Calendar ── */}
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-4 py-20 month-cal-body">
              <LoadingSpinner size="lg" className="text-ds-marca" />
            </div>
          ) : (
            <>
            <MonthCalendarFrame
              className="touch-pan-y month-cal-body"
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
            >
                <div className="month-cal-weeks">
                  {calendarWeeks.map((week) => (
                  <div key={format(week[0]!, 'yyyy-MM-dd')} className="grid grid-cols-7 border-b border-gray-100 last:border-b-0 month-cal-week">
                  {week.map((day) => {
                    const key = format(day, 'yyyy-MM-dd');
                    const dayData = byDate[key];
                    const barActs = dayData?.barActivities ?? [];
                    const isViewMonthDay = isSameMonth(day, viewMonth);
                    const isPastDay = isBefore(day, today);
                    const isToday = isSameDay(day, today);
                    const pastDayBg = isPastDay ? 'bg-zinc-50/90' : 'bg-white';

                    const grouped = groupActivities(barActs);

                    const cellCls = cn(
                      'relative flex flex-col border-r border-gray-100 p-0.5 sm:p-1 last:border-r-0 month-cal-cell',
                      pastDayBg,
                      isToday && isViewMonthDay && !isPastDay && 'bg-blue-50/10',
                    );

                    const dayNumCls = cn(
                      'text-[9px] md:text-[10px] font-bold leading-none',
                      isToday && isViewMonthDay
                        ? 'text-blue-600 bg-blue-50/80 px-1 py-0.5 rounded-md font-semibold'
                        : 'text-zinc-400',
                    );

                    if (!dayData) {
                      return (
                        <div
                          key={key}
                          onClick={() => openDay(day)}
                          role="button"
                          tabIndex={0}
                          className={cn(cellCls, 'hover:bg-blue-50/50 active:bg-blue-50/70 cursor-pointer text-left')}
                        >
                          <div className="flex justify-end items-center gap-0.5 shrink-0 w-full mb-1">
                            <span className={dayNumCls}>{format(day, 'd')}</span>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={key}
                        onClick={() => openDay(day)}
                        role="button"
                        tabIndex={0}
                        className={cn(cellCls, 'hover:bg-blue-50/50 active:bg-blue-50/70 cursor-pointer text-left')}
                      >
                        <div className="flex justify-end items-center gap-0.5 shrink-0 w-full mb-0.5">
                          <span className={dayNumCls}>{format(day, 'd')}</span>
                        </div>

                        <div className="flex w-full flex-col gap-0.5 month-cal-chips">
                          {grouped.map((act, i) => {
                            const bgColor = act.activityColor || stringToHslColor(act.activityName);
                            return (
                              <div 
                                key={i} 
                                className="w-full rounded-[3px] overflow-hidden flex flex-col shrink min-h-0"
                                style={{
                                  backgroundColor: bgColor,
                                  color: '#ffffff',
                                  containerType: 'inline-size',
                                  ...(isPastDay ? { opacity: 0.8 } : {}),
                                }}
                              >
                                  <div className="px-1 py-[2px] flex flex-col justify-center min-h-0">
                                    <span className="whitespace-nowrap font-black leading-none opacity-90 tracking-tight text-[clamp(5px,11cqi,11px)]">
                                      {fmtHour(act.startTime)} - {fmtHour(act.endTime)}
                                    </span>
                                  </div>
                                  <div className="px-1 py-[2px] bg-black/10 flex flex-col justify-center min-h-0">
                                    <span className="break-keep font-bold leading-tight text-[clamp(6px,14cqi,14px)] truncate">
                                    {act.activityName}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  </div>
                  ))}
                </div>
            </MonthCalendarFrame>
              
              <div className="flex justify-center items-center gap-1.5 py-2 w-full month-cal-swipe-dots">
                <div className="w-1.5 h-1.5 rounded-full bg-zinc-300 shadow-sm opacity-70"></div>
                <div className="w-2 h-2 rounded-full bg-white shadow-sm border border-zinc-200"></div>
                <div className="w-1.5 h-1.5 rounded-full bg-zinc-300 shadow-sm opacity-70"></div>
              </div>
            </>
          )}
    </DashboardDetailLayout>

      <PavilionDayModal
        open={modalOpen}
        onClose={closeModal}
        date={selectedDayStr}
        onNavigateDay={navigateDay}
      />
    </>
  );
}
