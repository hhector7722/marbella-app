'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarDays } from 'lucide-react';
import { isAuditDay } from '@/lib/audit/archive';

export function AuditDateSelector({ day, today, tab }: { day: string; today: string; tab: 'diaria' | 'grabaciones' }) {
  const router = useRouter();
  return (
    <label className="audit-date-control" title="Buscar por fecha">
      <CalendarDays size={20} strokeWidth={1.5} aria-hidden="true" />
      <input type="date" aria-label="Fecha de auditoría" value={day} max={today}
        className="audit-date-input"
        onClick={(event) => {
          try { event.currentTarget.showPicker?.(); } catch { /* Native picker fallback. */ }
        }}
        onChange={(event) => {
          const next = event.target.value;
          if (isAuditDay(next) && next <= today) router.push('/master/auditoria?vista=' + tab + '&dia=' + next, { scroll: false });
        }}
      />
    </label>
  );
}

export function AuditWorkspace({ tab, children }: { tab: 'diaria' | 'grabaciones'; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const node = host.current;
    const panels = node?.querySelector<HTMLElement>('.audit-workspace-panels');
    if (!node || !panels) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { top } = panels.getBoundingClientRect();
        // Measure the real chrome/date area instead of assuming a fixed dashboard header height.
        const remaining = Math.floor(window.innerHeight - Math.max(0, top + window.scrollY) - 32);
        node.style.setProperty('--audit-panels-height', `${Math.max(260, remaining)}px`);
      });
    };
    const observer = new ResizeObserver(measure);
    const screen = node.closest('[data-component="PageScreen"]');
    const chrome = screen?.querySelector('[data-element="chrome"]');
    if (chrome) observer.observe(chrome);
    const toolbar = node.querySelector('.audit-report-toolbar');
    if (toolbar) observer.observe(toolbar);
    const tabs = node.querySelector('.audit-mobile-tabs');
    if (tabs) observer.observe(tabs);
    measure();
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return <div ref={host} className="audit-workspace" data-audit-tab={tab}>{children}</div>;
}
