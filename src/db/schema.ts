/**
 * Esquema relacional SQLite do TrichoClin (Schema Version 1).
 *
 * Decisão arquitetural de segurança e integridade:
 * - PRAGMA foreign_keys = ON é habilitado em toda abertura de conexão.
 * - Todo registro clínico referencia patients(id) com ON DELETE CASCADE para garantir
 *   integridade referencial e exclusão integral conforme LGPD (Art. 18, VI).
 * - Blobs (fotos, vídeos, PDFs, prescrições digitalizadas) residem como arquivos
 *   em OPFS (/trichoclin/blobs/<patient_id>/<blob_id>.<ext>) e são indexados na
 *   tabela media_blobs com checksum SHA-256 para validação de integridade no backup.
 */

export const CURRENT_SCHEMA_VERSION = 2;

/**
 * Ordem topológica das tabelas para exportação, limpeza e restauração transacional
 * respeitando dependências de chave estrangeira.
 */
export const TABLE_INSERT_ORDER = [
  'app_settings',
  'protocols',
  'patients',
  'media_blobs',
  'anamneses',
  'trichoscopy_records',
  'diagnoses',
  'lab_exams',
  'treatments',
  'prescriptions',
  'follow_ups',
  'clinical_documents',
  'clinical_notifications',
] as const;

export const TABLE_DELETE_ORDER = [...TABLE_INSERT_ORDER].reverse();

