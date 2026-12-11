/**
 * Módulo de Backup e Restauração Local Criptografado (ZIP + Web Crypto API).
 *
 * ============================================================================
 * ESPECIFICAÇÃO DO FORMATO DO ARQUIVO DE BACKUP (.zip)
 * ============================================================================
 * 1. Camada externa (arquivo baixado: tressia-medical-backup-AAAA-MM-DD-HHmm.zip):
 *    - `backup-envelope.json`: metadados técnicos SEM dados pessoais (LGPD):
 *        * format: "trichoclin-encrypted-backup"
 *        * formatVersion: 1
 *        * appVersion: "1.0.0"
 *        * schemaVersion: 1
 *        * createdAt: ISO-8601
 *        * encryption: { kdf: "PBKDF2-SHA256", iterations: 310000, cipher: "AES-256-GCM", saltB64, ivB64 }
 *        * payloadSha256: SHA-256 em hex do arquivo `payload.enc`
 *        * payloadBytes: tamanho em bytes de `payload.enc`
 *    - `payload.enc`: conteúdo binário criptografado com AES-256-GCM.
 *      (O uso de envelope criptografado protege também nomes de arquivos,
 *       contagem de pacientes e estrutura interna contra vazamento de metadados.)
 *
 * 2. Camada interna (ZIP descriptografado a partir de `payload.enc`):
 *    - `manifest.json`: manifesto versionado com contagem por tabela e checksums
 *      SHA-256 de `database.json`, `database.sql` e de cada blob.
 *    - `database.json`: exportação estruturada completa de todas as tabelas SQLite.
 *    - `database.sql`: dump SQL lógico (INSERT OR REPLACE) auditável e portável.
 *    - `blobs/<opfs_path>`: todos os arquivos binários (fotos de tricoscopia, vídeos,
 *      PDFs de exames, prescrições digitalizadas e documentos) extraídos do OPFS.
 *
 * 3. Garantias de segurança e atomicidade:
 *    - Nenhum dado é enviado a servidores; toda operação ocorre 100% no navegador.
 *    - Exportação lê snapshot somente-leitura: falhas/interrupções não corrompem o banco.
 *    - Restauração valida envelope, autentica tag GCM, confere versão do esquema e
 *      verifica TODOS os checksums SHA-256 antes de gravar staging em OPFS e rodar
 *      transação SQLite única (BEGIN IMMEDIATE ... PRAGMA foreign_key_check ... COMMIT).
 */

import { unzipSync, zipSync } from 'fflate';
import { CURRENT_SCHEMA_VERSION } from '../db/schema';
import type {
  BackupEnvelope,
  BackupManifest,
  BackupManifestFileEntry,
  BackupRestoreInput,
  BackupRestoreResult,
} from '../types/clinical';
import { dbClient, setAppSetting } from './dbClient';

const APP_VERSION = '1.0.0';
const PBKDF2_ITERATIONS = 310_000; // Padrão conservador OWASP para PBKDF2-HMAC-SHA256

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hashBuffer = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy.buffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export interface BackupSizeEstimate {
  databaseBytes: number;
  blobsCount: number;
  blobsBytes: number;
  estimatedZipBytes: number;
}

export async function estimateBackupSize(): Promise<BackupSizeEstimate> {
  const diag = await dbClient.getDiagnostics();
  // Blobs já costumam estar comprimidos (JPEG/WebP/PDF/MP4); banco JSON/SQL comprime ~50%
  const estimatedZipBytes = Math.round(diag.databaseBytesEstimate * 0.65 + diag.blobsTotalBytes + 4096);
  return {
    databaseBytes: diag.databaseBytesEstimate,
    blobsCount: diag.blobsCount,
    blobsBytes: diag.blobsTotalBytes,
    estimatedZipBytes,
  };
}

export interface GeneratedBackupArtifact {
  filename: string;
  blob: Blob;
  totalBytes: number;
  envelope: BackupEnvelope;
  manifest: BackupManifest;
}

/**
 * Gera o arquivo ZIP criptografado localmente para download no computador do usuário.
 */
