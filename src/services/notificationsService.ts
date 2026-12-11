/**
 * Motor local de notificações clínicas 100% offline.
 *
 * Combina duas fontes sem qualquer servidor externo:
 * 1. Alertas clínicos automáticos derivados do banco SQLite em tempo real:
 *    - Retornos vencidos ou agendados para os próximos 7 dias
 *    - Backup ZIP criptografado atrasado ou nunca exportado
 *    - Pendências de consentimento LGPD / autorização de imagem
 *    - Exames laboratoriais alterados ou pendentes
 * 2. Lembretes clínicos personalizados gravados em `clinical_notifications` (SQLite WASM),
 *    incluídos automaticamente no backup criptografado e removidos em cascata na exclusão LGPD.
 *
 * Também integra a API nativa de Notificações do Navegador / Service Worker (opcional).
 */

import type {
  ClinicalNotificationItem,
  CustomNotificationRecord,
  ModuleKey,
  NotificationCategory,
  NotificationSeverity,
  StorageDiagnostics,
} from '../types/clinical';
import { createId, dbClient, getAppSettings, setAppSetting } from './dbClient';

const READ_AUTO_ALERTS_KEY = 'notifications_read_auto_ids';
const BROWSER_NOTIF_ENABLED_KEY = 'browser_notifications_enabled';
const SENT_OS_ALERTS_SESSION_KEY = 'trichoclin_sent_os_notifs_v1';

