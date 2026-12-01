import { describe, expect, it } from 'vitest';
import { EXERCISES_SEED } from '@/data/exercises-seed';
import {
  buildMigrationPayload,
  countLocalMigrationItems,
  detectLegacyLocalData,
  mergeLocalWithCloud,
  mergeWaterByDateMax,
  type LocalNutritionSnapshot,
  type LocalWorkoutSnapshot,
} from '@/lib/migration';
import type {
  FoodItem,
  FoodLogEntry,
  NutritionGoals,
  NutritionProfile,
  SavedMeal,
} from '@/types/nutrition';
import type {
  BodyMeasurementEntry,
  Exercise,
  ProgressPhoto,
  Routine,
  RoutineFolder,
  UserSettings,
  WorkoutSession,
} from '@/types/workout';

function makeSettings(overrides: Partial<UserSettings> = {}): UserSettings {
  return {
    name: 'Atleta Local',
    handle: '@local',
    bio: '',
    weightUnit: 'kg',
    defaultRestSeconds: 90,
    defaultBarWeightKg: 20,
    soundEnabled: true,
    weeklyWorkoutGoal: 4,
    theme: 'dark',
    showRpeColumn: true,
    ...overrides,
  };
}

function makeProfile(
  overrides: Partial<NutritionProfile> = {}
): NutritionProfile {
  return {
    sex: 'male',
    age: 28,
    heightCm: 178,
    weightKg: 78,
    activityLevel: 'moderate',
    goalType: 'maintain',
    ...overrides,
  };
}

function makeGoals(overrides: Partial<NutritionGoals> = {}): NutritionGoals {
  return {
    targetCalories: 2500,
    targetProteinG: 160,
    targetCarbsG: 280,
    targetFatG: 80,
    targetFiberG: 30,
    targetWaterMl: 3000,
    includeWorkoutCalories: false,
    customOverride: false,
    ...overrides,
  };
}

function makeExercise(overrides: Partial<Exercise> = {}): Exercise {
  return {
    id: 'custom-ex-1',
    title: 'Supino Personalizado',
    primaryMuscle: 'chest',
    secondaryMuscles: ['triceps'],
    equipment: 'dumbbell',
    measurementType: 'weight_reps',
    instructions: ['Executar com controle.'],
    isCustom: true,
    ...overrides,
  };
}

function makeFolder(overrides: Partial<RoutineFolder> = {}): RoutineFolder {
  return {
    id: 'folder-1',
    name: 'Hipertrofia',
    order: 0,
    ...overrides,
  };
}

function makeRoutine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: 'routine-1',
    folderId: 'folder-1',
    title: 'Treino A',
    description: 'Peito e Tríceps',
    exercises: [],
    updatedAt: '2026-11-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeWorkoutSession(
  overrides: Partial<WorkoutSession> = {}
): WorkoutSession {
  return {
    id: 'session-1',
    title: 'Treino A',
    routineId: 'routine-1',
    startTime: '2026-11-20T10:00:00.000Z',
    endTime: '2026-11-20T11:00:00.000Z',
    durationSeconds: 3600,
    description: '',
    exercises: [],
    totalVolumeKg: 4200,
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
    date: '2026-11-20',
    weightKg: 78.5,
    ...overrides,
  };
}

function makePhoto(overrides: Partial<ProgressPhoto> = {}): ProgressPhoto {
  return {
    id: 'photo-1',
    date: '2026-11-20',
    weightKg: 78.5,
    caption: 'Check-in',
    dataUrl: 'data:image/png;base64,AAAA',
    pose: 'Frente',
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
    date: '2026-11-20',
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
    createdAt: '2026-11-20T12:30:00.000Z',
    ...overrides,
  };
}

function makeSavedMeal(overrides: Partial<SavedMeal> = {}): SavedMeal {
  return {
    id: 'meal-1',
    name: 'Almoço Padrão',
    defaultMealSlot: 'lunch',
    items: [],
    updatedAt: '2026-11-20T12:30:00.000Z',
    ...overrides,
  };
}

function makeEmptyWorkoutSnapshot(
  overrides: Partial<LocalWorkoutSnapshot> = {}
): LocalWorkoutSnapshot {
  return {
    exercises: [],
    deletedExerciseIds: [],
    folders: [],
    routines: [],
    workoutHistory: [],
    measurements: [],
    progressPhotos: [],
    settings: makeSettings(),
    ...overrides,
  };
}

