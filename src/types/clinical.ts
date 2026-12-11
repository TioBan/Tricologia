/**
 * Modelos de domínio clínico e protocolos de persistência offline-first do Tressia Medical.
 * Todas as entidades clínicas pertencem a um paciente via patient_id (FK com ON DELETE CASCADE).
 */

export type ModuleKey =
  | 'dashboard'
  | 'pacientes'
  | 'anamnese'
  | 'tricoscopia'
  | 'diagnostico'
  | 'exames'
  | 'tratamento'
  | 'prescricao'
  | 'retorno'
  | 'protocolos'
  | 'documentos'
  | 'resumo'
  | 'historico'
  | 'notificacoes'
  | 'backup';

export type SqliteBackendType = 'opfs-sahpool' | 'opfs' | 'memory-fallback';
export type BlobBackendType = 'opfs' | 'memory-fallback';

export interface StorageDiagnostics {
  sqliteVersion: string;
  sqliteBackend: SqliteBackendType;
  blobBackend: BlobBackendType;
  persistent: boolean;
  foreignKeysEnabled: boolean;
  schemaVersion: number;
  crossOriginIsolated: boolean;
  opfsSupported: boolean;
  fallbackReason?: string;
  databaseBytesEstimate: number;
  blobsCount: number;
  blobsTotalBytes: number;
  lastBackupAt: string | null;
  backupReminderDays: number;
}

