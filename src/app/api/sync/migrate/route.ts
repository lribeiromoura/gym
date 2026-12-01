import { NextRequest, NextResponse } from 'next/server';
import type { PoolClient } from 'pg';
import {
  databaseUnavailableResponse,
  getServerSession,
  unauthorizedResponse,
} from '@/lib/auth';
import { resolveUserSettings } from '@/lib/backup';
import { isDatabaseConfigured, withTransaction } from '@/lib/db';
import { calculateRecommendedGoals } from '@/lib/nutrition-calculations';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/rate-limit';
import {
  isValidIsoDateString,
  isValidIsoTimestamp,
  VALID_MEAL_SLOTS,
  validateMigratePayload,
} from '@/lib/sync-validation';
import type {
  ActivityLevel,
  FoodItem,
  FoodLogEntry,
  NutritionGoals,
  NutritionGoalType,
  NutritionProfile,
  SavedMeal,
} from '@/types/nutrition';
import type { SyncMigrateResponse } from '@/types/sync';
import type {
  BodyMeasurementEntry,
  Exercise,
  Routine,
  RoutineFolder,
  WorkoutSession,
} from '@/types/workout';

const BATCH_SIZE = 200;

const SOFT_DELETE_TABLES = [
  'custom_exercises',
  'routine_folders',
  'routines',
  'workout_sessions',
  'body_measurements',
  'custom_foods',
  'food_logs',
  'saved_meals',
] as const;

const INITIAL_NUTRITION_PROFILE: NutritionProfile = {
  sex: 'male',
  age: 28,
  heightCm: 175,
  weightKg: 75,
  activityLevel: 'moderate',
  goalType: 'maintain',
};

const VALID_ACTIVITY_LEVELS: readonly ActivityLevel[] = [
  'sedentary',
  'light',
  'moderate',
  'active',
  'very_active',
];

const VALID_GOAL_TYPES: readonly NutritionGoalType[] = [
  'cut_aggressive',
  'cut',
  'maintain',
  'bulk_lean',
  'bulk',
];

interface ColumnSpec {
  name: string;
  cast?: '::jsonb';
}

function resolveNutritionProfile(
  incoming?: Partial<NutritionProfile> | null
): NutritionProfile {
  const safe = incoming && typeof incoming === 'object' ? incoming : {};
  const age =
    typeof safe.age === 'number' && Number.isFinite(safe.age) && safe.age >= 10
      ? Math.min(120, Math.round(safe.age))
      : INITIAL_NUTRITION_PROFILE.age;
  const heightCm =
    typeof safe.heightCm === 'number' &&
    Number.isFinite(safe.heightCm) &&
    safe.heightCm >= 100
      ? Math.min(260, Math.round(safe.heightCm))
      : INITIAL_NUTRITION_PROFILE.heightCm;
  const weightKg =
    typeof safe.weightKg === 'number' &&
    Number.isFinite(safe.weightKg) &&
    safe.weightKg >= 20
      ? Math.min(400, Math.round(safe.weightKg * 10) / 10)
      : INITIAL_NUTRITION_PROFILE.weightKg;

  return {
    sex: safe.sex === 'female' ? 'female' : 'male',
    age,
    heightCm,
    weightKg,
    activityLevel: VALID_ACTIVITY_LEVELS.includes(
      safe.activityLevel as ActivityLevel
    )
      ? (safe.activityLevel as ActivityLevel)
      : INITIAL_NUTRITION_PROFILE.activityLevel,
    goalType: VALID_GOAL_TYPES.includes(safe.goalType as NutritionGoalType)
      ? (safe.goalType as NutritionGoalType)
      : INITIAL_NUTRITION_PROFILE.goalType,
  };
}

