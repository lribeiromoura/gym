import type {
  MigrationMode,
  MigrationPayloadData,
  SyncAction,
  SyncEntityType,
  SyncOperation,
} from '@/types/sync';

export const MAX_PUSH_OPERATIONS = 200;
export const MAX_PUSH_PAYLOAD_BYTES = 2 * 1024 * 1024;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_PROGRESS_PHOTOS_PER_ACCOUNT = 200;

export const VALID_ENTITY_TYPES = [
  'preferences',
  'custom_exercise',
  'routine_folder',
  'routine',
  'workout_session',
  'body_measurement',
  'progress_photo',
  'custom_food',
  'food_log',
  'water_log',
  'saved_meal',
] as const satisfies readonly SyncEntityType[];

export const VALID_MEAL_SLOTS = [
  'breakfast',
  'lunch',
  'dinner',
  'snacks',
] as const;

export const VALID_POSES = ['Frente', 'Costas', 'Perfil'] as const;

export const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];
export type ValidPose = (typeof VALID_POSES)[number];
export type ValidMealSlot = (typeof VALID_MEAL_SLOTS)[number];

const VALID_ACTIONS: readonly SyncAction[] = ['upsert', 'delete'];
const VALID_MIGRATION_MODES: readonly MigrationMode[] = ['merge', 'replace'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}(?:[Tt]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:[Zz]|[+-]\d{2}:?\d{2})?)?$/;
const SAFE_USER_ID_RE = /^[a-zA-Z0-9._-]+$/;
const SAFE_STORAGE_PATH_RE = /^[a-zA-Z0-9._/-]+$/;
const UNSAFE_ID_CHARS_RE = /[/\\\x00-\x1f\x7f]/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function includesValue<T extends string>(
  list: readonly T[],
  value: unknown
): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

/**
 * Detects real image MIME type by inspecting binary magic bytes (JPEG, PNG, WebP).
 * Returns null for spoofed, unsupported, or truncated byte buffers.
 */
export function detectImageMimeFromMagicBytes(
  bytes: Uint8Array
): AllowedImageMime | null {
  if (!(bytes instanceof Uint8Array) || bytes.length < 3) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: "RIFF" (52 49 46 46) at 0..3 and "WEBP" (57 45 42 50) at 8..11
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Validates that a private storage path belongs strictly to the given user
 * and contains no path traversal or unsafe characters.
 */
export function isValidStoragePathForUser(
  storagePath: string,
  userId: string
): boolean {
  if (typeof storagePath !== 'string' || typeof userId !== 'string') {
    return false;
  }

  if (
    userId.length === 0 ||
    storagePath.length === 0 ||
    !SAFE_USER_ID_RE.test(userId) ||
    userId.includes('..')
  ) {
    return false;
  }

  if (
    storagePath.startsWith('/') ||
    storagePath.endsWith('/') ||
    storagePath.includes('\\') ||
    storagePath.includes('..') ||
    storagePath.includes('//') ||
    !SAFE_STORAGE_PATH_RE.test(storagePath)
  ) {
    return false;
  }

  const prefix = `${userId}/`;
  if (!storagePath.startsWith(prefix)) {
    return false;
  }

  const relativePath = storagePath.slice(prefix.length);
  if (relativePath.length === 0) {
    return false;
  }

  const segments = relativePath.split('/');
  return segments.every(
    (segment) => segment.length > 0 && segment !== '.' && segment !== '..'
  );
}

/**
 * Validates a calendar date string in strict YYYY-MM-DD format.
 */
export function isValidIsoDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    return false;
  }

  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Validates an ISO-8601 date/timestamp string parseable by Date.parse.
 */
export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_TIMESTAMP_RE.test(value)) {
    return false;
  }

  if (!isValidIsoDateString(value.slice(0, 10))) {
    return false;
  }

  return Number.isFinite(Date.parse(value));
}

function validateDomainPayload(
  opId: string,
  entityType: SyncEntityType,
  payload: Record<string, unknown>
): string | null {
  switch (entityType) {
    case 'workout_session': {
      const duration =
        payload.durationSeconds !== undefined
          ? payload.durationSeconds
          : payload.duration_seconds;
      if (duration !== undefined && !isFiniteNonNegativeNumber(duration)) {
        return `Operação "${opId}": duração do treino deve ser um número maior ou igual a zero.`;
      }
      return null;
    }

    case 'food_log': {
      const mealSlot =
        payload.mealSlot !== undefined ? payload.mealSlot : payload.meal_slot;
      if (
        mealSlot !== undefined &&
        !includesValue(VALID_MEAL_SLOTS, mealSlot)
      ) {
        return `Operação "${opId}": turno da refeição (meal_slot) inválido.`;
      }
      return null;
    }

    case 'water_log': {
      const waterMl =
        payload.waterMl !== undefined ? payload.waterMl : payload.water_ml;
      if (waterMl !== undefined && !isFiniteNonNegativeNumber(waterMl)) {
        return `Operação "${opId}": consumo de água (water_ml) deve ser um número maior ou igual a zero.`;
      }
      return null;
    }

    case 'progress_photo': {
      if (
        payload.pose !== undefined &&
        !includesValue(VALID_POSES, payload.pose)
      ) {
        return `Operação "${opId}": pose da foto inválida. Use Frente, Costas ou Perfil.`;
      }
      return null;
    }

    default:
      return null;
  }
}

