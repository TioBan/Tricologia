/**
 * Cliente principal de comunicação com o Web Worker do SQLite WASM + OPFS.
 * Fornece API assíncrona tipada para todos os 12 módulos clínicos sem bloquear a UI.
 */

import type {
  Anamnesis,
  BackupExportPayload,
  BackupRestoreInput,
  BackupRestoreResult,
  ClinicalDocumentRecord,
  DiagnosisRecord,
  FollowUpRecord,
  LabExamRecord,
  MediaBlob,
  Patient,
  PrescriptionItem,
  PrescriptionRecord,
  ProtocolTemplate,
  StorageDiagnostics,
  TimelineEvent,
  TreatmentRecord,
  TrichoscopyRecord,
} from '../types/clinical';
import type { WorkerRequest, WorkerResponse } from '../workers/sqlite.worker';

class SqliteWorkerBridge {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  private initialized = false;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/sqlite.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const { id, ok, data, error } = event.data;
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        if (ok) {
          entry.resolve(data);
        } else {
          entry.reject(new Error(error || 'Erro desconhecido no worker SQLite.'));
        }
      };
      this.worker.onerror = (event) => {
        const err = new Error(`Erro no Web Worker SQLite: ${event.message}`);
        for (const [, entry] of this.pending) {
          entry.reject(err);
        }
        this.pending.clear();
      };
    }
    return this.worker;
  }

  private call<T>(type: WorkerRequest['type'], payload?: unknown): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      worker.postMessage({ id, type, payload } satisfies WorkerRequest);
    });
  }

  async init(): Promise<StorageDiagnostics> {
    const diag = await this.call<StorageDiagnostics>('INIT');
    this.initialized = true;
    return diag;
  }

  async getDiagnostics(): Promise<StorageDiagnostics> {
    if (!this.initialized) {
      return this.init();
    }
    return this.call<StorageDiagnostics>('GET_DIAGNOSTICS');
  }

  async query<T = Record<string, unknown>>(sql: string, bind?: unknown[]): Promise<T[]> {
    if (!this.initialized) await this.init();
    return this.call<T[]>('QUERY', { sql, bind });
  }

  async execTx(
    statements: Array<{ sql: string; bind?: unknown[] }>
  ): Promise<{ changes: number }> {
    if (!this.initialized) await this.init();
    return this.call<{ changes: number }>('EXEC_TX', { statements });
  }

  async saveBlob(params: {
    id: string;
    patientId: string;
    module: MediaBlob['module'];
    recordId: string | null;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    width: number | null;
    height: number | null;
    compressed: boolean;
    extraSql?: Array<{ sql: string; bind?: unknown[] }>;
  }): Promise<MediaBlob> {
    if (!this.initialized) await this.init();
    return this.call<MediaBlob>('SAVE_BLOB', params);
  }

  async readBlob(
    blobId: string,
    verifyChecksum = false
  ): Promise<{ blob: MediaBlob; bytes: Uint8Array; checksumValid: boolean }> {
    if (!this.initialized) await this.init();
    return this.call<{ blob: MediaBlob; bytes: Uint8Array; checksumValid: boolean }>(
      'READ_BLOB',
      { blobId, verifyChecksum }
    );
  }

  async deleteBlob(blobId: string): Promise<void> {
    if (!this.initialized) await this.init();
    await this.call('DELETE_BLOB', { blobId });
  }

  async deletePatientLgpd(patientId: string): Promise<{ deletedBlobs: number }> {
    if (!this.initialized) await this.init();
    return this.call<{ deletedBlobs: number }>('DELETE_PATIENT_LGPD', { patientId });
  }

  async exportBackupData(): Promise<BackupExportPayload> {
    if (!this.initialized) await this.init();
    return this.call<BackupExportPayload>('EXPORT_BACKUP_DATA');
  }

  async restoreBackupData(input: BackupRestoreInput): Promise<BackupRestoreResult> {
    if (!this.initialized) await this.init();
    return this.call<BackupRestoreResult>('RESTORE_BACKUP_DATA', input);
  }
}

