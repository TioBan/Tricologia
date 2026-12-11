/**
 * Gerenciador de blobs binários em OPFS (Origin Private File System) executado
 * exclusivamente dentro do Web Worker do banco de dados.
 *
 * Estrutura de diretórios no OPFS:
 * - /trichoclin-sqlite-vfs/              -> Pool SAH exclusivo do SQLite WASM (não tocado por este módulo)
 * - /trichoclin/blobs/<patient_id>/<id>  -> Arquivos clínicos ativos (fotos, vídeos, PDFs, prescrições)
 * - /trichoclin/staging/<tx_id>/...      -> Área temporária para restauração atômica de backups
 *
 * Estratégia de fallback conservadora:
 * - Caso o navegador não disponibilize navigator.storage.getDirectory() (ex.: contexto não seguro
 *   ou aba privada restrita), utiliza Map em memória no Worker e sinaliza persistent=false na UI.
 * - Não utiliza IndexedDB como camada de persistência primária.
 */

import type { BlobBackendType } from '../types/clinical';

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function sanitizeSegment(seg: string): string {
  return seg.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function buildBlobOpfsPath(patientId: string, blobId: string, extension: string): string {
  const ext = extension.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
  return `trichoclin/blobs/${sanitizeSegment(patientId)}/${sanitizeSegment(blobId)}.${ext}`;
}

export function extensionFromMimeOrName(mimeType: string, filename: string): string {
  const fromName = filename.split('.').pop();
  if (fromName && fromName.length <= 6 && /^[a-zA-Z0-9]+$/.test(fromName)) {
    return fromName.toLowerCase();
  }
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'application/pdf': 'pdf',
  };
  return map[mimeType] || 'bin';
}

export class OpfsBlobStore {
  private rootDir: FileSystemDirectoryHandle | null = null;
  private memoryStore = new Map<string, Uint8Array>();
  public backend: BlobBackendType = 'memory-fallback';
  public fallbackReason?: string;

