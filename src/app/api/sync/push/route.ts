import { NextRequest, NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import {
  databaseUnavailableResponse,
  getServerSession,
  unauthorizedResponse,
} from '@/lib/auth';
import { resolveUserSettings } from '@/lib/backup';
import { isDatabaseConfigured, withTransaction } from '@/lib/db';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/rate-limit';
import {
  deletePrivatePhoto,
  isSupabaseStorageConfigured,
} from '@/lib/supabase-storage';
import {
  isValidIsoDateString,
  isValidIsoTimestamp,
  MAX_PUSH_PAYLOAD_BYTES,
  VALID_MEAL_SLOTS,
  validatePushBatch,
} from '@/lib/sync-validation';
import type {
  SyncOperation,
  SyncPushRejectedOp,
  SyncPushResponse,
} from '@/types/sync';
import type { UserSettings } from '@/types/workout';

const SOFT_DELETE_TABLE_BY_ENTITY = {
  custom_exercise: 'custom_exercises',
  routine_folder: 'routine_folders',
  routine: 'routines',
  workout_session: 'workout_sessions',
  body_measurement: 'body_measurements',
  progress_photo: 'progress_photos',
  custom_food: 'custom_foods',
  food_log: 'food_logs',
  saved_meal: 'saved_meals',
} as const;

type SoftDeletableEntity = keyof typeof SOFT_DELETE_TABLE_BY_ENTITY;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function asInteger(value: unknown, fallback = 0, min = Number.MIN_SAFE_INTEGER): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(min, Math.round(value));
  }
  return fallback;
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return fallback;
}

function resolveTimestampField(value: unknown, fallback: string): string | null {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (isValidIsoTimestamp(value)) {
    return value;
  }
  return null;
}

function isValidMealSlot(value: unknown): value is (typeof VALID_MEAL_SLOTS)[number] {
  return (
    typeof value === 'string' &&
    (VALID_MEAL_SLOTS as readonly string[]).includes(value)
  );
}

function rejectOp(
  rejectedOps: SyncPushRejectedOp[],
  op: SyncOperation,
  reason: string
): void {
  rejectedOps.push({
    opId: op.opId,
    entityType: op.entityType,
    entityId: op.entityId,
    reason,
  });
}

async function applySoftDelete(
  client: PoolClient,
  entityType: SoftDeletableEntity,
  userId: string,
  entityId: string,
  updatedAt: string
): Promise<string | null> {
  const tableName = SOFT_DELETE_TABLE_BY_ENTITY[entityType];
  if (entityType === 'progress_photo') {
    const res = await client.query<{ storage_path: string }>(
      `UPDATE ${tableName}
       SET deleted_at = $3::timestamptz,
           updated_at = $3::timestamptz
       WHERE user_id = $1
         AND id = $2
         AND updated_at <= $3::timestamptz
       RETURNING storage_path`,
      [userId, entityId, updatedAt]
    );
    return res.rows[0]?.storage_path ?? null;
  }

  await client.query(
    `UPDATE ${tableName}
     SET deleted_at = $3::timestamptz,
         updated_at = $3::timestamptz
     WHERE user_id = $1
       AND id = $2
       AND updated_at <= $3::timestamptz`,
    [userId, entityId, updatedAt]
  );
  return null;
}

