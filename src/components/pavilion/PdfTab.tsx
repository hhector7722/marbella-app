'use client';

import { useCallback, useEffect, useState } from 'react';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { PavilionActivityPdfViewer } from '@/components/pavilion/PavilionActivityPdfViewer';
import { getPavilionActivitySignedUrlAction } from '@/app/staff/actividades/actions';

interface Props {
  filePath: string | null;
  fitPage?: boolean;
}

export function PdfTab({ filePath, fitPage = false }: Props) {
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!filePath) {
      setPdfUrl(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getPavilionActivitySignedUrlAction({ filePath });
      if (!res.success) {
        setError(res.error);
        setPdfUrl(null);
        return;
      }
      setPdfUrl(res.url);
    } catch {
      setError('No s’ha pogut obtenir el PDF.');
      setPdfUrl(null);
    } finally {
      setLoading(false);
    }
  }, [filePath]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!filePath) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <p className="text-sm font-medium text-zinc-400">
          No hi ha PDF per aquest dia
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <LoadingSpinner className="text-ds-marca" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
        <p className="text-sm font-medium text-zinc-700">Error en carregar el PDF</p>
        <p className="text-xs font-medium text-zinc-400">{error}</p>
        <button type="button" onClick={() => void load()} className="text-xs font-semibold underline">
          Torna-ho a provar
        </button>
      </div>
    );
  }

  return (
    <div className={fitPage ? "flex flex-1 flex-col min-h-0 w-full overflow-hidden" : "flex flex-col min-h-0 w-full overflow-hidden"}>
      {pdfUrl && (
        <>
          <div className="shrink-0 px-3 py-1 text-right">
            <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold underline">
              Obre el PDF original
            </a>
          </div>
          <PavilionActivityPdfViewer url={pdfUrl} fitPage={fitPage} className="min-w-0 w-full" />
        </>
      )}
    </div>
  );
}