export const dbClient = new SqliteWorkerBridge();

export function createId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${random}`;
}

// ============================================================================
// Configurações do Aplicativo
// ============================================================================

export async function getAppSettings(): Promise<Record<string, string>> {
  const rows = await dbClient.query<{ key: string; value: string }>(
    'SELECT key, value FROM app_settings'
  );
  const out: Record<string, string> = {};
  for (const r of rows) {
    out[r.key] = r.value;
  }
  return out;
}

export async function setAppSetting(key: string, value: string): Promise<void> {
  const now = new Date().toISOString();
  await dbClient.execTx([
    {
      sql: 'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
      bind: [key, value, now],
    },
  ]);
}

// ============================================================================
// Dashboard & Estatísticas Globais
// ============================================================================

export interface DashboardSummary {
  totalPatients: number;
  lgpdConsentedPatients: number;
  totalTrichoscopies: number;
  activeTreatments: number;
  upcomingFollowUps: Array<FollowUpRecord & { patient_name: string }>;
  recentPatients: Patient[];
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const [counts] = await dbClient.query<{
    total_patients: number;
    lgpd_consented: number;
    total_trichoscopies: number;
    active_treatments: number;
  }>(`
    SELECT
      (SELECT COUNT(*) FROM patients) AS total_patients,
      (SELECT COUNT(*) FROM patients WHERE lgpd_consent = 1) AS lgpd_consented,
      (SELECT COUNT(*) FROM trichoscopy_records) AS total_trichoscopies,
      (SELECT COUNT(*) FROM treatments WHERE status = 'Em Andamento') AS active_treatments
  `);

  const recentPatients = await dbClient.query<Patient>(
    'SELECT * FROM patients ORDER BY updated_at DESC LIMIT 6'
  );

  const upcomingFollowUps = await dbClient.query<FollowUpRecord & { patient_name: string }>(`
    SELECT f.*, p.full_name AS patient_name
    FROM follow_ups f
    INNER JOIN patients p ON p.id = f.patient_id
    WHERE f.next_visit_date IS NOT NULL AND f.next_visit_date != ''
    ORDER BY f.next_visit_date ASC
    LIMIT 6
  `);

  return {
    totalPatients: Number(counts?.total_patients ?? 0),
    lgpdConsentedPatients: Number(counts?.lgpd_consented ?? 0),
    totalTrichoscopies: Number(counts?.total_trichoscopies ?? 0),
    activeTreatments: Number(counts?.active_treatments ?? 0),
    upcomingFollowUps,
    recentPatients,
  };
}

// ============================================================================
// 1. Pacientes (Cadastro de Cliente)
// ============================================================================

export async function listPatients(search = ''): Promise<Patient[]> {
  const trimmed = search.trim();
  if (!trimmed) {
    return dbClient.query<Patient>('SELECT * FROM patients ORDER BY full_name COLLATE NOCASE ASC');
  }
  const like = `%${trimmed}%`;
  return dbClient.query<Patient>(
    `SELECT * FROM patients
     WHERE full_name LIKE ? OR COALESCE(cpf_masked, '') LIKE ? OR COALESCE(phone, '') LIKE ? OR COALESCE(email, '') LIKE ?
     ORDER BY full_name COLLATE NOCASE ASC`,
    [like, like, like, like]
  );
}

export async function savePatient(
  data: Omit<Patient, 'id' | 'created_at' | 'updated_at'> & { id?: string }
): Promise<Patient> {
  const now = new Date().toISOString();
  const id = data.id || createId('pat');
  const existing = data.id
    ? await dbClient.query<Patient>('SELECT created_at FROM patients WHERE id = ?', [data.id])
    : [];
  const createdAt = existing[0]?.created_at || now;
  const lgpdAt = data.lgpd_consent ? data.lgpd_consent_at || now : null;

  await dbClient.execTx([
    {
      sql: `INSERT OR REPLACE INTO patients (
        id, full_name, cpf_masked, birth_date, sex, phone, email, profession,
        address, emergency_contact, lgpd_consent, lgpd_consent_at,
        lgpd_consent_version, lgpd_image_consent, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        id,
        data.full_name.trim(),
        data.cpf_masked || null,
        data.birth_date || null,
        data.sex,
        data.phone || null,
        data.email || null,
        data.profession || null,
        data.address || null,
        data.emergency_contact || null,
        data.lgpd_consent ? 1 : 0,
        lgpdAt,
        data.lgpd_consent_version || '1.0',
        data.lgpd_image_consent ? 1 : 0,
        data.notes || null,
        createdAt,
        now,
      ],
    },
  ]);

  const [saved] = await dbClient.query<Patient>('SELECT * FROM patients WHERE id = ?', [id]);
  return saved;
}

