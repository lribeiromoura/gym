import { describe, it, expect } from 'vitest';
import {
  applyNutritionPull,
  applyWorkoutPull,
  buildMergedExercisesWithSeeds,
  coalescePendingOperations,
  createSyncOperation,
  enqueueOperation,
  removeAppliedOperations,
  type NutritionPullSlice,
  type WorkoutPullSlice,
} from './sync-engine';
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
import type { SyncOperation, SyncPullResponse } from '@/types/sync';

function makeExercise(overrides: Partial<Exercise> = {}): Exercise {
  return {
    id: 'ex-1',
    title: 'Supino Reto',
    englishTitle: 'Barbell Bench Press',
    gifUrl: 'https://cdn.example.com/bench.gif',
    primaryMuscle: 'chest',
    secondaryMuscles: ['triceps', 'shoulders'],
    equipment: 'barbell',
    measurementType: 'weight_reps',
    instructions: ['Deite no banco'],
    ...overrides,
  };
}

function makeFolder(overrides: Partial<RoutineFolder> = {}): RoutineFolder {
  return {
    id: 'folder-1',
    name: 'Push Pull Legs',
    order: 0,
    ...overrides,
  };
}

function makeRoutine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: 'routine-1',
    folderId: 'folder-1',
    title: 'Treino A',
    description: 'Peito e tríceps',
    exercises: [],
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeSession(overrides: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id: 'session-1',
    title: 'Treino de Peito',
    routineId: 'routine-1',
    startTime: '2026-11-01T10:00:00.000Z',
    endTime: '2026-11-01T11:00:00.000Z',
    durationSeconds: 3600,
    description: '',
    exercises: [],
    totalVolumeKg: 2500,
    totalSets: 12,
    prCount: 1,
    ...overrides,
  };
}

function makeMeasurement(
  overrides: Partial<BodyMeasurementEntry> = {}
): BodyMeasurementEntry {
  return {
    id: 'meas-1',
    date: '2026-11-01',
    weightKg: 78.5,
    ...overrides,
  };
}

function makePhoto(overrides: Partial<ProgressPhoto> = {}): ProgressPhoto {
  return {
    id: 'photo-1',
    date: '2026-11-01',
    weightKg: 78.5,
    caption: 'Frente',
    pose: 'Frente',
    dataUrl: 'https://storage.example.com/photo-1.jpg',
    ...overrides,
  };
}

function makeSettings(overrides: Partial<UserSettings> = {}): UserSettings {
  return {
    name: 'Atleta',
    handle: 'atleta',
    bio: '',
    weightUnit: 'kg',
    defaultRestSeconds: 90,
    defaultBarWeightKg: 20,
    barbellWeightKg: 20,
    soundEnabled: true,
    weeklyWorkoutGoal: 4,
    theme: 'dark',
    showRpeColumn: true,
    ...overrides,
  };
}

function makeFood(overrides: Partial<FoodItem> = {}): FoodItem {
  return {
    id: 'food-1',
    name: 'Frango Grelhado',
    source: 'custom',
    category: 'proteinas',
    caloriesPer100: 165,
    proteinPer100: 31,
    carbsPer100: 0,
    fatPer100: 3.6,
    defaultUnit: 'g',
    ...overrides,
  };
}

function makeFoodLog(overrides: Partial<FoodLogEntry> = {}): FoodLogEntry {
  return {
    id: 'log-1',
    date: '2026-11-01',
    mealSlot: 'lunch',
    foodId: 'food-1',
    foodName: 'Frango Grelhado',
    quantity: 150,
    measureMode: 'grams',
    totalGrams: 150,
    calories: 248,
    proteinG: 46.5,
    carbsG: 0,
    fatG: 5.4,
    createdAt: '2026-11-01T12:00:00.000Z',
    ...overrides,
  };
}

