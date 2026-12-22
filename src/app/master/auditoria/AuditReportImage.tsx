'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { ImageLightbox } from '@/components/ui/ImageLightbox';
import {
  AUDIT_REPORT_HEIGHT, AUDIT_REPORT_WIDTH, readAuditProductPhotos,
  type AuditProductPhoto,
} from '@/lib/audit/product-photos';

type LoadedReport = { src: string; photos: AuditProductPhoto[] };
type Slide = { src: string; alt: string };

export function AuditReportImage({ src, alt }: { src: string; alt: string }) {
  const [report, setReport] = useState<LoadedReport | null>(null);
  const [slide, setSlide] = useState<Slide | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const region = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = region.current;
    if (!node) return;
    if (!('IntersectionObserver' in window)) {
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let blobUrl: string | null = null;
    async function load() {
      try {
        const response = await fetch(src, { signal: controller.signal, credentials: 'same-origin' });
        if (!response.ok || response.headers.get('Content-Type') !== 'image/png') throw new Error('informe');
        const png = await response.blob();
        if (png.size > 4 * 1024 * 1024) throw new Error('informe');
        const bytes = new Uint8Array(await png.arrayBuffer());
        if (controller.signal.aborted) return;
        const photos = readAuditProductPhotos(bytes, process.env.NEXT_PUBLIC_SUPABASE_URL);
        blobUrl = URL.createObjectURL(png);
        setReport({ src: blobUrl, photos });
      } catch {
        if (!controller.signal.aborted) setReport({ src, photos: [] });
      }
    }
    void load();
    return () => {
      controller.abort();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [src, visible]);

  function open(event: React.MouseEvent<HTMLButtonElement>, chosen: Slide) {
    trigger.current = event.currentTarget;
    setSlide(chosen);
  }

  function close() {
    setSlide(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  return (
    <div ref={region} className="w-full">
      {report ? (
        <div className="audit-report-artwork relative mx-auto w-fit max-w-full">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`Abrir y ampliar: ${alt}`}
            className="block max-w-full cursor-zoom-in rounded-ds-superficie focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
            onClick={(event) => open(event, { src: report.src, alt })}
          >
            <Image unoptimized src={report.src} alt={alt} width={AUDIT_REPORT_WIDTH}
              height={AUDIT_REPORT_HEIGHT} className="h-auto max-w-full rounded-ds-superficie" />
          </button>
          {report.photos.map((photo) => (
            <button type="button" key={photo.y} aria-haspopup="dialog"
              aria-label={`Ampliar foto: ${photo.alt}`} title={photo.alt}
              style={{
                left: `${photo.x / AUDIT_REPORT_WIDTH * 100}%`,
                top: `${photo.y / AUDIT_REPORT_HEIGHT * 100}%`,
                width: `${photo.size / AUDIT_REPORT_WIDTH * 100}%`,
                height: `${photo.size / AUDIT_REPORT_HEIGHT * 100}%`,
              }}
              className="absolute min-h-[22px] min-w-[32px] cursor-zoom-in rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1"
              onClick={(event) => open(event, photo)}
            />
          ))}
        </div>
      ) : <p role="status" className="text-sm opacity-75">Cargando informe…</p>}
      {slide && (
        <ImageLightbox open onClose={close} src={slide.src} alt={slide.alt}
          variant="amplify" scheme="dark" instance="auditoria-ampliar-informe" zoomable zoomControls imageOnly />
      )}
    </div>
  );
}