async function applyPreferencesUpsert(
  client: PoolClient,
  userId: string,
  op: SyncOperation
): Promise<string | null> {
  if (!isPlainObject(op.payload)) {
    return 'Payload de preferências inválido.';
  }

  const payload = op.payload;
  const settingsJson = isPlainObject(payload.settings)
    ? JSON.stringify(resolveUserSettings(payload.settings as Partial<UserSettings>))
    : null;

  const rawDeletedIds =
    payload.deletedExerciseIds !== undefined
      ? payload.deletedExerciseIds
      : payload.deleted_exercise_ids;
  const deletedExerciseIds = Array.isArray(rawDeletedIds)
    ? rawDeletedIds.filter((id): id is string => typeof id === 'string')
    : null;

  const rawProfile =
    payload.nutritionProfile !== undefined
      ? payload.nutritionProfile
      : payload.nutrition_profile;
  const nutritionProfileJson = isPlainObject(rawProfile)
    ? JSON.stringify(rawProfile)
    : null;

  const rawGoals =
    payload.nutritionGoals !== undefined
      ? payload.nutritionGoals
      : payload.nutrition_goals;
  const nutritionGoalsJson = isPlainObject(rawGoals)
    ? JSON.stringify(rawGoals)
    : null;

  const hasPrompt =
    'nutritionAIReportPrompt' in payload || 'nutrition_ai_report_prompt' in payload;
  const rawPrompt =
    payload.nutritionAIReportPrompt !== undefined
      ? payload.nutritionAIReportPrompt
      : payload.nutrition_ai_report_prompt;
  const promptValue = typeof rawPrompt === 'string' ? rawPrompt : null;

  await client.query(
    `INSERT INTO user_preferences (
       user_id,
       settings,
       deleted_exercise_ids,
       nutrition_profile,
       nutrition_goals,
       nutrition_ai_report_prompt,
       updated_at
     )
     VALUES (
       $1,
       COALESCE($2::jsonb, '{}'::jsonb),
       COALESCE($3::text[], '{}'::text[]),
       COALESCE($4::jsonb, '{}'::jsonb),
       COALESCE($5::jsonb, '{}'::jsonb),
       $7,
       $8::timestamptz
     )
     ON CONFLICT (user_id) DO UPDATE
       SET settings = COALESCE($2::jsonb, user_preferences.settings),
           deleted_exercise_ids = COALESCE($3::text[], user_preferences.deleted_exercise_ids),
           nutrition_profile = COALESCE($4::jsonb, user_preferences.nutrition_profile),
           nutrition_goals = COALESCE($5::jsonb, user_preferences.nutrition_goals),
           nutrition_ai_report_prompt = CASE
             WHEN $6 THEN $7
             ELSE user_preferences.nutrition_ai_report_prompt
           END,
           updated_at = EXCLUDED.updated_at
       WHERE EXCLUDED.updated_at >= user_preferences.updated_at`,
    [
      userId,
      settingsJson,
      deletedExerciseIds,
      nutritionProfileJson,
      nutritionGoalsJson,
      hasPrompt,
      promptValue,
      op.updatedAt,
    ]
  );

  return null;
}

