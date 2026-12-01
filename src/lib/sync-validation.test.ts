import { describe, expect, it } from 'vitest';
import {
  MAX_PUSH_OPERATIONS,
  MAX_PUSH_PAYLOAD_BYTES,
  detectImageMimeFromMagicBytes,
  isValidStoragePathForUser,
  validateMigratePayload,
  validatePhotoMetadata,
  validatePushBatch,
} from '@/lib/sync-validation';

function makeValidOperation(overrides: Record<string, unknown> = {}) {
  return {
    opId: 'op-1',
    entityType: 'workout_session',
    entityId: 'session-1',
    action: 'upsert',
    payload: { durationSeconds: 3600 },
    updatedAt: '2026-05-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('detectImageMimeFromMagicBytes', () => {
  it('detects valid JPEG magic bytes (FF D8 FF)', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    expect(detectImageMimeFromMagicBytes(jpeg)).toBe('image/jpeg');
  });

  it('detects valid PNG magic bytes (89 50 4E 47 0D 0A 1A 0A)', () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);
    expect(detectImageMimeFromMagicBytes(png)).toBe('image/png');
  });

  it('detects valid WebP magic bytes (RIFF....WEBP)', () => {
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, // RIFF
      0x24, 0x00, 0x00, 0x00, // chunk size
      0x57, 0x45, 0x42, 0x50, // WEBP
      0x56, 0x50, 0x38, 0x20,
    ]);
    expect(detectImageMimeFromMagicBytes(webp)).toBe('image/webp');
  });

  it('returns null for spoofed plain text, HTML, or non-WebP RIFF bytes', () => {
    const htmlBytes = new TextEncoder().encode('<html><body><script>alert(1)</script></body></html>');
    const plainTextBytes = new TextEncoder().encode('just some plain text pretending to be jpg');
    const riffWaveBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46,
      0x24, 0x00, 0x00, 0x00,
      0x57, 0x41, 0x56, 0x45, // WAVE instead of WEBP
    ]);

    expect(detectImageMimeFromMagicBytes(htmlBytes)).toBeNull();
    expect(detectImageMimeFromMagicBytes(plainTextBytes)).toBeNull();
    expect(detectImageMimeFromMagicBytes(riffWaveBytes)).toBeNull();
  });

  it('returns null for empty or truncated byte arrays', () => {
    expect(detectImageMimeFromMagicBytes(new Uint8Array([]))).toBeNull();
    expect(detectImageMimeFromMagicBytes(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(
      detectImageMimeFromMagicBytes(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a])
      )
    ).toBeNull();
    expect(
      detectImageMimeFromMagicBytes(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42])
      )
    ).toBeNull();
  });
});

describe('isValidStoragePathForUser', () => {
  const userId = 'user-123';

  it('accepts valid user-scoped storage paths', () => {
    expect(isValidStoragePathForUser(`${userId}/photo-1.webp`, userId)).toBe(true);
    expect(isValidStoragePathForUser(`${userId}/2026/05/photo_1.png`, userId)).toBe(true);
  });

  it('rejects wrong user prefix or prefix collision', () => {
    expect(isValidStoragePathForUser('other-user/photo-1.webp', userId)).toBe(false);
    expect(isValidStoragePathForUser('user-1234/photo-1.webp', userId)).toBe(false);
    expect(isValidStoragePathForUser('photo-1.webp', userId)).toBe(false);
  });

  it('rejects path traversal sequences', () => {
    expect(isValidStoragePathForUser(`${userId}/../other/photo-1.webp`, userId)).toBe(false);
    expect(isValidStoragePathForUser(`../${userId}/photo-1.webp`, userId)).toBe(false);
    expect(isValidStoragePathForUser(`${userId}/..`, userId)).toBe(false);
    expect(isValidStoragePathForUser(`${userId}/./photo-1.webp`, userId)).toBe(false);
  });

  it('rejects leading slash, trailing slash, backslash, and double slash', () => {
    expect(isValidStoragePathForUser(`/${userId}/photo-1.webp`, userId)).toBe(false);
    expect(isValidStoragePathForUser(`${userId}/photo-1.webp/`, userId)).toBe(false);
    expect(isValidStoragePathForUser(`${userId}/`, userId)).toBe(false);
    expect(isValidStoragePathForUser(`${userId}\\photo-1.webp`, userId)).toBe(false);
    expect(isValidStoragePathForUser(`${userId}//photo-1.webp`, userId)).toBe(false);
  });

  it('rejects empty or unsafe userId values', () => {
    expect(isValidStoragePathForUser('user-123/photo-1.webp', '')).toBe(false);
    expect(isValidStoragePathForUser('../photo-1.webp', '..')).toBe(false);
    expect(isValidStoragePathForUser('user/a/photo-1.webp', 'user/a')).toBe(false);
  });
});

