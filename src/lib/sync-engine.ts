import type {
  BodyMeasurementEntry,
  Exercise,
  ProgressPhoto,
  Routine,
  RoutineFolder,
  UserSettings,
  WorkoutSession,
} from '@/types/workout';
import type {
  FoodItem,
  FoodLogEntry,
  NutritionGoals,
  NutritionProfile,
  SavedMeal,
} from '@/types/nutrition';
import type {
  SyncAction,
  SyncEntityType,
  SyncOperation,
  SyncPullResponse,
} from '@/types/sync';
import { INITIAL_EXERCISES } from '@/data/initial-data';
import { resolveUserSettings } from '@/lib/backup';
import {
  resolveNutritionGoals,
  resolveNutritionProfile,
} from '@/store/useNutritionStore';

export function createSyncOperation(
  entityType: SyncEntityType,
  entityId: string,
  action: SyncAction,
  payload?: unknown,
  updatedAt: string = new Date().toISOString()
): SyncOperation {
  return {
    opId: `op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    entityType,
    entityId,
    action,
    ...(action === 'upsert' ? { payload } : {}),
    updatedAt,
  };
}

/**
 * Compacta uma fila de operações pendentes mantendo apenas o estado mais recente
 * por par `(entityType, entityId)` segundo comparação LWW de `updatedAt`, preservando
 * a ordem cronológica relativa para envio determinístico.
 */
export function coalescePendingOperations(
  operations: SyncOperation[]
): SyncOperation[] {
  const latestByKey = new Map<string, SyncOperation>();
  const keyOrder: string[] = [];

  for (const op of operations) {
    const key = `${op.entityType}:${op.entityId}`;
    const existing = latestByKey.get(key);
    if (!existing) {
      latestByKey.set(key, op);
      keyOrder.push(key);
      continue;
    }

    const existingTs = Date.parse(existing.updatedAt);
    const incomingTs = Date.parse(op.updatedAt);
    const shouldReplace =
      Number.isNaN(existingTs) ||
      Number.isNaN(incomingTs) ||
      incomingTs >= existingTs;

    if (shouldReplace) {
      latestByKey.set(key, op);
    }
  }

  return keyOrder
    .map((key) => latestByKey.get(key))
    .filter((op): op is SyncOperation => Boolean(op));
}

export function enqueueOperation(
  queue: SyncOperation[],
  nextOp: SyncOperation
): SyncOperation[] {
  return coalescePendingOperations([...queue, nextOp]);
}

export function removeAppliedOperations(
  queue: SyncOperation[],
  appliedOpIds: string[]
): SyncOperation[] {
  if (appliedOpIds.length === 0) return queue;
  const applied = new Set(appliedOpIds);
  return queue.filter((op) => !applied.has(op.opId));
}

function applyEntityPatch<T extends { id: string }>(
  current: T[],
  upserts: T[],
  deletes: string[],
  fullSync: boolean,
  pendingDeleteIds?: Set<string>
): T[] {
  const deleteSet = new Set(deletes);
  const map = new Map<string, T>();

  if (!fullSync) {
    for (const item of current) {
      if (!deleteSet.has(item.id)) {
        map.set(item.id, item);
      }
    }
  }

  for (const item of upserts) {
    if (deleteSet.has(item.id)) continue;
    if (pendingDeleteIds?.has(item.id)) continue;
    map.set(item.id, item);
  }

  return Array.from(map.values());
}

function getPendingDeleteSet(
  pendingOps: SyncOperation[],
  entityType: SyncEntityType
): Set<string> {
  const ids = new Set<string>();
  for (const op of pendingOps) {
    if (op.entityType === entityType && op.action === 'delete') {
      ids.add(op.entityId);
    }
  }
  return ids;
}

export interface WorkoutPullSlice {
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
 * Mescla o catálogo seed local (`INITIAL_EXERCISES`) com os exercícios customizados
 * da nuvem e a lista de `deletedExerciseIds`, sem duplicar o seed por conta (FR-006).
 */
export function buildMergedExercisesWithSeeds(
  customExercises: Exercise[],
  deletedExerciseIds: string[],
  seedExercises: Exercise[] = INITIAL_EXERCISES
): Exercise[] {
  const deletedSet = new Set(deletedExerciseIds);
  const customMap = new Map(customExercises.map((e) => [e.id, e]));
  const result: Exercise[] = [];

  for (const seed of seedExercises) {
    if (deletedSet.has(seed.id)) continue;
    const override = customMap.get(seed.id);
    if (override) {
      result.push({
        ...seed,
        ...override,
        gifUrl: override.gifUrl || seed.gifUrl,
        englishTitle: override.englishTitle || seed.englishTitle,
      });
      customMap.delete(seed.id);
    } else {
      result.push(seed);
    }
  }

  for (const custom of customMap.values()) {
    if (!deletedSet.has(custom.id)) {
      result.push(custom);
    }
  }

  return result;
}

export function applyWorkoutPull(
  current: WorkoutPullSlice,
  pull: SyncPullResponse,
  pendingOps: SyncOperation[] = [],
  seedExercises: Exercise[] = INITIAL_EXERCISES
): WorkoutPullSlice {
  const seedIds = new Set(seedExercises.map((e) => e.id));
  const currentCustomExercises = current.exercises.filter(
    (e) => e.isCustom || !seedIds.has(e.id)
  );

  const nextCustomExercises = applyEntityPatch(
    currentCustomExercises,
    pull.upserts.customExercises,
    pull.deletes.customExercises,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'custom_exercise')
  );

  const nextDeletedExerciseIds = pull.preferences
    ? Array.from(new Set(pull.preferences.deletedExerciseIds || []))
    : current.deletedExerciseIds;

  const nextExercises = buildMergedExercisesWithSeeds(
    nextCustomExercises,
    nextDeletedExerciseIds,
    seedExercises
  );

  const nextFolders = applyEntityPatch(
    current.folders,
    pull.upserts.folders,
    pull.deletes.folders,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'routine_folder')
  ).sort((a, b) => a.order - b.order);

  const nextRoutines = applyEntityPatch(
    current.routines,
    pull.upserts.routines,
    pull.deletes.routines,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'routine')
  );

  const nextHistory = applyEntityPatch(
    current.workoutHistory,
    pull.upserts.workoutHistory,
    pull.deletes.workoutHistory,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'workout_session')
  ).sort(
    (a, b) =>
      Date.parse(b.startTime || b.endTime) -
      Date.parse(a.startTime || a.endTime)
  );

  const nextMeasurements = applyEntityPatch(
    current.measurements,
    pull.upserts.measurements,
    pull.deletes.measurements,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'body_measurement')
  ).sort((a, b) => b.date.localeCompare(a.date));

  // Preserva fotos pendentes locais (dataUrl inline) enquanto ainda não foram enviadas
  const localPendingPhotos = current.progressPhotos.filter((p) =>
    p.dataUrl.startsWith('data:')
  );
  const pulledPhotos: ProgressPhoto[] = pull.upserts.progressPhotos.map(
    (p) => ({
      id: p.id,
      date: p.date,
      weightKg: p.weightKg,
      caption: p.caption,
      pose: p.pose,
      dataUrl: p.dataUrl,
    })
  );
  const syncedPhotos = applyEntityPatch(
    current.progressPhotos.filter((p) => !p.dataUrl.startsWith('data:')),
    pulledPhotos,
    pull.deletes.progressPhotos,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'progress_photo')
  );
  const syncedPhotoIds = new Set(syncedPhotos.map((p) => p.id));
  const deletePhotoSet = new Set(pull.deletes.progressPhotos);
  const mergedPhotos = [
    ...localPendingPhotos.filter(
      (p) => !syncedPhotoIds.has(p.id) && !deletePhotoSet.has(p.id)
    ),
    ...syncedPhotos,
  ].sort((a, b) => b.date.localeCompare(a.date));

  const nextSettings = pull.preferences
    ? resolveUserSettings(pull.preferences.settings)
    : current.settings;

  return {
    exercises: nextExercises,
    deletedExerciseIds: nextDeletedExerciseIds,
    folders: nextFolders,
    routines: nextRoutines,
    workoutHistory: nextHistory,
    measurements: nextMeasurements,
    progressPhotos: mergedPhotos,
    settings: nextSettings,
  };
}

export interface NutritionPullSlice {
  customFoods: FoodItem[];
  foodLogs: FoodLogEntry[];
  waterByDate: Record<string, number>;
  savedMeals: SavedMeal[];
  profile: NutritionProfile;
  goals: NutritionGoals;
  nutritionAIReportPrompt?: string;
}

export function applyNutritionPull(
  current: NutritionPullSlice,
  pull: SyncPullResponse,
  pendingOps: SyncOperation[] = []
): NutritionPullSlice {
  const nextCustomFoods = applyEntityPatch(
    current.customFoods,
    pull.upserts.customFoods,
    pull.deletes.customFoods,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'custom_food')
  );

  const nextFoodLogs = applyEntityPatch(
    current.foodLogs,
    pull.upserts.foodLogs,
    pull.deletes.foodLogs,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'food_log')
  );

  const nextSavedMeals = applyEntityPatch(
    current.savedMeals,
    pull.upserts.savedMeals,
    pull.deletes.savedMeals,
    pull.fullSync,
    getPendingDeleteSet(pendingOps, 'saved_meal')
  );

  const nextWaterByDate: Record<string, number> = pull.fullSync
    ? { ...pull.upserts.waterByDate }
    : { ...current.waterByDate, ...pull.upserts.waterByDate };

  const nextProfile = pull.preferences
    ? resolveNutritionProfile(pull.preferences.nutritionProfile)
    : current.profile;

  const nextGoals = pull.preferences
    ? resolveNutritionGoals(pull.preferences.nutritionGoals, nextProfile)
    : current.goals;

  const nextPrompt = pull.preferences
    ? pull.preferences.nutritionAIReportPrompt ?? undefined
    : current.nutritionAIReportPrompt;

  return {
    customFoods: nextCustomFoods,
    foodLogs: nextFoodLogs,
    waterByDate: nextWaterByDate,
    savedMeals: nextSavedMeals,
    profile: nextProfile,
    goals: nextGoals,
    nutritionAIReportPrompt: nextPrompt,
  };
}