function resolveNutritionGoals(
  incoming?: Partial<NutritionGoals> | null,
  fallbackProfile: NutritionProfile = INITIAL_NUTRITION_PROFILE
): NutritionGoals {
  const defaults = calculateRecommendedGoals(fallbackProfile);
  const safe = incoming && typeof incoming === 'object' ? incoming : {};
  const posNum = (v: unknown, fallback: number, min = 0) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min
      ? Math.round(v)
      : fallback;

  return {
    targetCalories: posNum(safe.targetCalories, defaults.targetCalories, 500),
    targetProteinG: posNum(safe.targetProteinG, defaults.targetProteinG, 0),
    targetCarbsG: posNum(safe.targetCarbsG, defaults.targetCarbsG, 0),
    targetFatG: posNum(safe.targetFatG, defaults.targetFatG, 0),
    targetFiberG: posNum(safe.targetFiberG, defaults.targetFiberG, 0),
    targetWaterMl: posNum(safe.targetWaterMl, defaults.targetWaterMl, 250),
    includeWorkoutCalories: Boolean(safe.includeWorkoutCalories),
    customOverride: Boolean(safe.customOverride),
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dedupeById<T extends { id: string }>(rawItems: unknown): T[] {
  if (!Array.isArray(rawItems)) return [];
  const seen = new Set<string>();
  const result: T[] = [];

  for (const item of rawItems) {
    if (!isPlainRecord(item) || typeof item.id !== 'string') continue;
    const id = item.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({ ...item, id } as unknown as T);
  }

  return result;
}

function toNonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.round(value))
    : fallback;
}

function toNonNegativeFloat(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : fallback;
}

async function insertRowsInChunks(
  client: PoolClient,
  table: string,
  columns: readonly ColumnSpec[],
  rows: readonly unknown[][],
  onConflictSql: string
): Promise<void> {
  if (rows.length === 0) return;

  const colNames = columns.map((c) => c.name).join(', ');

  for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
    const chunk = rows.slice(offset, offset + BATCH_SIZE);
    const params: unknown[] = [];
    const valueGroups: string[] = [];
    let paramIndex = 1;

    for (const row of chunk) {
      const placeholders: string[] = [];
      for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
        params.push(row[colIdx]);
        const cast = columns[colIdx].cast ?? '';
        placeholders.push(`$${paramIndex}${cast}`);
        paramIndex += 1;
      }
      valueGroups.push(`(${placeholders.join(', ')})`);
    }

    const sql = `INSERT INTO ${table} (${colNames}) VALUES ${valueGroups.join(', ')} ${onConflictSql}`;
    await client.query(sql, params);
  }
}