function validateSingleOperation(
  rawOp: unknown,
  index: number
): { ok: true; operation: SyncOperation } | { ok: false; error: string } {
  if (!isPlainObject(rawOp)) {
    return {
      ok: false,
      error: `Operação na posição ${index} está em formato inválido.`,
    };
  }

  if (!isNonEmptyString(rawOp.opId)) {
    return {
      ok: false,
      error: `Operação na posição ${index} possui "opId" inválido.`,
    };
  }
  const opId = rawOp.opId;

  if (!includesValue(VALID_ENTITY_TYPES, rawOp.entityType)) {
    return {
      ok: false,
      error: `Operação "${opId}" possui tipo de entidade ("entityType") inválido.`,
    };
  }
  const entityType = rawOp.entityType;

  if (!isNonEmptyString(rawOp.entityId)) {
    return {
      ok: false,
      error: `Operação "${opId}" possui "entityId" inválido.`,
    };
  }
  const entityId = rawOp.entityId;

  if (!includesValue(VALID_ACTIONS, rawOp.action)) {
    return {
      ok: false,
      error: `Operação "${opId}" possui ação ("action") inválida. Use "upsert" ou "delete".`,
    };
  }
  const action = rawOp.action;

  if (!isValidIsoTimestamp(rawOp.updatedAt)) {
    return {
      ok: false,
      error: `Operação "${opId}" possui carimbo de data/hora ("updatedAt") inválido.`,
    };
  }
  const updatedAt = rawOp.updatedAt;

  if (action === 'upsert') {
    if (!isPlainObject(rawOp.payload)) {
      return {
        ok: false,
        error: `Operação "${opId}" de atualização exige um objeto "payload" válido.`,
      };
    }

    const domainError = validateDomainPayload(opId, entityType, rawOp.payload);
    if (domainError) {
      return { ok: false, error: domainError };
    }

    return {
      ok: true,
      operation: {
        opId,
        entityType,
        entityId,
        action,
        payload: rawOp.payload,
        updatedAt,
      },
    };
  }

  return {
    ok: true,
    operation: {
      opId,
      entityType,
      entityId,
      action,
      ...(rawOp.payload !== undefined ? { payload: rawOp.payload } : {}),
      updatedAt,
    },
  };
}

/**
 * Validates a push sync batch payload against size, count, schema, and domain rules.
 */
export function validatePushBatch(
  body: unknown,
  rawByteLength?: number
): { ok: true; operations: SyncOperation[] } | { ok: false; error: string } {
  if (rawByteLength !== undefined) {
    if (
      typeof rawByteLength !== 'number' ||
      !Number.isFinite(rawByteLength) ||
      rawByteLength < 0
    ) {
      return {
        ok: false,
        error: 'Tamanho do corpo da requisição inválido.',
      };
    }

    if (rawByteLength > MAX_PUSH_PAYLOAD_BYTES) {
      return {
        ok: false,
        error: 'O lote de sincronização excede o limite máximo de 2 MB.',
      };
    }
  }

  if (!isPlainObject(body)) {
    return {
      ok: false,
      error: 'Corpo da requisição inválido. Esperado um objeto JSON.',
    };
  }

  if (!Array.isArray(body.operations)) {
    return {
      ok: false,
      error: 'O campo "operations" é obrigatório e deve ser uma lista.',
    };
  }

  if (body.operations.length > MAX_PUSH_OPERATIONS) {
    return {
      ok: false,
      error: `O lote excede o limite máximo de ${MAX_PUSH_OPERATIONS} operações por envio.`,
    };
  }

  const operations: SyncOperation[] = [];
  for (let i = 0; i < body.operations.length; i += 1) {
    const result = validateSingleOperation(body.operations[i], i);
    if (!result.ok) {
      return result;
    }
    operations.push(result.operation);
  }

  return { ok: true, operations };
}

/**
 * Validates the guided migration / batch restore request payload.
 */