function makeEmptyNutritionSnapshot(
  overrides: Partial<LocalNutritionSnapshot> = {}
): LocalNutritionSnapshot {
  return {
    customFoods: [],
    foodLogs: [],
    waterByDate: {},
    savedMeals: [],
    profile: makeProfile(),
    goals: makeGoals(),
    nutritionAIReportPrompt: null,
    ...overrides,
  };
}

describe('migration', () => {
  describe('countLocalMigrationItems', () => {
    it('ignora exercícios padrão do seed não modificados e contabiliza todos os itens locais elegíveis', () => {
      const seedUnmodified = EXERCISES_SEED.slice(0, 3);
      const seedCustomized: Exercise = {
        ...EXERCISES_SEED[3],
        isCustom: true,
      };
      const customExercise = makeExercise({ id: 'custom-ex-99' });

      const workout = makeEmptyWorkoutSnapshot({
        exercises: [...seedUnmodified, seedCustomized, customExercise],
        folders: [makeFolder({ id: 'f-1' }), makeFolder({ id: 'f-2' })],
        routines: [makeRoutine({ id: 'r-1' })],
        workoutHistory: [
          makeWorkoutSession({ id: 's-1' }),
          makeWorkoutSession({ id: 's-2' }),
          makeWorkoutSession({ id: 's-3' }),
        ],
        measurements: [makeMeasurement({ id: 'm-1' })],
        progressPhotos: [makePhoto({ id: 'p-1' }), makePhoto({ id: 'p-2' })],
      });

      const nutrition = makeEmptyNutritionSnapshot({
        customFoods: [makeFood({ id: 'cf-1' })],
        foodLogs: [
          makeFoodLog({ id: 'fl-1' }),
          makeFoodLog({ id: 'fl-2' }),
        ],
        savedMeals: [makeSavedMeal({ id: 'sm-1' })],
        waterByDate: {
          '2026-11-18': 0,
          '2026-11-19': -100,
          '2026-11-20': 2500,
          '2026-11-21': 1800,
          '2026-11-22': Number.NaN,
        },
      });

      const summary = countLocalMigrationItems(workout, nutrition);

      expect(summary).toEqual({
        customExercises: 2,
        folders: 2,
        routines: 1,
        workoutHistory: 3,
        measurements: 1,
        progressPhotos: 2,
        customFoods: 1,
        foodLogs: 2,
        savedMeals: 1,
        waterDays: 2,
        hasAnyData: true,
      });
    });

    it('retorna hasAnyData: false quando só existem exercícios seed não modificados e hidratação zerada', () => {
      const workout = makeEmptyWorkoutSnapshot({
        exercises: EXERCISES_SEED.slice(0, 5),
      });
      const nutrition = makeEmptyNutritionSnapshot({
        waterByDate: {
          '2026-11-20': 0,
        },
      });

      const summary = countLocalMigrationItems(workout, nutrition);

      expect(summary).toEqual({
        customExercises: 0,
        folders: 0,
        routines: 0,
        workoutHistory: 0,
        measurements: 0,
        progressPhotos: 0,
        customFoods: 0,
        foodLogs: 0,
        savedMeals: 0,
        waterDays: 0,
        hasAnyData: false,
      });
    });

    it('define hasAnyData: true quando apenas deletedExerciseIds não está vazio', () => {
      const workout = makeEmptyWorkoutSnapshot({
        deletedExerciseIds: [EXERCISES_SEED[0].id],
      });
      const nutrition = makeEmptyNutritionSnapshot();

      const summary = countLocalMigrationItems(workout, nutrition);

      expect(summary.hasAnyData).toBe(true);
      expect(summary.customExercises).toBe(0);
      expect(summary.workoutHistory).toBe(0);
    });
  });

  describe('detectLegacyLocalData', () => {
    it('retorna hasAnyData: false e contagens zeradas quando boundUserId === targetUserId', () => {
      const workout = makeEmptyWorkoutSnapshot({
        exercises: [makeExercise()],
        workoutHistory: [makeWorkoutSession()],
        deletedExerciseIds: ['ex-bench-press-barbell'],
      });
      const nutrition = makeEmptyNutritionSnapshot({
        waterByDate: { '2026-11-20': 2000 },
      });

      const summary = detectLegacyLocalData(
        workout,
        nutrition,
        'user-123',
        'user-123'
      );

      expect(summary).toEqual({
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
      });
    });

    it('detecta dados legados quando boundUserId é null', () => {
      const workout = makeEmptyWorkoutSnapshot({
        routines: [makeRoutine()],
      });
      const nutrition = makeEmptyNutritionSnapshot({
        foodLogs: [makeFoodLog()],
      });

      const summary = detectLegacyLocalData(
        workout,
        nutrition,
        null,
        'user-123'
      );

      expect(summary.hasAnyData).toBe(true);
      expect(summary.routines).toBe(1);
      expect(summary.foodLogs).toBe(1);
    });

    it('detecta dados legados quando boundUserId pertence a outro usuário', () => {
      const workout = makeEmptyWorkoutSnapshot({
        folders: [makeFolder()],
      });
      const nutrition = makeEmptyNutritionSnapshot({
        waterByDate: { '2026-11-20': 1500 },
      });

      const summary = detectLegacyLocalData(
        workout,
        nutrition,
        'user-old',
        'user-new'
      );

      expect(summary.hasAnyData).toBe(true);
      expect(summary.folders).toBe(1);
      expect(summary.waterDays).toBe(1);
    });
  });

  describe('mergeWaterByDateMax', () => {
    it('mantém o maior valor (Math.max) para o mesmo dia e combina dias distintos', () => {
      const cloudWater: Record<string, number> = {
        '2026-11-18': 2200,
        '2026-11-19': 1500,
        '2026-11-20': 1000,
      };
      const localWater: Record<string, number> = {
        '2026-11-19': 2400,
        '2026-11-20': 800,
        '2026-11-21': 3000,
      };

      const merged = mergeWaterByDateMax(cloudWater, localWater);

      expect(merged).toEqual({
        '2026-11-18': 2200,
        '2026-11-19': 2400,
        '2026-11-20': 1000,
        '2026-11-21': 3000,
      });
    });

    it('ignora valores inválidos ou negativos mantendo entradas válidas (>= 0)', () => {
      const cloudWater: Record<string, number> = {
        '2026-11-20': -50,
        '2026-11-21': 0,
      };
      const localWater: Record<string, number> = {
        '2026-11-20': Number.NaN,
        '2026-11-21': 0,
        '2026-11-22': 500,
      };

      const merged = mergeWaterByDateMax(cloudWater, localWater);

      expect(merged).toEqual({
        '2026-11-21': 0,
        '2026-11-22': 500,
      });
    });
  });

  describe('mergeLocalWithCloud', () => {
    it('mescla coleções por ID sem duplicatas, une deletedExerciseIds e preserva singletons da nuvem quando cloudHasData é true', () => {
      const cloudSettings = makeSettings({
        name: 'Nome Nuvem',
        weightUnit: 'lbs',
      });
      const localSettings = makeSettings({
        name: 'Nome Local',
        weightUnit: 'kg',
      });
      const cloudProfile = makeProfile({ weightKg: 82 });
      const localProfile = makeProfile({ weightKg: 75 });
      const cloudGoals = makeGoals({ targetCalories: 2800 });
      const localGoals = makeGoals({ targetCalories: 2100 });

      const cloudWorkout = makeEmptyWorkoutSnapshot({
        exercises: [
          EXERCISES_SEED[0],
          makeExercise({ id: 'ex-shared', title: 'Versão Nuvem' }),
          makeExercise({ id: 'ex-cloud-only', title: 'Só Nuvem' }),
        ],
        deletedExerciseIds: ['ex-del-1', 'ex-del-shared'],
        folders: [makeFolder({ id: 'f-shared', name: 'Pasta Nuvem' })],
        routines: [makeRoutine({ id: 'r-shared', title: 'Rotina Nuvem' })],
        workoutHistory: [
          makeWorkoutSession({ id: 'w-shared', title: 'Treino Nuvem' }),
        ],
        measurements: [makeMeasurement({ id: 'm-shared', weightKg: 82 })],
        progressPhotos: [makePhoto({ id: 'p-shared', caption: 'Foto Nuvem' })],
        settings: cloudSettings,
      });

      const localWorkout = makeEmptyWorkoutSnapshot({
        exercises: [
          EXERCISES_SEED[1],
          makeExercise({ id: 'ex-shared', title: 'Versão Local' }),
          makeExercise({ id: 'ex-local-only', title: 'Só Local' }),
        ],
        deletedExerciseIds: ['ex-del-shared', 'ex-del-2'],
        folders: [
          makeFolder({ id: 'f-shared', name: 'Pasta Local' }),
          makeFolder({ id: 'f-local', name: 'Pasta Local 2' }),
        ],
        routines: [
          makeRoutine({ id: 'r-shared', title: 'Rotina Local' }),
          makeRoutine({ id: 'r-local', title: 'Rotina Local 2' }),
        ],
        workoutHistory: [
          makeWorkoutSession({ id: 'w-shared', title: 'Treino Local' }),
          makeWorkoutSession({ id: 'w-local', title: 'Treino Local 2' }),
        ],
        measurements: [
          makeMeasurement({ id: 'm-shared', weightKg: 75 }),
          makeMeasurement({ id: 'm-local', weightKg: 76 }),
        ],
        progressPhotos: [
          makePhoto({ id: 'p-shared', caption: 'Foto Local' }),
          makePhoto({ id: 'p-local', caption: 'Foto Local 2' }),
        ],
        settings: localSettings,
      });

      const cloudNutrition = makeEmptyNutritionSnapshot({
        customFoods: [makeFood({ id: 'cf-shared', name: 'Food Nuvem' })],
        foodLogs: [makeFoodLog({ id: 'fl-shared', foodName: 'Log Nuvem' })],
        savedMeals: [makeSavedMeal({ id: 'sm-shared', name: 'Meal Nuvem' })],
        waterByDate: { '2026-11-20': 2500 },
        profile: cloudProfile,
        goals: cloudGoals,
        nutritionAIReportPrompt: 'Prompt da nuvem',
      });

      const localNutrition = makeEmptyNutritionSnapshot({
        customFoods: [
          makeFood({ id: 'cf-shared', name: 'Food Local' }),
          makeFood({ id: 'cf-local', name: 'Food Local 2' }),
        ],
        foodLogs: [
          makeFoodLog({ id: 'fl-shared', foodName: 'Log Local' }),
          makeFoodLog({ id: 'fl-local', foodName: 'Log Local 2' }),
        ],
        savedMeals: [
          makeSavedMeal({ id: 'sm-shared', name: 'Meal Local' }),
          makeSavedMeal({ id: 'sm-local', name: 'Meal Local 2' }),
        ],
        waterByDate: { '2026-11-20': 1900, '2026-11-21': 2200 },
        profile: localProfile,
        goals: localGoals,
        nutritionAIReportPrompt: 'Prompt local',
      });

      const merged = mergeLocalWithCloud({
        cloudHasData: true,
        cloudWorkout,
        cloudNutrition,
        localWorkout,
        localNutrition,
      });

      expect(merged.workout.exercises.map((e) => e.id)).toEqual([
        'ex-shared',
        'ex-cloud-only',
        'ex-local-only',
      ]);
      expect(merged.workout.exercises[0].title).toBe('Versão Nuvem');
      expect(merged.workout.deletedExerciseIds).toEqual([
        'ex-del-1',
        'ex-del-shared',
        'ex-del-2',
      ]);
      expect(merged.workout.folders.map((f) => f.id)).toEqual([
        'f-shared',
        'f-local',
      ]);
      expect(merged.workout.folders[0].name).toBe('Pasta Nuvem');
      expect(merged.workout.routines.map((r) => r.id)).toEqual([
        'r-shared',
        'r-local',
      ]);
      expect(merged.workout.workoutHistory.map((w) => w.id)).toEqual([
        'w-shared',
        'w-local',
      ]);
      expect(merged.workout.measurements.map((m) => m.id)).toEqual([
        'm-shared',
        'm-local',
      ]);
      expect(merged.workout.progressPhotos.map((p) => p.id)).toEqual([
        'p-shared',
        'p-local',
      ]);
      expect(merged.workout.settings).toEqual(cloudSettings);

      expect(merged.nutrition.customFoods.map((f) => f.id)).toEqual([
        'cf-shared',
        'cf-local',
      ]);
      expect(merged.nutrition.customFoods[0].name).toBe('Food Nuvem');
      expect(merged.nutrition.foodLogs.map((l) => l.id)).toEqual([
        'fl-shared',
        'fl-local',
      ]);
      expect(merged.nutrition.savedMeals.map((m) => m.id)).toEqual([
        'sm-shared',
        'sm-local',
      ]);
      expect(merged.nutrition.waterByDate).toEqual({
        '2026-11-20': 2500,
        '2026-11-21': 2200,
      });
      expect(merged.nutrition.profile).toEqual(cloudProfile);
      expect(merged.nutrition.goals).toEqual(cloudGoals);
      expect(merged.nutrition.nutritionAIReportPrompt).toBe('Prompt da nuvem');
    });

    it('usa singletons locais quando cloudHasData é false', () => {
      const cloudWorkout = makeEmptyWorkoutSnapshot({
        settings: makeSettings({ name: 'Cloud Default' }),
      });
      const localSettings = makeSettings({
        name: 'Usuário Local',
        weeklyWorkoutGoal: 6,
      });
      const localWorkout = makeEmptyWorkoutSnapshot({
        settings: localSettings,
        routines: [makeRoutine({ id: 'r-local' })],
      });

      const cloudNutrition = makeEmptyNutritionSnapshot({
        profile: makeProfile({ age: 30 }),
        goals: makeGoals({ targetCalories: 2000 }),
        nutritionAIReportPrompt: 'Cloud prompt',
      });
      const localProfile = makeProfile({ age: 24, weightKg: 72 });
      const localGoals = makeGoals({ targetCalories: 2700 });
      const localNutrition = makeEmptyNutritionSnapshot({
        profile: localProfile,
        goals: localGoals,
        nutritionAIReportPrompt: 'Meu prompt personalizado',
      });

      const merged = mergeLocalWithCloud({
        cloudHasData: false,
        cloudWorkout,
        cloudNutrition,
        localWorkout,
        localNutrition,
      });

      expect(merged.workout.settings).toEqual(localSettings);
      expect(merged.workout.routines.map((r) => r.id)).toEqual(['r-local']);
      expect(merged.nutrition.profile).toEqual(localProfile);
      expect(merged.nutrition.goals).toEqual(localGoals);
      expect(merged.nutrition.nutritionAIReportPrompt).toBe(
        'Meu prompt personalizado'
      );
    });
  });

  describe('buildMigrationPayload', () => {
    it('remove exercícios padrão não modificados do seed e omite activeWorkout', () => {
      const customEx = makeExercise({ id: 'custom-ex-1' });
      const modifiedSeedEx: Exercise = {
        ...EXERCISES_SEED[0],
        isCustom: true,
      };
      const workoutWithExtraRuntimeProp: LocalWorkoutSnapshot & {
        activeWorkout: { title: string };
      } = {
        ...makeEmptyWorkoutSnapshot({
          exercises: [EXERCISES_SEED[1], EXERCISES_SEED[2], modifiedSeedEx, customEx],
          deletedExerciseIds: [EXERCISES_SEED[4].id],
          folders: [makeFolder()],
          routines: [makeRoutine()],
          workoutHistory: [makeWorkoutSession()],
          measurements: [makeMeasurement()],
          settings: makeSettings({ name: 'Migrado' }),
        }),
        activeWorkout: { title: 'Treino em andamento' },
      };

      const nutrition = makeEmptyNutritionSnapshot({
        customFoods: [makeFood()],
        foodLogs: [makeFoodLog()],
        waterByDate: { '2026-11-20': 2100 },
        savedMeals: [makeSavedMeal()],
        nutritionAIReportPrompt: undefined,
      });

      const payload = buildMigrationPayload(
        workoutWithExtraRuntimeProp,
        nutrition
      );

      expect(payload.exercises.map((e) => e.id)).toEqual([
        EXERCISES_SEED[0].id,
        'custom-ex-1',
      ]);
      expect(payload).not.toHaveProperty('activeWorkout');
      expect(payload).not.toHaveProperty('progressPhotos');
      expect(payload.deletedExerciseIds).toEqual([EXERCISES_SEED[4].id]);
      expect(payload.folders).toHaveLength(1);
      expect(payload.routines).toHaveLength(1);
      expect(payload.workoutHistory).toHaveLength(1);
      expect(payload.measurements).toHaveLength(1);
      expect(payload.settings.name).toBe('Migrado');
      expect(payload.nutrition.customFoods).toHaveLength(1);
      expect(payload.nutrition.foodLogs).toHaveLength(1);
      expect(payload.nutrition.waterByDate).toEqual({ '2026-11-20': 2100 });
      expect(payload.nutrition.savedMeals).toHaveLength(1);
      expect(payload.nutrition.nutritionAIReportPrompt).toBeNull();
    });
  });
});
