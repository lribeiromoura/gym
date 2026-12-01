import { EXERCISES_SEED } from '@/data/exercises-seed';
import type {
  FoodItem,
  FoodLogEntry,
  NutritionGoals,
  NutritionProfile,
  SavedMeal,
} from '@/types/nutrition';
import type {
  LocalMigrationSummary,
  MigrationPayloadData,
} from '@/types/sync';
import type {
  BodyMeasurementEntry,
  Exercise,
  ProgressPhoto,
  Routine,
  RoutineFolder,
  UserSettings,
  WorkoutSession,
} from '@/types/workout';

/**
 * Snapshot local dos dados de treino e preferências elegíveis para detecção,
 * mesclagem e migração para a nuvem.
 */
export interface LocalWorkoutSnapshot {
  exercises: Exercise[];
  deletedExerciseIds: string[];
  folders: RoutineFolder[];
  routines: Routine[];
  workoutHistory: WorkoutSession[];
  measurements: BodyMeasurementEntry[];
  progressPhotos: ProgressPhoto[];
  settings: UserSettings;
}

/**
 * Snapshot local dos dados nutricionais elegíveis para detecção,
 * mesclagem e migração para a nuvem.
 */
export interface LocalNutritionSnapshot {
  customFoods: FoodItem[];
  foodLogs: FoodLogEntry[];
  waterByDate: Record<string, number>;
  savedMeals: SavedMeal[];
  profile: NutritionProfile;
  goals: NutritionGoals;
  nutritionAIReportPrompt?: string | null;
}

const DEFAULT_SEED_EXERCISE_IDS = new Set(EXERCISES_SEED.map((ex) => ex.id));

function isCustomOrModifiedExercise(
  exercise: Exercise,
  seedExerciseIds: Set<string>
): boolean {
  return exercise.isCustom === true || !seedExerciseIds.has(exercise.id);
}

function filterCustomExercises(
  exercises: Exercise[],
  seedExerciseIds: Set<string>
): Exercise[] {
  return exercises.filter((ex) =>
    isCustomOrModifiedExercise(ex, seedExerciseIds)
  );
}

function createEmptyMigrationSummary(): LocalMigrationSummary {
  return {
    workoutHistory: 0,
    routines: 0,
    folders: 0,
    customExercises: 0,
    measurements: 0,
    progressPhotos: 0,
    customFoods: 0,
    foodLogs: 0,
    savedMeals: 0,
    waterDays: 0,
    hasAnyData: false,
  };
}

/**
 * Contabiliza os itens locais passíveis de migração, ignorando exercícios
 * padrão do catálogo que não foram personalizados pelo usuário.
 */
export function countLocalMigrationItems(
  workout: LocalWorkoutSnapshot,
  nutrition: LocalNutritionSnapshot,
  seedExerciseIds: Set<string> = DEFAULT_SEED_EXERCISE_IDS
): LocalMigrationSummary {
  const customExercises = filterCustomExercises(
    workout.exercises,
    seedExerciseIds
  ).length;
  const folders = workout.folders.length;
  const routines = workout.routines.length;
  const workoutHistory = workout.workoutHistory.length;
  const measurements = workout.measurements.length;
  const progressPhotos = workout.progressPhotos.length;

  const customFoods = nutrition.customFoods.length;
  const foodLogs = nutrition.foodLogs.length;
  const savedMeals = nutrition.savedMeals.length;
  const waterDays = Object.values(nutrition.waterByDate).filter(
    (ml) => typeof ml === 'number' && Number.isFinite(ml) && ml > 0
  ).length;

  const hasAnyData =
    customExercises > 0 ||
    folders > 0 ||
    routines > 0 ||
    workoutHistory > 0 ||
    measurements > 0 ||
    progressPhotos > 0 ||
    customFoods > 0 ||
    foodLogs > 0 ||
    savedMeals > 0 ||
    waterDays > 0 ||
    workout.deletedExerciseIds.length > 0;

  return {
    workoutHistory,
    routines,
    folders,
    customExercises,
    measurements,
    progressPhotos,
    customFoods,
    foodLogs,
    savedMeals,
    waterDays,
    hasAnyData,
  };
}

/**
 * Detecta se existem dados locais legados ainda não vinculados à conta alvo.
 * Quando `boundUserId === targetUserId`, os dados já pertencem à conta atual.
 */
export function detectLegacyLocalData(
  workout: LocalWorkoutSnapshot,
  nutrition: LocalNutritionSnapshot,
  boundUserId: string | null,
  targetUserId: string,
  seedExerciseIds: Set<string> = DEFAULT_SEED_EXERCISE_IDS
): LocalMigrationSummary {
  if (boundUserId === targetUserId) {
    return createEmptyMigrationSummary();
  }

  return countLocalMigrationItems(workout, nutrition, seedExerciseIds);
}

/**
 * Mescla registros diários de hidratação mantendo o maior consumo (ml) por data
 * conforme FR-008 e FR-012 (`water_logs.water_ml`).
 */
export function mergeWaterByDateMax(
  cloudWater: Record<string, number>,
  localWater: Record<string, number>
): Record<string, number> {
  const merged: Record<string, number> = {};
  const allDates = new Set([
    ...Object.keys(cloudWater ?? {}),
    ...Object.keys(localWater ?? {}),
  ]);

  for (const date of allDates) {
    const cloudVal = cloudWater?.[date];
    const localVal = localWater?.[date];
    const hasCloud =
      typeof cloudVal === 'number' &&
      Number.isFinite(cloudVal) &&
      cloudVal >= 0;
    const hasLocal =
      typeof localVal === 'number' &&
      Number.isFinite(localVal) &&
      localVal >= 0;

    if (!hasCloud && !hasLocal) {
      continue;
    }

    const safeCloud = hasCloud ? cloudVal : 0;
    const safeLocal = hasLocal ? localVal : 0;
    merged[date] = Math.max(safeCloud, safeLocal);
  }

  return merged;
}