export function validateMigratePayload(
  body: unknown
):
  | { ok: true; mode: MigrationMode; data: MigrationPayloadData }
  | { ok: false; error: string } {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      error: 'Corpo da requisição de migração inválido.',
    };
  }

  if (!includesValue(VALID_MIGRATION_MODES, body.mode)) {
    return {
      ok: false,
      error: 'Modo de migração inválido. Use "merge" ou "replace".',
    };
  }

  if (!isPlainObject(body.data)) {
    return {
      ok: false,
      error: 'O campo "data" é obrigatório e deve ser um objeto válido.',
    };
  }

  const data = body.data;
  const arrayKeys = [
    'exercises',
    'deletedExerciseIds',
    'folders',
    'routines',
    'workoutHistory',
    'measurements',
  ] as const;

  for (const key of arrayKeys) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      return {
        ok: false,
        error: `O campo "data.${key}" deve ser uma lista válida.`,
      };
    }
  }

  if (data.settings !== undefined && !isPlainObject(data.settings)) {
    return {
      ok: false,
      error: 'O campo "data.settings" deve ser um objeto válido.',
    };
  }

  if (data.nutrition !== undefined) {
    if (!isPlainObject(data.nutrition)) {
      return {
        ok: false,
        error: 'O campo "data.nutrition" deve ser um objeto válido.',
      };
    }

    const nutritionArrayKeys = ['customFoods', 'foodLogs', 'savedMeals'] as const;
    for (const key of nutritionArrayKeys) {
      if (
        data.nutrition[key] !== undefined &&
        !Array.isArray(data.nutrition[key])
      ) {
        return {
          ok: false,
          error: `O campo "data.nutrition.${key}" deve ser uma lista válida.`,
        };
      }
    }

    const nutritionObjectKeys = ['waterByDate', 'profile', 'goals'] as const;
    for (const key of nutritionObjectKeys) {
      if (
        data.nutrition[key] !== undefined &&
        !isPlainObject(data.nutrition[key])
      ) {
        return {
          ok: false,
          error: `O campo "data.nutrition.${key}" deve ser um objeto válido.`,
        };
      }
    }
  }

  return {
    ok: true,
    mode: body.mode,
    data: data as unknown as MigrationPayloadData,
  };
}

function parseWeightKg(rawWeight: unknown): number | null {
  if (typeof rawWeight === 'number') {
    return isFiniteNonNegativeNumber(rawWeight) ? rawWeight : null;
  }

  if (typeof rawWeight === 'string') {
    const trimmed = rawWeight.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const parsed = Number(trimmed);
    return isFiniteNonNegativeNumber(parsed) ? parsed : null;
  }

  return null;
}

/**
 * Validates progress photo upload metadata fields.
 */
export function validatePhotoMetadata(input: {
  id: unknown;
  date: unknown;
  weightKg: unknown;
  caption: unknown;
  pose: unknown;
  updatedAt: unknown;
}):
  | {
      ok: true;
      value: {
        id: string;
        date: string;
        weightKg: number;
        caption: string;
        pose: ValidPose;
        updatedAt: string;
      };
    }
  | { ok: false; error: string } {
  if (!isPlainObject(input)) {
    return { ok: false, error: 'Metadados da foto inválidos.' };
  }

  if (
    !isNonEmptyString(input.id) ||
    UNSAFE_ID_CHARS_RE.test(input.id) ||
    input.id.includes('..')
  ) {
    return {
      ok: false,
      error: 'Identificador ("id") da foto inválido.',
    };
  }

  if (!isValidIsoDateString(input.date)) {
    return {
      ok: false,
      error: 'Data da foto inválida. Utilize o formato AAAA-MM-DD.',
    };
  }

  const weightKg = parseWeightKg(input.weightKg);
  if (weightKg === null) {
    return {
      ok: false,
      error: 'Peso associado à foto deve ser um número maior ou igual a zero.',
    };
  }

  let caption = '';
  if (input.caption !== undefined && input.caption !== null) {
    if (typeof input.caption !== 'string') {
      return {
        ok: false,
        error: 'Legenda da foto deve ser um texto válido.',
      };
    }
    caption = input.caption;
  }

  if (!includesValue(VALID_POSES, input.pose)) {
    return {
      ok: false,
      error: 'Pose inválida. Escolha entre Frente, Costas ou Perfil.',
    };
  }

  if (!isValidIsoTimestamp(input.updatedAt)) {
    return {
      ok: false,
      error: 'Carimbo de data/hora ("updatedAt") da foto inválido.',
    };
  }

  return {
    ok: true,
    value: {
      id: input.id.trim(),
      date: input.date,
      weightKg,
      caption,
      pose: input.pose,
      updatedAt: input.updatedAt,
    },
  };
}
