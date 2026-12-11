import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  Info,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  createCustomReminder,
  deleteCustomReminder,
  dispatchLocalOsNotification,
  getBrowserNotificationsEnabledSetting,
  getBrowserNotificationState,
  markAllNotificationsAsRead,
  requestBrowserNotificationPermission,
  setBrowserNotificationsEnabledSetting,
  setNotificationReadState,
} from '../services/notificationsService';
import type {
  ClinicalNotificationItem,
  ModuleKey,
  NotificationCategory,
  NotificationSeverity,
  Patient,
} from '../types/clinical';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone?: 'neutral' | 'success' | 'warning';
}

function severityMeta(severity: NotificationSeverity): {
  label: string;
  textClass: string;
  icon: React.ComponentType<{ className?: string }>;
} {
  if (severity === 'critical') {
    return { label: 'Urgente', textClass: 'text-rose-700', icon: AlertTriangle };
  }
  if (severity === 'warning') {
    return { label: 'Atenção', textClass: 'text-amber-700', icon: AlertTriangle };
  }
  return { label: 'Informativo', textClass: 'text-teal-800', icon: Info };
}

// ============================================================================
// Toast de feedback instantâneo na interface
// ============================================================================

export const AppToastContainer: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="pointer-events-auto flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-lg"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900">{toast.title}</p>
            {toast.description && (
              <p className="mt-0.5 text-xs text-slate-600">{toast.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Fechar aviso"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

// ============================================================================
// Botão de Sino + Popover no cabeçalho
// ============================================================================

interface NotificationBellMenuProps {
  items: ClinicalNotificationItem[];
  onOpenNotification: (item: ClinicalNotificationItem) => void;
  onMarkAllRead: () => void;
  onViewAll: () => void;
}

export const NotificationBellMenu: React.FC<NotificationBellMenuProps> = ({
  items,
  onOpenNotification,
  onMarkAllRead,
  onViewAll,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const unreadCount = items.filter((i) => !i.isRead).length;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={
          unreadCount > 0
            ? `Notificações (${unreadCount} não lidas)`
            : 'Notificações (nenhuma pendente)'
        }
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Bell className="h-3.5 w-3.5 text-teal-800" />
        <span className="hidden sm:inline">Notificações</span>
        {unreadCount > 0 && (
          <span className="font-mono text-xs font-semibold text-teal-900 tabular-nums">
            ({unreadCount})
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-xl z-40 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-xs font-semibold text-slate-900">
              Central de Notificações{' '}
              <span className="font-mono font-normal text-slate-500 tabular-nums">
                · {unreadCount} não lida(s)
              </span>
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-[11px] font-medium text-teal-800 hover:text-teal-950 cursor-pointer"
              >
                Marcar lidas
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                Nenhuma notificação pendente no momento.
              </div>
            ) : (
              items.slice(0, 6).map((item) => {
                const sev = severityMeta(item.severity);
                const SevIcon = sev.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenNotification(item);
                    }}
                    className={`w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors cursor-pointer ${
                      item.isRead ? 'opacity-65' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <SevIcon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${sev.textClass}`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">
                          {item.message}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
                          {item.category} · {sev.label} · {item.date}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 flex items-center justify-between">
            <span className="text-[11px] text-slate-500">Alertas 100% locais</span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onViewAll();
              }}
              className="text-xs font-medium text-teal-900 hover:text-teal-700 cursor-pointer"
            >
              Ver todas e criar lembrete
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// Tela Completa de Notificações e Lembretes Clínicos
// ============================================================================

interface NotificationsViewProps {
  items: ClinicalNotificationItem[];
  patients: Patient[];
  activePatient: Patient | null;
  onRefresh: () => Promise<void>;
  onOpenNotification: (item: ClinicalNotificationItem) => void;
  onShowToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const CATEGORIES: Array<'Todas' | 'Não lidas' | NotificationCategory> = [
  'Todas',
  'Não lidas',
  'Retorno',
  'Backup',
  'LGPD',
  'Exame',
  'Lembrete',
];

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  items,
  patients,
  activePatient,
  onRefresh,
  onOpenNotification,
  onShowToast,
}) => {
  const [filter, setFilter] = useState<'Todas' | 'Não lidas' | NotificationCategory>('Todas');
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(
    () => getBrowserNotificationState().permission
  );
  const [browserEnabled, setBrowserEnabled] = useState(false);

  // Formulário de novo lembrete clínico personalizado
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<NotificationCategory>('Lembrete');
  const [severity, setSeverity] = useState<NotificationSeverity>('info');
  const [dueDate, setDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [patientId, setPatientId] = useState<string>(activePatient?.id || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void getBrowserNotificationsEnabledSetting().then(setBrowserEnabled);
  }, []);

  const unreadCount = items.filter((i) => !i.isRead).length;
  const urgentCount = items.filter(
    (i) => !i.isRead && (i.severity === 'critical' || i.severity === 'warning')
  ).length;
  const followUpAndExamCount = items.filter(
    (i) => i.category === 'Retorno' || i.category === 'Exame'
  ).length;
  const customCount = items.filter((i) => i.source === 'custom').length;

  const filtered = items.filter((item) => {
    if (filter === 'Todas') return true;
    if (filter === 'Não lidas') return !item.isRead;
    return item.category === filter;
  });

  const handleToggleBrowserNotifications = async () => {
    if (browserPerm === 'unsupported') {
      onShowToast({
        title: 'API de notificações indisponível',
        description: 'Este navegador não suporta notificações nativas do sistema.',
      });
      return;
    }

    if (browserPerm !== 'granted') {
      const nextPerm = await requestBrowserNotificationPermission();
      setBrowserPerm(nextPerm);
      if (nextPerm === 'granted') {
        setBrowserEnabled(true);
        await dispatchLocalOsNotification(
          'Tressia Medical — Notificações ativadas',
          'Você receberá avisos locais de retornos, exames e backups pendentes.'
        );
        onShowToast({
          title: 'Notificações do navegador ativadas',
          description: 'Alertas locais serão exibidos mesmo offline.',
        });
      } else {
        onShowToast({
          title: 'Permissão não concedida',
          description: 'Os alertas continuam disponíveis dentro da Central de Notificações.',
        });
      }
      return;
    }

    const nextEnabled = !browserEnabled;
    await setBrowserNotificationsEnabledSetting(nextEnabled);
    setBrowserEnabled(nextEnabled);
    onShowToast({
      title: nextEnabled
        ? 'Alertas do navegador reativados'
        : 'Alertas do navegador pausados',
    });
  };

  const handleSendTestNotification = async () => {
    const ok = await dispatchLocalOsNotification(
      'Tressia Medical · Teste de notificação local',
      'Notificação disparada localmente pelo PWA sem uso de servidor externo.'
    );
    onShowToast({
      title: ok ? 'Notificação nativa enviada' : 'Notificação de teste exibida no aplicativo',
      description: ok
        ? 'Verifique a central de notificações do seu sistema operacional.'
        : 'Permita notificações do navegador para receber avisos fora da janela.',
    });
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setSaving(true);
    try {
      const targetModule: ModuleKey =
        category === 'Retorno'
          ? 'retorno'
          : category === 'Backup'
            ? 'backup'
            : category === 'LGPD'
              ? 'pacientes'
              : category === 'Exame'
                ? 'exames'
                : patientId
                  ? 'resumo'
                  : 'notificacoes';

      await createCustomReminder({
        title,
        message,
        category,
        severity,
        dueDate: dueDate || null,
        patientId: patientId || null,
        targetModule,
      });

      if (browserEnabled && browserPerm === 'granted') {
        void dispatchLocalOsNotification(`Tressia Medical · ${title.trim()}`, message.trim());
      }

      setTitle('');
      setMessage('');
      await onRefresh();
      onShowToast({
        title: 'Lembrete salvo no SQLite local',
        description: 'Incluído automaticamente nos próximos backups ZIP.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRead = async (item: ClinicalNotificationItem) => {
    await setNotificationReadState(item, !item.isRead);
    await onRefresh();
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsAsRead(items);
    await onRefresh();
    onShowToast({ title: 'Todas as notificações foram marcadas como lidas' });
  };

  const handleDeleteCustom = async (item: ClinicalNotificationItem) => {
    if (item.source !== 'custom') return;
    await deleteCustomReminder(item.id);
    await onRefresh();
    onShowToast({ title: 'Lembrete excluído' });
  };

  return (
    <div className="space-y-8">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Central de Notificações
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Alertas automáticos gerados a partir do banco SQLite local (retornos, pendências LGPD,
            exames alterados e backup periódico) somados aos seus lembretes clínicos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <CheckCheck className="h-3.5 w-3.5 text-teal-800" />
              Marcar todas como lidas
            </button>
          )}
        </div>
      </div>

      {/* KPIs tabulares */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Não lidas</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {unreadCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Urgentes / Atenção</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {urgentCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Retornos e exames</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {followUpAndExamCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Lembretes criados</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {customCount}
          </p>
        </div>
      </div>

      {/* Preferência de Notificações Nativas do Navegador / PWA */}
      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          {browserEnabled && browserPerm === 'granted' ? (
            <BellRing className="mt-0.5 h-5 w-5 text-teal-800 shrink-0" />
          ) : (
            <BellOff className="mt-0.5 h-5 w-5 text-slate-400 shrink-0" />
          )}
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Notificações nativas do sistema (PWA offline)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              {browserPerm === 'unsupported'
                ? 'Este navegador não disponibiliza a API Notification. Os avisos seguem funcionando dentro do aplicativo.'
                : browserPerm === 'denied'
                  ? 'Permissão bloqueada nas configurações do navegador. Libere o site para receber avisos na área de trabalho.'
                  : browserPerm === 'granted' && browserEnabled
                    ? 'Ativadas: alertas urgentes de retorno, backup e lembretes podem ser exibidos pelo sistema operacional.'
                    : 'Ative para receber alertas locais do navegador/sistema operacional sem depender de servidor push.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleToggleBrowserNotifications()}
            className="rounded-lg bg-teal-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            {browserPerm === 'granted' && browserEnabled
              ? 'Pausar alertas nativos'
              : 'Ativar alertas do navegador'}
          </button>
          <button
            type="button"
            onClick={() => void handleSendTestNotification()}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            Testar alerta
          </button>
        </div>
      </section>

      {/* Grid principal: Lista de Notificações + Formulário de Lembrete Personalizado */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <section className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filter === cat
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">
                  Nenhuma notificação neste filtro.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Alertas de retornos, exames alterados, pendências LGPD e backups aparecem aqui
                  automaticamente.
                </p>
              </div>
            ) : (
              filtered.map((item) => {
                const sev = severityMeta(item.severity);
                const SevIcon = sev.icon;
                return (
                  <article
                    key={item.id}
                    className={`flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between transition-colors ${
                      item.isRead ? 'bg-slate-50/50' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <SevIcon className={`mt-0.5 h-4 w-4 shrink-0 ${sev.textClass}`} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <h3
                            className={`text-sm font-semibold ${
                              item.isRead ? 'text-slate-600' : 'text-slate-900'
                            }`}
                          >
                            {item.title}
                          </h3>
                          {!item.isRead && (
                            <span className="text-[11px] font-medium text-teal-800">
                              · Não lida
                            </span>
                          )}
                        </div>

                        <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                          {item.message}
                        </p>

                        <p className="mt-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                          {item.category} ·{' '}
                          <span className={`font-sans font-medium ${sev.textClass}`}>
                            {sev.label}
                          </span>{' '}
                          · {item.date}
                          {item.patientName ? ` · ${item.patientName}` : ''}
                          {item.source === 'auto' ? ' · Alerta automático' : ' · Lembrete manual'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenNotification(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
                      >
                        Abrir
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleRead(item)}
                        title={item.isRead ? 'Marcar como não lida' : 'Marcar como lida'}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>

                      {item.source === 'custom' && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteCustom(item)}
                          title="Excluir lembrete"
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* Formulário de Novo Lembrete Clínico */}
        <form
          onSubmit={handleCreateReminder}
          className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-teal-800" />
            <h2 className="text-sm font-semibold text-slate-900">Novo lembrete clínico</h2>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Título *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Solicitar nova ferritina após 60 dias"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Descrição *</label>
            <textarea
              rows={3}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Detalhes do acompanhamento, exame ou conduta a revisar…"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Categoria</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as NotificationCategory)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="Lembrete">Lembrete</option>
                <option value="Retorno">Retorno</option>
                <option value="Exame">Exame</option>
                <option value="LGPD">LGPD</option>
                <option value="Backup">Backup</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prioridade</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as NotificationSeverity)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                <option value="info">Informativo</option>
                <option value="warning">Atenção</option>
                <option value="critical">Urgente</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Data prevista</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Vincular a paciente (opcional)
            </label>
            <select
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
            >
              <option value="">Geral da clínica</option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg bg-teal-900 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saving ? 'Salvando no SQLite…' : 'Criar lembrete'}
          </button>
        </form>
      </div>
    </div>
  );
};
