import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Camera,
  HardDrive,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { DashboardSummary } from '../services/dbClient';
import { formatBytes } from '../services/imageCompression';
import type { ModuleKey, Patient, StorageDiagnostics } from '../types/clinical';

interface DashboardViewProps {
  summary: DashboardSummary | null;
  diagnostics: StorageDiagnostics | null;
  activePatient: Patient | null;
  onSelectPatient: (patient: Patient, navigateTo?: ModuleKey) => void;
  onNavigate: (module: ModuleKey) => void;
}

function formatDateBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const clean = iso.slice(0, 10);
  const p = clean.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso;
}

function getBackupStatus(diagnostics: StorageDiagnostics | null): {
  overdue: boolean;
  label: string;
} {
  if (!diagnostics) return { overdue: false, label: 'Verificando…' };
  if (!diagnostics.lastBackupAt) {
    return {
      overdue: true,
      label: 'Nenhum backup ZIP local foi exportado ainda.',
    };
  }
  const diffMs = Date.now() - new Date(diagnostics.lastBackupAt).getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays >= diagnostics.backupReminderDays) {
    return {
      overdue: true,
      label: `Último backup há ${diffDays} dia(s) — lembrete configurado para cada ${diagnostics.backupReminderDays} dias.`,
    };
  }
  return {
    overdue: false,
    label: `Último backup exportado em ${new Date(diagnostics.lastBackupAt).toLocaleString('pt-BR')}.`,
  };
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  summary,
  diagnostics,
  activePatient,
  onSelectPatient,
  onNavigate,
}) => {
  const backupStatus = getBackupStatus(diagnostics);
  const totalLocalBytes =
    (diagnostics?.databaseBytesEstimate ?? 0) + (diagnostics?.blobsTotalBytes ?? 0);

  return (
    <div className="space-y-8">
      {/* Cabeçalho principal do Dashboard */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Painel de Tricologia Clínica
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Prontuário 100% offline com banco SQLite WASM em OPFS e armazenamento local de imagens
            tricoscópicas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('pacientes')}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-900 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            Cadastrar paciente
          </button>
          <button
            type="button"
            onClick={() => onNavigate('tricoscopia')}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="h-4 w-4 text-teal-800" />
            Nova tricoscopia
          </button>
        </div>
      </div>

      {/* Alertas reais de persistência ou lembrete de backup periódico */}
      {diagnostics && !diagnostics.persistent && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 text-rose-700 shrink-0" />
            <div className="text-sm text-rose-950">
              <p className="font-semibold">Modo de contingência em memória (OPFS indisponível)</p>
              <p className="mt-0.5 text-rose-800">
                {diagnostics.fallbackReason ||
                  'Este navegador ou aba privada bloqueou o Origin Private File System.'}{' '}
                Exporte um backup ZIP antes de fechar a aba.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('backup')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Exportar backup ZIP
          </button>
        </div>
      )}

      {backupStatus.overdue && (summary?.totalPatients ?? 0) > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 text-amber-800 shrink-0" />
            <div className="text-sm text-amber-950">
              <p className="font-semibold">Lembrete de backup local criptografado</p>
              <p className="mt-0.5 text-amber-900">{backupStatus.label}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('backup')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-medium text-amber-950 hover:bg-amber-100/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Realizar backup agora
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Faixa de indicadores (4 colunas, numerais tabulares, sem cards aninhados) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Pacientes cadastrados</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary?.totalPatients ?? 0}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {summary?.lgpdConsentedPatients ?? 0} com consentimento LGPD
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Registros de tricoscopia</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary?.totalTrichoscopies ?? 0}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {diagnostics?.blobsCount ?? 0} arquivo(s) em OPFS
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Tratamentos em andamento</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary?.activeTreatments ?? 0}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Integrados a protocolos clínicos
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Armazenamento local</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatBytes(totalLocalBytes)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {diagnostics?.sqliteBackend === 'opfs-sahpool'
              ? 'SQLite WASM · OPFS SAH Pool'
              : diagnostics?.sqliteBackend === 'opfs'
                ? 'SQLite WASM · OPFS VFS'
                : 'Memória temporária'}
          </p>
        </div>
      </div>

      {/* Paciente ativo (se houver) */}
      {activePatient && (
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Paciente selecionado no prontuário</p>
            <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
              {activePatient.full_name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
              {activePatient.birth_date ? `Nasc. ${formatDateBr(activePatient.birth_date)}` : 'Nascimento não informado'}
              {' · '}
              {activePatient.phone || 'Sem telefone'}
              {' · '}
              {activePatient.lgpd_consent ? 'LGPD autorizado' : 'LGPD pendente'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('resumo')}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Ver resumo
            </button>
            <button
              type="button"
              onClick={() => onNavigate('tricoscopia')}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Tricoscopia
            </button>
            <button
              type="button"
              onClick={() => onNavigate('historico')}
              className="rounded-lg bg-teal-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer"
            >
              Linha do tempo
            </button>
          </div>
        </div>
      )}

      {/* Duas colunas balanceadas: Pacientes Recentes e Próximos Retornos */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Pacientes recentes</h2>
            <button
              type="button"
              onClick={() => onNavigate('pacientes')}
              className="text-xs font-medium text-teal-800 hover:text-teal-950 cursor-pointer"
            >
              Gerenciar todos
            </button>
          </div>

          {!summary || summary.recentPatients.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-800">
                Nenhum paciente cadastrado no banco local
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Cadastre o primeiro paciente para registrar anamnese, tricoscopia por câmera,
                diagnósticos, prescrições em PDF ou importe um backup ZIP existente.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('pacientes')}
                  className="rounded-lg bg-teal-900 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer"
                >
                  Cadastrar primeiro paciente
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('backup')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Restaurar backup ZIP
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.recentPatients.map((patient) => (
                <div
                  key={patient.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-50/80 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {patient.full_name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {patient.phone || 'Sem telefone'} ·{' '}
                      {patient.lgpd_consent ? 'LGPD OK' : 'LGPD pendente'} · Atualizado{' '}
                      {formatDateBr(patient.updated_at)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectPatient(patient, 'resumo')}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-700 hover:text-teal-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Abrir prontuário
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold text-slate-900">Agenda de retornos</h2>
            <CalendarClock className="h-4 w-4 text-slate-400" />
          </div>

          {!summary || summary.upcomingFollowUps.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-700">Sem retornos agendados</p>
              <p className="mt-1 text-xs text-slate-500">
                Os retornos lançados no módulo Retorno aparecem aqui em ordem cronológica.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.upcomingFollowUps.map((fu) => (
                <div key={fu.id} className="px-5 py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {fu.patient_name}
                    </p>
                    <span className="font-mono text-xs font-medium text-teal-800 tabular-nums shrink-0">
                      {formatDateBr(fu.next_visit_date)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Última evolução: {fu.clinical_evolution} · Adesão {fu.adherence}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="mt-auto border-t border-slate-100 px-5 py-3.5 bg-slate-50/50 rounded-b-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <HardDrive className="h-3.5 w-3.5 text-slate-500" />
              <span>{backupStatus.label}</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('backup')}
              className="text-xs font-medium text-teal-800 hover:text-teal-950 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Backup ZIP
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
