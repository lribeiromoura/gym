/**
 * Validação, cálculo de dimensões e compressão de fotos de progresso via Canvas.
 * Redesenhar em um `<canvas>` limpo remove automaticamente metadados ocultos (EXIF/GPS).
 */

export const MAX_ORIGINAL_PHOTO_BYTES = 10 * 1024 * 1024;
export const TARGET_COMPRESSED_PHOTO_BYTES = 1024 * 1024;
export const MAX_PHOTO_DIMENSION_PX = 1920;

export const ALLOWED_PHOTO_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedPhotoMimeType = (typeof ALLOWED_PHOTO_MIME_TYPES)[number];

export type PhotoFileMetaValidationResult =
  | { ok: true; mimeType: AllowedPhotoMimeType }
  | { ok: false; error: string };

export interface CompressedProgressPhotoResult {
  blob: Blob;
  dataUrl: string;
  mimeType: AllowedPhotoMimeType;
  width: number;
  height: number;
  sizeBytes: number;
}

const QUALITY_STEPS = [0.85, 0.75, 0.65, 0.55, 0.45] as const;

function isAllowedPhotoMimeType(value: string): value is AllowedPhotoMimeType {
  return (ALLOWED_PHOTO_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * Valida metadados básicos de uma foto antes de iniciar o processamento local.
 */
export function validatePhotoFileMeta(file: {
  type: string;
  size: number;
  name?: string;
}): PhotoFileMetaValidationResult {
  if (!file || typeof file.size !== 'number' || !Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      error: 'O arquivo selecionado está vazio ou é inválido.',
    };
  }

  const normalizedMime =
    typeof file.type === 'string' ? file.type.trim().toLowerCase() : '';

  if (!isAllowedPhotoMimeType(normalizedMime)) {
    return {
      ok: false,
      error: 'Formato de imagem não suportado. Selecione um arquivo JPEG, PNG ou WebP.',
    };
  }

  if (file.size > MAX_ORIGINAL_PHOTO_BYTES) {
    return {
      ok: false,
      error: 'A imagem excede o limite máximo de 10 MB.',
    };
  }

  return {
    ok: true,
    mimeType: normalizedMime,
  };
}

/**
 * Calcula dimensões proporcionais respeitando o limite no maior lado sem ampliar imagens menores.
 */
export function calculateResizedDimensions(
  width: number,
  height: number,
  maxDimension = MAX_PHOTO_DIMENSION_PX,
): { width: number; height: number } {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(maxDimension) ||
    width <= 0 ||
    height <= 0 ||
    maxDimension <= 0
  ) {
    return { width: 0, height: 0 };
  }

  const largestSide = Math.max(width, height);
  if (largestSide <= maxDimension) {
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    };
  }

  const scale = maxDimension / largestSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

interface LoadedCanvasImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function loadImageForCanvas(file: File): Promise<LoadedCanvasImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            if (typeof bitmap.close === 'function') {
              bitmap.close();
            }
          },
        };
      }
      if (typeof bitmap.close === 'function') {
        bitmap.close();
      }
    } catch {
      // Fallback para HTMLImageElement quando createImageBitmap não suportar o formato
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error('Não foi possível carregar a imagem selecionada.'));
      image.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    if (width <= 0 || height <= 0) {
      URL.revokeObjectURL(objectUrl);
      throw new Error('Não foi possível identificar as dimensões da imagem.');
    }

    return {
      source: img,
      width,
      height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: AllowedPhotoMimeType,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Não foi possível ler os dados da imagem comprimida.'));
      }
    };
    reader.onerror = () => {
      reject(new Error('Erro ao converter a imagem comprimida para data URL.'));
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * Valida, redimensiona, remove metadados EXIF/GPS e comprime uma foto de progresso no navegador.
 */
export async function compressProgressPhotoFile(
  file: File,
): Promise<CompressedProgressPhotoResult> {
  const validation = validatePhotoFileMeta(file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('A compressão de imagens só está disponível no navegador.');
  }

  const loaded = await loadImageForCanvas(file);
  try {
    const { width, height } = calculateResizedDimensions(
      loaded.width,
      loaded.height,
      MAX_PHOTO_DIMENSION_PX,
    );

    if (width <= 0 || height <= 0) {
      throw new Error('Dimensões inválidas para compressão da imagem.');
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível inicializar o canvas para processar a imagem.');
    }

    // Desenhar apenas os pixels no canvas descarta metadados EXIF e localização GPS.
    ctx.drawImage(loaded.source, 0, 0, width, height);

    let activeMimeType: AllowedPhotoMimeType = 'image/webp';
    let finalBlob: Blob | null = null;

    for (const quality of QUALITY_STEPS) {
      let candidate = await canvasToBlob(canvas, activeMimeType, quality);

      // Navegadores sem suporte a encode WebP retornam null ou image/png; usar JPEG como fallback.
      if (
        activeMimeType === 'image/webp' &&
        (!candidate || candidate.type.trim().toLowerCase() !== 'image/webp')
      ) {
        activeMimeType = 'image/jpeg';
        candidate = await canvasToBlob(canvas, activeMimeType, quality);
      }

      if (!candidate || candidate.size <= 0) {
        continue;
      }

      finalBlob = candidate;
      if (candidate.size <= TARGET_COMPRESSED_PHOTO_BYTES) {
        break;
      }
    }

    if (!finalBlob || finalBlob.size <= 0) {
      throw new Error('Não foi possível comprimir a imagem selecionada.');
    }

    const rawBlobType = finalBlob.type.trim().toLowerCase();
    const resolvedMimeType = isAllowedPhotoMimeType(rawBlobType)
      ? rawBlobType
      : activeMimeType;

    const dataUrl = await blobToDataUrl(finalBlob);

    return {
      blob: finalBlob,
      dataUrl,
      mimeType: resolvedMimeType,
      width,
      height,
      sizeBytes: finalBlob.size,
    };
  } finally {
    loaded.cleanup();
  }
}

function decodeBase64ToBinary(base64: string): string {
  const sanitized = base64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    return atob(sanitized);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(sanitized, 'base64').toString('binary');
  }
  throw new Error('Decodificador base64 indisponível.');
}

/**
 * Converte uma data URL (JPEG/PNG/WebP em base64) em Blob para upload de fotos offline ou backup.
 */
export function dataUrlToBlob(
  dataUrl: string,
): { blob: Blob; mimeType: AllowedPhotoMimeType } | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return null;
  }

  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) {
    return null;
  }

  const header = dataUrl.slice(5, commaIndex);
  const base64Payload = dataUrl.slice(commaIndex + 1).trim();
  if (!base64Payload) {
    return null;
  }

  const headerParts = header.split(';').map((part) => part.trim().toLowerCase());
  const rawMimeType = headerParts[0] ?? '';
  const isBase64 = headerParts.includes('base64');

  if (!isBase64 || !isAllowedPhotoMimeType(rawMimeType)) {
    return null;
  }

  try {
    const binaryString = decodeBase64ToBinary(base64Payload);
    if (binaryString.length === 0 || binaryString.length > MAX_ORIGINAL_PHOTO_BYTES) {
      return null;
    }

    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i += 1) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    return {
      blob: new Blob([bytes], { type: rawMimeType }),
      mimeType: rawMimeType,
    };
  } catch {
    return null;
  }
}
