'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';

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
        const remaining = Math.floor(window.innerHeight - Math.max(0, top + window.scrollY) - 24);
        node.style.setProperty('--audit-panels-height', `${Math.max(260, remaining)}px`);
      });
    };
    const observer = new ResizeObserver(measure);
    const screen = node.closest('[data-component="PageScreen"]');
    const chrome = screen?.querySelector('[data-element="chrome"]');
    if (chrome) observer.observe(chrome);
    const form = node.querySelector('.audit-date-form');
    if (form) observer.observe(form);
    measure();
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return <div ref={host} className="audit-workspace space-y-ds-4" data-audit-tab={tab}>{children}</div>;
}
