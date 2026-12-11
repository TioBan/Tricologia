/// <reference lib="webworker" />
/**
 * Web Worker dedicado de persistência do Tressia Medical.
 *
 * Por que um Web Worker?
 * - O backend OPFS do SQLite WASM utiliza FileSystemSyncAccessHandle (API síncrona),
 *   que os navegadores restringem exclusivamente a Dedicated Web Workers.
 * - Mantém toda I/O SQLite, cálculo de SHA-256 e leitura/escrita de blobs fora da
 *   thread principal (UI fluida mesmo durante captura clínica ou backup ZIP).
 *
 * Cascata de backends SQLite WASM (sem usar IndexedDB como persistência primária):
 * 1. OPFS SAH Pool (`installOpfsSAHPoolVfs`): persistente em OPFS, NÃO exige headers
 *    COOP/COEP (funciona em PWA standalone e em contextos embarcados).
 * 2. OPFS VFS padrão (`OpfsDb`): usado se SAH Pool falhar e crossOriginIsolated estiver ativo.
 * 3. Memória (`:memory:`): fallback conservador apenas quando o navegador bloqueia OPFS,
 *    sinalizando persistent=false para a interface alertar o profissional.
 */

import sqlite3InitModule, { type Database, type SqlValue } from '@sqlite.org/sqlite-wasm';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_PROTOCOL_SEEDS,
  SCHEMA_DDL_STATEMENTS,
  TABLE_DELETE_ORDER,
  TABLE_INSERT_ORDER,
  escapeSqlLiteral,
} from '../db/schema';
import type {
  BackupExportPayload,
  BackupRestoreInput,
  BackupRestoreResult,
  MediaBlob,
  SqliteBackendType,
  StorageDiagnostics,
} from '../types/clinical';
import {
  OpfsBlobStore,
  buildBlobOpfsPath,
  extensionFromMimeOrName,
  sha256Hex,
} from './opfsBlobs';

export interface WorkerRequest {
  id: number;
  type:
    | 'INIT'
    | 'GET_DIAGNOSTICS'
    | 'QUERY'
    | 'EXEC_TX'
    | 'SAVE_BLOB'
    | 'READ_BLOB'
    | 'DELETE_BLOB'
    | 'DELETE_PATIENT_LGPD'
    | 'EXPORT_BACKUP_DATA'
    | 'RESTORE_BACKUP_DATA';
  payload?: unknown;
}

export interface WorkerResponse {
  id: number;
  ok: boolean;
  data?: unknown;
  error?: string;
}

let db: Database | null = null;
let sqliteVersion = 'desconhecida';
let sqliteBackend: SqliteBackendType = 'memory-fallback';
let sqliteFallbackReason: string | undefined;
let initPromise: Promise<StorageDiagnostics> | null = null;

const blobStore = new OpfsBlobStore();

function requireDb(): Database {
  if (!db) {
    throw new Error('Banco SQLite WASM não inicializado.');
  }
  return db;
}

function runInTransaction<T>(database: Database, fn: () => T): T {
  database.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    database.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      database.exec('ROLLBACK;');
    } catch {
      // ignora erro secundário de rollback
    }
    throw err;
  }
}

