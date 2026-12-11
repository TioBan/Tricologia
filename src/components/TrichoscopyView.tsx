import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Download,
  FlipHorizontal2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  createTrichoscopyWithBlob,
  dbClient,
  deleteTrichoscopy,
  listTrichoscopies,
} from '../services/dbClient';
import { triggerLocalDownload } from '../services/cryptoBackup';
import { formatBytes, processClinicalMediaFile } from '../services/imageCompression';
import type { Patient, TrichoscopyRecord } from '../types/clinical';
import { BlobMediaPreview } from './PWAControls';

interface TrichoscopyViewProps {
  patient: Patient;
  onDataChanged: () => void;
}

const SCALP_REGIONS: TrichoscopyRecord['scalp_region'][] = [
  'Frontal',
  'Linha Frontal',
  'Vértice / Coroa',
  'Parietal',
  'Temporal Esquerda',
  'Temporal Direita',
  'Occipital',
  'Panorâmica',
];

const MAGNIFICATIONS: TrichoscopyRecord['magnification'][] = [
  'Macro (1x)',
  '20x',
  '50x',
  '70x',
  '200x',
];

const LIGHTING_MODES: TrichoscopyRecord['lighting_mode'][] = [
  'Polarizada',
  'Não Polarizada',
  'Imersão',
];

const COMMON_FINDINGS = [
  'Anisotricose > 20%',
  'Pontos amarelos',
  'Pontos pretos',
  'Pelos em ponto de exclamação',
  'Eritema perifolicular',
  'Descamação perifolicular',
  'Sinal peripilar',
  'Rarefação de unidades foliculares',
  'Predomínio de fios velus / miniaturização',
  'Ausência de óstios / suspeita cicatricial',
];