export interface Patient {
  id: string;
  full_name: string;
  cpf_masked: string | null;
  birth_date: string | null;
  sex: 'F' | 'M' | 'Outro' | 'Não informado';
  phone: string | null;
  email: string | null;
  profession: string | null;
  address: string | null;
  emergency_contact: string | null;
  lgpd_consent: number; // 0 ou 1
  lgpd_consent_at: string | null;
  lgpd_consent_version: string;
  lgpd_image_consent: number; // 0 ou 1
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Anamnesis {
  id: string;
  patient_id: string;
  recorded_at: string;
  chief_complaint: string;
  onset_duration: string | null;
  shedding_pattern: string | null;
  family_history: string | null;
  medications: string | null;
  allergies: string | null;
  hormonal_history: string | null;
  lifestyle_stress: string | null;
  hair_care_habits: string | null;
  clinical_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface MediaBlob {
  id: string;
  patient_id: string;
  module: 'tricoscopia' | 'exames' | 'prescricao' | 'documentos';
  record_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  opfs_path: string;
  width: number | null;
  height: number | null;
  compressed: number; // 0 ou 1
  created_at: string;
}

export interface TrichoscopyRecord {
  id: string;
  patient_id: string;
  blob_id: string;
  captured_at: string;
  scalp_region:
    | 'Frontal'
    | 'Linha Frontal'
    | 'Vértice / Coroa'
    | 'Parietal'
    | 'Temporal Esquerda'
    | 'Temporal Direita'
    | 'Occipital'
    | 'Panorâmica';
  magnification: 'Macro (1x)' | '20x' | '50x' | '70x' | '200x';
  lighting_mode: 'Polarizada' | 'Não Polarizada' | 'Imersão';
  findings_json: string; // JSON array de achados tricoscópicos
  follicular_density: string | null;
  anisotrichosis_pct: number | null;
  notes: string | null;
  created_at: string;
  // Campos derivados por JOIN com media_blobs
  filename?: string;
  mime_type?: string;
  size_bytes?: number;
  sha256?: string;
  opfs_path?: string;
  width?: number | null;
  height?: number | null;
  compressed?: number;
}

export interface DiagnosisRecord {
  id: string;
  patient_id: string;
  diagnosed_at: string;
  cid10_code: string | null;
  condition_name: string;
  classification_scale: string | null;
  severity: 'Leve' | 'Moderada' | 'Avançada' | 'Em Remissão';
  status: 'Ativo' | 'Em Investigação' | 'Resolvido';
  clinical_rationale: string | null;
  created_at: string;
}

export interface LabExamRecord {
  id: string;
  patient_id: string;
  exam_date: string;
  exam_name: string;
  category: 'Laboratorial' | 'Biópsia' | 'Imagem' | 'Tricograma' | 'Outro';
  result_summary: string;
  reference_status: 'Normal' | 'Alterado' | 'Pendente';
  blob_id: string | null;
  notes: string | null;
  created_at: string;
  blob_filename?: string | null;
  blob_mime_type?: string | null;
  blob_sha256?: string | null;
}

export interface ProtocolTemplate {
  id: string;
  name: string;
  indication: string;
  duration_weeks: number;
  sessions_planned: number;
  modalities: string;
  home_care_summary: string;
  prescription_template_json: string; // JSON array de PrescriptionItem
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TreatmentRecord {
  id: string;
  patient_id: string;
  protocol_id: string | null;
  title: string;
  modality: string;
  start_date: string;
  expected_end_date: string | null;
  sessions_planned: number;
  sessions_completed: number;
  status: 'Em Andamento' | 'Planejado' | 'Concluído' | 'Pausado';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PrescriptionItem {
  substance: string;
  concentration: string;
  vehicle: string;
  posology: string;
  duration: string;
}

export interface PrescriptionRecord {
  id: string;
  patient_id: string;
  prescribed_at: string;
  prescriber_name: string;
  prescriber_registry: string;
  title: string;
  items_json: string; // JSON array de PrescriptionItem
  general_instructions: string | null;
  blob_id: string | null;
  created_at: string;
  blob_filename?: string | null;
  blob_mime_type?: string | null;
}

export interface FollowUpRecord {
  id: string;
  patient_id: string;
  visit_date: string;
  next_visit_date: string | null;
  adherence: 'Alta' | 'Moderada' | 'Baixa';
  clinical_evolution: 'Melhora Expressiva' | 'Melhora Parcial' | 'Estável' | 'Piora';
  shedding_feedback: string | null;
  adjustments: string | null;
  created_at: string;
}

export interface ClinicalDocumentRecord {
  id: string;
  patient_id: string;
  doc_date: string;
  doc_type:
    | 'Termo LGPD'
    | 'Autorização de Imagem'
    | 'Relatório Clínico'
    | 'Declaração'
    | 'Anexo Externo';
  title: string;
  content_text: string | null;
  blob_id: string | null;
  created_at: string;
  blob_filename?: string | null;
  blob_mime_type?: string | null;
  blob_size_bytes?: number | null;
  blob_sha256?: string | null;
}

export interface TimelineEvent {
  id: string;
  date: string;
  category:
    | 'Cadastro'
    | 'Anamnese'
    | 'Tricoscopia'
    | 'Diagnóstico'
    | 'Exame'
    | 'Tratamento'
    | 'Prescrição'
    | 'Retorno'
    | 'Documento';
  title: string;
  summary: string;
  blobId?: string | null;
  mimeType?: string | null;
}

export interface BackupEnvelope {
  format: 'trichoclin-encrypted-backup';
  formatVersion: 1;
  appVersion: string;
  schemaVersion: number;
  createdAt: string;
  encryption: {
    kdf: 'PBKDF2-SHA256';
    iterations: number;
    cipher: 'AES-256-GCM';
    saltB64: string;
    ivB64: string;
  };
  payloadSha256: string;
  payloadBytes: number;
}

export interface BackupManifestFileEntry {
  path: string;
  sizeBytes: number;
  sha256: string;
  mimeType: string;
  blobId?: string;
  patientId?: string;
}

export interface BackupManifest {
  app: 'Tressia Medical' | 'TrichoClin';
  formatVersion: 1;
  schemaVersion: number;
  exportedAt: string;
  tableCounts: Record<string, number>;
  databaseJsonSha256: string;
  databaseSqlSha256: string;
  blobs: BackupManifestFileEntry[];
}

export interface BackupExportPayload {
  schemaVersion: number;
  exportedAt: string;
  tables: Record<string, Record<string, unknown>[]>;
  sqlDump: string;
  blobs: Array<{
    blobId: string;
    patientId: string;
    opfsPath: string;
    mimeType: string;
    sha256: string;
    bytes: Uint8Array;
  }>;
}

export interface BackupRestoreInput {
  mode: 'replace' | 'merge';
  schemaVersion: number;
  tables: Record<string, Record<string, unknown>[]>;
  blobs: Array<{
    blobId: string;
    patientId: string;
    opfsPath: string;
    sha256: string;
    bytes: Uint8Array;
  }>;
}

export interface BackupRestoreResult {
  mode: 'replace' | 'merge';
  patientsRestored: number;
  totalRowsRestored: number;
  blobsRestored: number;
  foreignKeyCheckPassed: boolean;
}

export type NotificationCategory = 'Retorno' | 'Backup' | 'LGPD' | 'Exame' | 'Lembrete';
export type NotificationSeverity = 'info' | 'warning' | 'critical';

export interface CustomNotificationRecord {
  id: string;
  patient_id: string | null;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  due_date: string | null;
  target_module: ModuleKey;
  is_read: number;
  created_at: string;
  patient_name?: string | null;
}

export interface ClinicalNotificationItem {
  id: string;
  source: 'auto' | 'custom';
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  date: string;
  isRead: boolean;
  patientId: string | null;
  patientName: string | null;
  targetModule: ModuleKey;
}