/**
 * Applies guided migration or batch JSON restore atomically for the authenticated user.
 */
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
    `sync:migrate:${userId}`,
    RATE_LIMIT_PRESETS.syncMigrate
  );
  if (!rateLimit.allowed) {
    return rateLimitExceededResponse(
      rateLimit.retryAfterSeconds,
      'Muitas requisições de sincronização. Aguarde alguns segundos e tente novamente.'
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Corpo da requisição JSON inválido.' },
      { status: 400 }
    );
  }

  const validation = validateMigratePayload(body);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const { mode, data } = validation;
  const nowIso = new Date().toISOString();
  const isReplace = mode === 'replace';

  const exercises = dedupeById<Exercise>(data.exercises);
  const folders = dedupeById<RoutineFolder>(data.folders);
  const routines = dedupeById<Routine>(data.routines);
  const workoutHistory = dedupeById<WorkoutSession>(data.workoutHistory);
  const measurements = dedupeById<BodyMeasurementEntry>(data.measurements);
  const customFoods = dedupeById<FoodItem>(data.nutrition?.customFoods);
  const foodLogs = dedupeById<FoodLogEntry>(data.nutrition?.foodLogs);
  const savedMeals = dedupeById<SavedMeal>(data.nutrition?.savedMeals);

  const deletedExerciseIds = Array.from(
    new Set(
      (Array.isArray(data.deletedExerciseIds) ? data.deletedExerciseIds : [])
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim())
    )
  );

  const waterEntries: Array<[string, number]> = [];
  if (isPlainRecord(data.nutrition?.waterByDate)) {
    for (const [date, rawMl] of Object.entries(data.nutrition.waterByDate)) {
      if (
        isValidIsoDateString(date) &&
        typeof rawMl === 'number' &&
        Number.isFinite(rawMl) &&
        rawMl >= 0
      ) {
        waterEntries.push([date, Math.round(rawMl)]);
      }
    }
  }

  const sanitizedSettings = resolveUserSettings(data.settings);
  const sanitizedProfile = resolveNutritionProfile(data.nutrition?.profile);
  const sanitizedGoals = resolveNutritionGoals(
    data.nutrition?.goals,
    sanitizedProfile
  );
  const aiReportPrompt =
    typeof data.nutrition?.nutritionAIReportPrompt === 'string'
      ? data.nutrition.nutritionAIReportPrompt
      : null;

  try {
    await withTransaction(async (client) => {
      if (isReplace) {
        for (const table of SOFT_DELETE_TABLES) {
          await client.query(
            `UPDATE ${table} SET deleted_at = NOW(), updated_at = NOW() WHERE user_id = $1 AND deleted_at IS NULL`,
            [userId]
          );
        }
        await client.query('DELETE FROM water_logs WHERE user_id = $1', [
          userId,
        ]);
      }

      const conflictDoNothing = 'ON CONFLICT (user_id, id) DO NOTHING';

      await insertRowsInChunks(
        client,
        'custom_exercises',
        [
          { name: 'user_id' },
          { name: 'id' },
          { name: 'payload', cast: '::jsonb' },
          { name: 'updated_at' },
          { name: 'deleted_at' },
        ],
        exercises.map((ex) => [userId, ex.id, JSON.stringify(ex), nowIso, null]),
        isReplace
          ? 'ON CONFLICT (user_id, id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at, deleted_at = NULL'
          : conflictDoNothing
      );

      await insertRowsInChunks(
        client,
        'routine_folders',
        [
          { name: 'user_id' },
          { name: 'id' },
          { name: 'name' },
          { name: 'sort_order' },
          { name: 'updated_at' },
          { name: 'deleted_at' },
        ],
        folders.map((folder) => [
          userId,
          folder.id,
          typeof folder.name === 'string' && folder.name.trim()
            ? folder.name.trim()
            : 'Pasta',
          toNonNegativeInt(folder.order, 0),
          nowIso,
          null,
        ]),
        isReplace
          ? 'ON CONFLICT (user_id, id) DO UPDATE SET name = EXCLUDED.name, sort_order = EXCLUDED.sort_order, updated_at = EXCLUDED.updated_at, deleted_at = NULL'
          : conflictDoNothing
      );

      await insertRowsInChunks(
        client,
        'routines',
        [
          { name: 'user_id' },
          { name: 'id' },
          { name: 'folder_id' },
          { name: 'title' },
          { name: 'description' },
          { name: 'exercises', cast: '::jsonb' },
          { name: 'updated_at' },
          { name: 'deleted_at' },
        ],
        routines.map((routine) => [
          userId,
          routine.id,
          typeof routine.folderId === 'string' && routine.folderId.trim()
            ? routine.folderId.trim()
            : null,
          typeof routine.title === 'string' && routine.title.trim()
            ? routine.title.trim()
            : 'Rotina',
          typeof routine.description === 'string' ? routine.description : '',
          JSON.stringify(
            Array.isArray(routine.exercises) ? routine.exercises : []
          ),
          isValidIsoTimestamp(routine.updatedAt) ? routine.updatedAt : nowIso,
          null,
        ]),
        isReplace
          ? 'ON CONFLICT (user_id, id) DO UPDATE SET folder_id = EXCLUDED.folder_id, title = EXCLUDED.title, description = EXCLUDED.description, exercises = EXCLUDED.exercises, updated_at = EXCLUDED.updated_at, deleted_at = NULL'
          : conflictDoNothing
      );

      await insertRowsInChunks(
        client,
        'workout_sessions',
        [
          { name: 'user_id' },
          { name: 'id' },
          { name: 'title' },
          { name: 'routine_id' },
          { name: 'start_time' },
          { name: 'end_time' },
          { name: 'duration_seconds' },
          { name: 'description' },
          { name: 'photo_url' },
          { name: 'exercises', cast: '::jsonb' },
          { name: 'total_volume_kg' },
          { name: 'total_sets' },
          { name: 'pr_count' },
          { name: 'updated_at' },
          { name: 'deleted_at' },
        ],
        workoutHistory.map((sessionItem) => {
          const startTime = isValidIsoTimestamp(sessionItem.startTime)
            ? sessionItem.startTime
            : nowIso;
          const endTime = isValidIsoTimestamp(sessionItem.endTime)
            ? sessionItem.endTime
            : startTime;

          return [
            userId,
            sessionItem.id,
            typeof sessionItem.title === 'string' && sessionItem.title.trim()
              ? sessionItem.title.trim()
              : 'Treino',
            typeof sessionItem.routineId === 'string' &&
            sessionItem.routineId.trim()
              ? sessionItem.routineId.trim()
              : null,
            startTime,
            endTime,
            toNonNegativeInt(sessionItem.durationSeconds, 0),
            typeof sessionItem.description === 'string'
              ? sessionItem.description
              : '',
            typeof sessionItem.photoUrl === 'string' &&
            sessionItem.photoUrl.trim()
              ? sessionItem.photoUrl
              : null,
            JSON.stringify(
              Array.isArray(sessionItem.exercises) ? sessionItem.exercises : []
            ),
            toNonNegativeFloat(sessionItem.totalVolumeKg, 0),
            toNonNegativeInt(sessionItem.totalSets, 0),
            toNonNegativeInt(sessionItem.prCount, 0),
            nowIso,
            null,
          ];
        }),
        isReplace
          ? 'ON CONFLICT (user_id, id) DO UPDATE SET title = EXCLUDED.title, routine_id = EXCLUDED.routine_id, start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time, duration_seconds = EXCLUDED.duration_seconds, description = EXCLUDED.description, photo_url = EXCLUDED.photo_url, exercises = EXCLUDED.exercises, total_volume_kg = EXCLUDED.total_volume_kg, total_sets = EXCLUDED.total_sets, pr_count = EXCLUDED.pr_count, updated_at = EXCLUDED.updated_at, deleted_at = NULL'
          : conflictDoNothing
      );

      await insertRowsInChunks(
        client,
        'body_measurements',
        [
          { name: 'user_id' },
          { name: 'id' },
          { name: 'date' },
          { name: 'payload', cast: '::jsonb' },
          { name: 'updated_at' },
          { name: 'deleted_at' },
        ],
        measurements.map((measurement) => [
          userId,
          measurement.id,
          typeof measurement.date === 'string' && measurement.date.trim()
            ? measurement.date.trim()
            : nowIso.slice(0, 10),
          JSON.stringify(measurement),
          nowIso,
          null,
        ]),
        isReplace
          ? 'ON CONFLICT (user_id, id) DO UPDATE SET date = EXCLUDED.date, payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at, deleted_at = NULL'
          : conflictDoNothing
      );

      await insertRowsInChunks(
        client,
        'custom_foods',
        [
          { name: 'user_id' },
          { name: 'id' },
          { name: 'payload', cast: '::jsonb' },
          { name: 'updated_at' },
          { name: 'deleted_at' },
        ],
        customFoods.map((food) => [
          userId,
          food.id,
          JSON.stringify(food),
          nowIso,
          null,
        ]),
        isReplace
          ? 'ON CONFLICT (user_id, id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at, deleted_at = NULL'
          : conflictDoNothing
      );

      await insertRowsInChunks(
        client,
        'food_logs',
        [
          { name: 'user_id' },
          { name: 'id' },
          { name: 'date' },
          { name: 'meal_slot' },
          { name: 'payload', cast: '::jsonb' },
          { name: 'updated_at' },
          { name: 'deleted_at' },
        ],
        foodLogs.map((entry) => {
          const date =
            typeof entry.date === 'string' && entry.date.trim()
              ? entry.date.trim()
              : nowIso.slice(0, 10);
          const mealSlot = (VALID_MEAL_SLOTS as readonly string[]).includes(
            entry.mealSlot
          )
            ? entry.mealSlot
            : 'snacks';
          return [
            userId,
            entry.id,
            date,
            mealSlot,
            JSON.stringify({ ...entry, date, mealSlot }),
            nowIso,
            null,
          ];
        }),
        isReplace
          ? 'ON CONFLICT (user_id, id) DO UPDATE SET date = EXCLUDED.date, meal_slot = EXCLUDED.meal_slot, payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at, deleted_at = NULL'
          : conflictDoNothing
      );

      await insertRowsInChunks(
        client,
        'saved_meals',
        [
          { name: 'user_id' },
          { name: 'id' },
          { name: 'name' },
          { name: 'default_meal_slot' },
          { name: 'items', cast: '::jsonb' },
          { name: 'updated_at' },
          { name: 'deleted_at' },
        ],
        savedMeals.map((meal) => [
          userId,
          meal.id,
          typeof meal.name === 'string' && meal.name.trim()
            ? meal.name.trim()
            : 'Refeição',
          typeof meal.defaultMealSlot === 'string' &&
          (VALID_MEAL_SLOTS as readonly string[]).includes(
            meal.defaultMealSlot
          )
            ? meal.defaultMealSlot
            : null,
          JSON.stringify(Array.isArray(meal.items) ? meal.items : []),
          isValidIsoTimestamp(meal.updatedAt) ? meal.updatedAt : nowIso,
          null,
        ]),
        isReplace
          ? 'ON CONFLICT (user_id, id) DO UPDATE SET name = EXCLUDED.name, default_meal_slot = EXCLUDED.default_meal_slot, items = EXCLUDED.items, updated_at = EXCLUDED.updated_at, deleted_at = NULL'
          : conflictDoNothing
      );

      await insertRowsInChunks(
        client,
        'water_logs',
        [
          { name: 'user_id' },
          { name: 'date' },
          { name: 'water_ml' },
          { name: 'updated_at' },
        ],
        waterEntries.map(([date, waterMl]) => [userId, date, waterMl, nowIso]),
        isReplace
          ? 'ON CONFLICT (user_id, date) DO UPDATE SET water_ml = EXCLUDED.water_ml, updated_at = EXCLUDED.updated_at'
          : 'ON CONFLICT (user_id, date) DO UPDATE SET water_ml = GREATEST(water_logs.water_ml, EXCLUDED.water_ml), updated_at = GREATEST(water_logs.updated_at, EXCLUDED.updated_at)'
      );

      await client.query(
        isReplace
          ? `INSERT INTO user_preferences (
               user_id,
               settings,
               deleted_exercise_ids,
               nutrition_profile,
               nutrition_goals,
               nutrition_ai_report_prompt,
               updated_at
             )
             VALUES ($1, $2::jsonb, $3::text[], $4::jsonb, $5::jsonb, $6, $7)
             ON CONFLICT (user_id) DO UPDATE SET
               settings = EXCLUDED.settings,
               deleted_exercise_ids = EXCLUDED.deleted_exercise_ids,
               nutrition_profile = EXCLUDED.nutrition_profile,
               nutrition_goals = EXCLUDED.nutrition_goals,
               nutrition_ai_report_prompt = EXCLUDED.nutrition_ai_report_prompt,
               updated_at = EXCLUDED.updated_at`
          : `INSERT INTO user_preferences (
               user_id,
               settings,
               deleted_exercise_ids,
               nutrition_profile,
               nutrition_goals,
               nutrition_ai_report_prompt,
               updated_at
             )
             VALUES ($1, $2::jsonb, $3::text[], $4::jsonb, $5::jsonb, $6, $7)
             ON CONFLICT (user_id) DO UPDATE SET
               deleted_exercise_ids = ARRAY(
                 SELECT DISTINCT id
                 FROM unnest(user_preferences.deleted_exercise_ids || EXCLUDED.deleted_exercise_ids) AS id
                 WHERE id IS NOT NULL AND id <> ''
               ),
               updated_at = GREATEST(user_preferences.updated_at, EXCLUDED.updated_at)`,
        [
          userId,
          JSON.stringify(sanitizedSettings),
          deletedExerciseIds,
          JSON.stringify(sanitizedProfile),
          JSON.stringify(sanitizedGoals),
          aiReportPrompt,
          nowIso,
        ]
      );
    });

    const response: SyncMigrateResponse = {
      ok: true,
      mode,
      serverTime: new Date().toISOString(),
    };

    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    console.error('[API /api/sync/migrate] Error during migration:', error);
    return NextResponse.json(
      { error: 'Erro interno ao migrar dados para a nuvem.' },
      { status: 500 }
    );
  }
}