function makeSavedMeal(overrides: Partial<SavedMeal> = {}): SavedMeal {
  return {
    id: 'meal-1',
    name: 'Almoço Padrão',
    defaultMealSlot: 'lunch',
    items: [],
    updatedAt: '2026-11-01T12:00:00.000Z',
    ...overrides,
  };
}

function makeProfile(
  overrides: Partial<NutritionProfile> = {}
): NutritionProfile {
  return {
    sex: 'male',
    age: 28,
    heightCm: 175,
    weightKg: 75,
    activityLevel: 'moderate',
    goalType: 'maintain',
    ...overrides,
  };
}

function makeGoals(overrides: Partial<NutritionGoals> = {}): NutritionGoals {
  return {
    targetCalories: 2500,
    targetProteinG: 160,
    targetCarbsG: 300,
    targetFatG: 70,
    targetFiberG: 30,
    targetWaterMl: 3000,
    includeWorkoutCalories: false,
    customOverride: false,
    ...overrides,
  };
}

function makeEmptyPull(
  overrides: Partial<SyncPullResponse> = {}
): SyncPullResponse {
  return {
    serverTime: '2026-11-10T12:00:00.000Z',
    fullSync: false,
    preferences: null,
    upserts: {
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
      ...overrides.upserts,
    },
    deletes: {
      customExercises: [],
      folders: [],
      routines: [],
      workoutHistory: [],
      measurements: [],
      progressPhotos: [],
      customFoods: [],
      foodLogs: [],
      savedMeals: [],
      ...overrides.deletes,
    },
    ...(overrides.serverTime !== undefined
      ? { serverTime: overrides.serverTime }
      : {}),
    ...(overrides.fullSync !== undefined
      ? { fullSync: overrides.fullSync }
      : {}),
    ...(overrides.preferences !== undefined
      ? { preferences: overrides.preferences }
      : {}),
  };
}