export const SCHEMA_DDL_STATEMENTS: string[] = [
  `PRAGMA foreign_keys = ON;`,

  `CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS patients (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    cpf_masked TEXT,
    birth_date TEXT,
    sex TEXT NOT NULL DEFAULT 'Não informado',
    phone TEXT,
    email TEXT,
    profession TEXT,
    address TEXT,
    emergency_contact TEXT,
    lgpd_consent INTEGER NOT NULL DEFAULT 0 CHECK (lgpd_consent IN (0, 1)),
    lgpd_consent_at TEXT,
    lgpd_consent_version TEXT NOT NULL DEFAULT '1.0',
    lgpd_image_consent INTEGER NOT NULL DEFAULT 0 CHECK (lgpd_image_consent IN (0, 1)),
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(full_name COLLATE NOCASE);`,
  `CREATE INDEX IF NOT EXISTS idx_patients_updated ON patients(updated_at DESC);`,

  `CREATE TABLE IF NOT EXISTS media_blobs (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    module TEXT NOT NULL CHECK (module IN ('tricoscopia', 'exames', 'prescricao', 'documentos')),
    record_id TEXT,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
    sha256 TEXT NOT NULL,
    opfs_path TEXT NOT NULL UNIQUE,
    width INTEGER,
    height INTEGER,
    compressed INTEGER NOT NULL DEFAULT 0 CHECK (compressed IN (0, 1)),
    created_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_media_blobs_patient ON media_blobs(patient_id, module);`,
  `CREATE INDEX IF NOT EXISTS idx_media_blobs_sha256 ON media_blobs(sha256);`,

  `CREATE TABLE IF NOT EXISTS anamneses (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    recorded_at TEXT NOT NULL,
    chief_complaint TEXT NOT NULL,
    onset_duration TEXT,
    shedding_pattern TEXT,
    family_history TEXT,
    medications TEXT,
    allergies TEXT,
    hormonal_history TEXT,
    lifestyle_stress TEXT,
    hair_care_habits TEXT,
    clinical_notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_anamneses_patient_date ON anamneses(patient_id, recorded_at DESC);`,

  `CREATE TABLE IF NOT EXISTS trichoscopy_records (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    blob_id TEXT NOT NULL REFERENCES media_blobs(id) ON DELETE CASCADE,
    captured_at TEXT NOT NULL,
    scalp_region TEXT NOT NULL,
    magnification TEXT NOT NULL DEFAULT '50x',
    lighting_mode TEXT NOT NULL DEFAULT 'Polarizada',
    findings_json TEXT NOT NULL DEFAULT '[]',
    follicular_density TEXT,
    anisotrichosis_pct REAL,
    notes TEXT,
    created_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_trichoscopy_patient_date ON trichoscopy_records(patient_id, captured_at DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_trichoscopy_region ON trichoscopy_records(patient_id, scalp_region);`,

  `CREATE TABLE IF NOT EXISTS diagnoses (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    diagnosed_at TEXT NOT NULL,
    cid10_code TEXT,
    condition_name TEXT NOT NULL,
    classification_scale TEXT,
    severity TEXT NOT NULL DEFAULT 'Moderada',
    status TEXT NOT NULL DEFAULT 'Ativo',
    clinical_rationale TEXT,
    created_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_diagnoses_patient_date ON diagnoses(patient_id, diagnosed_at DESC);`,

  `CREATE TABLE IF NOT EXISTS lab_exams (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    exam_date TEXT NOT NULL,
    exam_name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Laboratorial',
    result_summary TEXT NOT NULL,
    reference_status TEXT NOT NULL DEFAULT 'Normal',
    blob_id TEXT REFERENCES media_blobs(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_lab_exams_patient_date ON lab_exams(patient_id, exam_date DESC);`,

  `CREATE TABLE IF NOT EXISTS protocols (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    indication TEXT NOT NULL,
    duration_weeks INTEGER NOT NULL DEFAULT 12,
    sessions_planned INTEGER NOT NULL DEFAULT 6,
    modalities TEXT NOT NULL,
    home_care_summary TEXT NOT NULL,
    prescription_template_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,

  `CREATE TABLE IF NOT EXISTS treatments (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    protocol_id TEXT REFERENCES protocols(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    modality TEXT NOT NULL,
    start_date TEXT NOT NULL,
    expected_end_date TEXT,
    sessions_planned INTEGER NOT NULL DEFAULT 1,
    sessions_completed INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Em Andamento',
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_treatments_patient_date ON treatments(patient_id, start_date DESC);`,

  `CREATE TABLE IF NOT EXISTS prescriptions (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    prescribed_at TEXT NOT NULL,
    prescriber_name TEXT NOT NULL,
    prescriber_registry TEXT NOT NULL,
    title TEXT NOT NULL,
    items_json TEXT NOT NULL DEFAULT '[]',
    general_instructions TEXT,
    blob_id TEXT REFERENCES media_blobs(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_prescriptions_patient_date ON prescriptions(patient_id, prescribed_at DESC);`,

  `CREATE TABLE IF NOT EXISTS follow_ups (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    visit_date TEXT NOT NULL,
    next_visit_date TEXT,
    adherence TEXT NOT NULL DEFAULT 'Alta',
    clinical_evolution TEXT NOT NULL DEFAULT 'Estável',
    shedding_feedback TEXT,
    adjustments TEXT,
    created_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_follow_ups_patient_date ON follow_ups(patient_id, visit_date DESC);`,

  `CREATE TABLE IF NOT EXISTS clinical_documents (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    doc_date TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    title TEXT NOT NULL,
    content_text TEXT,
    blob_id TEXT REFERENCES media_blobs(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_clinical_documents_patient_date ON clinical_documents(patient_id, doc_date DESC);`,

  `CREATE TABLE IF NOT EXISTS clinical_notifications (
    id TEXT PRIMARY KEY,
    patient_id TEXT REFERENCES patients(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('Retorno', 'Backup', 'LGPD', 'Exame', 'Lembrete')),
    severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    due_date TEXT,
    target_module TEXT NOT NULL DEFAULT 'dashboard',
    is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
    created_at TEXT NOT NULL
  );`,

  `CREATE INDEX IF NOT EXISTS idx_clinical_notifications_read_date ON clinical_notifications(is_read, due_date ASC, created_at DESC);`,
];

/**
 * Protocolos clínicos reutilizáveis padrão (modelos terapêuticos de referência —
 * não representam dados de pacientes). Inseridos apenas na primeira inicialização.
 */
export const DEFAULT_PROTOCOL_SEEDS = [
  {
    id: 'proto-aag-f-inicial',
    name: 'AAG Feminina — Fase Inicial (Ludwig I / Sinclair 2)',
    indication: 'Alopecia Androgenética Feminina inicial com anisotricose > 20%',
    duration_weeks: 24,
    sessions_planned: 6,
    modalities: 'LEDterapia 660nm + Microagulhamento 0,5mm mensal + Drug Delivery',
    home_care_summary: 'Loção tópica vasodilatadora + shampoo suave antioleosidade + suplementação guiada por exames.',
    prescription_template_json: JSON.stringify([
      {
        substance: 'Minoxidil Base',
        concentration: '5%',
        vehicle: 'Loção capilar hidroalcoólica qsp 60 mL',
        posology: 'Aplicar 1 mL no couro cabeludo seco à noite',
        duration: 'Uso contínuo — reavaliação em 90 dias',
      },
      {
        substance: 'Cafeína + Niacinamida',
        concentration: '2% / 2%',
        vehicle: 'Sérum aquoso capilar qsp 50 mL',
        posology: 'Aplicar 10 gotas pela manhã nas áreas de rarefação',
        duration: '90 dias',
      },
    ]),
    notes: 'Registrar tricoscopia comparativa em Vértice e Linha Frontal no D0, D90 e D180.',
  },
  {
    id: 'proto-efluvio-telogeno',
    name: 'Eflúvio Telógeno Agudo / Pós-Estresse',
    indication: 'Queda difusa aguda com teste de tração positivo e pontos vazios',
    duration_weeks: 12,
    sessions_planned: 4,
    modalities: 'Fotobiomodulação (LED vermelho + infravermelho) + Alta Frequência',
    home_care_summary: 'Higienização regular do couro cabeludo, correção de ferritina/vitamina D e tônico antiqueda.',
    prescription_template_json: JSON.stringify([
      {
        substance: 'Capilia Longa + Auxina Tricógena',
        concentration: '1% / 12%',
        vehicle: 'Tônico capilar sem álcool qsp 60 mL',
        posology: 'Aplicar 15 gotas no couro cabeludo 1x ao dia com massagem suave',
        duration: '90 dias',
      },
    ]),
    notes: 'Solicitar painel laboratorial (Ferritina, TSH, T4L, Vitamina D, B12, Zinco, Hemograma).',
  },
  {
    id: 'proto-dermatite-seborreica',
    name: 'Controle de Dermatite Seborreica e Inflamação Perifolicular',
    indication: 'Descamação perifolicular oleosa, eritema e prurido à tricoscopia',
    duration_weeks: 8,
    sessions_planned: 4,
    modalities: 'Peeling capilar enzimático + Ozonioterapia / Vapor de ozônio + LED azul/vermelho',
    home_care_summary: 'Intercalar shampoo antifúngico 2x/semana com shampoo equilibrante de uso frequente.',
    prescription_template_json: JSON.stringify([
      {
        substance: 'Cetoconazol + Ácido Salicílico',
        concentration: '2% / 1,5%',
        vehicle: 'Shampoo terapêutico qsp 120 mL',
        posology: 'Aplicar no couro cabeludo úmido, aguardar 5 minutos e enxaguar (2x/semana)',
        duration: '30 dias, depois manutenção quinzenal',
      },
    ]),
    notes: 'Evitar óleos vegetais oclusivos no couro cabeludo durante fase inflamatória.',
  },
];

export function escapeSqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
  if (typeof val === 'boolean') return val ? '1' : '0';
  return `'${String(val).replace(/'/g, "''")}'`;
}
