import { NextRequest, NextResponse } from 'next/server';
import {
  databaseUnavailableResponse,
  getServerSession,
  unauthorizedResponse,
} from '@/lib/auth';
import { resolveUserSettings } from '@/lib/backup';
import { getDbPool, isDatabaseConfigured } from '@/lib/db';
import {
  checkRateLimit,
  RATE_LIMIT_PRESETS,
  rateLimitExceededResponse,
} from '@/lib/rate-limit';
import { isValidIsoTimestamp } from '@/lib/sync-validation';
import type {
  FoodItem,
  FoodLogEntry,
  MealSlot,
  NutritionGoals,
  NutritionProfile,
  SavedMeal,
  SavedMealItem,
} from '@/types/nutrition';
import type {
  CloudPreferencesPayload,
  SyncPullDeletes,
  SyncPullResponse,
  SyncPullUpserts,
} from '@/types/sync';
import type {
  BodyMeasurementEntry,
  Exercise,
  ProgressPhoto,
  Routine,
  UserSettings,
  WorkoutExercise,
} from '@/types/workout';

interface PreferencesRow {
  settings: unknown;
  deleted_exercise_ids: unknown;
  nutrition_profile: unknown;
  nutrition_goals: unknown;
  nutrition_ai_report_prompt: string | null;
  updated_at: Date | string;
}

interface PayloadRow {
  id: string;
  payload: unknown;
  deleted_at: Date | string | null;
}

interface RoutineFolderRow {
  id: string;
  name: string;
  sort_order: number | string;
  deleted_at: Date | string | null;
}

interface RoutineRow {
  id: string;
  folder_id: string | null;
  title: string;
  description: string | null;
  exercises: unknown;
  updated_at: Date | string;
  deleted_at: Date | string | null;
}

interface WorkoutSessionRow {
  id: string;
  title: string;
  routine_id: string | null;
  start_time: Date | string;
  end_time: Date | string;
  duration_seconds: number | string;
  description: string | null;
  photo_url: string | null;
  exercises: unknown;
  total_volume_kg: number | string;
  total_sets: number | string;
  pr_count: number | string;
  deleted_at: Date | string | null;
}

interface BodyMeasurementRow {
  id: string;
  date: string;
  payload: unknown;
  deleted_at: Date | string | null;
}

interface ProgressPhotoRow {
  id: string;
  date: string;
  weight_kg: number | string;
  caption: string | null;
  pose: ProgressPhoto['pose'];
  updated_at: Date | string;
  deleted_at: Date | string | null;
}

interface FoodLogRow {
  id: string;
  date: string;
  meal_slot: MealSlot;
  payload: unknown;
  deleted_at: Date | string | null;
}

interface SavedMealRow {
  id: string;
  name: string;
  default_meal_slot: MealSlot | null;
  items: unknown;
  updated_at: Date | string;
  deleted_at: Date | string | null;
}

interface WaterLogRow {
  date: string;
  water_ml: number | string;
}