export async function generateEncryptedBackupZip(
  password: string,
  onProgress?: (step: string) => void
): Promise<GeneratedBackupArtifact> {
  if (!password || password.length < 8) {
    throw new Error('Defina uma senha forte com no mínimo 8 caracteres para proteger os dados de saúde.');
  }

  onProgress?.('Coletando snapshot consistente do SQLite e arquivos OPFS...');
  const snapshot = await dbClient.exportBackupData();

  onProgress?.('Calculando checksums SHA-256 e gerando manifesto versionado...');
  const dbJsonBytes = encoder.encode(
    JSON.stringify(
      {
        schemaVersion: snapshot.schemaVersion,
        exportedAt: snapshot.exportedAt,
        tables: snapshot.tables,
      },
      null,
      2
    )
  );
  const dbSqlBytes = encoder.encode(snapshot.sqlDump);

  const [databaseJsonSha256, databaseSqlSha256] = await Promise.all([
    computeSha256Hex(dbJsonBytes),
    computeSha256Hex(dbSqlBytes),
  ]);

  const tableCounts: Record<string, number> = {};
  for (const [table, rows] of Object.entries(snapshot.tables)) {
    tableCounts[table] = rows.length;
  }

  const innerFiles: Record<string, Uint8Array> = {
    'database.json': dbJsonBytes,
    'database.sql': dbSqlBytes,
  };

  const manifestBlobs: BackupManifestFileEntry[] = [];
  for (const b of snapshot.blobs) {
    const normalizedPath = b.opfsPath.replace(/^\/+/, '');
    const zipPath = `blobs/${normalizedPath}`;
    innerFiles[zipPath] = b.bytes;
    manifestBlobs.push({
      path: zipPath,
      sizeBytes: b.bytes.byteLength,
      sha256: b.sha256,
      mimeType: b.mimeType,
      blobId: b.blobId,
      patientId: b.patientId,
    });
  }

  const manifest: BackupManifest = {
    app: 'Tressia Medical',
    formatVersion: 1,
    schemaVersion: snapshot.schemaVersion,
    exportedAt: snapshot.exportedAt,
    tableCounts,
    databaseJsonSha256,
    databaseSqlSha256,
    blobs: manifestBlobs,
  };

  innerFiles['manifest.json'] = encoder.encode(JSON.stringify(manifest, null, 2));

  onProgress?.('Compactando dados estruturados e mídias clínicas...');
  const innerZipBytes = zipSync(innerFiles, { level: 6 });

  onProgress?.('Derivando chave PBKDF2-SHA256 e criptografando com AES-256-GCM...');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS);

  const plainCopy = new Uint8Array(innerZipBytes.byteLength);
  plainCopy.set(innerZipBytes);
  const ivCopy = new Uint8Array(iv.byteLength);
  ivCopy.set(iv);

  const encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivCopy.buffer },
    key,
    plainCopy.buffer
  );
  const payloadEnc = new Uint8Array(encryptedBuf);
  const payloadSha256 = await computeSha256Hex(payloadEnc);

  const envelope: BackupEnvelope = {
    format: 'trichoclin-encrypted-backup',
    formatVersion: 1,
    appVersion: APP_VERSION,
    schemaVersion: snapshot.schemaVersion,
    createdAt: snapshot.exportedAt,
    encryption: {
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      cipher: 'AES-256-GCM',
      saltB64: bytesToBase64(salt),
      ivB64: bytesToBase64(iv),
    },
    payloadSha256,
    payloadBytes: payloadEnc.byteLength,
  };

  onProgress?.('Montando arquivo ZIP final para download local...');
  const outerZip = zipSync(
    {
      'backup-envelope.json': encoder.encode(JSON.stringify(envelope, null, 2)),
      'payload.enc': payloadEnc,
    },
    { level: 0 } // payload.enc já é criptografado/incompressível
  );

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
  const filename = `tressia-medical-backup-${stamp}.zip`;
  const finalBytes = new Uint8Array(outerZip.byteLength);
  finalBytes.set(outerZip);
  const blob = new Blob([finalBytes.buffer], { type: 'application/zip' });

  await setAppSetting('last_backup_at', snapshot.exportedAt);

  return {
    filename,
    blob,
    totalBytes: outerZip.byteLength,
    envelope,
    manifest,
  };
}

export interface InspectedBackupFile {
  envelope: BackupEnvelope;
  payloadEnc: Uint8Array;
  outerIntegrityValid: boolean;
}

/**
 * Etapa 1 da importação: inspeciona o ZIP externo e valida integridade do payload
 * criptografado antes mesmo de solicitar a senha.
 */
