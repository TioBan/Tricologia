import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Archive,
  Bell,
  BookOpen,
  CalendarClock,
  Camera,
  ClipboardList,
  FileCheck2,
  FileText,
  FlaskConical,
  History,
  LayoutDashboard,
  Lock,
  Menu,
  Pill,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { BackupRestoreView } from './components/BackupRestoreView';
import { BrandMark } from './components/BrandMark';
import { LoginView } from './components/LoginView';
import {
  AppToastContainer,
  NotificationBellMenu,
  NotificationsView,
  type ToastMessage,
} from './components/NotificationsView';
import {
  AnamnesisView,
  DiagnosisView,
  DocumentsView,
  FollowUpsView,
  LabExamsView,
  PatientHistoryTimelineView,
  PatientSummaryView,
  PrescriptionsView,
  ProtocolsView,
  TreatmentsView,
} from './components/ClinicalModulesViews';
import { DashboardView } from './components/DashboardView';
import { PatientsView } from './components/PatientsView';
import { OfflineBanner, PWAInstallButton } from './components/PWAControls';
import { TrichoscopyView } from './components/TrichoscopyView';
import {
  dbClient,
  getAppSettings,
  getDashboardSummary,
  listPatients,
  type DashboardSummary,
} from './services/dbClient';
import {
  clearSavedSession,
  getLocalClinicianProfile,
  getSavedSession,
  type ActiveSession,
  type LocalClinicianProfile,
} from './services/localAuth';
import {
  listAllClinicalNotifications,
  markAllNotificationsAsRead,
  setNotificationReadState,
  syncDueOsNotifications,
} from './services/notificationsService';
import type {
  ClinicalNotificationItem,
  ModuleKey,
  Patient,
  StorageDiagnostics,
} from './types/clinical';

interface NavItem {
  key: ModuleKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  requiresPatient?: boolean;
  group: 'principal' | 'prontuario' | 'sistema';
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'principal' },
  { key: 'pacientes', label: 'Cadastro de Cliente', icon: Users, group: 'principal' },
  { key: 'anamnese', label: 'Anamnese', icon: ClipboardList, requiresPatient: true, group: 'prontuario' },
  { key: 'tricoscopia', label: 'Tricoscopia', icon: Camera, requiresPatient: true, group: 'prontuario' },
  { key: 'diagnostico', label: 'Diagnóstico', icon: Stethoscope, requiresPatient: true, group: 'prontuario' },
  { key: 'exames', label: 'Exames', icon: FlaskConical, requiresPatient: true, group: 'prontuario' },
  { key: 'tratamento', label: 'Tratamento', icon: Activity, requiresPatient: true, group: 'prontuario' },
  { key: 'prescricao', label: 'Prescrição', icon: Pill, requiresPatient: true, group: 'prontuario' },
  { key: 'retorno', label: 'Retorno', icon: CalendarClock, requiresPatient: true, group: 'prontuario' },
  { key: 'documentos', label: 'Documentos', icon: FileText, requiresPatient: true, group: 'prontuario' },
  { key: 'resumo', label: 'Resumo', icon: FileCheck2, requiresPatient: true, group: 'prontuario' },
  { key: 'historico', label: 'Histórico', icon: History, requiresPatient: true, group: 'prontuario' },
  { key: 'protocolos', label: 'Protocolos', icon: BookOpen, group: 'sistema' },
  { key: 'notificacoes', label: 'Notificações', icon: Bell, group: 'sistema' },
  { key: 'backup', label: 'Backup & Offline', icon: Archive, group: 'sistema' },
];