async function applyOperation(
  client: PoolClient,
  userId: string,
  op: SyncOperation,
  deletedStoragePaths: string[]
): Promise<string | null> {
  if (op.entityType === 'preferences') {
    if (op.action === 'delete') {
      return 'Preferências da conta não suportam exclusão direta.';
    }
    return applyPreferencesUpsert(client, userId, op);
  }

  if (op.entityType === 'water_log') {
    const payload = isPlainObject(op.payload) ? op.payload : null;
    const date = isValidIsoDateString(op.entityId)
      ? op.entityId
      : isValidIsoDateString(payload?.date)
        ? payload.date
        : null;

    if (!date) {
      return 'Data do registro de água inválida. Utilize o formato AAAA-MM-DD.';
    }

    if (op.action === 'delete') {
      await client.query(
        `INSERT INTO water_logs (user_id, date, water_ml, updated_at)
         VALUES ($1, $2, 0, $3::timestamptz)
         ON CONFLICT (user_id, date) DO UPDATE
           SET water_ml = 0,
               updated_at = EXCLUDED.updated_at
           WHERE EXCLUDED.updated_at >= water_logs.updated_at`,
        [userId, date, op.updatedAt]
      );
      return null;
    }

    if (!payload) {
      return 'Payload do registro de água inválido.';
    }

    const rawWaterMl =
      payload.waterMl !== undefined ? payload.waterMl : payload.water_ml;
    const waterMl = asInteger(rawWaterMl, 0, 0);

    await client.query(
      `INSERT INTO water_logs (user_id, date, water_ml, updated_at)
       VALUES ($1, $2, $3, $4::timestamptz)
       ON CONFLICT (user_id, date) DO UPDATE
         SET water_ml = EXCLUDED.water_ml,
             updated_at = EXCLUDED.updated_at
         WHERE EXCLUDED.updated_at >= water_logs.updated_at`,
      [userId, date, waterMl, op.updatedAt]
    );
    return null;
  }

  if (op.entityType === 'progress_photo') {
    if (op.action === 'upsert') {
      return 'Use /api/photos/upload para envio de fotos.';
    }
    const storagePath = await applySoftDelete(
      client,
      'progress_photo',
      userId,
      op.entityId,
      op.updatedAt
    );
    if (storagePath) {
      deletedStoragePaths.push(storagePath);
    }
    return null;
  }

  if (op.action === 'delete') {
    await applySoftDelete(client, op.entityType, userId, op.entityId, op.updatedAt);
    return null;
  }

  if (!isPlainObject(op.payload)) {
    return 'Payload da operação inválido.';
  }

  const payload = op.payload;

  switch (op.entityType) {
    case 'custom_exercise': {
      const normalizedPayload = { ...payload, id: op.entityId };
      await client.query(
        `INSERT INTO custom_exercises (user_id, id, payload, updated_at, deleted_at)
         VALUES ($1, $2, $3::jsonb, $4::timestamptz, NULL)
         ON CONFLICT (user_id, id) DO UPDATE
           SET payload = EXCLUDED.payload,
               updated_at = EXCLUDED.updated_at,
               deleted_at = NULL
           WHERE EXCLUDED.updated_at >= custom_exercises.updated_at`,
        [userId, op.entityId, JSON.stringify(normalizedPayload), op.updatedAt]
      );
      return null;
    }

    case 'routine_folder': {
      const name =
        typeof payload.name === 'string' && payload.name.trim().length > 0
          ? payload.name.trim()
          : null;
      if (!name) {
        return 'Nome da pasta de rotinas é obrigatório.';
      }
      const rawOrder =
        payload.order !== undefined
          ? payload.order
          : payload.sortOrder !== undefined
            ? payload.sortOrder
            : payload.sort_order;
      const sortOrder = asInteger(rawOrder, 0);

      await client.query(
        `INSERT INTO routine_folders (user_id, id, name, sort_order, updated_at, deleted_at)
         VALUES ($1, $2, $3, $4, $5::timestamptz, NULL)
         ON CONFLICT (user_id, id) DO UPDATE
           SET name = EXCLUDED.name,
               sort_order = EXCLUDED.sort_order,
               updated_at = EXCLUDED.updated_at,
               deleted_at = NULL
           WHERE EXCLUDED.updated_at >= routine_folders.updated_at`,
        [userId, op.entityId, name, sortOrder, op.updatedAt]
      );
      return null;
    }

    case 'routine': {
      const folderId = asOptionalString(
        payload.folderId !== undefined ? payload.folderId : payload.folder_id
      );
      const title =
        typeof payload.title === 'string' ? payload.title : 'Rotina sem título';
      const description =
        typeof payload.description === 'string' ? payload.description : '';
      const exercises = Array.isArray(payload.exercises) ? payload.exercises : [];

      await client.query(
        `INSERT INTO routines (user_id, id, folder_id, title, description, exercises, updated_at, deleted_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::timestamptz, NULL)
         ON CONFLICT (user_id, id) DO UPDATE
           SET folder_id = EXCLUDED.folder_id,
               title = EXCLUDED.title,
               description = EXCLUDED.description,
               exercises = EXCLUDED.exercises,
               updated_at = EXCLUDED.updated_at,
               deleted_at = NULL
           WHERE EXCLUDED.updated_at >= routines.updated_at`,
        [
          userId,
          op.entityId,
          folderId,
          title,
          description,
          JSON.stringify(exercises),
          op.updatedAt,
        ]
      );
      return null;
    }

    case 'workout_session': {
      const title =
        typeof payload.title === 'string' ? payload.title : 'Treino';
      const routineId = asOptionalString(
        payload.routineId !== undefined ? payload.routineId : payload.routine_id
      );
      const startTime = resolveTimestampField(
        payload.startTime !== undefined ? payload.startTime : payload.start_time,
        op.updatedAt
      );
      const endTime = resolveTimestampField(
        payload.endTime !== undefined ? payload.endTime : payload.end_time,
        startTime ?? op.updatedAt
      );

      if (!startTime || !endTime) {
        return 'Carimbo de início/término da sessão de treino inválido.';
      }

      const durationSeconds = asInteger(
        payload.durationSeconds !== undefined
          ? payload.durationSeconds
          : payload.duration_seconds,
        0,
        0
      );
      const description =
        typeof payload.description === 'string' ? payload.description : '';
      const photoUrl = asOptionalString(
        payload.photoUrl !== undefined ? payload.photoUrl : payload.photo_url
      );
      const exercises = Array.isArray(payload.exercises) ? payload.exercises : [];
      const totalVolumeKg = asFiniteNumber(
        payload.totalVolumeKg !== undefined
          ? payload.totalVolumeKg
          : payload.total_volume_kg,
        0
      );
      const totalSets = asInteger(
        payload.totalSets !== undefined ? payload.totalSets : payload.total_sets,
        0,
        0
      );
      const prCount = asInteger(
        payload.prCount !== undefined ? payload.prCount : payload.pr_count,
        0,
        0
      );

      await client.query(
        `INSERT INTO workout_sessions (
           user_id,
           id,
           title,
           routine_id,
           start_time,
           end_time,
           duration_seconds,
           description,
           photo_url,
           exercises,
           total_volume_kg,
           total_sets,
           pr_count,
           updated_at,
           deleted_at
         )
         VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, $7, $8, $9, $10::jsonb, $11, $12, $13, $14::timestamptz, NULL)
         ON CONFLICT (user_id, id) DO UPDATE
           SET title = EXCLUDED.title,
               routine_id = EXCLUDED.routine_id,
               start_time = EXCLUDED.start_time,
               end_time = EXCLUDED.end_time,
               duration_seconds = EXCLUDED.duration_seconds,
               description = EXCLUDED.description,
               photo_url = EXCLUDED.photo_url,
               exercises = EXCLUDED.exercises,
               total_volume_kg = EXCLUDED.total_volume_kg,
               total_sets = EXCLUDED.total_sets,
               pr_count = EXCLUDED.pr_count,
               updated_at = EXCLUDED.updated_at,
               deleted_at = NULL
           WHERE EXCLUDED.updated_at >= workout_sessions.updated_at`,
        [
          userId,
          op.entityId,
          title,
          routineId,
          startTime,
          endTime,
          durationSeconds,
          description,
          photoUrl,
          JSON.stringify(exercises),
          totalVolumeKg,
          totalSets,
          prCount,
          op.updatedAt,
        ]
      );
      return null;
    }

    case 'body_measurement': {
      const date = isValidIsoDateString(payload.date)
        ? payload.date
        : op.updatedAt.slice(0, 10);
      const normalizedPayload = { ...payload, id: op.entityId, date };

      await client.query(
        `INSERT INTO body_measurements (user_id, id, date, payload, updated_at, deleted_at)
         VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz, NULL)
         ON CONFLICT (user_id, id) DO UPDATE
           SET date = EXCLUDED.date,
               payload = EXCLUDED.payload,
               updated_at = EXCLUDED.updated_at,
               deleted_at = NULL
           WHERE EXCLUDED.updated_at >= body_measurements.updated_at`,
        [
          userId,
          op.entityId,
          date,
          JSON.stringify(normalizedPayload),
          op.updatedAt,
        ]
      );
      return null;
    }

    case 'custom_food': {
      const normalizedPayload = { ...payload, id: op.entityId };
      await client.query(
        `INSERT INTO custom_foods (user_id, id, payload, updated_at, deleted_at)
         VALUES ($1, $2, $3::jsonb, $4::timestamptz, NULL)
         ON CONFLICT (user_id, id) DO UPDATE
           SET payload = EXCLUDED.payload,
               updated_at = EXCLUDED.updated_at,
               deleted_at = NULL
           WHERE EXCLUDED.updated_at >= custom_foods.updated_at`,
        [userId, op.entityId, JSON.stringify(normalizedPayload), op.updatedAt]
      );
      return null;
    }

    case 'food_log': {
      const date = isValidIsoDateString(payload.date)
        ? payload.date
        : op.updatedAt.slice(0, 10);
      const rawMealSlot =
        payload.mealSlot !== undefined ? payload.mealSlot : payload.meal_slot;
      if (!isValidMealSlot(rawMealSlot)) {
        return 'Turno da refeição (mealSlot) obrigatório e inválido.';
      }
      const normalizedPayload = {
        ...payload,
        id: op.entityId,
        date,
        mealSlot: rawMealSlot,
      };

      await client.query(
        `INSERT INTO food_logs (user_id, id, date, meal_slot, payload, updated_at, deleted_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::timestamptz, NULL)
         ON CONFLICT (user_id, id) DO UPDATE
           SET date = EXCLUDED.date,
               meal_slot = EXCLUDED.meal_slot,
               payload = EXCLUDED.payload,
               updated_at = EXCLUDED.updated_at,
               deleted_at = NULL
           WHERE EXCLUDED.updated_at >= food_logs.updated_at`,
        [
          userId,
          op.entityId,
          date,
          rawMealSlot,
          JSON.stringify(normalizedPayload),
          op.updatedAt,
        ]
      );
      return null;
    }

    case 'saved_meal': {
      const name =
        typeof payload.name === 'string' && payload.name.trim().length > 0
          ? payload.name.trim()
          : 'Refeição salva';
      const rawDefaultSlot =
        payload.defaultMealSlot !== undefined
          ? payload.defaultMealSlot
          : payload.default_meal_slot;
      const defaultMealSlot = isValidMealSlot(rawDefaultSlot)
        ? rawDefaultSlot
        : null;
      const items = Array.isArray(payload.items) ? payload.items : [];

      await client.query(
        `INSERT INTO saved_meals (user_id, id, name, default_meal_slot, items, updated_at, deleted_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::timestamptz, NULL)
         ON CONFLICT (user_id, id) DO UPDATE
           SET name = EXCLUDED.name,
               default_meal_slot = EXCLUDED.default_meal_slot,
               items = EXCLUDED.items,
               updated_at = EXCLUDED.updated_at,
               deleted_at = NULL
           WHERE EXCLUDED.updated_at >= saved_meals.updated_at`,
        [
          userId,
          op.entityId,
          name,
          defaultMealSlot,
          JSON.stringify(items),
          op.updatedAt,
        ]
      );
      return null;
    }
  }
}

