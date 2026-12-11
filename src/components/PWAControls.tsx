import React, { useEffect, useState } from 'react';
import { Download, FileText, Film, ImageOff, Share, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';
import { dbClient } from '../services/dbClient';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-3.5 w-3.5 text-teal-800" />
        Instalar aplicativo
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Share className="h-3.5 w-3.5 text-teal-800" />
          Instalar no iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Instalar no iPhone ou iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar instruções"
                  className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-slate-600 list-decimal pl-4">
                <li>
                  Toque no botão <strong>Compartilhar</strong> na barra inferior do Safari.
                </li>
                <li>
                  Role a lista e selecione <strong>Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  Confirme em <strong>Adicionar</strong> para abrir o Tressia Medical offline em modo
                  standalone.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-teal-900 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950"
    >
      <div className="flex items-center gap-2">
        <WifiOff className="h-3.5 w-3.5 text-amber-700 shrink-0" />
        <span>
          <strong>Modo offline ativo</strong> — Operando 100% localmente via SQLite WASM e OPFS.
        </span>
      </div>
    </div>
  );
};

interface BlobMediaPreviewProps {
  blobId: string;
  mimeType?: string | null;
  alt: string;
  className?: string;
}

export const BlobMediaPreview: React.FC<BlobMediaPreviewProps> = ({
  blobId,
  mimeType,
  alt,
  className = 'h-full w-full object-cover',
}) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setFailed(false);

    dbClient
      .readBlob(blobId)
      .then(({ blob, bytes }) => {
        if (!active) return;
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const fileBlob = new Blob([copy.buffer], { type: mimeType || blob.mime_type });
        createdUrl = URL.createObjectURL(fileBlob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [blobId, mimeType]);

  if (failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-slate-100 p-3 text-center text-xs text-slate-500">
        <ImageOff className="h-5 w-5 text-slate-400" />
        <span>Arquivo indisponível no OPFS</span>
      </div>
    );
  }

  if (!objectUrl) {
    return <div className="h-full w-full animate-pulse bg-slate-100" />;
  }

  if (mimeType?.startsWith('video/')) {
    return (
      <div className="relative h-full w-full bg-slate-900">
        <video src={objectUrl} className={className} controls preload="metadata" />
        <span className="pointer-events-none absolute top-2 right-2 flex items-center gap-1 rounded bg-slate-950/75 px-2 py-0.5 text-[11px] text-white">
          <Film className="h-3 w-3" />
          Vídeo
        </span>
      </div>
    );
  }

  if (mimeType === 'application/pdf') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-50 p-4 text-slate-600">
        <FileText className="h-7 w-7 text-teal-800" />
        <span className="text-xs font-medium">Documento PDF</span>
      </div>
    );
  }

  return <img src={objectUrl} alt={alt} referrerPolicy="no-referrer" className={className} />;
};
