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
  NutritionBackupData,
  NutritionGoals,
  NutritionProfile,
  SavedMeal,
} from '@/types/nutrition';

export type AppAccessMode = 'uninitialized' | 'guest' | 'authenticated';

export type SyncStatus =
  | 'local'
  | 'synced'
  | 'syncing'
  | 'offline_pending'
  | 'error';

export type SyncEntityType =
  | 'preferences'
  | 'custom_exercise'
  | 'routine_folder'
  | 'routine'
  | 'workout_session'
  | 'body_measurement'
  | 'progress_photo'
  | 'custom_food'
  | 'food_log'
  | 'water_log'
  | 'saved_meal';

export type SyncAction = 'upsert' | 'delete';

export interface SyncOperation {
  opId: string;
  entityType: SyncEntityType;
  entityId: string;
  action: SyncAction;
  payload?: unknown;
  updatedAt: string;
}

export interface AuthUserSummary {
  id: string;
  email: string;
  name: string;
}

export interface CloudPreferencesPayload {
  settings: UserSettings;
  deletedExerciseIds: string[];
  nutritionProfile: NutritionProfile;
  nutritionGoals: NutritionGoals;
  nutritionAIReportPrompt?: string | null;
  updatedAt: string;
}

export interface CloudSummaryCounts {
  workoutHistory: number;
  routines: number;
  folders: number;
  customExercises: number;
  measurements: number;
  progressPhotos: number;
  customFoods: number;
  foodLogs: number;
  savedMeals: number;
  waterDays: number;
}

export interface CloudSummaryResponse {
  hasCloudData: boolean;
  counts: CloudSummaryCounts;
  serverTime: string;
}

export interface UploadedPhotoResponse {
  id: string;
  date: string;
  weightKg: number;
  caption: string;
  pose: ProgressPhoto['pose'];
  dataUrl: string;
  updatedAt: string;
}

export interface SyncPullUpserts {
  customExercises: Exercise[];
  folders: RoutineFolder[];
  routines: Routine[];
  workoutHistory: WorkoutSession[];
  measurements: BodyMeasurementEntry[];
  progressPhotos: UploadedPhotoResponse[];
  customFoods: FoodItem[];
  foodLogs: FoodLogEntry[];
  waterByDate: Record<string, number>;
  savedMeals: SavedMeal[];
}

export interface SyncPullDeletes {
  customExercises: string[];
  folders: string[];
  routines: string[];
  workoutHistory: string[];
  measurements: string[];
  progressPhotos: string[];
  customFoods: string[];
  foodLogs: string[];
  savedMeals: string[];
}

export interface SyncPullResponse {
  serverTime: string;
  fullSync: boolean;
  preferences: CloudPreferencesPayload | null;
  upserts: SyncPullUpserts;
  deletes: SyncPullDeletes;
}

export interface SyncPushRequest {
  operations: SyncOperation[];
}

export interface SyncPushRejectedOp {
  opId: string;
  entityType?: SyncEntityType;
  entityId?: string;
  reason: string;
}

export interface SyncPushResponse {
  appliedOpIds: string[];
  rejectedOps: SyncPushRejectedOp[];
  serverTime: string;
}

export type MigrationMode = 'merge' | 'replace';

export interface MigrationNutritionData extends NutritionBackupData {
  nutritionAIReportPrompt?: string | null;
}

export interface MigrationPayloadData {
  exercises: Exercise[];
  deletedExerciseIds: string[];
  folders: RoutineFolder[];
  routines: Routine[];
  workoutHistory: WorkoutSession[];
  measurements: BodyMeasurementEntry[];
  settings: UserSettings;
  nutrition: MigrationNutritionData;
}

export interface SyncMigrateRequest {
  mode: MigrationMode;
  data: MigrationPayloadData;
}

export interface SyncMigrateResponse {
  ok: boolean;
  mode: MigrationMode;
  serverTime: string;
}

export interface LocalMigrationSummary extends CloudSummaryCounts {
  hasAnyData: boolean;
}

export interface PendingPhotoUpload {
  id: string;
  date: string;
  weightKg: number;
  caption: string;
  pose: ProgressPhoto['pose'];
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  updatedAt: string;
}