export async function deletePatientWithLgpdErasure(
  patientId: string
): Promise<{ deletedBlobs: number }> {
  return dbClient.deletePatientLgpd(patientId);
}

// ============================================================================
// 2. Anamnese
// ============================================================================

export async function listAnamneses(patientId: string): Promise<Anamnesis[]> {
  return dbClient.query<Anamnesis>(
    'SELECT * FROM anamneses WHERE patient_id = ? ORDER BY recorded_at DESC, created_at DESC',
    [patientId]
  );
}

export async function saveAnamnesis(
  data: Omit<Anamnesis, 'id' | 'created_at' | 'updated_at'> & { id?: string }
): Promise<void> {
  const now = new Date().toISOString();
  const id = data.id || createId('anam');
  await dbClient.execTx([
    {
      sql: `INSERT OR REPLACE INTO anamneses (
        id, patient_id, recorded_at, chief_complaint, onset_duration, shedding_pattern,
        family_history, medications, allergies, hormonal_history, lifestyle_stress,
        hair_care_habits, clinical_notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        id,
        data.patient_id,
        data.recorded_at,
        data.chief_complaint,
        data.onset_duration || null,
        data.shedding_pattern || null,
        data.family_history || null,
        data.medications || null,
        data.allergies || null,
        data.hormonal_history || null,
        data.lifestyle_stress || null,
        data.hair_care_habits || null,
        data.clinical_notes || null,
        now,
        now,
      ],
    },
    {
      sql: 'UPDATE patients SET updated_at = ? WHERE id = ?',
      bind: [now, data.patient_id],
    },
  ]);
}

export async function deleteAnamnesis(id: string): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM anamneses WHERE id = ?', bind: [id] }]);
}

// ============================================================================
// 3. Tricoscopia (Módulo de Referência com Fotos/Vídeos em OPFS)
// ============================================================================

export async function listTrichoscopies(patientId: string): Promise<TrichoscopyRecord[]> {
  return dbClient.query<TrichoscopyRecord>(
    `SELECT t.*, b.filename, b.mime_type, b.size_bytes, b.sha256, b.opfs_path, b.width, b.height, b.compressed
     FROM trichoscopy_records t
     INNER JOIN media_blobs b ON b.id = t.blob_id
     WHERE t.patient_id = ?
     ORDER BY t.captured_at DESC, t.created_at DESC`,
    [patientId]
  );
}

export async function createTrichoscopyWithBlob(params: {
  patientId: string;
  capturedAt: string;
  scalpRegion: TrichoscopyRecord['scalp_region'];
  magnification: TrichoscopyRecord['magnification'];
  lightingMode: TrichoscopyRecord['lighting_mode'];
  findings: string[];
  follicularDensity: string;
  anisotrichosisPct: number | null;
  notes: string;
  file: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
    width: number | null;
    height: number | null;
    compressed: boolean;
  };
}): Promise<MediaBlob> {
  const blobId = createId('blob');
  const recordId = createId('trico');
  const now = new Date().toISOString();

  return dbClient.saveBlob({
    id: blobId,
    patientId: params.patientId,
    module: 'tricoscopia',
    recordId,
    filename: params.file.filename,
    mimeType: params.file.mimeType,
    bytes: params.file.bytes,
    width: params.file.width,
    height: params.file.height,
    compressed: params.file.compressed,
    extraSql: [
      {
        sql: `INSERT INTO trichoscopy_records (
          id, patient_id, blob_id, captured_at, scalp_region, magnification,
          lighting_mode, findings_json, follicular_density, anisotrichosis_pct, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          recordId,
          params.patientId,
          blobId,
          params.capturedAt,
          params.scalpRegion,
          params.magnification,
          params.lightingMode,
          JSON.stringify(params.findings),
          params.follicularDensity || null,
          params.anisotrichosisPct,
          params.notes || null,
          now,
        ],
      },
      {
        sql: 'UPDATE patients SET updated_at = ? WHERE id = ?',
        bind: [now, params.patientId],
      },
    ],
  });
}