export async function POST(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return databaseUnavailableResponse();
  }

  const session = await getServerSession(req.headers);
  if (!session) {
    return unauthorizedResponse();
  }

  const userId = session.user.id;
  const rateLimit = checkRateLimit(
    `sync:push:${userId}`,
    RATE_LIMIT_PRESETS.syncPush
  );
  if (!rateLimit.allowed) {
    return rateLimitExceededResponse(
      rateLimit.retryAfterSeconds,
      'Muitas requisições de sincronização. Aguarde alguns segundos e tente novamente.'
    );
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return NextResponse.json(
      { error: 'Não foi possível ler o corpo da requisição.' },
      { status: 400 }
    );
  }

  const byteLength = Buffer.byteLength(rawText, 'utf8');
  if (byteLength > MAX_PUSH_PAYLOAD_BYTES) {
    const sizeValidation = validatePushBatch({}, byteLength);
    return NextResponse.json(
      {
        error: sizeValidation.ok
          ? 'O lote de sincronização excede o limite máximo de 2 MB.'
          : sizeValidation.error,
      },
      { status: 400 }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { error: 'Corpo da requisição inválido. Esperado um objeto JSON.' },
      { status: 400 }
    );
  }

  const validation = validatePushBatch(parsed, byteLength);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const operations = validation.operations;
  const appliedOpIds: string[] = [];
  const rejectedOps: SyncPushRejectedOp[] = [];
  const deletedStoragePaths: string[] = [];

  if (operations.length > 0) {
    try {
      await withTransaction(async (client) => {
        for (const op of operations) {
          const rejectionReason = await applyOperation(
            client,
            userId,
            op,
            deletedStoragePaths
          );
          if (rejectionReason) {
            rejectOp(rejectedOps, op, rejectionReason);
          } else {
            appliedOpIds.push(op.opId);
          }
        }
      });
    } catch (error) {
      console.error('[API /api/sync/push] Transaction failed:', error);
      return NextResponse.json(
        { error: 'Erro interno ao aplicar alterações na nuvem.' },
        { status: 500 }
      );
    }

    if (deletedStoragePaths.length > 0 && isSupabaseStorageConfigured()) {
      await Promise.allSettled(
        deletedStoragePaths.map((storagePath) =>
          deletePrivatePhoto({ userId, storagePath })
        )
      );
    }
  }

  return NextResponse.json<SyncPushResponse>(
    {
      appliedOpIds,
      rejectedOps,
      serverTime: new Date().toISOString(),
    },
    { status: 200 }
  );
}