describe('validatePushBatch', () => {
  it('accepts a valid batch with multiple entity types and actions', () => {
    const body = {
      operations: [
        makeValidOperation({
          opId: 'op-workout',
          entityType: 'workout_session',
          payload: { duration_seconds: 0 },
        }),
        makeValidOperation({
          opId: 'op-food',
          entityType: 'food_log',
          entityId: 'food-1',
          payload: { meal_slot: 'breakfast' },
        }),
        makeValidOperation({
          opId: 'op-water',
          entityType: 'water_log',
          entityId: '2026-05-01',
          payload: { water_ml: 2500 },
        }),
        makeValidOperation({
          opId: 'op-photo',
          entityType: 'progress_photo',
          entityId: 'photo-1',
          payload: { pose: 'Frente' },
        }),
        makeValidOperation({
          opId: 'op-delete',
          entityType: 'routine',
          entityId: 'routine-1',
          action: 'delete',
          payload: undefined,
        }),
      ],
    };

    const result = validatePushBatch(body, 1024);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.operations).toHaveLength(5);
    }
  });

  it('accepts exactly MAX_PUSH_OPERATIONS and rejects batches with more than 200 ops', () => {
    const maxOps = Array.from({ length: MAX_PUSH_OPERATIONS }, (_, idx) =>
      makeValidOperation({ opId: `op-${idx}`, entityId: `entity-${idx}` })
    );
    expect(validatePushBatch({ operations: maxOps }).ok).toBe(true);

    const tooManyOps = [
      ...maxOps,
      makeValidOperation({ opId: 'op-overflow', entityId: 'entity-overflow' }),
    ];
    const rejected = validatePushBatch({ operations: tooManyOps });
    expect(rejected.ok).toBe(false);
  });

  it('accepts rawByteLength up to 2 MB and rejects rawByteLength > 2 MB or invalid sizes', () => {
    const body = { operations: [makeValidOperation()] };

    expect(validatePushBatch(body, MAX_PUSH_PAYLOAD_BYTES).ok).toBe(true);
    expect(validatePushBatch(body, MAX_PUSH_PAYLOAD_BYTES + 1).ok).toBe(false);
    expect(validatePushBatch(body, -1).ok).toBe(false);
    expect(validatePushBatch(body, Number.NaN).ok).toBe(false);
  });

  it('rejects invalid entityType, action, and updatedAt timestamp', () => {
    expect(
      validatePushBatch({
        operations: [makeValidOperation({ entityType: 'unknown_entity' })],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [makeValidOperation({ action: 'replace' })],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [makeValidOperation({ updatedAt: 'not-a-timestamp' })],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [makeValidOperation({ updatedAt: '2026-02-30T10:00:00Z' })],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [makeValidOperation({ action: 'upsert', payload: null })],
      }).ok
    ).toBe(false);
  });

  it('rejects negative duration_seconds / durationSeconds and negative water_ml / waterMl', () => {
    expect(
      validatePushBatch({
        operations: [
          makeValidOperation({
            entityType: 'workout_session',
            payload: { duration_seconds: -10 },
          }),
        ],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [
          makeValidOperation({
            entityType: 'workout_session',
            payload: { durationSeconds: Number.NaN },
          }),
        ],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [
          makeValidOperation({
            entityType: 'water_log',
            payload: { water_ml: -50 },
          }),
        ],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [
          makeValidOperation({
            entityType: 'water_log',
            payload: { waterMl: -1 },
          }),
        ],
      }).ok
    ).toBe(false);
  });

  it('rejects invalid meal_slot / mealSlot and invalid pose', () => {
    expect(
      validatePushBatch({
        operations: [
          makeValidOperation({
            entityType: 'food_log',
            payload: { meal_slot: 'midnight_snack' },
          }),
        ],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [
          makeValidOperation({
            entityType: 'food_log',
            payload: { mealSlot: 'brunch' },
          }),
        ],
      }).ok
    ).toBe(false);

    expect(
      validatePushBatch({
        operations: [
          makeValidOperation({
            entityType: 'progress_photo',
            payload: { pose: 'Lateral' },
          }),
        ],
      }).ok
    ).toBe(false);
  });
});