export async function deleteTrichoscopy(recordId: string, blobId: string): Promise<void> {
  await dbClient.execTx([
    { sql: 'DELETE FROM trichoscopy_records WHERE id = ?', bind: [recordId] },
  ]);
  await dbClient.deleteBlob(blobId);
}

// ============================================================================
// 4. Diagnóstico
// ============================================================================

export async function listDiagnoses(patientId: string): Promise<DiagnosisRecord[]> {
  return dbClient.query<DiagnosisRecord>(
    'SELECT * FROM diagnoses WHERE patient_id = ? ORDER BY diagnosed_at DESC, created_at DESC',
    [patientId]
  );
}

export async function saveDiagnosis(
  data: Omit<DiagnosisRecord, 'id' | 'created_at'> & { id?: string }
): Promise<void> {
  const now = new Date().toISOString();
  const id = data.id || createId('diag');
  await dbClient.execTx([
    {
      sql: `INSERT OR REPLACE INTO diagnoses (
        id, patient_id, diagnosed_at, cid10_code, condition_name,
        classification_scale, severity, status, clinical_rationale, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        id,
        data.patient_id,
        data.diagnosed_at,
        data.cid10_code || null,
        data.condition_name,
        data.classification_scale || null,
        data.severity,
        data.status,
        data.clinical_rationale || null,
        now,
      ],
    },
    { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
  ]);
}

export async function deleteDiagnosis(id: string): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM diagnoses WHERE id = ?', bind: [id] }]);
}

// ============================================================================
// 5. Exames (com anexo opcional PDF/imagem em OPFS)
// ============================================================================

export async function listLabExams(patientId: string): Promise<LabExamRecord[]> {
  return dbClient.query<LabExamRecord>(
    `SELECT e.*, b.filename AS blob_filename, b.mime_type AS blob_mime_type, b.sha256 AS blob_sha256
     FROM lab_exams e
     LEFT JOIN media_blobs b ON b.id = e.blob_id
     WHERE e.patient_id = ?
     ORDER BY e.exam_date DESC, e.created_at DESC`,
    [patientId]
  );
}

export async function saveLabExam(
  data: Omit<LabExamRecord, 'id' | 'created_at' | 'blob_id'> & {
    attachment?: { filename: string; mimeType: string; bytes: Uint8Array };
  }
): Promise<void> {
  const now = new Date().toISOString();
  const examId = createId('exam');

  if (data.attachment) {
    const blobId = createId('blob');
    await dbClient.saveBlob({
      id: blobId,
      patientId: data.patient_id,
      module: 'exames',
      recordId: examId,
      filename: data.attachment.filename,
      mimeType: data.attachment.mimeType,
      bytes: data.attachment.bytes,
      width: null,
      height: null,
      compressed: false,
      extraSql: [
        {
          sql: `INSERT INTO lab_exams (
            id, patient_id, exam_date, exam_name, category, result_summary,
            reference_status, blob_id, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          bind: [
            examId,
            data.patient_id,
            data.exam_date,
            data.exam_name,
            data.category,
            data.result_summary,
            data.reference_status,
            blobId,
            data.notes || null,
            now,
          ],
        },
        { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
      ],
    });
    return;
  }

  await dbClient.execTx([
    {
      sql: `INSERT INTO lab_exams (
        id, patient_id, exam_date, exam_name, category, result_summary,
        reference_status, blob_id, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      bind: [
        examId,
        data.patient_id,
        data.exam_date,
        data.exam_name,
        data.category,
        data.result_summary,
        data.reference_status,
        data.notes || null,
        now,
      ],
    },
    { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
  ]);
}

export async function deleteLabExam(id: string, blobId: string | null): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM lab_exams WHERE id = ?', bind: [id] }]);
  if (blobId) {
    await dbClient.deleteBlob(blobId);
  }
}

// ============================================================================
// 6. Protocolos Reutilizáveis
// ============================================================================

export async function listProtocols(): Promise<ProtocolTemplate[]> {
  return dbClient.query<ProtocolTemplate>('SELECT * FROM protocols ORDER BY name COLLATE NOCASE ASC');
}

export async function saveProtocol(
  data: Omit<ProtocolTemplate, 'id' | 'created_at' | 'updated_at'> & { id?: string }
): Promise<void> {
  const now = new Date().toISOString();
  const id = data.id || createId('proto');
  await dbClient.execTx([
    {
      sql: `INSERT OR REPLACE INTO protocols (
        id, name, indication, duration_weeks, sessions_planned, modalities,
        home_care_summary, prescription_template_json, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        id,
        data.name,
        data.indication,
        data.duration_weeks,
        data.sessions_planned,
        data.modalities,
        data.home_care_summary,
        data.prescription_template_json || '[]',
        data.notes || null,
        now,
        now,
      ],
    },
  ]);
}