describe('sync-engine', () => {
  describe('createSyncOperation, coalescePendingOperations e enqueueOperation', () => {
    it('cria operação upsert com payload e delete sem payload', () => {
      const upsert = createSyncOperation(
        'routine',
        'r-1',
        'upsert',
        { title: 'Push' },
        '2026-11-01T10:00:00.000Z'
      );
      expect(upsert.opId).toMatch(/^op-/);
      expect(upsert).toMatchObject({
        entityType: 'routine',
        entityId: 'r-1',
        action: 'upsert',
        payload: { title: 'Push' },
        updatedAt: '2026-11-01T10:00:00.000Z',
      });

      const del = createSyncOperation(
        'routine',
        'r-1',
        'delete',
        { ignored: true },
        '2026-11-01T10:05:00.000Z'
      );
      expect(del.action).toBe('delete');
      expect('payload' in del).toBe(false);
    });

    it('deduplica múltiplas edições para o mesmo (entityType, entityId) mantendo o maior updatedAt (LWW)', () => {
      const op1: SyncOperation = {
        opId: 'op-1',
        entityType: 'routine',
        entityId: 'r-1',
        action: 'upsert',
        payload: { title: 'v1' },
        updatedAt: '2026-11-01T10:00:00.000Z',
      };
      const op2: SyncOperation = {
        opId: 'op-2',
        entityType: 'routine',
        entityId: 'r-1',
        action: 'upsert',
        payload: { title: 'v2' },
        updatedAt: '2026-11-01T10:05:00.000Z',
      };
      const op3: SyncOperation = {
        opId: 'op-3',
        entityType: 'routine',
        entityId: 'r-1',
        action: 'delete',
        updatedAt: '2026-11-01T10:10:00.000Z',
      };

      const result = coalescePendingOperations([op1, op2, op3]);
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(op3);
    });

    it('rejeita operação mais antiga quando já existe operação mais recente para a mesma chave', () => {
      const newer: SyncOperation = {
        opId: 'op-new',
        entityType: 'food_log',
        entityId: 'log-1',
        action: 'upsert',
        payload: { calories: 500 },
        updatedAt: '2026-11-01T12:00:00.000Z',
      };
      const older: SyncOperation = {
        opId: 'op-old',
        entityType: 'food_log',
        entityId: 'log-1',
        action: 'upsert',
        payload: { calories: 300 },
        updatedAt: '2026-11-01T11:00:00.000Z',
      };

      const coalesced = coalescePendingOperations([newer, older]);
      expect(coalesced).toEqual([newer]);

      const enqueued = enqueueOperation([newer], older);
      expect(enqueued).toEqual([newer]);
    });

    it('substitui em empate de timestamp (>=) e quando algum timestamp é inválido', () => {
      const base: SyncOperation = {
        opId: 'op-1',
        entityType: 'routine',
        entityId: 'r-1',
        action: 'upsert',
        payload: { v: 1 },
        updatedAt: '2026-11-01T10:00:00.000Z',
      };
      const sameTs: SyncOperation = {
        ...base,
        opId: 'op-2',
        payload: { v: 2 },
      };
      expect(coalescePendingOperations([base, sameTs])).toEqual([sameTs]);

      const invalidTs: SyncOperation = {
        ...base,
        opId: 'op-invalid',
        updatedAt: 'not-a-date',
        payload: { v: 3 },
      };
      expect(coalescePendingOperations([base, invalidTs])).toEqual([invalidTs]);
    });

    it('preserva a ordem relativa entre chaves diferentes e distingue entityType mesmo com mesmo entityId', () => {
      const opFolder: SyncOperation = {
        opId: 'op-1',
        entityType: 'routine_folder',
        entityId: 'shared-id',
        action: 'upsert',
        payload: { name: 'Pasta' },
        updatedAt: '2026-11-01T10:00:00.000Z',
      };
      const opRoutine: SyncOperation = {
        opId: 'op-2',
        entityType: 'routine',
        entityId: 'shared-id',
        action: 'upsert',
        payload: { title: 'Rotina' },
        updatedAt: '2026-11-01T10:01:00.000Z',
      };
      const opWater: SyncOperation = {
        opId: 'op-3',
        entityType: 'water_log',
        entityId: '2026-11-01',
        action: 'upsert',
        payload: { amountMl: 500 },
        updatedAt: '2026-11-01T10:02:00.000Z',
      };
      const opFolderUpdated: SyncOperation = {
        opId: 'op-4',
        entityType: 'routine_folder',
        entityId: 'shared-id',
        action: 'upsert',
        payload: { name: 'Pasta Atualizada' },
        updatedAt: '2026-11-01T10:03:00.000Z',
      };

      const queue = enqueueOperation(
        [opFolder, opRoutine, opWater],
        opFolderUpdated
      );

      expect(queue.map((o) => o.opId)).toEqual(['op-4', 'op-2', 'op-3']);
    });
  });

  describe('removeAppliedOperations', () => {
    it('remove apenas os opIds aplicados mantendo a ordem dos restantes', () => {
      const q: SyncOperation[] = [
        {
          opId: 'op-1',
          entityType: 'routine',
          entityId: 'r-1',
          action: 'upsert',
          updatedAt: '2026-11-01T10:00:00.000Z',
        },
        {
          opId: 'op-2',
          entityType: 'routine',
          entityId: 'r-2',
          action: 'upsert',
          updatedAt: '2026-11-01T10:01:00.000Z',
        },
        {
          opId: 'op-3',
          entityType: 'food_log',
          entityId: 'l-1',
          action: 'delete',
          updatedAt: '2026-11-01T10:02:00.000Z',
        },
      ];

      expect(removeAppliedOperations(q, [])).toBe(q);

      const remaining = removeAppliedOperations(q, ['op-1', 'op-3', 'op-999']);
      expect(remaining.map((o) => o.opId)).toEqual(['op-2']);
    });
  });

  describe('buildMergedExercisesWithSeeds', () => {
    it('preserva exercícios seed sem duplicá-los, remove deletedExerciseIds e mescla customExercises', () => {
      const seeds = [
        makeExercise({
          id: 'seed-1',
          title: 'Supino Reto',
          englishTitle: 'Barbell Bench Press',
          gifUrl: 'https://cdn.example.com/bench.gif',
        }),
        makeExercise({
          id: 'seed-2',
          title: 'Agachamento Livre',
          englishTitle: 'Barbell Squat',
          gifUrl: 'https://cdn.example.com/squat.gif',
        }),
      ];

      const customOverridesAndAdditions: Exercise[] = [
        // Override parcial do seed-1 sem gifUrl/englishTitle deve preservar os do seed
        makeExercise({
          id: 'seed-1',
          title: 'Supino Reto Customizado',
          englishTitle: '',
          gifUrl: '',
          tips: 'Foco na excêntrica',
          isCustom: true,
        }),
        // Exercício customizado novo
        makeExercise({
          id: 'custom-1',
          title: 'Crucifixo no Cabo',
          isCustom: true,
        }),
        // Exercício customizado marcado para exclusão também deve ser removido
        makeExercise({
          id: 'custom-deleted',
          title: 'Removido',
          isCustom: true,
        }),
      ];

      const merged = buildMergedExercisesWithSeeds(
        customOverridesAndAdditions,
        ['seed-2', 'custom-deleted'],
        seeds
      );

      expect(merged.map((e) => e.id)).toEqual(['seed-1', 'custom-1']);
      expect(merged[0]).toMatchObject({
        id: 'seed-1',
        title: 'Supino Reto Customizado',
        englishTitle: 'Barbell Bench Press',
        gifUrl: 'https://cdn.example.com/bench.gif',
        tips: 'Foco na excêntrica',
        isCustom: true,
      });
    });
  });

  describe('applyWorkoutPull', () => {
    const seeds = [
      makeExercise({ id: 'seed-1', title: 'Supino Reto' }),
      makeExercise({ id: 'seed-2', title: 'Agachamento' }),
    ];

    function makeBaseWorkoutSlice(): WorkoutPullSlice {
      return {
        exercises: [
          ...seeds,
          makeExercise({
            id: 'custom-old',
            title: 'Exercício Antigo',
            isCustom: true,
          }),
        ],
        deletedExerciseIds: [],
        folders: [makeFolder({ id: 'f-old', name: 'Antiga', order: 1 })],
        routines: [makeRoutine({ id: 'r-old', title: 'Rotina Antiga' })],
        workoutHistory: [
          makeSession({
            id: 's-old',
            startTime: '2026-10-01T10:00:00.000Z',
          }),
        ],
        measurements: [makeMeasurement({ id: 'm-old', date: '2026-10-01' })],
        progressPhotos: [
          makePhoto({
            id: 'p-synced-old',
            date: '2026-10-01',
            dataUrl: 'https://storage.example.com/old.jpg',
          }),
          makePhoto({
            id: 'p-local-pending',
            date: '2026-11-05',
            dataUrl: 'data:image/jpeg;base64,abc123',
          }),
        ],
        settings: makeSettings({ name: 'Local', weeklyWorkoutGoal: 3 }),
      };
    }

    it('em fullSync substitui coleções, aplica preferências e preserva fotos locais data: ainda não sincronizadas', () => {
      const current = makeBaseWorkoutSlice();
      const pull = makeEmptyPull({
        fullSync: true,
        preferences: {
          settings: makeSettings({
            name: 'Nuvem',
            weeklyWorkoutGoal: 5,
            theme: 'light',
          }),
          deletedExerciseIds: ['seed-2'],
          nutritionProfile: makeProfile(),
          nutritionGoals: makeGoals(),
          updatedAt: '2026-11-10T10:00:00.000Z',
        },
        upserts: {
          customExercises: [
            makeExercise({
              id: 'custom-cloud',
              title: 'Desenvolvimento',
              isCustom: true,
            }),
          ],
          folders: [
            makeFolder({ id: 'f-2', name: 'B', order: 2 }),
            makeFolder({ id: 'f-1', name: 'A', order: 0 }),
          ],
          routines: [makeRoutine({ id: 'r-cloud', title: 'Rotina Nuvem' })],
          workoutHistory: [
            makeSession({
              id: 's-1',
              startTime: '2026-11-02T10:00:00.000Z',
            }),
            makeSession({
              id: 's-2',
              startTime: '2026-11-04T10:00:00.000Z',
            }),
          ],
          measurements: [
            makeMeasurement({ id: 'm-1', date: '2026-11-01' }),
            makeMeasurement({ id: 'm-2', date: '2026-11-03' }),
          ],
          progressPhotos: [
            {
              id: 'p-cloud-1',
              date: '2026-11-02',
              weightKg: 77,
              caption: 'Nuvem',
              pose: 'Perfil',
              dataUrl: 'https://storage.example.com/cloud-1.jpg',
              updatedAt: '2026-11-02T12:00:00.000Z',
            },
          ],
          customFoods: [],
          foodLogs: [],
          waterByDate: {},
          savedMeals: [],
        },
      });

      const next = applyWorkoutPull(current, pull, [], seeds);

      expect(next.exercises.map((e) => e.id)).toEqual([
        'seed-1',
        'custom-cloud',
      ]);
      expect(next.deletedExerciseIds).toEqual(['seed-2']);
      expect(next.folders.map((f) => f.id)).toEqual(['f-1', 'f-2']);
      expect(next.routines.map((r) => r.id)).toEqual(['r-cloud']);
      expect(next.workoutHistory.map((s) => s.id)).toEqual(['s-2', 's-1']);
      expect(next.measurements.map((m) => m.id)).toEqual(['m-2', 'm-1']);
      expect(next.progressPhotos.map((p) => p.id)).toEqual([
        'p-local-pending',
        'p-cloud-1',
      ]);
      expect(next.settings).toMatchObject({
        name: 'Nuvem',
        weeklyWorkoutGoal: 5,
        theme: 'light',
      });
    });

    it('em pull incremental mescla atualizações, honra tombstones e impede ressurreição de deletes pendentes locais', () => {
      const current = makeBaseWorkoutSlice();
      const pendingOps: SyncOperation[] = [
        {
          opId: 'op-del-routine',
          entityType: 'routine',
          entityId: 'r-pending-delete',
          action: 'delete',
          updatedAt: '2026-11-10T11:00:00.000Z',
        },
        {
          opId: 'op-del-session',
          entityType: 'workout_session',
          entityId: 's-pending-delete',
          action: 'delete',
          updatedAt: '2026-11-10T11:00:00.000Z',
        },
      ];

      const pull = makeEmptyPull({
        fullSync: false,
        upserts: {
          customExercises: [
            makeExercise({
              id: 'custom-new',
              title: 'Novo Exercício',
              isCustom: true,
            }),
          ],
          folders: [makeFolder({ id: 'f-new', name: 'Nova', order: 0 })],
          routines: [
            makeRoutine({ id: 'r-new', title: 'Nova Rotina' }),
            // Deve ser bloqueada pelo delete pendente local
            makeRoutine({ id: 'r-pending-delete', title: 'Ressuscitada' }),
          ],
          workoutHistory: [
            makeSession({
              id: 's-new',
              startTime: '2026-11-08T10:00:00.000Z',
            }),
            makeSession({
              id: 's-pending-delete',
              startTime: '2026-11-09T10:00:00.000Z',
            }),
          ],
          measurements: [makeMeasurement({ id: 'm-new', date: '2026-11-08' })],
          // Foto local pendente agora chegou sincronizada com URL definitiva
          progressPhotos: [
            {
              id: 'p-local-pending',
              date: '2026-11-05',
              weightKg: 78,
              caption: 'Sincronizada',
              pose: 'Frente',
              dataUrl: 'https://storage.example.com/p-local-pending.jpg',
              updatedAt: '2026-11-05T12:00:00.000Z',
            },
          ],
          customFoods: [],
          foodLogs: [],
          waterByDate: {},
          savedMeals: [],
        },
        deletes: {
          customExercises: ['custom-old'],
          folders: ['f-old'],
          routines: ['r-old'],
          workoutHistory: ['s-old'],
          measurements: ['m-old'],
          progressPhotos: ['p-synced-old'],
          customFoods: [],
          foodLogs: [],
          savedMeals: [],
        },
      });

      const next = applyWorkoutPull(current, pull, pendingOps, seeds);

      expect(next.exercises.map((e) => e.id)).toEqual([
        'seed-1',
        'seed-2',
        'custom-new',
      ]);
      expect(next.folders.map((f) => f.id)).toEqual(['f-new']);
      expect(next.routines.map((r) => r.id)).toEqual(['r-new']);
      expect(next.workoutHistory.map((s) => s.id)).toEqual(['s-new']);
      expect(next.measurements.map((m) => m.id)).toEqual(['m-new']);
      // Foto pendente local foi substituída pela versão sincronizada (sem duplicata) e p-synced-old removida
      expect(next.progressPhotos).toEqual([
        {
          id: 'p-local-pending',
          date: '2026-11-05',
          weightKg: 78,
          caption: 'Sincronizada',
          pose: 'Frente',
          dataUrl: 'https://storage.example.com/p-local-pending.jpg',
        },
      ]);
      // Sem preferences no pull, settings e deletedExerciseIds permanecem inalterados
      expect(next.settings).toEqual(current.settings);
      expect(next.deletedExerciseIds).toEqual(current.deletedExerciseIds);
    });

    it('remove foto local pendente data: quando houver tombstone remoto para o mesmo id', () => {
      const current = makeBaseWorkoutSlice();
      const pull = makeEmptyPull({
        fullSync: false,
        deletes: {
          customExercises: [],
          folders: [],
          routines: [],
          workoutHistory: [],
          measurements: [],
          progressPhotos: ['p-local-pending'],
          customFoods: [],
          foodLogs: [],
          savedMeals: [],
        },
      });

      const next = applyWorkoutPull(current, pull, [], seeds);
      expect(next.progressPhotos.map((p) => p.id)).toEqual(['p-synced-old']);
    });
  });

  describe('applyNutritionPull', () => {
    function makeBaseNutritionSlice(): NutritionPullSlice {
      return {
        customFoods: [makeFood({ id: 'cf-old', name: 'Alimento Antigo' })],
        foodLogs: [makeFoodLog({ id: 'fl-old', date: '2026-10-30' })],
        waterByDate: { '2026-10-30': 2000, '2026-11-01': 1500 },
        savedMeals: [makeSavedMeal({ id: 'sm-old', name: 'Refeição Antiga' })],
        profile: makeProfile({ weightKg: 75 }),
        goals: makeGoals({ targetCalories: 2500 }),
        nutritionAIReportPrompt: 'Prompt local antigo',
      };
    }

    it('em fullSync substitui alimentos, logs, água, refeições salvas e resolve profile/goals/prompt', () => {
      const current = makeBaseNutritionSlice();
      const pull = makeEmptyPull({
        fullSync: true,
        preferences: {
          settings: makeSettings(),
          deletedExerciseIds: [],
          nutritionProfile: makeProfile({
            sex: 'female',
            age: 30,
            weightKg: 62,
            goalType: 'cut',
          }),
          nutritionGoals: makeGoals({
            targetCalories: 1850,
            targetProteinG: 130,
            customOverride: true,
          }),
          nutritionAIReportPrompt: 'Novo prompt da nuvem',
          updatedAt: '2026-11-10T10:00:00.000Z',
        },
        upserts: {
          customExercises: [],
          folders: [],
          routines: [],
          workoutHistory: [],
          measurements: [],
          progressPhotos: [],
          customFoods: [makeFood({ id: 'cf-cloud', name: 'Whey Nuvem' })],
          foodLogs: [makeFoodLog({ id: 'fl-cloud', date: '2026-11-10' })],
          waterByDate: { '2026-11-10': 2500 },
          savedMeals: [makeSavedMeal({ id: 'sm-cloud', name: 'Jantar Nuvem' })],
        },
      });

      const next = applyNutritionPull(current, pull);

      expect(next.customFoods.map((f) => f.id)).toEqual(['cf-cloud']);
      expect(next.foodLogs.map((l) => l.id)).toEqual(['fl-cloud']);
      expect(next.savedMeals.map((m) => m.id)).toEqual(['sm-cloud']);
      expect(next.waterByDate).toEqual({ '2026-11-10': 2500 });
      expect(next.profile).toMatchObject({
        sex: 'female',
        age: 30,
        weightKg: 62,
        goalType: 'cut',
      });
      expect(next.goals).toMatchObject({
        targetCalories: 1850,
        targetProteinG: 130,
        customOverride: true,
      });
      expect(next.nutritionAIReportPrompt).toBe('Novo prompt da nuvem');
    });

    it('em pull incremental mescla água, atualiza itens, honra tombstones e bloqueia ressurreição por delete pendente', () => {
      const current = makeBaseNutritionSlice();
      const pendingOps: SyncOperation[] = [
        {
          opId: 'op-del-food',
          entityType: 'custom_food',
          entityId: 'cf-pending-del',
          action: 'delete',
          updatedAt: '2026-11-10T11:00:00.000Z',
        },
        {
          opId: 'op-del-log',
          entityType: 'food_log',
          entityId: 'fl-pending-del',
          action: 'delete',
          updatedAt: '2026-11-10T11:00:00.000Z',
        },
        {
          opId: 'op-del-meal',
          entityType: 'saved_meal',
          entityId: 'sm-pending-del',
          action: 'delete',
          updatedAt: '2026-11-10T11:00:00.000Z',
        },
      ];

      const pull = makeEmptyPull({
        fullSync: false,
        preferences: {
          settings: makeSettings(),
          deletedExerciseIds: [],
          nutritionProfile: makeProfile({ weightKg: 76 }),
          nutritionGoals: makeGoals({ targetCalories: 2600 }),
          nutritionAIReportPrompt: null,
          updatedAt: '2026-11-10T12:00:00.000Z',
        },
        upserts: {
          customExercises: [],
          folders: [],
          routines: [],
          workoutHistory: [],
          measurements: [],
          progressPhotos: [],
          customFoods: [
            makeFood({ id: 'cf-new', name: 'Aveia Especial' }),
            makeFood({ id: 'cf-pending-del', name: 'Bloqueado' }),
          ],
          foodLogs: [
            makeFoodLog({ id: 'fl-new', date: '2026-11-10' }),
            makeFoodLog({ id: 'fl-pending-del', date: '2026-11-10' }),
          ],
          waterByDate: {
            '2026-11-01': 2200,
            '2026-11-10': 1800,
          },
          savedMeals: [
            makeSavedMeal({ id: 'sm-new', name: 'Café da Manhã' }),
            makeSavedMeal({ id: 'sm-pending-del', name: 'Bloqueada' }),
          ],
        },
        deletes: {
          customExercises: [],
          folders: [],
          routines: [],
          workoutHistory: [],
          measurements: [],
          progressPhotos: [],
          customFoods: ['cf-old'],
          foodLogs: ['fl-old'],
          savedMeals: ['sm-old'],
        },
      });

      const next = applyNutritionPull(current, pull, pendingOps);

      expect(next.customFoods.map((f) => f.id)).toEqual(['cf-new']);
      expect(next.foodLogs.map((l) => l.id)).toEqual(['fl-new']);
      expect(next.savedMeals.map((m) => m.id)).toEqual(['sm-new']);
      expect(next.waterByDate).toEqual({
        '2026-10-30': 2000,
        '2026-11-01': 2200,
        '2026-11-10': 1800,
      });
      expect(next.profile.weightKg).toBe(76);
      expect(next.goals.targetCalories).toBe(2600);
      expect(next.nutritionAIReportPrompt).toBeUndefined();
    });

    it('mantém profile, goals e prompt atuais quando preferences for null', () => {
      const current = makeBaseNutritionSlice();
      const pull = makeEmptyPull({ fullSync: false, preferences: null });

      const next = applyNutritionPull(current, pull);
      expect(next.profile).toEqual(current.profile);
      expect(next.goals).toEqual(current.goals);
      expect(next.nutritionAIReportPrompt).toBe('Prompt local antigo');
    });
  });
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AuthScreen } from '@/components/auth/AuthScreen';
import { SyncStatusIndicator } from '@/components/auth/SyncStatusIndicator';
import { LocalMigrationModal } from '@/components/auth/LocalMigrationModal';
import { AuthDialog } from '@/components/auth/AuthDialog';
import { AccountSecuritySection } from '@/components/auth/AccountSecuritySection';

describe('SSR smoke tests (auth & sync UI)', () => {
  it('AuthScreen renders non-empty HTML with expected pt-BR labels', () => {
    const html = renderToStaticMarkup(
      React.createElement(AuthScreen, {
        onAuthenticated: () => {},
        onContinueLocal: () => {},
      })
    );
    expect(html).toBeTruthy();
    expect(html).toContain('IRONPULSE');
    expect(html).toContain('Continuar sem cadastro');
  });

  it('SyncStatusIndicator renders Modo local when guest and Sincronizado when authenticated', () => {
    const htmlLocal = renderToStaticMarkup(
      React.createElement(SyncStatusIndicator, {
        mode: 'guest',
        status: 'local',
        pendingCount: 0,
      })
    );
    expect(htmlLocal).toBeTruthy();
    expect(htmlLocal).toContain('Modo local');

    const htmlSynced = renderToStaticMarkup(
      React.createElement(SyncStatusIndicator, {
        mode: 'authenticated',
        status: 'synced',
        pendingCount: 0,
      })
    );
    expect(htmlSynced).toBeTruthy();
    expect(htmlSynced).toContain('Sincronizado');
  });

  it('LocalMigrationModal renders Baixar backup JSON de segurança when open', () => {
    const summary = {
      workoutHistory: 1,
      routines: 0,
      folders: 0,
      customExercises: 0,
      measurements: 0,
      progressPhotos: 0,
      customFoods: 0,
      foodLogs: 0,
      savedMeals: 0,
      waterDays: 0,
      hasAnyData: true,
    };
    const html = renderToStaticMarkup(
      React.createElement(LocalMigrationModal, {
        open: true,
        localSummary: summary,
        cloudSummary: null,
        isSubmitting: false,
        onDownloadSafetyBackup: () => {},
        onChooseMerge: () => {},
        onChooseReplaceCloud: () => {},
        onChooseDiscardLocal: () => {},
      })
    );
    expect(html).toBeTruthy();
    expect(html).toContain('Baixar backup JSON de segurança');
  });

  it('AuthDialog renders dialog content when open', () => {
    const html = renderToStaticMarkup(
      React.createElement(AuthDialog, {
        open: true,
        onOpenChange: () => {},
        onAuthenticated: () => {},
      })
    );
    expect(html).toBeTruthy();
    expect(html).toContain('Criar conta');
  });

  it('AccountSecuritySection renders Alterar senha and Sair de todos os outros dispositivos', () => {
    const html = renderToStaticMarkup(
      React.createElement(AccountSecuritySection, {
        defaultExpanded: true,
      })
    );
    expect(html).toBeTruthy();
    expect(html).toContain('Alterar senha');
    expect(html).toContain('Sair de todos os outros dispositivos');
  });
});