async function initializeEngine(): Promise<StorageDiagnostics> {
  if (db) {
    return collectDiagnostics();
  }

  await blobStore.init();

  const sqlite3 = await sqlite3InitModule();

  sqliteVersion = sqlite3.version.libVersion;

  // Tentativa 1: OPFS SAH Pool VFS (preferencial — persistência OPFS sem exigir COOP/COEP)
  try {
    if (typeof sqlite3.installOpfsSAHPoolVfs === 'function') {
      const poolUtil = await sqlite3.installOpfsSAHPoolVfs({
        directory: '/trichoclin-sqlite-vfs',
        name: 'trichoclin-opfs-sahpool',
        initialCapacity: 6,
        preserveOnInitFailure: true,
      });
      db = new poolUtil.OpfsSAHPoolDb('/trichoclin.sqlite3');
      sqliteBackend = 'opfs-sahpool';
    }
  } catch (err) {
    sqliteFallbackReason = `OPFS SAH Pool indisponível: ${err instanceof Error ? err.message : String(err)}`;
  }

  // Tentativa 2: OPFS VFS clássico (requer crossOriginIsolated + SharedArrayBuffer)
  if (!db) {
    try {
      if ('opfs' in sqlite3 && sqlite3.oo1.OpfsDb) {
        db = new sqlite3.oo1.OpfsDb('/trichoclin.sqlite3', 'c');
        sqliteBackend = 'opfs';
        sqliteFallbackReason = undefined;
      }
    } catch (err) {
      sqliteFallbackReason = `OPFS VFS indisponível: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  // Tentativa 3: Fallback em memória (sem usar IndexedDB como persistência primária)
  if (!db) {
    db = new sqlite3.oo1.DB(':memory:');
    sqliteBackend = 'memory-fallback';
    if (!sqliteFallbackReason) {
      sqliteFallbackReason = 'OPFS não suportado neste contexto; banco operando em memória temporária.';
    }
  }

  // Habilita integridade referencial e otimizações conservadoras
  db.exec('PRAGMA foreign_keys = ON;');

  // Executa DDL e seed de protocolos padrão em transação atômica
  runInTransaction(db, () => {
    for (const stmt of SCHEMA_DDL_STATEMENTS) {
      db!.exec(stmt);
    }

    const now = new Date().toISOString();
    const existingMigration = db!.selectValue(
      'SELECT version FROM schema_migrations WHERE version = ?',
      [CURRENT_SCHEMA_VERSION]
    );
    if (!existingMigration) {
      db!.exec({
        sql: 'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        bind: [CURRENT_SCHEMA_VERSION, now],
      });
    }

    // Configurações padrão se ainda não existirem
    db!.exec({
      sql: `INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES
        ('backup_reminder_days', '7', ?),
        ('clinic_name', 'Tressia Medical', ?),
        ('prescriber_name', 'Dr(a). Responsável Técnico', ?),
        ('prescriber_registry', 'CRM / CRBM / CRF', ?)`,
      bind: [now, now, now, now],
    });
    db!.exec({
      sql: `UPDATE app_settings
        SET value = 'Tressia Medical', updated_at = ?
        WHERE key = 'clinic_name' AND value IN ('Clínica de Tricologia', 'TrichoClin')`,
      bind: [now],
    });

    // Protocolos reutilizáveis de referência (apenas se a tabela estiver vazia e nunca inicializada)
    const seededFlag = db!.selectValue(
      "SELECT value FROM app_settings WHERE key = 'default_protocols_seeded'"
    );
    if (!seededFlag) {
      for (const proto of DEFAULT_PROTOCOL_SEEDS) {
        db!.exec({
          sql: `INSERT OR IGNORE INTO protocols (
            id, name, indication, duration_weeks, sessions_planned,
            modalities, home_care_summary, prescription_template_json,
            notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          bind: [
            proto.id,
            proto.name,
            proto.indication,
            proto.duration_weeks,
            proto.sessions_planned,
            proto.modalities,
            proto.home_care_summary,
            proto.prescription_template_json,
            proto.notes,
            now,
            now,
          ],
        });
      }
      db!.exec({
        sql: "INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('default_protocols_seeded', '1', ?)",
        bind: [now],
      });
    }
  });

  return collectDiagnostics();
}

function collectDiagnostics(): StorageDiagnostics {
  const database = requireDb();
  const fkEnabled = Number(database.selectValue('PRAGMA foreign_keys;') ?? 0) === 1;
  const pageCount = Number(database.selectValue('PRAGMA page_count;') ?? 0);
  const pageSize = Number(database.selectValue('PRAGMA page_size;') ?? 4096);
  const blobStats = database.selectObject(
    'SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as total FROM media_blobs'
  ) as { cnt: number; total: number } | undefined;

  const lastBackup = database.selectValue(
    "SELECT value FROM app_settings WHERE key = 'last_backup_at'"
  );
  const reminderDaysRaw = database.selectValue(
    "SELECT value FROM app_settings WHERE key = 'backup_reminder_days'"
  );

  const persistent = sqliteBackend !== 'memory-fallback' && blobStore.backend === 'opfs';
  const reasons = [sqliteFallbackReason, blobStore.fallbackReason].filter(Boolean);

  return {
    sqliteVersion,
    sqliteBackend,
    blobBackend: blobStore.backend,
    persistent,
    foreignKeysEnabled: fkEnabled,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    crossOriginIsolated: Boolean(self.crossOriginIsolated),
    opfsSupported:
      typeof navigator !== 'undefined' &&
      Boolean(navigator.storage) &&
      typeof navigator.storage.getDirectory === 'function',
    fallbackReason: reasons.length > 0 ? reasons.join(' | ') : undefined,
    databaseBytesEstimate: pageCount * pageSize,
    blobsCount: Number(blobStats?.cnt ?? 0),
    blobsTotalBytes: Number(blobStats?.total ?? 0),
    lastBackupAt: typeof lastBackup === 'string' && lastBackup.length > 0 ? lastBackup : null,
    backupReminderDays: Math.max(1, Number(reminderDaysRaw ?? 7) || 7),
  };
}

