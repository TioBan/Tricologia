/**
 * Compressão opcional de imagens tricoscópicas/clínicas sem perda visível de detalhe diagnóstico.
 * - Preserva resolução diagnóstica alta (até 2400px no maior lado) e qualidade 0.94 (WebP ou JPEG).
 * - Quando desativada ou para vídeos/PDFs, preserva os bytes originais intactos.
 */

export interface ProcessedClinicalMedia {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  width: number | null;
  height: number | null;
  compressed: boolean;
  originalBytes: number;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : value >= 10 ? 1 : 2)} ${units[unit]}`;
}

async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível decodificar a imagem selecionada.'));
    };
    img.src = url;
  });
}

export async function processClinicalMediaFile(
  file: File | Blob,
  filename: string,
  options: {
    enableCompression: boolean;
    maxDimension?: number;
    quality?: number;
  }
): Promise<ProcessedClinicalMedia> {
  const originalBuf = await file.arrayBuffer();
  const originalBytes = new Uint8Array(originalBuf);
  const mimeType = file.type || 'application/octet-stream';

  const isRasterImage =
    mimeType === 'image/jpeg' || mimeType === 'image/png' || mimeType === 'image/webp';

  if (!isRasterImage) {
    return {
      filename,
      mimeType,
      bytes: originalBytes,
      width: null,
      height: null,
      compressed: false,
      originalBytes: originalBytes.byteLength,
    };
  }

  const img = await loadImageFromBlob(file);
  const naturalW = img.naturalWidth;
  const naturalH = img.naturalHeight;

  if (!options.enableCompression) {
    return {
      filename,
      mimeType,
      bytes: originalBytes,
      width: naturalW,
      height: naturalH,
      compressed: false,
      originalBytes: originalBytes.byteLength,
    };
  }

  const maxDim = options.maxDimension ?? 2400;
  const quality = options.quality ?? 0.94;
  const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      filename,
      mimeType,
      bytes: originalBytes,
      width: naturalW,
      height: naturalH,
      compressed: false,
      originalBytes: originalBytes.byteLength,
    };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // Tenta WebP de alta fidelidade (0.94) primeiro; fallback para JPEG 0.94
  const outputMime = 'image/webp';
  const compressedBlob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), outputMime, quality);
  });

  if (!compressedBlob || compressedBlob.size >= originalBytes.byteLength) {
    // Se a compressão não economizar espaço, mantém o original sem re-codificação
    return {
      filename,
      mimeType,
      bytes: originalBytes,
      width: naturalW,
      height: naturalH,
      compressed: false,
      originalBytes: originalBytes.byteLength,
    };
  }

  const finalMime = compressedBlob.type || outputMime;
  const ext = finalMime === 'image/webp' ? 'webp' : 'jpg';
  const baseName = filename.replace(/\.[^.]+$/, '');
  const compressedBytes = new Uint8Array(await compressedBlob.arrayBuffer());

  return {
    filename: `${baseName}.${ext}`,
    mimeType: finalMime,
    bytes: compressedBytes,
    width: targetW,
    height: targetH,
    compressed: true,
    originalBytes: originalBytes.byteLength,
  };
}
