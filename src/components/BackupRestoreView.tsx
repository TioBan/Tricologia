import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  decryptAndVerifyBackup,
  estimateBackupSize,
  executeTransactionalRestore,
  generateEncryptedBackupZip,
  inspectEncryptedBackupFile,
  triggerLocalDownload,
  type BackupSizeEstimate,
  type InspectedBackupFile,
  type ValidatedBackupPreview,
} from '../services/cryptoBackup';
import { getAppSettings, setAppSetting } from '../services/dbClient';
import { formatBytes } from '../services/imageCompression';
import type { BackupRestoreResult, StorageDiagnostics } from '../types/clinical';

interface BackupRestoreViewProps {
  diagnostics: StorageDiagnostics | null;
  onRestoredOrUpdated: () => Promise<void>;
}

export const BackupRestoreView: React.FC<BackupRestoreViewProps> = ({
  diagnostics,
  onRestoredOrUpdated,
}) => {
  const [estimate, setEstimate] = useState<BackupSizeEstimate | null>(null);
  const [quotaInfo, setQuotaInfo] = useState<{ usage: number; quota: number } | null>(null);
  const [swStatus, setSwStatus] = useState<string>('Verificando…');

  // Configurações da clínica & lembrete de backup
  const [reminderDays, setReminderDays] = useState(7);
  const [clinicName, setClinicName] = useState('');
  const [prescriberName, setPrescriberName] = useState('');
  const [prescriberRegistry, setPrescriberRegistry] = useState('');
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Exportação criptografada
  const [exportPassword, setExportPassword] = useState('');
  const [exportPasswordConfirm, setExportPasswordConfirm] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [exportResultMsg, setExportResultMsg] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Importação e restauração transacional
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [inspected, setInspected] = useState<InspectedBackupFile | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [validatedPreview, setValidatedPreview] = useState<ValidatedBackupPreview | null>(null);
  const [restoreMode, setRestoreMode] = useState<'replace' | 'merge'>('replace');
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResult | null>(null);

  const refreshMetadata = async () => {
    const [est, settings] = await Promise.all([estimateBackupSize(), getAppSettings()]);
    setEstimate(est);
    setReminderDays(Number(settings.backup_reminder_days || 7) || 7);
    setClinicName(settings.clinic_name || 'Clínica de Tricologia');
    setPrescriberName(settings.prescriber_name || 'Dr(a). Responsável Técnico');
    setPrescriberRegistry(settings.prescriber_registry || 'CRM / CRBM / CRF');

    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      try {
        const q = await navigator.storage.estimate();
        setQuotaInfo({ usage: q.usage ?? 0, quota: q.quota ?? 0 });
      } catch {
        setQuotaInfo(null);
      }
    }

    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.active) {
        setSwStatus('Ativo (assets e sqlite3.wasm em cache offline)');
      } else if (reg?.installing || reg?.waiting) {
        setSwStatus('Instalando / aguardando ativação');
      } else {
        setSwStatus('Não registrado neste contexto');
      }
    } else {
      setSwStatus('Service Worker não suportado neste navegador');
    }
  };

  useEffect(() => {
    void refreshMetadata();
  }, [diagnostics]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await Promise.all([
      setAppSetting('backup_reminder_days', String(Math.max(1, reminderDays))),
      setAppSetting('clinic_name', clinicName.trim() || 'Clínica de Tricologia'),
      setAppSetting('prescriber_name', prescriberName.trim() || 'Dr(a). Responsável Técnico'),
      setAppSetting('prescriber_registry', prescriberRegistry.trim() || 'CRM / CRBM / CRF'),
    ]);
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 3000);
    await onRestoredOrUpdated();
  };

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportError(null);
    setExportResultMsg(null);
    if (exportPassword.length < 8) {
      setExportError('A senha deve ter no mínimo 8 caracteres.');
      return;
    }
    if (exportPassword !== exportPasswordConfirm) {
      setExportError('A confirmação de senha não confere.');
      return;
    }

    setExporting(true);
    try {
      const artifact = await generateEncryptedBackupZip(exportPassword, (step) =>
        setExportProgress(step)
      );
      triggerLocalDownload(artifact.blob, artifact.filename);
      setExportResultMsg(
        `Backup "${artifact.filename}" (${formatBytes(artifact.totalBytes)}) baixado com sucesso. ${artifact.manifest.blobs.length} arquivo(s) binário(s) e ${Object.values(artifact.manifest.tableCounts).reduce((a, b) => a + b, 0)} registro(s) protegidos por AES-256-GCM.`
      );
      setExportPassword('');
      setExportPasswordConfirm('');
      await onRestoredOrUpdated();
      await refreshMetadata();
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Falha ao gerar backup ZIP.');
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  const handleSelectZipFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setImportError(null);
    setInspected(null);
    setValidatedPreview(null);
    setRestoreResult(null);
    if (!file) {
      setSelectedFileName(null);
      return;
    }
    setSelectedFileName(file.name);
    try {
      const info = await inspectEncryptedBackupFile(file);
      setInspected(info);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Erro ao inspecionar arquivo ZIP.');
    }
  };

  const handleDecryptAndVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspected) return;
    setImportError(null);
    setImporting(true);
    try {
      const preview = await decryptAndVerifyBackup(inspected, importPassword, (step) =>
        setImportProgress(step)
      );
      setValidatedPreview(preview);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Falha ao descriptografar backup.');
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleCommitRestore = async () => {
    if (!validatedPreview) return;
    setImportError(null);
    setImporting(true);
    setImportProgress('Gravando blobs em staging OPFS e executando transação SQLite…');
    try {
      const result = await executeTransactionalRestore(validatedPreview, restoreMode);
      setRestoreResult(result);
      setInspected(null);
      setValidatedPreview(null);
      setImportPassword('');
      setSelectedFileName(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await onRestoredOrUpdated();
      await refreshMetadata();
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : 'Erro na restauração transacional. Nenhuma alteração foi aplicada.'
      );
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Backup Local Criptografado & Diagnóstico Offline
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Exporte e restaure todo o prontuário (banco SQLite + fotos, vídeos, exames e prescrições
          do OPFS) em um único arquivo ZIP criptografado com AES-256-GCM no próprio computador.
          Nenhum dado é enviado a servidores externos.
        </p>
      </div>

      {/* Duas colunas principais: Exportar ZIP | Importar & Restaurar ZIP */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-start">
        {/* EXPORTAÇÃO */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                1. Exportar Backup ZIP Criptografado
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Snapshot somente-leitura: uma interrupção não corrompe o banco local.
              </p>
            </div>
            <FileArchive className="h-5 w-5 text-teal-800 shrink-0" />
          </div>

          {/* Estimativa de tamanho antes da exportação */}
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div>
              <p className="text-slate-500">Banco SQLite</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                {formatBytes(estimate?.databaseBytes ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Blobs OPFS ({estimate?.blobsCount ?? 0})</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                {formatBytes(estimate?.blobsBytes ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">ZIP estimado</p>
              <p className="mt-0.5 font-mono font-semibold text-teal-900 tabular-nums">
                {formatBytes(estimate?.estimatedZipBytes ?? 0)}
              </p>
            </div>
          </div>

          <form onSubmit={handleExport} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Senha de criptografia do backup (mín. 8 caracteres)
              </label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={exportPassword}
                onChange={(e) => setExportPassword(e.target.value)}
                placeholder="Digite uma senha forte e guarde-a em local seguro"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Confirmar senha
              </label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={exportPasswordConfirm}
                onChange={(e) => setExportPasswordConfirm(e.target.value)}
                placeholder="Repita a senha"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Criptografia cliente: <strong>PBKDF2-HMAC-SHA256</strong> (310.000 iterações, salt
              aleatório de 128 bits) + <strong>AES-256-GCM</strong> (IV aleatório de 96 bits). A
              senha não é armazenada — se perdida, o arquivo não pode ser descriptografado.
            </p>

            {exportProgress && (
              <p className="text-xs font-medium text-teal-800">{exportProgress}</p>
            )}

            {exportError && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                {exportError}
              </div>
            )}

            {exportResultMsg && (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>{exportResultMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={exporting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Criptografando e montando ZIP…' : 'Baixar backup criptografado (.zip)'}
            </button>
          </form>
        </section>

        {/* IMPORTAÇÃO E RESTAURAÇÃO TRANSACIONAL */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                2. Importar e Restaurar Backup Local
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Validação integral de checksums SHA-256 + transação SQLite tudo-ou-nada + staging em
                OPFS.
              </p>
            </div>
            <Lock className="h-5 w-5 text-teal-800 shrink-0" />
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm font-medium text-slate-700 hover:border-teal-700 hover:bg-teal-50/30 transition-colors cursor-pointer"
            >
              <Upload className="h-4 w-4 text-teal-800" />
              {selectedFileName ? `Selecionado: ${selectedFileName}` : 'Escolher arquivo backup (.zip) do computador'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              onChange={(e) => void handleSelectZipFile(e)}
              className="hidden"
            />
          </div>

          {inspected && !validatedPreview && (
            <form onSubmit={handleDecryptAndVerify} className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs text-slate-700 space-y-1">
                <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" />
                  Envelope externo íntegro (SHA-256 verificado)
                </p>
                <p className="font-mono text-[11px] text-slate-600 tabular-nums">
                  Esquema v{inspected.envelope.schemaVersion} · Gerado em{' '}
                  {new Date(inspected.envelope.createdAt).toLocaleString('pt-BR')} · Payload{' '}
                  {formatBytes(inspected.envelope.payloadBytes)}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Senha do backup para descriptografar e validar
                </label>
                <input
                  type="password"
                  required
                  value={importPassword}
                  onChange={(e) => setImportPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={importing}
                className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {importing ? 'Validando assinatura GCM e SHA-256…' : 'Descriptografar e validar integridade'}
              </button>
            </form>
          )}

          {validatedPreview && (
            <div className="space-y-4 rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
              <div className="text-xs text-emerald-950 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  Integridade 100% validada (nenhuma alteração feita ainda)
                </p>
                <p className="font-mono text-[11px] tabular-nums">
                  Pacientes: {validatedPreview.manifest.tableCounts.patients ?? 0} · Tricoscopias:{' '}
                  {validatedPreview.manifest.tableCounts.trichoscopy_records ?? 0} · Blobs OPFS:{' '}
                  {validatedPreview.manifest.blobs.length} · Esquema v
                  {validatedPreview.manifest.schemaVersion}
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800">Estratégia de restauração</p>
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'replace'}
                    onChange={() => setRestoreMode('replace')}
                    className="mt-0.5 accent-teal-900"
                  />
                  <span>
                    <strong>Substituir tudo (restauração limpa):</strong> limpa os dados locais e
                    restaura exatamente o estado do backup em transação atômica.
                  </span>
                </label>
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="restoreMode"
                    checked={restoreMode === 'merge'}
                    onChange={() => setRestoreMode('merge')}
                    className="mt-0.5 accent-teal-900"
                  />
                  <span>
                    <strong>Mesclar dados:</strong> preserva pacientes locais que não colidam por ID
                    e incorpora/atualiza os registros e blobs contidos no backup.
                  </span>
                </label>
              </div>

              <button
                type="button"
                disabled={importing}
                onClick={() => void handleCommitRestore()}
                className="w-full rounded-lg bg-teal-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                {importing
                  ? 'Executando restauração transacional…'
                  : restoreMode === 'replace'
                    ? 'Confirmar substituição transacional'
                    : 'Confirmar mesclagem transacional'}
              </button>
            </div>
          )}

          {importProgress && <p className="text-xs font-medium text-teal-800">{importProgress}</p>}

          {importError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}

          {restoreResult && (
            <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
              <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>
                Restauração concluída ({restoreResult.mode === 'replace' ? 'substituição' : 'mesclagem'}):{' '}
                {restoreResult.patientsRestored} paciente(s), {restoreResult.totalRowsRestored}{' '}
                linha(s) SQLite e {restoreResult.blobsRestored} arquivo(s) promovidos para OPFS.
                Verificação <code>PRAGMA foreign_key_check</code> aprovada.
              </span>
            </div>
          )}
        </section>
      </div>

      {/* Diagnóstico Real do Motor Local (SQLite WASM + OPFS + Service Worker) & Preferências */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-teal-800" />
              Diagnóstico de Persistência Local (OPFS / SQLite WASM / PWA)
            </h2>
            <button
              type="button"
              onClick={() => void refreshMetadata()}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Atualizar
            </button>
          </div>

          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-xs sm:grid-cols-2">
            <div className="border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Motor SQLite WASM</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900">
                v{diagnostics?.sqliteVersion ?? '—'} ({diagnostics?.sqliteBackend ?? '—'})
              </dd>
            </div>
            <div className="border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Camada de Blobs</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900">
                {diagnostics?.blobBackend === 'opfs'
                  ? 'OPFS (/trichoclin/blobs/)'
                  : 'Memória (fallback)'}
              </dd>
            </div>
            <div className="border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Integridade Referencial</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900">
                PRAGMA foreign_keys = {diagnostics?.foreignKeysEnabled ? 'ON' : 'OFF'} · Esquema v
                {diagnostics?.schemaVersion ?? 1}
              </dd>
            </div>
            <div className="border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Service Worker (Cache Offline)</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{swStatus}</dd>
            </div>
            <div className="border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Cota de Armazenamento da Origem</dt>
              <dd className="mt-0.5 font-mono text-slate-900 tabular-nums">
                {quotaInfo
                  ? `${formatBytes(quotaInfo.usage)} usados de ${formatBytes(quotaInfo.quota)}`
                  : 'Indisponível'}
              </dd>
            </div>
            <div className="border-b border-slate-100 pb-2">
              <dt className="text-slate-500">Último Backup Exportado</dt>
              <dd className="mt-0.5 font-mono text-slate-900 tabular-nums">
                {diagnostics?.lastBackupAt
                  ? new Date(diagnostics.lastBackupAt).toLocaleString('pt-BR')
                  : 'Nunca exportado'}
              </dd>
            </div>
          </dl>
        </section>

        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-3.5"
        >
          <h2 className="text-sm font-semibold text-slate-900">
            Dados da Clínica (PDFs) & Lembrete de Backup
          </h2>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nome da clínica</label>
            <input
              type="text"
              value={clinicName}
              onChange={(e) => setClinicName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Profissional padrão</label>
              <input
                type="text"
                value={prescriberName}
                onChange={(e) => setPrescriberName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Registro (CRM/CRF)</label>
              <input
                type="text"
                value={prescriberRegistry}
                onChange={(e) => setPrescriberRegistry(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Alertar sobre backup a cada (dias)
            </label>
            <input
              type="number"
              min={1}
              max={90}
              value={reminderDays}
              onChange={(e) => setReminderDays(Number(e.target.value) || 7)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-emerald-700 font-medium">
              {settingsSaved ? 'Preferências salvas no SQLite.' : ''}
            </span>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              Salvar preferências
            </button>
          </div>
        </form>
      </div>

      {/* Roteiro prático de validação offline, OPFS e restauração em dispositivo limpo */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">
          Roteiro de Verificação: Offline, OPFS e Restauração em Dispositivo Limpo
        </h2>
        <div className="grid grid-cols-1 gap-5 text-xs text-slate-600 md:grid-cols-3 leading-relaxed">
          <div className="space-y-1.5">
            <h3 className="font-semibold text-slate-900">01. Testar modo 100% offline</h3>
            <p>
              Após o primeiro carregamento, abra o DevTools → aba <strong>Application → Service Workers</strong>{' '}
              e confirme o status <em>activated and running</em>. Em seguida, marque{' '}
              <strong>Offline</strong> na aba Network (ou ative o Modo Avião do computador), recarregue a
              página (Ctrl+R) e verifique que o shell, o binário <code>/sqlite3.wasm</code> e todos
              os prontuários continuam funcionando normalmente.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-slate-900">02. Verificar persistência em OPFS</h3>
            <p>
              Cadastre um paciente e salve uma imagem em <strong>Tricoscopia</strong>. Recarregue a
              página e confirme que os dados permanecem. No DevTools (Console), você pode inspecionar o
              diretório raiz executando{' '}
              <code className="font-mono text-[11px] bg-slate-100 px-1 rounded">
                for await (const [k] of (await navigator.storage.getDirectory()).entries()) console.log(k)
              </code>{' '}
              para ver <code>trichoclin-sqlite-vfs</code> e <code>trichoclin</code>.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="font-semibold text-slate-900">03. Restaurar em dispositivo limpo</h3>
            <p>
              Exporte um arquivo <code>.zip</code> criptografado acima. Abra o aplicativo em outro
              perfil/navegador (ou limpe os dados do site em DevTools → Application → Storage →{' '}
              <em>Clear site data</em>), recarregue, acesse <strong>Backup & Offline</strong>,
              selecione o <code>.zip</code>, informe a senha, valide os checksums SHA-256 e confirme a
              restauração transacional.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