export async function deleteProtocol(id: string): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM protocols WHERE id = ?', bind: [id] }]);
}

export async function applyProtocolToPatient(params: {
  protocol: ProtocolTemplate;
  patientId: string;
  startDate: string;
  createPrescriptionDraft: boolean;
  prescriberName: string;
  prescriberRegistry: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const treatmentId = createId('treat');
  const start = new Date(`${params.startDate}T12:00:00`);
  const end = new Date(start.getTime() + params.protocol.duration_weeks * 7 * 86400000);
  const expectedEndDate = end.toISOString().slice(0, 10);

  const statements: Array<{ sql: string; bind?: unknown[] }> = [
    {
      sql: `INSERT INTO treatments (
        id, patient_id, protocol_id, title, modality, start_date, expected_end_date,
        sessions_planned, sessions_completed, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'Em Andamento', ?, ?, ?)`,
      bind: [
        treatmentId,
        params.patientId,
        params.protocol.id,
        params.protocol.name,
        params.protocol.modalities,
        params.startDate,
        expectedEndDate,
        params.protocol.sessions_planned,
        `Protocolo aplicado. Home care: ${params.protocol.home_care_summary}${params.protocol.notes ? `\nObs.: ${params.protocol.notes}` : ''}`,
        now,
        now,
      ],
    },
    { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, params.patientId] },
  ];

  if (params.createPrescriptionDraft) {
    let items: PrescriptionItem[] = [];
    try {
      items = JSON.parse(params.protocol.prescription_template_json || '[]');
    } catch {
      items = [];
    }
    if (items.length > 0) {
      statements.push({
        sql: `INSERT INTO prescriptions (
          id, patient_id, prescribed_at, prescriber_name, prescriber_registry,
          title, items_json, general_instructions, blob_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        bind: [
          createId('rx'),
          params.patientId,
          params.startDate,
          params.prescriberName,
          params.prescriberRegistry,
          `Prescrição — ${params.protocol.name}`,
          JSON.stringify(items),
          params.protocol.home_care_summary,
          now,
        ],
      });
    }
  }

  await dbClient.execTx(statements);
}

// ============================================================================
// 7. Tratamento
// ============================================================================

export async function listTreatments(patientId: string): Promise<TreatmentRecord[]> {
  return dbClient.query<TreatmentRecord>(
    'SELECT * FROM treatments WHERE patient_id = ? ORDER BY start_date DESC, created_at DESC',
    [patientId]
  );
}

export async function saveTreatment(
  data: Omit<TreatmentRecord, 'id' | 'created_at' | 'updated_at'> & { id?: string }
): Promise<void> {
  const now = new Date().toISOString();
  const id = data.id || createId('treat');
  await dbClient.execTx([
    {
      sql: `INSERT OR REPLACE INTO treatments (
        id, patient_id, protocol_id, title, modality, start_date, expected_end_date,
        sessions_planned, sessions_completed, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        id,
        data.patient_id,
        data.protocol_id || null,
        data.title,
        data.modality,
        data.start_date,
        data.expected_end_date || null,
        data.sessions_planned,
        data.sessions_completed,
        data.status,
        data.notes || null,
        now,
        now,
      ],
    },
    { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
  ]);
}

export async function incrementTreatmentSession(
  id: string,
  patientId: string,
  nextCount: number,
  status: TreatmentRecord['status']
): Promise<void> {
  const now = new Date().toISOString();
  await dbClient.execTx([
    {
      sql: 'UPDATE treatments SET sessions_completed = ?, status = ?, updated_at = ? WHERE id = ?',
      bind: [nextCount, status, now, id],
    },
    { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, patientId] },
  ]);
}

export async function deleteTreatment(id: string): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM treatments WHERE id = ?', bind: [id] }]);
}