describe('validateMigratePayload', () => {
  it('accepts valid merge and replace migration payloads', () => {
    const mergeResult = validateMigratePayload({
      mode: 'merge',
      data: {
        exercises: [],
        deletedExerciseIds: ['ex-1'],
        folders: [],
        routines: [],
        workoutHistory: [],
        measurements: [],
        settings: { unit: 'kg' },
        nutrition: {
          customFoods: [],
          foodLogs: [],
          savedMeals: [],
          waterByDate: { '2026-05-01': 2000 },
          profile: { weightKg: 75 },
          goals: { calories: 2500 },
        },
      },
    });
    expect(mergeResult.ok).toBe(true);
    if (mergeResult.ok) {
      expect(mergeResult.mode).toBe('merge');
    }

    const replaceResult = validateMigratePayload({
      mode: 'replace',
      data: {},
    });
    expect(replaceResult.ok).toBe(true);
    if (replaceResult.ok) {
      expect(replaceResult.mode).toBe('replace');
    }
  });

  it('rejects invalid mode, non-object body, or missing/invalid data', () => {
    expect(validateMigratePayload(null).ok).toBe(false);
    expect(validateMigratePayload({ mode: 'overwrite', data: {} }).ok).toBe(false);
    expect(validateMigratePayload({ data: {} }).ok).toBe(false);
    expect(validateMigratePayload({ mode: 'merge' }).ok).toBe(false);
    expect(validateMigratePayload({ mode: 'merge', data: [] }).ok).toBe(false);
    expect(
      validateMigratePayload({
        mode: 'merge',
        data: { routines: 'not-an-array' },
      }).ok
    ).toBe(false);
    expect(
      validateMigratePayload({
        mode: 'replace',
        data: { settings: ['invalid'] },
      }).ok
    ).toBe(false);
    expect(
      validateMigratePayload({
        mode: 'merge',
        data: { nutrition: { customFoods: 'invalid' } },
      }).ok
    ).toBe(false);
  });
});

describe('validatePhotoMetadata', () => {
  const baseInput = {
    id: 'photo-123',
    date: '2026-05-01',
    weightKg: 78.4,
    caption: 'Check-in mensal',
    pose: 'Frente',
    updatedAt: '2026-05-01T12:30:00.000Z',
  };

  it('accepts valid metadata with numeric or numeric-string weightKg', () => {
    const numericResult = validatePhotoMetadata(baseInput);
    expect(numericResult.ok).toBe(true);
    if (numericResult.ok) {
      expect(numericResult.value).toEqual(baseInput);
    }

    const stringWeightResult = validatePhotoMetadata({
      ...baseInput,
      id: '  photo-456  ',
      weightKg: ' 81.25 ',
      caption: undefined,
      pose: 'Perfil',
    });
    expect(stringWeightResult.ok).toBe(true);
    if (stringWeightResult.ok) {
      expect(stringWeightResult.value.id).toBe('photo-456');
      expect(stringWeightResult.value.weightKg).toBe(81.25);
      expect(stringWeightResult.value.caption).toBe('');
      expect(stringWeightResult.value.pose).toBe('Perfil');
    }
  });

  it('rejects invalid pose', () => {
    expect(
      validatePhotoMetadata({ ...baseInput, pose: 'Side' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, pose: '' }).ok
    ).toBe(false);
  });

  it('rejects bad date or invalid updatedAt', () => {
    expect(
      validatePhotoMetadata({ ...baseInput, date: '01/05/2026' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, date: '2026-02-30' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, date: '2026-05-01T12:00:00Z' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, updatedAt: 'invalid-date' }).ok
    ).toBe(false);
  });

  it('rejects path traversal or unsafe characters in id', () => {
    expect(
      validatePhotoMetadata({ ...baseInput, id: '../secret' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, id: 'folder/photo-1' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, id: 'folder\\photo-1' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, id: '   ' }).ok
    ).toBe(false);
  });

  it('rejects invalid weightKg or non-string caption', () => {
    expect(
      validatePhotoMetadata({ ...baseInput, weightKg: -5 }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, weightKg: 'abc' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, weightKg: '   ' }).ok
    ).toBe(false);
    expect(
      validatePhotoMetadata({ ...baseInput, caption: 123 }).ok
    ).toBe(false);
  });
});