function queryRows(sql: string, bind?: SqlValue[]): Record<string, SqlValue>[] {
  const database = requireDb();
  return database.selectObjects(sql, bind);
}

function execTransactionStatements(
  statements: Array<{ sql: string; bind?: SqlValue[] }>
): { changes: number } {
  const database = requireDb();
  let totalChanges = 0;
  runInTransaction(database, () => {
    for (const stmt of statements) {
      database.exec({ sql: stmt.sql, bind: stmt.bind });
      totalChanges += Number(database.changes(false) ?? 0);
    }
  });
  return { changes: totalChanges };
}

interface SaveBlobPayload {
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
  extraSql?: Array<{ sql: string; bind?: SqlValue[] }>;
}

async function handleSaveBlob(payload: SaveBlobPayload): Promise<MediaBlob> {
  const database = requireDb();
  const ext = extensionFromMimeOrName(payload.mimeType, payload.filename);
  const opfsPath = buildBlobOpfsPath(payload.patientId, payload.id, ext);
  const checksum = await sha256Hex(payload.bytes);
  const now = new Date().toISOString();

  // 1. Grava primeiro o arquivo binário no OPFS
  await blobStore.writeBytes(opfsPath, payload.bytes);

  // 2. Insere metadados e registros clínicos associados em transação SQLite.
  //    Se a transação falhar, remove o arquivo órfão do OPFS.
  try {
    runInTransaction(database, () => {
      database.exec({
        sql: `INSERT INTO media_blobs (
          id, patient_id, module, record_id, filename, mime_type,
          size_bytes, sha256, opfs_path, width, height, compressed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bind: [
          payload.id,
          payload.patientId,
          payload.module,
          payload.recordId,
          payload.filename,
          payload.mimeType,
          payload.bytes.byteLength,
          checksum,
          opfsPath,
          payload.width,
          payload.height,
          payload.compressed ? 1 : 0,
          now,
        ],
      });

      if (payload.extraSql) {
        for (const s of payload.extraSql) {
          database.exec({ sql: s.sql, bind: s.bind });
        }
      }
    });
  } catch (err) {
    await blobStore.deleteFile(opfsPath);
    throw err;
  }

  return {
    id: payload.id,
    patient_id: payload.patientId,
    module: payload.module,
    record_id: payload.recordId,
    filename: payload.filename,
    mime_type: payload.mimeType,
    size_bytes: payload.bytes.byteLength,
    sha256: checksum,
    opfs_path: opfsPath,
    width: payload.width,
    height: payload.height,
    compressed: payload.compressed ? 1 : 0,
    created_at: now,
  };
}

async function handleReadBlob(payload: {
  blobId: string;
  verifyChecksum?: boolean;
}): Promise<{ blob: MediaBlob; bytes: Uint8Array; checksumValid: boolean }> {
  const database = requireDb();
  const row = database.selectObject('SELECT * FROM media_blobs WHERE id = ?', [
    payload.blobId,
  ]) as unknown as MediaBlob | undefined;

  if (!row) {
    throw new Error(`Blob ${payload.blobId} não localizado no banco de dados.`);
  }

  const bytes = await blobStore.readBytes(row.opfs_path);
  let checksumValid = true;
  if (payload.verifyChecksum) {
    const computed = await sha256Hex(bytes);
    checksumValid = computed === row.sha256;
  }

  return { blob: row, bytes, checksumValid };
}

async function handleDeleteBlob(payload: { blobId: string }): Promise<void> {
  const database = requireDb();
  const row = database.selectObject('SELECT opfs_path FROM media_blobs WHERE id = ?', [
    payload.blobId,
  ]) as { opfs_path: string } | undefined;

  runInTransaction(database, () => {
    database.exec({ sql: 'DELETE FROM media_blobs WHERE id = ?', bind: [payload.blobId] });
  });

  if (row?.opfs_path) {
    await blobStore.deleteFile(row.opfs_path);
  }
}

async function handleDeletePatientLgpd(payload: { patientId: string }): Promise<{ deletedBlobs: number }> {
  const database = requireDb();
  const blobRows = database.selectObjects(
    'SELECT opfs_path FROM media_blobs WHERE patient_id = ?',
    [payload.patientId]
  ) as Array<{ opfs_path: string }>;

  // Exclusão transacional no SQLite (ON DELETE CASCADE remove anamneses, tricoscopias, exames,
  // diagnósticos, tratamentos, prescrições, retornos, documentos e media_blobs)
  runInTransaction(database, () => {
    database.exec({ sql: 'DELETE FROM patients WHERE id = ?', bind: [payload.patientId] });
  });

  // Remoção física dos arquivos do paciente no OPFS
  await blobStore.deletePatientBlobs(payload.patientId);
  for (const b of blobRows) {
    await blobStore.deleteFile(b.opfs_path);
  }

  return { deletedBlobs: blobRows.length };
}

/**
 * Gera snapshot consistente para exportação sem alterar o banco local.
 * Uma interrupção durante a exportação não corrompe nenhum dado local.
 */
async function handleExportBackupData(): Promise<BackupExportPayload> {
  const database = requireDb();
  const exportedAt = new Date().toISOString();
  const tables: Record<string, Record<string, unknown>[]> = {};
  const sqlLines: string[] = [
    `-- Tressia Medical SQLite Logical Dump`,
    `-- Schema Version: ${CURRENT_SCHEMA_VERSION}`,
    `-- Exported At: ${exportedAt}`,
    `PRAGMA foreign_keys = OFF;`,
    `BEGIN TRANSACTION;`,
  ];

  // Snapshot consistente das tabelas em transação de leitura
  database.exec('BEGIN DEFERRED;');
  try {
    for (const table of TABLE_INSERT_ORDER) {
      const rows = database.selectObjects(`SELECT * FROM ${table}`);
      tables[table] = rows;

      if (rows.length > 0) {
        const cols = Object.keys(rows[0]);
        for (const row of rows) {
          const vals = cols.map((c) => escapeSqlLiteral(row[c]));
          sqlLines.push(
            `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${vals.join(', ')});`
          );
        }
      }
    }
  } finally {
    database.exec('COMMIT;');
  }

  sqlLines.push('COMMIT;');
  sqlLines.push('PRAGMA foreign_keys = ON;');

  const blobMetaRows = (tables['media_blobs'] || []) as unknown as MediaBlob[];
  const blobs: BackupExportPayload['blobs'] = [];

  for (const meta of blobMetaRows) {
    const bytes = await blobStore.readBytes(meta.opfs_path);
    const actualSha = await sha256Hex(bytes);
    if (actualSha !== meta.sha256) {
      throw new Error(
        `Falha de integridade local ao exportar arquivo "${meta.filename}" (checksum SHA-256 divergente).`
      );
    }
    blobs.push({
      blobId: meta.id,
      patientId: meta.patient_id,
      opfsPath: meta.opfs_path,
      mimeType: meta.mime_type,
      sha256: actualSha,
      bytes,
    });
  }

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt,
    tables,
    sqlDump: sqlLines.join('\n'),
    blobs,
  };
}

/**
 * Restauração transacional (tudo ou nada):
 * 1. Valida versão de esquema e checksums de todos os blobs recebidos.
 * 2. Grava blobs em /trichoclin/staging/<tx_id>/ (não altera blobs ativos).
 * 3. Executa inserção SQLite em transação única (BEGIN IMMEDIATE ... COMMIT)
 *    com verificação obrigatória de PRAGMA foreign_key_check antes do COMMIT.
 * 4. Apenas após COMMIT confirmado promove blobs do staging para /trichoclin/blobs/.
 */
async function handleRestoreBackupData(input: BackupRestoreInput): Promise<BackupRestoreResult> {
  const database = requireDb();

  if (input.schemaVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Versão do esquema do backup (v${input.schemaVersion}) é mais recente que a suportada por esta versão do aplicativo (v${CURRENT_SCHEMA_VERSION}).`
    );
  }

  // 1. Valida integridade SHA-256 de cada blob antes de tocar em OPFS ou SQLite
  for (const blob of input.blobs) {
    const computed = await sha256Hex(blob.bytes);
    if (computed !== blob.sha256) {
      throw new Error(
        `Checksum SHA-256 inválido para o blob ${blob.blobId}. Restauração abortada sem alterações.`
      );
    }
  }

  const txId = `restore_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const staged = await blobStore.stageBlobs(
    txId,
    input.blobs.map((b) => ({ opfsPath: b.opfsPath, bytes: b.bytes }))
  );

  let totalRowsRestored = 0;
  let patientsRestored = 0;

  try {
    // 2. Transação SQLite tudo-ou-nada
    database.exec('PRAGMA foreign_keys = OFF;');
    database.exec('BEGIN IMMEDIATE;');
    try {
      if (input.mode === 'replace') {
        for (const table of TABLE_DELETE_ORDER) {
          database.exec(`DELETE FROM ${table};`);
        }
      }

      for (const table of TABLE_INSERT_ORDER) {
        const rows = input.tables[table];
        if (!Array.isArray(rows) || rows.length === 0) continue;

        // Descobre colunas válidas da tabela atual para segurança contra injeção/colunas desconhecidas
        const tableInfo = database.selectObjects(`PRAGMA table_info(${table});`) as Array<{
          name: string;
        }>;
        const allowedCols = new Set(tableInfo.map((c) => c.name));

        for (const row of rows) {
          const cols = Object.keys(row).filter((col) => allowedCols.has(col));
          if (cols.length === 0) continue;
          const placeholders = cols.map(() => '?').join(', ');
          const values = cols.map((c) => (row[c] === undefined ? null : (row[c] as SqlValue)));
          const verb = input.mode === 'replace' ? 'INSERT INTO' : 'INSERT OR REPLACE INTO';
          database.exec({
            sql: `${verb} ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
            bind: values,
          });
          totalRowsRestored += 1;
          if (table === 'patients') {
            patientsRestored += 1;
          }
        }
      }

      // Garante que nenhuma chave estrangeira ficou quebrada antes do COMMIT
      const fkViolations = database.selectObjects('PRAGMA foreign_key_check;');
      if (fkViolations.length > 0) {
        throw new Error(
          `Violação de integridade referencial detectada (${fkViolations.length} ocorrência(s)). Restauração revertida.`
        );
      }

      database.exec('COMMIT;');
    } catch (err) {
      try {
        database.exec('ROLLBACK;');
      } catch {
        // ignora erro secundário
      }
      throw err;
    } finally {
      database.exec('PRAGMA foreign_keys = ON;');
    }

    // 3. Apenas após COMMIT bem-sucedido, promove arquivos de blob do staging
    await blobStore.commitStagedBlobs(txId, input.mode, staged);
  } catch (err) {
    await blobStore.cleanupStaging(txId);
    throw err;
  }

  return {
    mode: input.mode,
    patientsRestored,
    totalRowsRestored,
    blobsRestored: input.blobs.length,
    foreignKeyCheckPassed: true,
  };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, type, payload } = event.data;
  try {
    let data: unknown;

    switch (type) {
      case 'INIT': {
        if (!initPromise) {
          initPromise = initializeEngine();
        }
        data = await initPromise;
        break;
      }
      case 'GET_DIAGNOSTICS': {
        if (!initPromise) {
          initPromise = initializeEngine();
        }
        await initPromise;
        data = collectDiagnostics();
        break;
      }
      case 'QUERY': {
        const { sql, bind } = payload as { sql: string; bind?: SqlValue[] };
        data = queryRows(sql, bind);
        break;
      }
      case 'EXEC_TX': {
        const { statements } = payload as {
          statements: Array<{ sql: string; bind?: SqlValue[] }>;
        };
        data = execTransactionStatements(statements);
        break;
      }
      case 'SAVE_BLOB': {
        data = await handleSaveBlob(payload as SaveBlobPayload);
        break;
      }
      case 'READ_BLOB': {
        data = await handleReadBlob(payload as { blobId: string; verifyChecksum?: boolean });
        break;
      }
      case 'DELETE_BLOB': {
        await handleDeleteBlob(payload as { blobId: string });
        data = { deleted: true };
        break;
      }
      case 'DELETE_PATIENT_LGPD': {
        data = await handleDeletePatientLgpd(payload as { patientId: string });
        break;
      }
      case 'EXPORT_BACKUP_DATA': {
        data = await handleExportBackupData();
        break;
      }
      case 'RESTORE_BACKUP_DATA': {
        data = await handleRestoreBackupData(payload as BackupRestoreInput);
        break;
      }
      default:
        throw new Error(`Comando de worker desconhecido: ${String(type)}`);
    }

    const response: WorkerResponse = { id, ok: true, data };
    self.postMessage(response);
  } catch (err) {
    const response: WorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(response);
  }
};