export async function inspectEncryptedBackupFile(file: File): Promise<InspectedBackupFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let outerEntries: Record<string, Uint8Array>;
  try {
    outerEntries = unzipSync(bytes);
  } catch {
    throw new Error('O arquivo selecionado não é um arquivo ZIP válido.');
  }

  const envelopeBytes = outerEntries['backup-envelope.json'];
  const payloadEnc = outerEntries['payload.enc'];
  if (!envelopeBytes || !payloadEnc) {
    throw new Error(
      'Arquivo ZIP incompatível: não foram encontrados backup-envelope.json e payload.enc do Tressia Medical.'
    );
  }

  let envelope: BackupEnvelope;
  try {
    envelope = JSON.parse(decoder.decode(envelopeBytes)) as BackupEnvelope;
  } catch {
    throw new Error('Metadados backup-envelope.json corrompidos.');
  }

  if (envelope.format !== 'trichoclin-encrypted-backup' || envelope.formatVersion !== 1) {
    throw new Error(`Formato de backup não suportado (${String(envelope.format)}).`);
  }

  if (envelope.schemaVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Este backup foi gerado por uma versão mais nova do esquema (v${envelope.schemaVersion}). Atualize o aplicativo antes de restaurar.`
    );
  }

  const computedOuterSha = await computeSha256Hex(payloadEnc);
  const outerIntegrityValid = computedOuterSha === envelope.payloadSha256;
  if (!outerIntegrityValid) {
    throw new Error(
      'Falha de integridade no payload.enc (checksum SHA-256 divergente). O arquivo pode estar corrompido ou truncado.'
    );
  }

  return { envelope, payloadEnc, outerIntegrityValid };
}

export interface ValidatedBackupPreview {
  manifest: BackupManifest;
  restorePayload: Omit<BackupRestoreInput, 'mode'>;
}

/**
 * Etapa 2 da importação: descriptografa com a senha do usuário e verifica 100% dos
 * checksums SHA-256 (banco + todos os blobs) antes de qualquer alteração local.
 */
export async function decryptAndVerifyBackup(
  inspected: InspectedBackupFile,
  password: string,
  onProgress?: (step: string) => void
): Promise<ValidatedBackupPreview> {
  if (!password) {
    throw new Error('Informe a senha do backup para descriptografar.');
  }

  onProgress?.('Derivando chave e autenticando criptografia AES-256-GCM...');
  const salt = base64ToBytes(inspected.envelope.encryption.saltB64);
  const iv = base64ToBytes(inspected.envelope.encryption.ivB64);
  const key = await deriveAesKey(password, salt, inspected.envelope.encryption.iterations);

  let decryptedBuffer: ArrayBuffer;
  try {
    const ivCopy = new Uint8Array(iv.byteLength);
    ivCopy.set(iv);
    const encCopy = new Uint8Array(inspected.payloadEnc.byteLength);
    encCopy.set(inspected.payloadEnc);
    decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivCopy.buffer },
      key,
      encCopy.buffer
    );
  } catch {
    throw new Error('Senha incorreta ou arquivo adulterado (falha na autenticação AES-GCM).');
  }

  onProgress?.('Descompactando backup interno e validando manifesto...');
  const innerEntries = unzipSync(new Uint8Array(decryptedBuffer));
  const manifestBytes = innerEntries['manifest.json'];
  const dbJsonBytes = innerEntries['database.json'];
  const dbSqlBytes = innerEntries['database.sql'];

  if (!manifestBytes || !dbJsonBytes || !dbSqlBytes) {
    throw new Error('Backup interno incompleto: manifest.json, database.json ou database.sql ausentes.');
  }

  const manifest = JSON.parse(decoder.decode(manifestBytes)) as BackupManifest;
  if (manifest.schemaVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Versão do esquema (v${manifest.schemaVersion}) superior à suportada (v${CURRENT_SCHEMA_VERSION}).`
    );
  }

  onProgress?.('Verificando checksum SHA-256 das tabelas e de todos os arquivos binários...');
  const [actualJsonSha, actualSqlSha] = await Promise.all([
    computeSha256Hex(dbJsonBytes),
    computeSha256Hex(dbSqlBytes),
  ]);

  if (actualJsonSha !== manifest.databaseJsonSha256) {
    throw new Error('Checksum SHA-256 de database.json não confere com o manifesto.');
  }
  if (actualSqlSha !== manifest.databaseSqlSha256) {
    throw new Error('Checksum SHA-256 de database.sql não confere com o manifesto.');
  }

  const parsedDb = JSON.parse(decoder.decode(dbJsonBytes)) as {
    schemaVersion: number;
    tables: Record<string, Record<string, unknown>[]>;
  };

  const verifiedBlobs: BackupRestoreInput['blobs'] = [];
  for (const entry of manifest.blobs) {
    const fileBytes = innerEntries[entry.path];
    if (!fileBytes) {
      throw new Error(`Arquivo binário ausente no ZIP: ${entry.path}`);
    }
    const sha = await computeSha256Hex(fileBytes);
    if (sha !== entry.sha256) {
      throw new Error(`Checksum SHA-256 divergente no arquivo ${entry.path}.`);
    }
    const opfsPath = entry.path.replace(/^blobs\//, '');
    verifiedBlobs.push({
      blobId: entry.blobId || opfsPath,
      patientId: entry.patientId || '',
      opfsPath,
      sha256: sha,
      bytes: fileBytes,
    });
  }

  return {
    manifest,
    restorePayload: {
      schemaVersion: parsedDb.schemaVersion,
      tables: parsedDb.tables,
      blobs: verifiedBlobs,
    },
  };
}

/**
 * Etapa 3 da importação: aplica a restauração transacional (tudo ou nada) no Worker.
 */
export async function executeTransactionalRestore(
  preview: ValidatedBackupPreview,
  mode: 'replace' | 'merge'
): Promise<BackupRestoreResult> {
  return dbClient.restoreBackupData({
    mode,
    ...preview.restorePayload,
  });
}

export function triggerLocalDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, 1500);
}
