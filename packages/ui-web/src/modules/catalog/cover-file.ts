import { MANUAL_COVER_TARGET_BYTES } from '@gamebox/core/constants';
import { UserError } from '../../lib/errors.ts';

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const BOX = { width: 400, height: 600 };
const SCALES = [1, 0.8, 0.6, 0.45];
const QUALITIES = [0.82, 0.68, 0.52, 0.38];

export type Encoder = (width: number, height: number, quality: number) => Promise<Blob>;

/** Largest size that fits the box without stretching or enlarging. */
export function fitInside(width: number, height: number, scale: number) {
  const ratio = Math.min(1, BOX.width / width, BOX.height / height) * scale;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/** Lowers quality first and size second, and returns the first result within the limit. */
export async function compressToLimit(
  source: { width: number; height: number },
  encode: Encoder,
): Promise<Blob> {
  for (const scale of SCALES) {
    const { width, height } = fitInside(source.width, source.height, scale);
    for (const quality of QUALITIES) {
      const blob = await encode(width, height, quality);
      // Browsers without a WebP encoder silently answer with a PNG.
      if (blob.type !== 'image/webp') {
        throw new UserError('Este navegador no puede preparar portadas. Prueba con Chrome, Edge o Firefox.');
      }
      if (blob.size <= MANUAL_COVER_TARGET_BYTES) return blob;
    }
  }
  throw new UserError('Esta imagen tiene demasiado detalle. Prueba con otra.');
}

function createEncoder(bitmap: ImageBitmap): Encoder {
  return async (width, height, quality) => {
    if ('OffscreenCanvas' in globalThis) {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, width, height);
      return canvas.convertToBlob({ type: 'image/webp', quality });
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, width, height);
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Empty canvas'))),
        'image/webp',
        quality,
      );
    });
  };
}

/** Turns a photo into a small WebP. Redrawing also drops its metadata, such as the location. */
export async function compressCover(file: File): Promise<Blob> {
  if (file.size > MAX_SOURCE_BYTES) throw new UserError('La imagen pesa más de 25 MB.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new UserError('No se puede abrir esa imagen. Usa una foto JPG, PNG o WebP.');
  });
  try {
    return await compressToLimit(bitmap, createEncoder(bitmap));
  } finally {
    bitmap.close();
  }
}
