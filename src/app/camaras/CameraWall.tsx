'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import CameraLive from './CameraLive';

export default function CameraWall({ showEyeToy, recordsButton }: { showEyeToy: boolean; recordsButton: ReactNode }) {
  const view = useRef<HTMLDivElement>(null);
  const [version, setVersion] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [overlay, setOverlay] = useState(false);
  useEffect(() => {
    const changed = () => setExpanded(document.fullscreenElement === view.current);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOverlay(false); };
    document.addEventListener('fullscreenchange', changed);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  const full = expanded || overlay;
  async function toggleFullscreen() {
    if (overlay) { setOverlay(false); return; }
    if (expanded) { await document.exitFullscreen(); return; }
    try {
      if (!view.current?.requestFullscreen) throw new Error('fullscreen');
      await view.current.requestFullscreen();
    } catch { setOverlay(true); }
  }
  return <div ref={view} className={full ? 'fixed inset-0 z-[100] flex flex-col justify-center overflow-auto bg-black p-2 text-white' : undefined}>
    <div key={version} className="mx-auto flex w-full flex-col items-center overflow-hidden rounded-xl bg-black">
      <div className={full ? 'w-full max-w-[145dvh]' : 'w-full'}>
        <CameraLive name="Reolink" streamBase="/api/cameras/live?camera=reolink" />
      </div>
      {showEyeToy && <div className={full ? 'w-[75%] max-w-[54dvh]' : 'w-[75%] max-w-[42rem] md:w-[55%]'}>
        <CameraLive name="EyeToy" streamBase="/api/cameras/live?camera=eyetoy" aspectRatio="4 / 3" fit="contain" rotate />
      </div>}
    </div>
    <div className="mt-ds-3 flex flex-wrap items-center justify-center gap-ds-2">
      {recordsButton}
      <Button variant="secondary" instance="camaras-actualizar" type="button" onClick={() => setVersion(v => v + 1)}>Actualizar</Button>
      <Button variant="primary" instance="camaras-pantalla-completa" type="button" onClick={() => void toggleFullscreen()}>{full ? 'Salir de pantalla completa' : 'Pantalla completa'}</Button>
    </div>
  </div>;
}