const SEVERITY_RANK: Record<NotificationSeverity, number> = {
  critical: 3,
  warning: 2,
  info: 1,
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function diffDaysFromToday(isoDate: string): number {
  const target = new Date(`${isoDate.slice(0, 10)}T12:00:00`).getTime();
  const today = new Date(`${todayIso()}T12:00:00`).getTime();
  return Math.round((target - today) / 86400000);
}

async function getReadAutoAlertIds(): Promise<Set<string>> {
  const settings = await getAppSettings();
  const raw = settings[READ_AUTO_ALERTS_KEY];
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

async function saveReadAutoAlertIds(ids: Set<string>): Promise<void> {
  // Limita histórico de IDs lidos a 300 itens mais recentes
  const arr = Array.from(ids).slice(-300);
  await setAppSetting(READ_AUTO_ALERTS_KEY, JSON.stringify(arr));
}

export async function listAllClinicalNotifications(
  diagnostics: StorageDiagnostics | null
): Promise<ClinicalNotificationItem[]> {
  const [readAutoIds, customRows, followUps, lgpdPending, flaggedExams, patientCountRows] =
    await Promise.all([
      getReadAutoAlertIds(),
      dbClient.query<CustomNotificationRecord>(`
        SELECT n.*, p.full_name AS patient_name
        FROM clinical_notifications n
        LEFT JOIN patients p ON p.id = n.patient_id
        ORDER BY n.is_read ASC, COALESCE(n.due_date, n.created_at) ASC
      `),
      dbClient.query<{
        id: string;
        patient_id: string;
        patient_name: string;
        next_visit_date: string;
        clinical_evolution: string;
      }>(`
        SELECT f.id, f.patient_id, p.full_name AS patient_name, f.next_visit_date, f.clinical_evolution
        FROM follow_ups f
        INNER JOIN patients p ON p.id = f.patient_id
        WHERE f.next_visit_date IS NOT NULL AND f.next_visit_date != ''
        ORDER BY f.next_visit_date ASC
      `),
      dbClient.query<{
        id: string;
        full_name: string;
        lgpd_consent: number;
        lgpd_image_consent: number;
        updated_at: string;
      }>(`
        SELECT id, full_name, lgpd_consent, lgpd_image_consent, updated_at
        FROM patients
        WHERE lgpd_consent = 0 OR lgpd_image_consent = 0
        ORDER BY updated_at DESC
      `),
      dbClient.query<{
        id: string;
        patient_id: string;
        patient_name: string;
        exam_name: string;
        exam_date: string;
        reference_status: string;
        result_summary: string;
      }>(`
        SELECT e.id, e.patient_id, p.full_name AS patient_name, e.exam_name, e.exam_date, e.reference_status, e.result_summary
        FROM lab_exams e
        INNER JOIN patients p ON p.id = e.patient_id
        WHERE e.reference_status IN ('Alterado', 'Pendente')
        ORDER BY e.exam_date DESC
        LIMIT 25
      `),
      dbClient.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM patients'),
    ]);

  const items: ClinicalNotificationItem[] = [];
  const totalPatients = Number(patientCountRows[0]?.cnt ?? 0);

  // 1. Alerta automático de backup periódico
  if (diagnostics && totalPatients > 0) {
    if (!diagnostics.lastBackupAt) {
      const id = `auto-backup-never-${totalPatients}`;
      items.push({
        id,
        source: 'auto',
        category: 'Backup',
        severity: 'critical',
        title: 'Nenhum backup criptografado exportado',
        message: `Existem ${totalPatients} paciente(s) salvos apenas neste dispositivo. Exporte um arquivo ZIP criptografado para resguardar os dados.`,
        date: todayIso(),
        isRead: readAutoIds.has(id),
        patientId: null,
        patientName: null,
        targetModule: 'backup',
      });
    } else {
      const diffMs = Date.now() - new Date(diagnostics.lastBackupAt).getTime();
      const diffDays = Math.floor(diffMs / 86400000);
      if (diffDays >= diagnostics.backupReminderDays) {
        const id = `auto-backup-overdue-${diagnostics.lastBackupAt.slice(0, 10)}`;
        items.push({
          id,
          source: 'auto',
          category: 'Backup',
          severity: 'warning',
          title: 'Lembrete periódico de backup local',
          message: `O último backup ZIP foi exportado há ${diffDays} dia(s) (intervalo configurado: ${diagnostics.backupReminderDays} dias).`,
          date: todayIso(),
          isRead: readAutoIds.has(id),
          patientId: null,
          patientName: null,
          targetModule: 'backup',
        });
      }
    }
  }

  // 2. Alerta automático se OPFS estiver indisponível (modo contingência)
  if (diagnostics && !diagnostics.persistent) {
    const id = 'auto-opfs-fallback';
    items.push({
      id,
      source: 'auto',
      category: 'Backup',
      severity: 'critical',
      title: 'Armazenamento operando em memória temporária',
      message:
        'O OPFS não está disponível neste contexto do navegador. Exporte um backup ZIP antes de encerrar a sessão.',
      date: todayIso(),
      isRead: readAutoIds.has(id),
      patientId: null,
      patientName: null,
      targetModule: 'backup',
    });
  }

  // 3. Alertas automáticos de Retornos (atrasados, hoje ou próximos 7 dias)
  for (const fu of followUps) {
    const days = diffDaysFromToday(fu.next_visit_date);
    if (days <= 7) {
      const id = `auto-followup-${fu.id}-${fu.next_visit_date}`;
      const isOverdue = days < 0;
      const isToday = days === 0;
      items.push({
        id,
        source: 'auto',
        category: 'Retorno',
        severity: isOverdue ? 'critical' : isToday ? 'warning' : 'info',
        title: isOverdue
          ? `Retorno em atraso (${Math.abs(days)}d) — ${fu.patient_name}`
          : isToday
            ? `Retorno agendado para hoje — ${fu.patient_name}`
            : `Retorno em ${days} dia(s) — ${fu.patient_name}`,
        message: `Data prevista: ${fu.next_visit_date} · Última evolução registrada: ${fu.clinical_evolution}.`,
        date: fu.next_visit_date,
        isRead: readAutoIds.has(id),
        patientId: fu.patient_id,
        patientName: fu.patient_name,
        targetModule: 'retorno',
      });
    }
  }

  // 4. Alertas automáticos de pendência LGPD
  for (const p of lgpdPending) {
    const missing: string[] = [];
    if (!p.lgpd_consent) missing.push('consentimento LGPD');
    if (!p.lgpd_image_consent) missing.push('autorização de imagens clínicas');
    const id = `auto-lgpd-${p.id}-${p.lgpd_consent}-${p.lgpd_image_consent}`;
    items.push({
      id,
      source: 'auto',
      category: 'LGPD',
      severity: !p.lgpd_consent ? 'warning' : 'info',
      title: `Pendência LGPD — ${p.full_name}`,
      message: `Falta registrar ${missing.join(' e ')} no cadastro do paciente.`,
      date: p.updated_at.slice(0, 10),
      isRead: readAutoIds.has(id),
      patientId: p.id,
      patientName: p.full_name,
      targetModule: 'pacientes',
    });
  }

  // 5. Alertas automáticos de exames alterados ou pendentes
  for (const ex of flaggedExams) {
    const id = `auto-exam-${ex.id}-${ex.reference_status}`;
    items.push({
      id,
      source: 'auto',
      category: 'Exame',
      severity: ex.reference_status === 'Alterado' ? 'warning' : 'info',
      title: `Exame ${ex.reference_status.toLowerCase()}: ${ex.exam_name}`,
      message: `${ex.patient_name} — ${ex.result_summary}`,
      date: ex.exam_date,
      isRead: readAutoIds.has(id),
      patientId: ex.patient_id,
      patientName: ex.patient_name,
      targetModule: 'exames',
    });
  }

  // 6. Lembretes personalizados do SQLite
  for (const row of customRows) {
    items.push({
      id: row.id,
      source: 'custom',
      category: row.category,
      severity: row.severity,
      title: row.title,
      message: row.message,
      date: row.due_date || row.created_at.slice(0, 10),
      isRead: Boolean(row.is_read),
      patientId: row.patient_id,
      patientName: row.patient_name || null,
      targetModule: row.target_module || 'notificacoes',
    });
  }

  // Ordena: não lidas primeiro, depois severidade, depois data mais recente/próxima
  items.sort((a, b) => {
    if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
    if (SEVERITY_RANK[a.severity] !== SEVERITY_RANK[b.severity]) {
      return SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    }
    return (b.date || '').localeCompare(a.date || '');
  });

  return items;
}

export async function createCustomReminder(params: {
  title: string;
  message: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  dueDate: string | null;
  patientId: string | null;
  targetModule?: ModuleKey;
}): Promise<void> {
  const now = new Date().toISOString();
  const id = createId('notif');
  await dbClient.execTx([
    {
      sql: `INSERT INTO clinical_notifications (
        id, patient_id, category, severity, title, message,
        due_date, target_module, is_read, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      bind: [
        id,
        params.patientId || null,
        params.category,
        params.severity,
        params.title.trim(),
        params.message.trim(),
        params.dueDate || null,
        params.targetModule || (params.patientId ? 'resumo' : 'notificacoes'),
        now,
      ],
    },
  ]);
}

export async function setNotificationReadState(
  item: ClinicalNotificationItem,
  isRead: boolean
): Promise<void> {
  if (item.source === 'custom') {
    await dbClient.execTx([
      {
        sql: 'UPDATE clinical_notifications SET is_read = ? WHERE id = ?',
        bind: [isRead ? 1 : 0, item.id],
      },
    ]);
    return;
  }

  const readSet = await getReadAutoAlertIds();
  if (isRead) {
    readSet.add(item.id);
  } else {
    readSet.delete(item.id);
  }
  await saveReadAutoAlertIds(readSet);
}

export async function markAllNotificationsAsRead(
  items: ClinicalNotificationItem[]
): Promise<void> {
  const readSet = await getReadAutoAlertIds();
  let hasAuto = false;
  for (const item of items) {
    if (item.source === 'auto') {
      readSet.add(item.id);
      hasAuto = true;
    }
  }
  await dbClient.execTx([{ sql: 'UPDATE clinical_notifications SET is_read = 1 WHERE is_read = 0' }]);
  if (hasAuto) {
    await saveReadAutoAlertIds(readSet);
  }
}

export async function deleteCustomReminder(id: string): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM clinical_notifications WHERE id = ?', bind: [id] }]);
}

// ============================================================================
// Web Notifications API (100% local / offline via Service Worker ou Notification)
// ============================================================================

export function getBrowserNotificationState(): {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
} {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { supported: false, permission: 'unsupported' };
  }
  return { supported: true, permission: Notification.permission };
}

export async function getBrowserNotificationsEnabledSetting(): Promise<boolean> {
  const settings = await getAppSettings();
  return settings[BROWSER_NOTIF_ENABLED_KEY] === '1';
}

export async function setBrowserNotificationsEnabledSetting(enabled: boolean): Promise<void> {
  await setAppSetting(BROWSER_NOTIF_ENABLED_KEY, enabled ? '1' : '0');
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      await setBrowserNotificationsEnabledSetting(true);
    }
    return permission;
  } catch {
    return Notification.permission;
  }
}

export async function dispatchLocalOsNotification(
  title: string,
  body: string,
  tag?: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: tag || `trichoclin-${Date.now()}`,
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: tag || `trichoclin-${Date.now()}`,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Dispara notificações nativas (uma única vez por sessão por alerta crítico/aviso não lido)
 * quando o profissional ativou alertas do navegador.
 */
export async function syncDueOsNotifications(
  items: ClinicalNotificationItem[]
): Promise<void> {
  const enabled = await getBrowserNotificationsEnabledSetting();
  if (!enabled) return;
  if (getBrowserNotificationState().permission !== 'granted') return;

  let sentSet = new Set<string>();
  try {
    const raw = sessionStorage.getItem(SENT_OS_ALERTS_SESSION_KEY);
    if (raw) sentSet = new Set(JSON.parse(raw));
  } catch {
    sentSet = new Set();
  }

  const urgent = items.filter(
    (it) => !it.isRead && (it.severity === 'critical' || it.severity === 'warning')
  );

  let changed = false;
  for (const item of urgent.slice(0, 3)) {
    if (sentSet.has(item.id)) continue;
    const ok = await dispatchLocalOsNotification(`Tressia Medical · ${item.title}`, item.message, item.id);
    if (ok) {
      sentSet.add(item.id);
      changed = true;
    }
  }

  if (changed) {
    try {
      sessionStorage.setItem(SENT_OS_ALERTS_SESSION_KEY, JSON.stringify(Array.from(sentSet)));
    } catch {
      // ignora
    }
  }
}