  async init(): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.getDirectory === 'function') {
        const root = await navigator.storage.getDirectory();
        // Valida acesso real de criação de diretório no OPFS
        const appDir = await root.getDirectoryHandle('trichoclin', { create: true });
        await appDir.getDirectoryHandle('blobs', { create: true });
        this.rootDir = root;
        this.backend = 'opfs';
        return;
      }
      this.backend = 'memory-fallback';
      this.fallbackReason = 'API navigator.storage.getDirectory() indisponível neste navegador/contexto.';
    } catch (err) {
      this.backend = 'memory-fallback';
      this.fallbackReason = `OPFS indisponível para blobs (${err instanceof Error ? err.message : String(err)}).`;
    }
  }

  private async resolveParentAndName(
    relPath: string,
    createDirs: boolean
  ): Promise<{ dir: FileSystemDirectoryHandle; name: string }> {
    if (!this.rootDir) {
      throw new Error('OPFS root não inicializado');
    }
    const parts = relPath.split('/').filter(Boolean);
    if (parts.length === 0) {
      throw new Error(`Caminho OPFS inválido: ${relPath}`);
    }
    const name = parts.pop()!;
    let current = this.rootDir;
    for (const part of parts) {
      current = await current.getDirectoryHandle(part, { create: createDirs });
    }
    return { dir: current, name };
  }

  async writeBytes(relPath: string, bytes: Uint8Array): Promise<void> {
    if (this.backend !== 'opfs' || !this.rootDir) {
      this.memoryStore.set(relPath, new Uint8Array(bytes));
      return;
    }

    const { dir, name } = await this.resolveParentAndName(relPath, true);
    const fileHandle = await dir.getFileHandle(name, { create: true });

    // Prefere FileSystemSyncAccessHandle no Worker (síncrono, alta performance e suporte Safari/Chromium)
    const maybeSync = fileHandle as FileSystemFileHandle & {
      createSyncAccessHandle?: () => Promise<{
        truncate(size: number): void;
        write(buffer: ArrayBufferView, options?: { at?: number }): number;
        flush(): void;
        close(): void;
      }>;
    };

    if (typeof maybeSync.createSyncAccessHandle === 'function') {
      const accessHandle = await maybeSync.createSyncAccessHandle();
      try {
        accessHandle.truncate(0);
        accessHandle.write(bytes, { at: 0 });
        accessHandle.flush();
      } finally {
        accessHandle.close();
      }
      return;
    }

    const writable = await fileHandle.createWritable();
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await writable.write(copy.buffer);
    } finally {
      await writable.close();
    }
  }

  async readBytes(relPath: string): Promise<Uint8Array> {
    if (this.backend !== 'opfs' || !this.rootDir) {
      const mem = this.memoryStore.get(relPath);
      if (!mem) {
        throw new Error(`Blob não encontrado em memória: ${relPath}`);
      }
      return new Uint8Array(mem);
    }

    const { dir, name } = await this.resolveParentAndName(relPath, false);
    const fileHandle = await dir.getFileHandle(name, { create: false });
    const file = await fileHandle.getFile();
    const buf = await file.arrayBuffer();
    return new Uint8Array(buf);
  }

  async deleteFile(relPath: string): Promise<void> {
    if (this.backend !== 'opfs' || !this.rootDir) {
      this.memoryStore.delete(relPath);
      return;
    }
    try {
      const { dir, name } = await this.resolveParentAndName(relPath, false);
      await dir.removeEntry(name);
    } catch {
      // Idempotente se o arquivo já não existir
    }
  }

  async deleteDirectoryRecursive(relPath: string): Promise<void> {
    if (this.backend !== 'opfs' || !this.rootDir) {
      const prefix = relPath.endsWith('/') ? relPath : `${relPath}/`;
      for (const key of Array.from(this.memoryStore.keys())) {
        if (key === relPath || key.startsWith(prefix)) {
          this.memoryStore.delete(key);
        }
      }
      return;
    }
    try {
      const { dir, name } = await this.resolveParentAndName(relPath, false);
      await dir.removeEntry(name, { recursive: true });
    } catch {
      // Diretório não existe — seguro ignorar
    }
  }

  async deletePatientBlobs(patientId: string): Promise<void> {
    await this.deleteDirectoryRecursive(`trichoclin/blobs/${sanitizeSegment(patientId)}`);
  }

  /**
   * Grava blobs recebidos em uma pasta de staging isolada antes da transação SQLite.
   * Permite rollback limpo sem tocar nos blobs ativos caso a restauração falhe.
   */
  async stageBlobs(
    txId: string,
    blobs: Array<{ opfsPath: string; bytes: Uint8Array }>
  ): Promise<Array<{ stagingPath: string; targetPath: string; bytes: Uint8Array }>> {
    const staged: Array<{ stagingPath: string; targetPath: string; bytes: Uint8Array }> = [];
    for (const item of blobs) {
      const normalized = item.opfsPath.replace(/^\/+/, '');
      const stagingPath = `trichoclin/staging/${sanitizeSegment(txId)}/${normalized}`;
      await this.writeBytes(stagingPath, item.bytes);
      staged.push({
        stagingPath,
        targetPath: normalized,
        bytes: item.bytes,
      });
    }
    return staged;
  }

  /**
   * Promove blobs validados da pasta de staging para os caminhos ativos em OPFS.
   * Em modo 'replace', limpa os blobs antigos antes de promover os novos.
   */
  async commitStagedBlobs(
    txId: string,
    mode: 'replace' | 'merge',
    staged: Array<{ stagingPath: string; targetPath: string }>
  ): Promise<void> {
    if (mode === 'replace') {
      await this.deleteDirectoryRecursive('trichoclin/blobs');
      if (this.backend === 'opfs' && this.rootDir) {
        const appDir = await this.rootDir.getDirectoryHandle('trichoclin', { create: true });
        await appDir.getDirectoryHandle('blobs', { create: true });
      }
    }

    for (const item of staged) {
      const bytes = await this.readBytes(item.stagingPath);
      await this.writeBytes(item.targetPath, bytes);
    }

    await this.cleanupStaging(txId);
  }

  async cleanupStaging(txId: string): Promise<void> {
    await this.deleteDirectoryRecursive(`trichoclin/staging/${sanitizeSegment(txId)}`);
  }
}