export const TrichoscopyView: React.FC<TrichoscopyViewProps> = ({ patient, onDataChanged }) => {
  const [records, setRecords] = useState<TrichoscopyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [regionFilter, setRegionFilter] = useState<string>('Todas');

  // Metadados da nova captura
  const [capturedAt, setCapturedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [scalpRegion, setScalpRegion] =
    useState<TrichoscopyRecord['scalp_region']>('Vértice / Coroa');
  const [magnification, setMagnification] =
    useState<TrichoscopyRecord['magnification']>('50x');
  const [lightingMode, setLightingMode] =
    useState<TrichoscopyRecord['lighting_mode']>('Polarizada');
  const [findings, setFindings] = useState<string[]>([]);
  const [follicularDensity, setFollicularDensity] = useState('');
  const [anisotrichosisPct, setAnisotrichosisPct] = useState('');
  const [notes, setNotes] = useState('');
  const [enableCompression, setEnableCompression] = useState(true);

  // Arquivo pendente (vindo da câmera ou do upload)
  const [pendingFile, setPendingFile] = useState<{
    file: File | Blob;
    filename: string;
    previewUrl: string;
    mimeType: string;
    originalSize: number;
  } | null>(null);

  // Estado da câmera
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Lightbox + verificação SHA-256 em tempo real no OPFS
  const [lightboxRecord, setLightboxRecord] = useState<TrichoscopyRecord | null>(null);
  const [integrityCheck, setIntegrityCheck] = useState<{
    blobId: string;
    valid: boolean;
    checkedAt: string;
  } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const rows = await listTrichoscopies(patient.id);
      setRecords(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar imagens tricoscópicas.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => {
      stopCamera();
    };
  }, [patient.id]);

  useEffect(() => {
    return () => {
      if (pendingFile?.previewUrl) {
        URL.revokeObjectURL(pendingFile.previewUrl);
      }
    };
  }, [pendingFile]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async (mode: 'environment' | 'user' = facingMode) => {
    stopCamera();
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Captura por câmera indisponível neste navegador. Utilize o upload de arquivo ou dermatoscópio USB.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch (err) {
      setCameraError(
        `Não foi possível acessar a câmera (${err instanceof Error ? err.message : 'permissão negada'}). Você pode enviar imagens ou vídeos pelo botão de upload.`
      );
    }
  };

  const handleCaptureSnapshot = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.96)
    );
    if (!blob) return;

    if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const slugRegion = scalpRegion.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    setPendingFile({
      file: blob,
      filename: `tricoscopia-${slugRegion}-${stamp}.jpg`,
      previewUrl: URL.createObjectURL(blob),
      mimeType: 'image/jpeg',
      originalSize: blob.size,
    });
    stopCamera();
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (pendingFile?.previewUrl) URL.revokeObjectURL(pendingFile.previewUrl);
    setPendingFile({
      file,
      filename: file.name,
      previewUrl: URL.createObjectURL(file),
      mimeType: file.type || 'image/jpeg',
      originalSize: file.size,
    });
    setError(null);
  };

  const toggleFinding = (item: string) => {
    setFindings((prev) =>
      prev.includes(item) ? prev.filter((f) => f !== item) : [...prev, item]
    );
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFile) {
      setError('Capture uma imagem pela câmera ou selecione um arquivo de foto/vídeo primeiro.');
      return;
    }

    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const processed = await processClinicalMediaFile(pendingFile.file, pendingFile.filename, {
        enableCompression,
        maxDimension: 2400,
        quality: 0.94,
      });

      const savedBlob = await createTrichoscopyWithBlob({
        patientId: patient.id,
        capturedAt,
        scalpRegion,
        magnification,
        lightingMode,
        findings,
        follicularDensity,
        anisotrichosisPct: anisotrichosisPct.trim() ? Number(anisotrichosisPct) : null,
        notes,
        file: {
          filename: processed.filename,
          mimeType: processed.mimeType,
          bytes: processed.bytes,
          width: processed.width,
          height: processed.height,
          compressed: processed.compressed,
        },
      });

      const savedRatio =
        processed.compressed && processed.originalBytes > 0
          ? ` (comprimido de ${formatBytes(processed.originalBytes)} para ${formatBytes(processed.bytes.byteLength)})`
          : ` (${formatBytes(processed.bytes.byteLength)}, original preservado)`;

      setFeedback(
        `Tricoscopia gravada no OPFS com SHA-256 ${savedBlob.sha256.slice(0, 12)}…${savedRatio}`
      );
      setPendingFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFindings([]);
      setFollicularDensity('');
      setAnisotrichosisPct('');
      setNotes('');
      await load();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar registro de tricoscopia.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyIntegrity = async (record: TrichoscopyRecord) => {
    try {
      const res = await dbClient.readBlob(record.blob_id, true);
      setIntegrityCheck({
        blobId: record.blob_id,
        valid: res.checksumValid,
        checkedAt: new Date().toLocaleTimeString('pt-BR'),
      });
    } catch {
      setIntegrityCheck({
        blobId: record.blob_id,
        valid: false,
        checkedAt: new Date().toLocaleTimeString('pt-BR'),
      });
    }
  };

  const handleDownloadBlob = async (record: TrichoscopyRecord) => {
    const { blob, bytes } = await dbClient.readBlob(record.blob_id);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    triggerLocalDownload(new Blob([copy.buffer], { type: blob.mime_type }), blob.filename);
  };

  const handleDelete = async (record: TrichoscopyRecord) => {
    await deleteTrichoscopy(record.id, record.blob_id);
    if (lightboxRecord?.id === record.id) setLightboxRecord(null);
    await load();
    onDataChanged();
  };

  const filteredRecords =
    regionFilter === 'Todas'
      ? records
      : records.filter((r) => r.scalp_region === regionFilter);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Tricoscopia e Fotos Clínicas
        </h1>
        <p className="text-sm text-slate-600">
          Paciente: <strong className="text-slate-900">{patient.full_name}</strong> · Imagens e
          vídeos são gravados diretamente no OPFS e vinculados por checksum SHA-256 no SQLite.
        </p>
      </div>

      {!patient.lgpd_image_consent && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          Atenção LGPD: a autorização de registro de imagens clínicas deste paciente está marcada
          como pendente no cadastro. Atualize o consentimento antes de capturar fotografias.
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          {error}
        </div>
      )}

      {feedback && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Formulário de Captura + Metadados Tricoscópicos */}
      <form
        onSubmit={handleSaveRecord}
        className="grid grid-cols-1 gap-6 lg:grid-cols-12 rounded-xl border border-slate-200 bg-white p-6"
      >
        {/* Coluna esquerda: Câmera / Upload / Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">1. Captura ou Upload de Mídia</h2>
            <div className="flex items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Abrir câmera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Fechar câmera
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                onChange={handleFileSelected}
                className="hidden"
              />
            </div>
          </div>

          {cameraError && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {cameraError}
            </p>
          )}

          {/* Área de visualização */}
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-950 flex items-center justify-center">
            {cameraActive ? (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-3 px-4">
                  <button
                    type="button"
                    onClick={() => {
                      const next = facingMode === 'environment' ? 'user' : 'environment';
                      setFacingMode(next);
                      void startCamera(next);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900/80 px-3 py-2 text-xs font-medium text-white hover:bg-slate-900 cursor-pointer"
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    Alternar câmera
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCaptureSnapshot()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500 cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Capturar foto
                  </button>
                </div>
              </>
            ) : pendingFile ? (
              <>
                {pendingFile.mimeType.startsWith('video/') ? (
                  <video
                    src={pendingFile.previewUrl}
                    controls
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <img
                    src={pendingFile.previewUrl}
                    alt="Pré-visualização da captura tricoscópica"
                    className="h-full w-full object-contain"
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPendingFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  aria-label="Descartar imagem pendente"
                  className="absolute top-2 right-2 rounded-md bg-slate-950/75 p-1.5 text-white hover:bg-slate-900 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3 py-2 text-xs text-white flex items-center justify-between">
                  <span className="truncate">{pendingFile.filename}</span>
                  <span className="font-mono tabular-nums shrink-0 ml-2">
                    {formatBytes(pendingFile.originalSize)}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center p-6 text-center text-slate-300">
                <svg
                  viewBox="0 0 120 120"
                  className="h-20 w-20 text-slate-600 mb-3"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
                  <circle cx="60" cy="60" r="22" stroke="currentColor" strokeWidth="1.5" />
                  <line x1="60" y1="6" x2="60" y2="24" stroke="currentColor" strokeWidth="1.5" />
                  <line x1="60" y1="96" x2="60" y2="114" stroke="currentColor" strokeWidth="1.5" />
                  <line x1="6" y1="60" x2="24" y2="60" stroke="currentColor" strokeWidth="1.5" />
                  <line x1="96" y1="60" x2="114" y2="60" stroke="currentColor" strokeWidth="1.5" />
                </svg>
                <p className="text-xs font-medium text-slate-200">
                  Nenhuma captura selecionada
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  Use a câmera do dispositivo/tricoscópio ou envie fotos (JPG, PNG, WebP) e vídeos
                  (MP4, WebM).
                </p>
              </div>
            )}
          </div>

          {/* Controle de compressão diagnóstica */}
          <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={enableCompression}
              onChange={(e) => setEnableCompression(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-teal-900"
            />
            <span>
              <strong className="text-slate-900">
                Compressão inteligente de alta fidelidade (WebP 94%, máx. 2400px)
              </strong>
              <span className="block text-slate-500 mt-0.5">
                Reduz o tamanho do backup local sem perda visível de detalhes foliculares. Desmarque
                para armazenar o arquivo original bit-a-bit.
              </span>
            </span>
          </label>
        </div>

        {/* Coluna direita: Mapeamento e Achados Tricoscópicos */}
        <div className="lg:col-span-7 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            2. Mapeamento Anatômico e Achados Tricoscópicos
          </h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
              <input
                type="date"
                value={capturedAt}
                onChange={(e) => setCapturedAt(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Região</label>
              <select
                value={scalpRegion}
                onChange={(e) =>
                  setScalpRegion(e.target.value as TrichoscopyRecord['scalp_region'])
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-800 focus:outline-none"
              >
                {SCALP_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Aumento</label>
              <select
                value={magnification}
                onChange={(e) =>
                  setMagnification(e.target.value as TrichoscopyRecord['magnification'])
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-800 focus:outline-none"
              >
                {MAGNIFICATIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Iluminação</label>
              <select
                value={lightingMode}
                onChange={(e) =>
                  setLightingMode(e.target.value as TrichoscopyRecord['lighting_mode'])
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-800 focus:outline-none"
              >
                {LIGHTING_MODES.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Densidade folicular estimada (UF/cm²)
              </label>
              <input
                type="text"
                value={follicularDensity}
                onChange={(e) => setFollicularDensity(e.target.value)}
                placeholder="Ex.: 65 UF/cm² (predomínio 1–2 fios)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Anisotricose estimada (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={anisotrichosisPct}
                onChange={(e) => setAnisotrichosisPct(e.target.value)}
                placeholder="Ex.: 28"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-teal-800 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-700 mb-2">Achados tricoscópicos</p>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {COMMON_FINDINGS.map((item) => {
                const checked = findings.includes(item);
                return (
                  <label
                    key={item}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-teal-800 bg-teal-50/70 text-teal-950 font-medium'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFinding(item)}
                      className="h-3.5 w-3.5 accent-teal-900"
                    />
                    <span className="truncate">{item}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Observações clínicas da imagem
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Descrição complementar de óstios, vascularização ou comparativo evolutivo…"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-800 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end pt-1">
            <button
              type="submit"
              disabled={saving || !pendingFile}
              className="rounded-lg bg-teal-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {saving ? 'Gravando no OPFS e SQLite…' : 'Salvar tricoscopia'}
            </button>
          </div>
        </div>
      </form>

      {/* Galeria Evolutiva por Região */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Acervo tricoscópico ({filteredRecords.length})
          </h2>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {['Todas', ...SCALP_REGIONS].map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => setRegionFilter(reg)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  regionFilter === reg
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {reg}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((k) => (
              <div key={k} className="h-64 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              Nenhuma imagem tricoscópica registrada neste filtro.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Capture pela câmera ou faça upload acima para arquivar no OPFS local.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredRecords.map((rec) => {
              let parsedFindings: string[] = [];
              try {
                parsedFindings = JSON.parse(rec.findings_json || '[]');
              } catch {
                parsedFindings = [];
              }
              return (
                <article
                  key={rec.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white flex flex-col"
                >
                  <div className="relative aspect-[4/3] bg-slate-100">
                    <BlobMediaPreview
                      blobId={rec.blob_id}
                      mimeType={rec.mime_type}
                      alt={`Tricoscopia ${rec.scalp_region} em ${rec.captured_at}`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setLightboxRecord(rec);
                        setIntegrityCheck(null);
                      }}
                      aria-label="Ampliar imagem tricoscópica"
                      className="absolute top-2.5 right-2.5 rounded-md bg-slate-950/75 p-1.5 text-white hover:bg-slate-900 cursor-pointer"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{rec.scalp_region}</h3>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {rec.captured_at}
                      </span>
                    </div>

                    <p className="mt-1 text-xs text-slate-500 tabular-nums">
                      {rec.magnification} · {rec.lighting_mode}
                      {rec.anisotrichosis_pct !== null ? ` · Anisotricose ${rec.anisotrichosis_pct}%` : ''}
                    </p>

                    {parsedFindings.length > 0 && (
                      <p className="mt-2 text-xs text-slate-700 leading-relaxed">
                        {parsedFindings.join(' · ')}
                      </p>
                    )}

                    {rec.notes && (
                      <p className="mt-1.5 text-xs text-slate-500 line-clamp-2">{rec.notes}</p>
                    )}

                    <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums">
                      <span>
                        {formatBytes(rec.size_bytes ?? 0)} · SHA {rec.sha256?.slice(0, 8)}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDownloadBlob(rec)}
                          title="Baixar arquivo original do OPFS"
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(rec)}
                          title="Excluir registro e arquivo OPFS"
                          className="rounded p-1 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Lightbox diagnóstico + verificação de integridade OPFS */}
      {lightboxRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <div className="w-full max-w-4xl overflow-hidden rounded-xl border border-slate-700 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {lightboxRecord.scalp_region} · {lightboxRecord.magnification} ·{' '}
                  {lightboxRecord.lighting_mode}
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {lightboxRecord.captured_at} · {lightboxRecord.opfs_path} ·{' '}
                  {formatBytes(lightboxRecord.size_bytes ?? 0)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxRecord(null)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="bg-slate-950 max-h-[65vh] flex items-center justify-center overflow-auto">
              <BlobMediaPreview
                blobId={lightboxRecord.blob_id}
                mimeType={lightboxRecord.mime_type}
                alt={lightboxRecord.scalp_region}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-slate-600 font-mono break-all">
                SHA-256: {lightboxRecord.sha256}
                {integrityCheck && integrityCheck.blobId === lightboxRecord.blob_id && (
                  <span
                    className={`ml-2 font-sans font-semibold ${
                      integrityCheck.valid ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {integrityCheck.valid
                      ? `Íntegro no OPFS (${integrityCheck.checkedAt})`
                      : 'Falha de checksum!'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleVerifyIntegrity(lightboxRecord)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-800" />
                  Verificar SHA-256 no OPFS
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadBlob(lightboxRecord)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar mídia
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