export default function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [diagnostics, setDiagnostics] = useState<StorageDiagnostics | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [activePatientId, setActivePatientId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [clinicianProfile, setClinicianProfile] = useState<LocalClinicianProfile | null>(null);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(() => getSavedSession());
  const [notifications, setNotifications] = useState<ClinicalNotificationItem[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const activePatient = patients.find((p) => p.id === activePatientId) || null;

  const refreshGlobalState = useCallback(async () => {
    const [diag, dash, allPatients, appSettings, profile] = await Promise.all([
      dbClient.getDiagnostics(),
      getDashboardSummary(),
      listPatients(''),
      getAppSettings(),
      getLocalClinicianProfile(),
    ]);
    setDiagnostics(diag);
    setSummary(dash);
    setPatients(allPatients);
    setSettings(appSettings);
    setClinicianProfile(profile);
    const notifs = await listAllClinicalNotifications(diag);
    setNotifications(notifs);
    setActivePatientId((prev) => {
      if (prev && allPatients.some((p) => p.id === prev)) return prev;
      return allPatients[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    if (activeSession && notifications.length > 0) {
      void syncDueOsNotifications(notifications);
    }
  }, [activeSession, notifications]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await dbClient.init();
        if (!mounted) return;
        await refreshGlobalState();
      } catch (err) {
        if (mounted) {
          setBootError(
            err instanceof Error
              ? err.message
              : 'Não foi possível inicializar o motor SQLite WASM.'
          );
        }
      } finally {
        if (mounted) setBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [refreshGlobalState]);

  const handleSelectPatient = (patient: Patient, navigateTo?: ModuleKey) => {
    setActivePatientId(patient.id);
    if (navigateTo) {
      setActiveModule(navigateTo);
      setMobileNavOpen(false);
    }
  };

  const handleNavigate = (mod: ModuleKey) => {
    setActiveModule(mod);
    setMobileNavOpen(false);
  };

  const currentNav = NAV_ITEMS.find((n) => n.key === activeModule) || NAV_ITEMS[0];
  const clinicName = settings.clinic_name || 'Tressia Medical';
  const prescriberName = settings.prescriber_name || 'Dr(a). Responsável Técnico';
  const prescriberRegistry = settings.prescriber_registry || 'CRM / CRBM / CRF';

  if (booting) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-center">
        <BrandMark label="Tressia Medical" className="h-12 w-12 rounded-xl mb-4" />
        <h1 className="text-lg font-semibold text-slate-900">Inicializando Tressia Medical</h1>
        <p className="mt-1 text-xs text-slate-500">
          Carregando SQLite WASM e montando armazenamento local OPFS em Web Worker…
        </p>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-xl border border-rose-200 bg-white p-6 space-y-3">
          <h1 className="text-base font-semibold text-rose-900">
            Falha ao iniciar o banco local SQLite WASM
          </h1>
          <p className="text-sm text-slate-600">{bootError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!activeSession) {
    return (
      <LoginView
        existingProfile={clinicianProfile}
        diagnostics={diagnostics}
        onAuthenticated={(session) => {
          setActiveSession(session);
          void refreshGlobalState();
        }}
      />
    );
  }

  const handleLockSession = () => {
    clearSavedSession();
    setActiveSession(null);
    setMobileNavOpen(false);
  };

  const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;

  const handleOpenNotification = (item: ClinicalNotificationItem) => {
    if (item.patientId) {
      setActivePatientId(item.patientId);
    }
    if (!item.isRead) {
      void setNotificationReadState(item, true).then(() => refreshGlobalState());
    }
    handleNavigate(item.targetModule);
  };

  const handleMarkAllNotificationsRead = () => {
    void markAllNotificationsAsRead(notifications).then(async () => {
      await refreshGlobalState();
      pushToast({ title: 'Notificações marcadas como lidas' });
    });
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      {/* Marca */}
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <button
          type="button"
          onClick={() => handleNavigate('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <BrandMark className="h-7 w-7 rounded-lg shrink-0" />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Tressia Medical
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Fechar menu"
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Seletor de paciente ativo */}
      <div className="border-b border-slate-200 px-4 py-3 bg-slate-50/70">
        <label htmlFor="active-patient-select" className="block text-[11px] font-medium text-slate-500 mb-1">
          Paciente ativo
        </label>
        {patients.length > 0 ? (
          <select
            id="active-patient-select"
            value={activePatientId || ''}
            onChange={(e) => setActivePatientId(e.target.value || null)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-800 focus:outline-none"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
              </option>
            ))}
          </select>
        ) : (
          <button
            type="button"
            onClick={() => handleNavigate('pacientes')}
            className="w-full rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-1.5 text-left text-xs text-slate-600 hover:border-teal-700 hover:text-teal-900 cursor-pointer"
          >
            + Cadastrar primeiro paciente
          </button>
        )}
      </div>

      {/* Navegação por grupos */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Menu principal">
        {(
          [
            { id: 'principal', label: 'Início' },
            { id: 'prontuario', label: 'Prontuário do Paciente' },
            { id: 'sistema', label: 'Clínica & Segurança' },
          ] as const
        ).map((group) => (
          <div key={group.id}>
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400">{group.label}</p>
            <ul className="space-y-0.5">
              {NAV_ITEMS.filter((item) => item.group === group.id).map((item) => {
                const Icon = item.icon;
                const isActive = activeModule === item.key;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => handleNavigate(item.key)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-teal-900 text-white'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-teal-200' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate flex-1 text-left">{item.label}</span>
                      {item.key === 'notificacoes' && unreadNotificationsCount > 0 && (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            isActive ? 'text-teal-200' : 'text-teal-800 font-semibold'
                          }`}
                        >
                          {unreadNotificationsCount}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Rodapé da barra lateral: profissional autenticado e bloqueio de sessão */}
      <div className="border-t border-slate-200 px-4 py-3 bg-slate-50/70 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-slate-900">
            {activeSession.displayName}
          </p>
          <p className="truncate text-[11px] text-slate-500">
            {activeSession.registry}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLockSession}
          title="Bloquear sessão e retornar à tela de Login"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-800 hover:text-teal-900 transition-colors shrink-0 cursor-pointer"
        >
          <Lock className="h-3.5 w-3.5" />
          Bloquear
        </button>
      </div>
    </div>
  );

  const renderMainContent = () => {
    if (activeModule === 'dashboard') {
      return (
        <DashboardView
          summary={summary}
          diagnostics={diagnostics}
          activePatient={activePatient}
          onSelectPatient={handleSelectPatient}
          onNavigate={handleNavigate}
        />
      );
    }

    if (activeModule === 'pacientes') {
      return (
        <PatientsView
          activePatient={activePatient}
          clinicName={clinicName}
          prescriberName={prescriberName}
          onSelectPatient={handleSelectPatient}
          onDataChanged={() => void refreshGlobalState()}
        />
      );
    }

    if (activeModule === 'protocolos') {
      return (
        <ProtocolsView
          activePatient={activePatient}
          prescriberName={prescriberName}
          prescriberRegistry={prescriberRegistry}
          onDataChanged={() => void refreshGlobalState()}
          onNavigate={handleNavigate}
        />
      );
    }

    if (activeModule === 'notificacoes') {
      return (
        <NotificationsView
          items={notifications}
          patients={patients}
          activePatient={activePatient}
          onRefresh={refreshGlobalState}
          onOpenNotification={handleOpenNotification}
          onShowToast={pushToast}
        />
      );
    }

    if (activeModule === 'backup') {
      return (
        <BackupRestoreView
          diagnostics={diagnostics}
          onRestoredOrUpdated={refreshGlobalState}
        />
      );
    }

    // Módulos que exigem paciente vinculado (integridade referencial patient_id)
    if (!activePatient) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center max-w-lg mx-auto my-8">
          <h2 className="text-base font-semibold text-slate-900">
            Selecione ou cadastre um paciente
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            O módulo <strong>{currentNav.label}</strong> vincula todos os registros e arquivos OPFS
            ao identificador único de um paciente (integridade referencial SQLite).
          </p>
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => handleNavigate('pacientes')}
              className="rounded-lg bg-teal-900 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
            >
              Ir para Cadastro de Cliente
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('backup')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Restaurar Backup ZIP
            </button>
          </div>
        </div>
      );
    }

    switch (activeModule) {
      case 'anamnese':
        return (
          <AnamnesisView
            patient={activePatient}
            onDataChanged={() => void refreshGlobalState()}
          />
        );
      case 'tricoscopia':
        return (
          <TrichoscopyView
            patient={activePatient}
            onDataChanged={() => void refreshGlobalState()}
          />
        );
      case 'diagnostico':
        return (
          <DiagnosisView
            patient={activePatient}
            onDataChanged={() => void refreshGlobalState()}
          />
        );
      case 'exames':
        return (
          <LabExamsView
            patient={activePatient}
            onDataChanged={() => void refreshGlobalState()}
          />
        );
      case 'tratamento':
        return (
          <TreatmentsView
            patient={activePatient}
            onDataChanged={() => void refreshGlobalState()}
            onNavigate={handleNavigate}
          />
        );
      case 'prescricao':
        return (
          <PrescriptionsView
            patient={activePatient}
            clinicName={clinicName}
            defaultPrescriberName={prescriberName}
            defaultPrescriberRegistry={prescriberRegistry}
            onDataChanged={() => void refreshGlobalState()}
          />
        );
      case 'retorno':
        return (
          <FollowUpsView
            patient={activePatient}
            onDataChanged={() => void refreshGlobalState()}
          />
        );
      case 'documentos':
        return (
          <DocumentsView
            patient={activePatient}
            clinicName={clinicName}
            prescriberName={prescriberName}
            onDataChanged={() => void refreshGlobalState()}
          />
        );
      case 'resumo':
        return (
          <PatientSummaryView
            patient={activePatient}
            clinicName={clinicName}
            onNavigate={handleNavigate}
          />
        );
      case 'historico':
        return <PatientHistoryTimelineView patient={activePatient} />;
      default:
        return null;
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Sidebar Desktop (256px) */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Drawer Mobile */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />

        {/* Cabeçalho contextual enxuto (breadcrumbs à esquerda, ações essenciais à direita) */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 backdrop-blur px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir menu de navegação"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0">
              <span className="font-medium text-slate-900 whitespace-nowrap">
                {currentNav.label}
              </span>
              {currentNav.requiresPatient && activePatient && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="truncate max-w-[220px] sm:max-w-xs text-slate-700">
                    {activePatient.full_name}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <NotificationBellMenu
              items={notifications}
              onOpenNotification={handleOpenNotification}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onViewAll={() => handleNavigate('notificacoes')}
            />
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => handleNavigate('backup')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Archive className="h-3.5 w-3.5" />
              Backup ZIP
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {renderMainContent()}
        </main>
      </div>

      <AppToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