function toIsoString(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function GET(req: NextRequest) {
  if (!isDatabaseConfigured()) {
    return databaseUnavailableResponse();
  }

  const session = await getServerSession(req.headers);
  if (!session) {
    return unauthorizedResponse();
  }

  const rateLimit = checkRateLimit(
    `sync:pull:${session.user.id}`,
    RATE_LIMIT_PRESETS.syncPull
  );
  if (!rateLimit.allowed) {
    return rateLimitExceededResponse(
      rateLimit.retryAfterSeconds,
      'Muitas requisições de sincronização. Aguarde alguns segundos e tente novamente.'
    );
  }

  const searchParams = req.nextUrl
    ? req.nextUrl.searchParams
    : new URL(req.url).searchParams;
  const since = searchParams.get('since');

  if (since !== null && !isValidIsoTimestamp(since)) {
    return NextResponse.json(
      {
        error:
          'Parâmetro "since" inválido. Utilize um carimbo de data/hora ISO-8601 válido.',
      },
      { status: 400 }
    );
  }

  const fullSync = !since;
  const userId = session.user.id;
  const params: unknown[] = since ? [userId, since] : [userId];
  const sinceClause = since ? ' AND updated_at > $2' : '';
  const pool = getDbPool();

  try {
    const [
      preferencesRes,
      customExercisesRes,
      foldersRes,
      routinesRes,
      workoutSessionsRes,
      measurementsRes,
      progressPhotosRes,
      customFoodsRes,
      foodLogsRes,
      savedMealsRes,
      waterLogsRes,
    ] = await Promise.all([
      pool.query<PreferencesRow>(
        `SELECT settings, deleted_exercise_ids, nutrition_profile, nutrition_goals, nutrition_ai_report_prompt, updated_at
         FROM user_preferences
         WHERE user_id = $1${sinceClause}
         LIMIT 1`,
        params
      ),
      pool.query<PayloadRow>(
        `SELECT id, payload, deleted_at
         FROM custom_exercises
         WHERE user_id = $1${sinceClause}`,
        params
      ),
      pool.query<RoutineFolderRow>(
        `SELECT id, name, sort_order, deleted_at
         FROM routine_folders
         WHERE user_id = $1${sinceClause}
         ORDER BY sort_order ASC`,
        params
      ),
      pool.query<RoutineRow>(
        `SELECT id, folder_id, title, description, exercises, updated_at, deleted_at
         FROM routines
         WHERE user_id = $1${sinceClause}`,
        params
      ),
      pool.query<WorkoutSessionRow>(
        `SELECT id, title, routine_id, start_time, end_time, duration_seconds, description, photo_url, exercises, total_volume_kg, total_sets, pr_count, deleted_at
         FROM workout_sessions
         WHERE user_id = $1${sinceClause}`,
        params
      ),
      pool.query<BodyMeasurementRow>(
        `SELECT id, date, payload, deleted_at
         FROM body_measurements
         WHERE user_id = $1${sinceClause}`,
        params
      ),
      pool.query<ProgressPhotoRow>(
        `SELECT id, date, weight_kg, caption, pose, updated_at, deleted_at
         FROM progress_photos
         WHERE user_id = $1${sinceClause}`,
        params
      ),
      pool.query<PayloadRow>(
        `SELECT id, payload, deleted_at
         FROM custom_foods
         WHERE user_id = $1${sinceClause}`,
        params
      ),
      pool.query<FoodLogRow>(
        `SELECT id, date, meal_slot, payload, deleted_at
         FROM food_logs
         WHERE user_id = $1${sinceClause}`,
        params
      ),
      pool.query<SavedMealRow>(
        `SELECT id, name, default_meal_slot, items, updated_at, deleted_at
         FROM saved_meals
         WHERE user_id = $1${sinceClause}`,
        params
      ),
      pool.query<WaterLogRow>(
        `SELECT date, water_ml
         FROM water_logs
         WHERE user_id = $1${sinceClause}`,
        params
      ),
    ]);

    const prefRow = preferencesRes.rows[0];
    const preferences: CloudPreferencesPayload | null = prefRow
      ? {
          settings: resolveUserSettings(
            prefRow.settings as Partial<UserSettings> | null
          ),
          deletedExerciseIds: Array.isArray(prefRow.deleted_exercise_ids)
            ? prefRow.deleted_exercise_ids.filter(
                (id): id is string => typeof id === 'string'
              )
            : [],
          nutritionProfile: asObject(
            prefRow.nutrition_profile
          ) as unknown as NutritionProfile,
          nutritionGoals: asObject(
            prefRow.nutrition_goals
          ) as unknown as NutritionGoals,
          nutritionAIReportPrompt: prefRow.nutrition_ai_report_prompt ?? null,
          updatedAt: toIsoString(prefRow.updated_at),
        }
      : null;

    const upserts: SyncPullUpserts = {
      customExercises: [],
      folders: [],
      routines: [],
      workoutHistory: [],
      measurements: [],
      progressPhotos: [],
      customFoods: [],
      foodLogs: [],
      waterByDate: {},
      savedMeals: [],
    };

    const deletes: SyncPullDeletes = {
      customExercises: [],
      folders: [],
      routines: [],
      workoutHistory: [],
      measurements: [],
      progressPhotos: [],
      customFoods: [],
      foodLogs: [],
      savedMeals: [],
    };

    for (const row of customExercisesRes.rows) {
      if (row.deleted_at != null) {
        deletes.customExercises.push(row.id);
      } else {
        upserts.customExercises.push({
          ...asObject(row.payload),
          id: row.id,
        } as unknown as Exercise);
      }
    }

    for (const row of foldersRes.rows) {
      if (row.deleted_at != null) {
        deletes.folders.push(row.id);
      } else {
        upserts.folders.push({
          id: row.id,
          name: row.name,
          order: Number(row.sort_order ?? 0),
        });
      }
    }

    for (const row of routinesRes.rows) {
      if (row.deleted_at != null) {
        deletes.routines.push(row.id);
      } else {
        const routine: Routine = {
          id: row.id,
          folderId: row.folder_id ?? null,
          title: row.title,
          description: row.description ?? '',
          exercises: Array.isArray(row.exercises)
            ? (row.exercises as WorkoutExercise[])
            : [],
          updatedAt: toIsoString(row.updated_at),
        };
        upserts.routines.push(routine);
      }
    }

    for (const row of workoutSessionsRes.rows) {
      if (row.deleted_at != null) {
        deletes.workoutHistory.push(row.id);
      } else {
        upserts.workoutHistory.push({
          id: row.id,
          title: row.title,
          routineId: row.routine_id ?? null,
          startTime: toIsoString(row.start_time),
          endTime: toIsoString(row.end_time),
          durationSeconds: Number(row.duration_seconds ?? 0),
          description: row.description ?? '',
          ...(row.photo_url ? { photoUrl: row.photo_url } : {}),
          exercises: Array.isArray(row.exercises)
            ? (row.exercises as WorkoutExercise[])
            : [],
          totalVolumeKg: Number(row.total_volume_kg ?? 0),
          totalSets: Number(row.total_sets ?? 0),
          prCount: Number(row.pr_count ?? 0),
        });
      }
    }

    for (const row of measurementsRes.rows) {
      if (row.deleted_at != null) {
        deletes.measurements.push(row.id);
      } else {
        upserts.measurements.push({
          ...asObject(row.payload),
          id: row.id,
          date: row.date,
        } as unknown as BodyMeasurementEntry);
      }
    }

    for (const row of progressPhotosRes.rows) {
      if (row.deleted_at != null) {
        deletes.progressPhotos.push(row.id);
      } else {
        upserts.progressPhotos.push({
          id: row.id,
          date: row.date,
          weightKg: Number(row.weight_kg ?? 0),
          caption: row.caption ?? '',
          pose: row.pose,
          dataUrl: `/api/photos/${row.id}`,
          updatedAt: toIsoString(row.updated_at),
        });
      }
    }

    for (const row of customFoodsRes.rows) {
      if (row.deleted_at != null) {
        deletes.customFoods.push(row.id);
      } else {
        upserts.customFoods.push({
          ...asObject(row.payload),
          id: row.id,
        } as unknown as FoodItem);
      }
    }

    for (const row of foodLogsRes.rows) {
      if (row.deleted_at != null) {
        deletes.foodLogs.push(row.id);
      } else {
        upserts.foodLogs.push({
          ...asObject(row.payload),
          id: row.id,
          date: row.date,
          mealSlot: row.meal_slot,
        } as unknown as FoodLogEntry);
      }
    }

    for (const row of savedMealsRes.rows) {
      if (row.deleted_at != null) {
        deletes.savedMeals.push(row.id);
      } else {
        const meal: SavedMeal = {
          id: row.id,
          name: row.name,
          ...(row.default_meal_slot
            ? { defaultMealSlot: row.default_meal_slot }
            : {}),
          items: Array.isArray(row.items)
            ? (row.items as SavedMealItem[])
            : [],
          updatedAt: toIsoString(row.updated_at),
        };
        upserts.savedMeals.push(meal);
      }
    }

    for (const row of waterLogsRes.rows) {
      upserts.waterByDate[row.date] = Number(row.water_ml ?? 0);
    }

    return NextResponse.json<SyncPullResponse>(
      {
        serverTime: new Date().toISOString(),
        fullSync,
        preferences,
        upserts,
        deletes,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'private, no-store',
        },
      }
    );
  } catch (error) {
    console.error('[API /api/sync/pull] Error pulling sync data:', error);
    return NextResponse.json(
      { error: 'Erro interno ao buscar dados de sincronização.' },
      { status: 500 }
    );
  }
}
