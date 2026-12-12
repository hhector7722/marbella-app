'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, Printer, Share } from 'lucide-react';

const PDF = '/docs/manuals/check-list.pdf?v=20260904';
const NAME = 'check-list.pdf';

export default function ChecklistPdfPage() {
    const [mounted, setMounted] = useState(false);
    const [ready, setReady] = useState(false);
    const [error, setError] = useState(false);
    const [message, setMessage] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const host = useRef<HTMLDivElement>(null);

    useEffect(() => { setMounted(true); }, []);
    useEffect(() => {
        if (!mounted || !host.current) return;
        let cancelled = false;
        const target = host.current;
        let cleanup: (() => void) | undefined;
        async function load() {
            try {
                const response = await fetch(PDF);
                if (!response.ok) throw new Error('PDF no disponible');
                const blob = await response.blob();
                if (cancelled) return;
                setFile(new File([blob], NAME, { type: 'application/pdf' }));
                const { getDocument, GlobalWorkerOptions, version } =
                    await import('pdfjs-dist/legacy/build/pdf.mjs');
                if (cancelled) return;
                GlobalWorkerOptions.workerSrc = version === '5.7.284'
                    ? '/pdfjs/pdf.worker.min.mjs'
                    : `https://unpkg.com/pdfjs-dist@${version}/legacy/build/pdf.worker.min.mjs`;
                const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
                cleanup = () => { void task.destroy(); };
                if (cancelled) { cleanup(); return; }
                const pdf = await task.promise;
                for (let n = 1; n <= pdf.numPages; n++) {
                    if (cancelled) return;
                    const page = await pdf.getPage(n);
                    const viewport = page.getViewport({ scale: 2.5 });
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.ceil(viewport.width);
                    canvas.height = Math.ceil(viewport.height);
                    canvas.setAttribute('aria-label', `Página ${n}`);
                    await page.render({ canvas, viewport }).promise;
                    if (cancelled) return;
                    target.appendChild(canvas);
                    page.cleanup();
                }
                if (!cancelled) setReady(true);
            } catch {
                if (!cancelled) setError(true);
            }
        }
        void load();
        return () => { cancelled = true; cleanup?.(); target.replaceChildren(); };
    }, [mounted]);

    async function share() {
        setMessage('');
        try {
            if (file && navigator.canShare?.({ files: [file] })) {
                await navigator.share({ files: [file], title: 'Check List' });
            } else if (navigator.share) {
                await navigator.share({ title: 'Check List', url: new URL(PDF, location.origin).href });
            } else {
                setMessage('Este navegador no permite compartir. Puedes guardar el PDF y enviarlo como archivo.');
            }
        } catch (e) {
            if (!(e instanceof Error && e.name === 'AbortError')) setMessage('No se pudo compartir. Puedes guardar el PDF.');
        }
    }

    if (!mounted) return null;
    return createPortal(
        <div id="checklist-pdf-viewer">
            <style>{`
                #checklist-pdf-viewer { position: fixed; inset: 0; z-index: 2147483647; background: #e4e4e7; color: #18181b; overflow: auto; overscroll-behavior: contain; touch-action: pan-y; }
                #checklist-pdf-viewer header { position: sticky; top: 0; z-index: 1; background: white; padding: max(12px, env(safe-area-inset-top)) 12px 12px; box-shadow: 0 1px 5px #0002; }
                #checklist-pdf-viewer nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
                #checklist-pdf-viewer nav a, #checklist-pdf-viewer nav button { display: inline-flex; gap: 6px; align-items: center; padding: 9px 12px; border: 1px solid #d4d4d8; border-radius: 8px; background: white; font-size: 13px; font-weight: 600; color: #15345c; }
                #checklist-pdf-viewer nav button:disabled { opacity: .4; }
                #checklist-pdf-viewer canvas { display: block; width: 100%; height: auto; background: white; margin: 0 auto 12px; box-shadow: 0 1px 4px #0002; }
                #checklist-pdf-pages { max-width: 900px; margin: auto; padding: 12px; }
                @media print {
                    @page { margin: 5mm; }
                    html, body { height: auto !important; overflow: visible !important; background: white !important; }
                    body > :not(#checklist-pdf-viewer) { display: none !important; }
                    #checklist-pdf-viewer { position: static !important; overflow: visible !important; background: white !important; }
                    #checklist-pdf-viewer header, #checklist-pdf-status { display: none !important; }
                    #checklist-pdf-pages { padding: 0; max-width: none; }
                    #checklist-pdf-viewer canvas { width: auto; max-width: 100%; max-height: 270mm; margin: 0 auto; box-shadow: none; break-inside: avoid; break-after: page; object-fit: contain; }
                    #checklist-pdf-viewer canvas:last-child { break-after: auto; }
                }
            `}</style>
            <header>
                <h1 className="text-center text-base font-semibold mb-2">Check List</h1>
                <nav aria-label="Acciones del PDF">
                    <button type="button" onClick={() => void share()} disabled={!file && !error}><Share size={17} /> Compartir</button>
                    <a href={PDF} download={NAME}><Download size={17} /> Guardar</a>
                    <button type="button" onClick={() => window.print()} disabled={!ready}><Printer size={17} /> Imprimir</button>
                    <a href={PDF} target="_blank" rel="noopener noreferrer" aria-label="Abrir PDF original"><ExternalLink size={17} /> Original</a>
                </nav>
                {message && <p role="status" className="text-center text-sm mt-2">{message}</p>}
            </header>
            <div id="checklist-pdf-status" className="text-center text-sm p-2" role="status">
                {error ? 'No se pudo mostrar el PDF. Puedes abrir el original o guardarlo.' : !ready ? 'Cargando PDF…' : ''}
            </div>
            <div id="checklist-pdf-pages" ref={host} />
        </div>,
        document.body
    );
}