/**
 * Mescla duas coleções pelo campo `id` sem duplicatas, preservando a ordem e
 * dando prioridade aos itens já existentes.
 */
export function mergeByIdPreferExisting<T extends { id: string }>(
  existing: T[],
  incoming: T[]
): T[] {
  const seen = new Set<string>();
  const result: T[] = [];

  for (const item of existing) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      result.push(item);
    }
  }

  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      result.push(item);
    }
  }

  return result;
}

/**
 * Mescla snapshots locais com dados da nuvem de forma determinística:
 * - Coleções são unidas por `id` sem duplicar, mantendo itens da nuvem primeiro.
 * - `deletedExerciseIds` é unido sem duplicatas.
 * - Preferências (`user_preferences.settings`, `nutrition_profile`, `nutrition_goals`
 *   e `nutritionAIReportPrompt`) da nuvem são preservadas quando `cloudHasData` é verdadeiro.
 * - `waterByDate` usa o maior valor por data (`Math.max`).
 */
export function mergeLocalWithCloud(params: {
  cloudHasData: boolean;
  cloudWorkout: LocalWorkoutSnapshot;
  cloudNutrition: LocalNutritionSnapshot;
  localWorkout: LocalWorkoutSnapshot;
  localNutrition: LocalNutritionSnapshot;
  seedExerciseIds?: Set<string>;
}): { workout: LocalWorkoutSnapshot; nutrition: LocalNutritionSnapshot } {
  const {
    cloudHasData,
    cloudWorkout,
    cloudNutrition,
    localWorkout,
    localNutrition,
    seedExerciseIds = DEFAULT_SEED_EXERCISE_IDS,
  } = params;

  const cloudCustomExercises = filterCustomExercises(
    cloudWorkout.exercises,
    seedExerciseIds
  );
  const localCustomExercises = filterCustomExercises(
    localWorkout.exercises,
    seedExerciseIds
  );

  const mergedWorkout: LocalWorkoutSnapshot = {
    exercises: mergeByIdPreferExisting(
      cloudCustomExercises,
      localCustomExercises
    ),
    deletedExerciseIds: Array.from(
      new Set([
        ...cloudWorkout.deletedExerciseIds,
        ...localWorkout.deletedExerciseIds,
      ])
    ),
    folders: mergeByIdPreferExisting(
      cloudWorkout.folders,
      localWorkout.folders
    ),
    routines: mergeByIdPreferExisting(
      cloudWorkout.routines,
      localWorkout.routines
    ),
    workoutHistory: mergeByIdPreferExisting(
      cloudWorkout.workoutHistory,
      localWorkout.workoutHistory
    ),
    measurements: mergeByIdPreferExisting(
      cloudWorkout.measurements,
      localWorkout.measurements
    ),
    progressPhotos: mergeByIdPreferExisting(
      cloudWorkout.progressPhotos,
      localWorkout.progressPhotos
    ),
    settings: cloudHasData ? cloudWorkout.settings : localWorkout.settings,
  };

  const mergedNutrition: LocalNutritionSnapshot = {
    customFoods: mergeByIdPreferExisting(
      cloudNutrition.customFoods,
      localNutrition.customFoods
    ),
    foodLogs: mergeByIdPreferExisting(
      cloudNutrition.foodLogs,
      localNutrition.foodLogs
    ),
    waterByDate: mergeWaterByDateMax(
      cloudNutrition.waterByDate,
      localNutrition.waterByDate
    ),
    savedMeals: mergeByIdPreferExisting(
      cloudNutrition.savedMeals,
      localNutrition.savedMeals
    ),
    profile: cloudHasData ? cloudNutrition.profile : localNutrition.profile,
    goals: cloudHasData ? cloudNutrition.goals : localNutrition.goals,
    nutritionAIReportPrompt: cloudHasData
      ? cloudNutrition.nutritionAIReportPrompt
      : localNutrition.nutritionAIReportPrompt,
  };

  return {
    workout: mergedWorkout,
    nutrition: mergedNutrition,
  };
}

/**
 * Constrói o payload de migração enviado para `POST /api/sync/migrate`,
 * removendo exercícios padrão não modificados e excluindo `activeWorkout`.
 */
export function buildMigrationPayload(
  workout: LocalWorkoutSnapshot,
  nutrition: LocalNutritionSnapshot,
  seedExerciseIds: Set<string> = DEFAULT_SEED_EXERCISE_IDS
): MigrationPayloadData {
  return {
    exercises: filterCustomExercises(workout.exercises, seedExerciseIds),
    deletedExerciseIds: [...workout.deletedExerciseIds],
    folders: [...workout.folders],
    routines: [...workout.routines],
    workoutHistory: [...workout.workoutHistory],
    measurements: [...workout.measurements],
    settings: { ...workout.settings },
    nutrition: {
      customFoods: [...nutrition.customFoods],
      foodLogs: [...nutrition.foodLogs],
      waterByDate: { ...nutrition.waterByDate },
      savedMeals: [...nutrition.savedMeals],
      profile: { ...nutrition.profile },
      goals: { ...nutrition.goals },
      nutritionAIReportPrompt: nutrition.nutritionAIReportPrompt ?? null,
    },
  };
}
