import { describe, it, expect } from 'vitest';
import {
  validatePhotoFileMeta,
  calculateResizedDimensions,
  dataUrlToBlob,
  MAX_ORIGINAL_PHOTO_BYTES,
} from './image-compression';

describe('image-compression', () => {
  describe('validatePhotoFileMeta', () => {
    it('accepts valid JPEG, PNG, and WebP files within size limits', () => {
      const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
      for (const type of validTypes) {
        const result = validatePhotoFileMeta({
          type,
          size: 1024 * 1024, // 1 MB
          name: 'test.jpg',
        });
        expect(result).toEqual({
          ok: true,
          mimeType: type,
        });
      }
    });

    it('rejects unsupported MIME types with pt-BR error message', () => {
      const unsupported = ['image/gif', 'text/plain', 'application/pdf', 'image/svg+xml'];
      for (const type of unsupported) {
        const result = validatePhotoFileMeta({
          type,
          size: 1024 * 1024,
          name: 'file.txt',
        });
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error).toContain('Formato de imagem não suportado');
        }
      }
    });

    it('rejects size 0 or negative size with pt-BR error message', () => {
      const invalidSizes = [0, -100];
      for (const size of invalidSizes) {
        const result = validatePhotoFileMeta({
          type: 'image/jpeg',
          size,
          name: 'empty.jpg',
        });
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error).toContain('vazio ou é inválido');
        }
      }
    });

    it('rejects files larger than 10 MB with pt-BR error message', () => {
      const result = validatePhotoFileMeta({
        type: 'image/jpeg',
        size: MAX_ORIGINAL_PHOTO_BYTES + 1,
        name: 'huge.jpg',
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain('10 MB');
      }
    });
  });

  describe('calculateResizedDimensions', () => {
    it('scales landscape dimensions proportionally when larger than maxDimension', () => {
      const dims = calculateResizedDimensions(3840, 2160, 1920);
      expect(dims).toEqual({ width: 1920, height: 1080 });
    });

    it('scales portrait dimensions proportionally when larger than maxDimension', () => {
      const dims = calculateResizedDimensions(1080, 3840, 1920);
      expect(dims).toEqual({ width: 540, height: 1920 });
    });

    it('does not upscale smaller images', () => {
      const dims = calculateResizedDimensions(800, 600, 1920);
      expect(dims).toEqual({ width: 800, height: 600 });
    });

    it('returns { width: 0, height: 0 } for invalid or zero dimensions', () => {
      expect(calculateResizedDimensions(0, 1000)).toEqual({ width: 0, height: 0 });
      expect(calculateResizedDimensions(1000, 0)).toEqual({ width: 0, height: 0 });
      expect(calculateResizedDimensions(-100, 500)).toEqual({ width: 0, height: 0 });
      expect(calculateResizedDimensions(NaN, 500)).toEqual({ width: 0, height: 0 });
    });
  });

  describe('dataUrlToBlob', () => {
    it('converts valid base64 data URLs for JPEG, PNG, and WebP', () => {
      const base64Jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
      const result = dataUrlToBlob(base64Jpeg);
      expect(result).not.toBeNull();
      expect(result?.mimeType).toBe('image/jpeg');
      expect(result?.blob).toBeInstanceOf(Blob);
    });

    it('returns null for invalid or unsupported MIME data URLs', () => {
      expect(dataUrlToBlob('not-a-data-url')).toBeNull();
      expect(dataUrlToBlob('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')).toBeNull();
      expect(dataUrlToBlob('data:image/jpeg;notbase64,abc')).toBeNull();
      expect(dataUrlToBlob('data:image/jpeg;base64,')).toBeNull();
    });
  });
});