// ============================================================================
// 8. Prescrição (com anexo digitalizado opcional em OPFS)
// ============================================================================

export async function listPrescriptions(patientId: string): Promise<PrescriptionRecord[]> {
  return dbClient.query<PrescriptionRecord>(
    `SELECT p.*, b.filename AS blob_filename, b.mime_type AS blob_mime_type
     FROM prescriptions p
     LEFT JOIN media_blobs b ON b.id = p.blob_id
     WHERE p.patient_id = ?
     ORDER BY p.prescribed_at DESC, p.created_at DESC`,
    [patientId]
  );
}

export async function savePrescription(
  data: Omit<PrescriptionRecord, 'id' | 'created_at' | 'blob_id'> & {
    attachment?: { filename: string; mimeType: string; bytes: Uint8Array };
  }
): Promise<void> {
  const now = new Date().toISOString();
  const rxId = createId('rx');

  if (data.attachment) {
    const blobId = createId('blob');
    await dbClient.saveBlob({
      id: blobId,
      patientId: data.patient_id,
      module: 'prescricao',
      recordId: rxId,
      filename: data.attachment.filename,
      mimeType: data.attachment.mimeType,
      bytes: data.attachment.bytes,
      width: null,
      height: null,
      compressed: false,
      extraSql: [
        {
          sql: `INSERT INTO prescriptions (
            id, patient_id, prescribed_at, prescriber_name, prescriber_registry,
            title, items_json, general_instructions, blob_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          bind: [
            rxId,
            data.patient_id,
            data.prescribed_at,
            data.prescriber_name,
            data.prescriber_registry,
            data.title,
            data.items_json,
            data.general_instructions || null,
            blobId,
            now,
          ],
        },
        { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
      ],
    });
    return;
  }

  await dbClient.execTx([
    {
      sql: `INSERT INTO prescriptions (
        id, patient_id, prescribed_at, prescriber_name, prescriber_registry,
        title, items_json, general_instructions, blob_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      bind: [
        rxId,
        data.patient_id,
        data.prescribed_at,
        data.prescriber_name,
        data.prescriber_registry,
        data.title,
        data.items_json,
        data.general_instructions || null,
        now,
      ],
    },
    { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
  ]);
}

export async function deletePrescription(id: string, blobId: string | null): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM prescriptions WHERE id = ?', bind: [id] }]);
  if (blobId) await dbClient.deleteBlob(blobId);
}

// ============================================================================
// 9. Retorno
// ============================================================================

export async function listFollowUps(patientId: string): Promise<FollowUpRecord[]> {
  return dbClient.query<FollowUpRecord>(
    'SELECT * FROM follow_ups WHERE patient_id = ? ORDER BY visit_date DESC, created_at DESC',
    [patientId]
  );
}

export async function saveFollowUp(
  data: Omit<FollowUpRecord, 'id' | 'created_at'>
): Promise<void> {
  const now = new Date().toISOString();
  await dbClient.execTx([
    {
      sql: `INSERT INTO follow_ups (
        id, patient_id, visit_date, next_visit_date, adherence,
        clinical_evolution, shedding_feedback, adjustments, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        createId('ret'),
        data.patient_id,
        data.visit_date,
        data.next_visit_date || null,
        data.adherence,
        data.clinical_evolution,
        data.shedding_feedback || null,
        data.adjustments || null,
        now,
      ],
    },
    { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
  ]);
}

export async function deleteFollowUp(id: string): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM follow_ups WHERE id = ?', bind: [id] }]);
}

// ============================================================================
// 10. Documentos (Termos LGPD, Relatórios e Anexos em OPFS)
// ============================================================================

export async function listClinicalDocuments(
  patientId: string
): Promise<ClinicalDocumentRecord[]> {
  return dbClient.query<ClinicalDocumentRecord>(
    `SELECT d.*, b.filename AS blob_filename, b.mime_type AS blob_mime_type,
            b.size_bytes AS blob_size_bytes, b.sha256 AS blob_sha256
     FROM clinical_documents d
     LEFT JOIN media_blobs b ON b.id = d.blob_id
     WHERE d.patient_id = ?
     ORDER BY d.doc_date DESC, d.created_at DESC`,
    [patientId]
  );
}

export async function saveClinicalDocument(
  data: Omit<ClinicalDocumentRecord, 'id' | 'created_at' | 'blob_id'> & {
    attachment?: { filename: string; mimeType: string; bytes: Uint8Array };
  }
): Promise<void> {
  const now = new Date().toISOString();
  const docId = createId('doc');

  if (data.attachment) {
    const blobId = createId('blob');
    await dbClient.saveBlob({
      id: blobId,
      patientId: data.patient_id,
      module: 'documentos',
      recordId: docId,
      filename: data.attachment.filename,
      mimeType: data.attachment.mimeType,
      bytes: data.attachment.bytes,
      width: null,
      height: null,
      compressed: false,
      extraSql: [
        {
          sql: `INSERT INTO clinical_documents (
            id, patient_id, doc_date, doc_type, title, content_text, blob_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          bind: [
            docId,
            data.patient_id,
            data.doc_date,
            data.doc_type,
            data.title,
            data.content_text || null,
            blobId,
            now,
          ],
        },
        { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
      ],
    });
    return;
  }

  await dbClient.execTx([
    {
      sql: `INSERT INTO clinical_documents (
        id, patient_id, doc_date, doc_type, title, content_text, blob_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
      bind: [
        docId,
        data.patient_id,
        data.doc_date,
        data.doc_type,
        data.title,
        data.content_text || null,
        now,
      ],
    },
    { sql: 'UPDATE patients SET updated_at = ? WHERE id = ?', bind: [now, data.patient_id] },
  ]);
}

export async function deleteClinicalDocument(id: string, blobId: string | null): Promise<void> {
  await dbClient.execTx([{ sql: 'DELETE FROM clinical_documents WHERE id = ?', bind: [id] }]);
  if (blobId) await dbClient.deleteBlob(blobId);
}

// ============================================================================
// 11 & 12. Resumo Consolidado & Histórico Cronológico por Paciente
// ============================================================================

export async function getPatientClinicalBundle(patientId: string) {
  const [
    [patient],
    anamneses,
    trichoscopies,
    diagnoses,
    exams,
    treatments,
    prescriptions,
    followUps,
    documents,
  ] = await Promise.all([
    dbClient.query<Patient>('SELECT * FROM patients WHERE id = ?', [patientId]),
    listAnamneses(patientId),
    listTrichoscopies(patientId),
    listDiagnoses(patientId),
    listLabExams(patientId),
    listTreatments(patientId),
    listPrescriptions(patientId),
    listFollowUps(patientId),
    listClinicalDocuments(patientId),
  ]);

  const timeline: TimelineEvent[] = [];

  if (patient) {
    timeline.push({
      id: `pat-${patient.id}`,
      date: patient.created_at.slice(0, 10),
      category: 'Cadastro',
      title: 'Prontuário criado',
      summary: patient.lgpd_consent
        ? `Consentimento LGPD v${patient.lgpd_consent_version} registrado.`
        : 'Cadastro inicial (consentimento LGPD pendente).',
    });
  }

  for (const a of anamneses) {
    timeline.push({
      id: a.id,
      date: a.recorded_at,
      category: 'Anamnese',
      title: a.chief_complaint,
      summary: [a.onset_duration, a.shedding_pattern].filter(Boolean).join(' · ') || 'Anamnese clínica registrada',
    });
  }

  for (const t of trichoscopies) {
    let findings: string[] = [];
    try {
      findings = JSON.parse(t.findings_json || '[]');
    } catch {
      findings = [];
    }
    timeline.push({
      id: t.id,
      date: t.captured_at.slice(0, 10),
      category: 'Tricoscopia',
      title: `${t.scalp_region} · ${t.magnification} (${t.lighting_mode})`,
      summary:
        findings.length > 0
          ? findings.join(', ')
          : t.notes || 'Imagem tricoscópica arquivada em OPFS',
      blobId: t.blob_id,
      mimeType: t.mime_type,
    });
  }

  for (const d of diagnoses) {
    timeline.push({
      id: d.id,
      date: d.diagnosed_at,
      category: 'Diagnóstico',
      title: `${d.condition_name}${d.cid10_code ? ` (${d.cid10_code})` : ''}`,
      summary: `${d.severity} · ${d.status}${d.classification_scale ? ` · ${d.classification_scale}` : ''}`,
    });
  }

  for (const e of exams) {
    timeline.push({
      id: e.id,
      date: e.exam_date,
      category: 'Exame',
      title: `${e.exam_name} (${e.category})`,
      summary: `${e.reference_status} — ${e.result_summary}`,
      blobId: e.blob_id,
      mimeType: e.blob_mime_type,
    });
  }

  for (const tr of treatments) {
    timeline.push({
      id: tr.id,
      date: tr.start_date,
      category: 'Tratamento',
      title: tr.title,
      summary: `${tr.status} · ${tr.sessions_completed}/${tr.sessions_planned} sessões · ${tr.modality}`,
    });
  }

  for (const rx of prescriptions) {
    let count = 0;
    try {
      count = JSON.parse(rx.items_json || '[]').length;
    } catch {
      count = 0;
    }
    timeline.push({
      id: rx.id,
      date: rx.prescribed_at,
      category: 'Prescrição',
      title: rx.title,
      summary: `${count} item(ns) prescrito(s) por ${rx.prescriber_name}`,
      blobId: rx.blob_id,
      mimeType: rx.blob_mime_type,
    });
  }

  for (const f of followUps) {
    timeline.push({
      id: f.id,
      date: f.visit_date,
      category: 'Retorno',
      title: `Retorno clínico — ${f.clinical_evolution}`,
      summary: `Adesão: ${f.adherence}${f.next_visit_date ? ` · Próximo retorno: ${f.next_visit_date}` : ''}`,
    });
  }

  for (const doc of documents) {
    timeline.push({
      id: doc.id,
      date: doc.doc_date,
      category: 'Documento',
      title: `${doc.doc_type}: ${doc.title}`,
      summary: doc.blob_filename ? `Arquivo anexado: ${doc.blob_filename}` : doc.content_text?.slice(0, 110) || 'Documento registrado',
      blobId: doc.blob_id,
      mimeType: doc.blob_mime_type,
    });
  }

  timeline.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  return {
    patient,
    anamneses,
    trichoscopies,
    diagnoses,
    exams,
    treatments,
    prescriptions,
    followUps,
    documents,
    timeline,
  };
}
