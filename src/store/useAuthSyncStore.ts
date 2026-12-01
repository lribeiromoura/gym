'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AppAccessMode,
  AuthUserSummary,
  CloudSummaryResponse,
  LocalMigrationSummary,
  MigrationMode,
  PendingPhotoUpload,
  SyncAction,
  SyncEntityType,
  SyncOperation,
  SyncPullResponse,
  SyncPushResponse,
  SyncStatus,
  UploadedPhotoResponse,
} from '@/types/sync';
import {
  fetchCurrentSession,
  signOutSession,
} from '@/lib/auth-client';
import {
  createSyncOperation,
  enqueueOperation,
  removeAppliedOperations,
} from '@/lib/sync-engine';
import {
  buildMigrationPayload,
  detectLegacyLocalData,
  LocalNutritionSnapshot,
  LocalWorkoutSnapshot,
} from '@/lib/migration';
import { dataUrlToBlob } from '@/lib/image-compression';
import { MAX_PUSH_OPERATIONS } from '@/lib/sync-validation';
import { INITIAL_EXERCISES } from '@/data/initial-data';

const AUTH_SYNC_STORAGE_KEY = 'ironpulse-auth-sync-v1';
const PUSH_DEBOUNCE_MS = 1500;

export interface MigrationPromptState {
  open: boolean;
  localSummary: LocalMigrationSummary;
  cloudSummary: CloudSummaryResponse | null;
  isSubmitting: boolean;
  error: string | null;
}

export interface SyncStoreAdapters {
  getWorkoutSnapshot: () => LocalWorkoutSnapshot;
  getNutritionSnapshot: () => LocalNutritionSnapshot;
  applyPull: (pull: SyncPullResponse, pendingOps: SyncOperation[]) => void;
  replacePhotoUrl: (photoId: string, remoteUrl: string) => void;
  resetWorkoutForLogout: () => void;
  resetNutritionForLogout: () => void;
}

let registeredAdapters: SyncStoreAdapters | null = null;
let pushDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let isApplyingRemotePull = false;

export function registerSyncStoreAdapters(adapters: SyncStoreAdapters) {
  registeredAdapters = adapters;
}

export function isRemotePullInProgress(): boolean {
  return isApplyingRemotePull;
}

function getSeedExerciseIds(): Set<string> {
  return new Set(INITIAL_EXERCISES.map((e) => e.id));
}

function isBrowserOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

async function clearServiceWorkerPrivateCaches() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({ type: 'CLEAR_PRIVATE_CACHES' });
  } catch {
    // Ignore SW errors cleanly
  }
}

interface AuthSyncStoreState {
  // Persisted
  mode: AppAccessMode;
  cachedUser: AuthUserSummary | null;
  boundUserId: string | null;
  lastSyncedAt: string | null;
  pendingOps: SyncOperation[];
  pendingPhotos: PendingPhotoUpload[];

  // Transient UI state
  syncStatus: SyncStatus;
  lastError: string | null;
  sessionExpired: boolean;
  isHydrated: boolean;
  migrationPrompt: MigrationPromptState | null;

  // Actions
  markHydrated: () => void;
  enterGuestMode: () => void;
  handleAuthenticated: (user: AuthUserSummary) => Promise<void>;
  revalidateSessionOnStart: () => Promise<void>;
  enqueueMutation: (
    entityType: SyncEntityType,
    entityId: string,
    action: SyncAction,
    payload?: unknown
  ) => void;
  enqueuePreferencesSnapshot: () => void;
  enqueuePhotoUpload: (photo: PendingPhotoUpload) => void;
  removePendingPhoto: (photoId: string) => void;
  pushPendingOperations: () => Promise<boolean>;
  pullCloudChanges: (forceFull?: boolean) => Promise<boolean>;
  syncNow: () => Promise<boolean>;
  executeMigrationChoice: (
    choice: 'merge' | 'replace_cloud' | 'discard_local'
  ) => Promise<boolean>;
  syncFullSnapshotToCloud: (mode: MigrationMode) => Promise<boolean>;
  logout: () => Promise<void>;
  setOfflineStatus: (online: boolean) => void;
  clearError: () => void;
}

export const useAuthSyncStore = create<AuthSyncStoreState>()(
  persist(
    (set, get) => ({
      mode: 'uninitialized',
      cachedUser: null,
      boundUserId: null,
      lastSyncedAt: null,
      pendingOps: [],
      pendingPhotos: [],

      syncStatus: 'local',
      lastError: null,
      sessionExpired: false,
      isHydrated: false,
      migrationPrompt: null,

      markHydrated: () => {
        const state = get();
        const nextStatus: SyncStatus =
          state.mode === 'authenticated'
            ? !isBrowserOnline() ||
              state.pendingOps.length > 0 ||
              state.pendingPhotos.length > 0
              ? 'offline_pending'
              : 'synced'
            : 'local';
        set({ isHydrated: true, syncStatus: nextStatus });
      },

      enterGuestMode: () => {
        set({
          mode: 'guest',
          cachedUser: null,
          syncStatus: 'local',
          lastError: null,
          sessionExpired: false,
          migrationPrompt: null,
        });
      },

      setOfflineStatus: (online) => {
        const state = get();
        if (state.mode !== 'authenticated') return;
        if (!online) {
          set({ syncStatus: 'offline_pending' });
        } else if (!state.sessionExpired) {
          void get().syncNow();
        }
      },

      clearError: () => set({ lastError: null }),

      enqueueMutation: (entityType, entityId, action, payload) => {
        if (isApplyingRemotePull) return;
        const state = get();
        if (state.mode !== 'authenticated') return;

        const op = createSyncOperation(entityType, entityId, action, payload);
        const nextPending = enqueueOperation(state.pendingOps, op);
        set({
          pendingOps: nextPending,
          syncStatus: isBrowserOnline() ? state.syncStatus : 'offline_pending',
        });

        if (!isBrowserOnline() || state.sessionExpired) {
          set({ syncStatus: 'offline_pending' });
          return;
        }

        if (pushDebounceTimer) {
          clearTimeout(pushDebounceTimer);
        }
        pushDebounceTimer = setTimeout(() => {
          pushDebounceTimer = null;
          void get().pushPendingOperations();
        }, PUSH_DEBOUNCE_MS);
      },

      enqueuePreferencesSnapshot: () => {
        if (isApplyingRemotePull || !registeredAdapters) return;
        const state = get();
        if (state.mode !== 'authenticated') return;
        const workout = registeredAdapters.getWorkoutSnapshot();
        const nutrition = registeredAdapters.getNutritionSnapshot();
        get().enqueueMutation('preferences', 'singleton', 'upsert', {
          settings: workout.settings,
          deletedExerciseIds: workout.deletedExerciseIds,
          nutritionProfile: nutrition.profile,
          nutritionGoals: nutrition.goals,
          nutritionAIReportPrompt: nutrition.nutritionAIReportPrompt ?? null,
          updatedAt: new Date().toISOString(),
        });
      },

      enqueuePhotoUpload: (photo) => {
        if (isApplyingRemotePull) return;
        const state = get();
        if (state.mode !== 'authenticated') return;

        const filtered = state.pendingPhotos.filter((p) => p.id !== photo.id);
        set({
          pendingPhotos: [...filtered, photo],
          syncStatus: isBrowserOnline() ? 'syncing' : 'offline_pending',
        });

        if (isBrowserOnline() && !state.sessionExpired) {
          void get().pushPendingOperations();
        }
      },

      removePendingPhoto: (photoId) => {
        set((state) => ({
          pendingPhotos: state.pendingPhotos.filter((p) => p.id !== photoId),
        }));
      },

      pushPendingOperations: async () => {
        const state = get();
        if (state.mode !== 'authenticated') return true;
        if (!isBrowserOnline()) {
          set({ syncStatus: 'offline_pending' });
          return false;
        }
        if (
          state.pendingOps.length === 0 &&
          state.pendingPhotos.length === 0
        ) {
          set({
            syncStatus: state.sessionExpired ? 'error' : 'synced',
            lastError: state.sessionExpired ? state.lastError : null,
          });
          return true;
        }

        set({ syncStatus: 'syncing', lastError: null });

        try {
          // 1. Push textual operations in chunks of MAX_PUSH_OPERATIONS
          let remainingOps = [...get().pendingOps];
          while (remainingOps.length > 0) {
            const batch = remainingOps.slice(0, MAX_PUSH_OPERATIONS);
            const res = await fetch('/api/sync/push', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ operations: batch }),
            });

            if (res.status === 401) {
              set({
                sessionExpired: true,
                syncStatus: 'error',
                lastError:
                  'Sua sessão expirou. Entre novamente para sincronizar as alterações pendentes.',
              });
              return false;
            }

            if (!res.ok) {
              const errJson = (await res.json().catch(() => ({}))) as {
                error?: string;
              };
              set({
                syncStatus: 'error',
                lastError:
                  errJson.error ||
                  'Não foi possível enviar alterações para a nuvem.',
              });
              return false;
            }

            const data = (await res.json()) as SyncPushResponse;
            const appliedIds = [
              ...(data.appliedOpIds || []),
              ...(data.rejectedOps || []).map((r) => r.opId),
            ];
            set((curr) => ({
              pendingOps: removeAppliedOperations(curr.pendingOps, appliedIds),
              lastSyncedAt: data.serverTime || curr.lastSyncedAt,
            }));
            remainingOps = remainingOps.slice(batch.length);
          }

          // 2. Upload pending private photos sequentially
          const photosToUpload = [...get().pendingPhotos];
          for (const photo of photosToUpload) {
            const converted = dataUrlToBlob(photo.dataUrl);
            if (!converted) {
              get().removePendingPhoto(photo.id);
              continue;
            }
            const formData = new FormData();
            const ext =
              converted.mimeType === 'image/png'
                ? 'png'
                : converted.mimeType === 'image/webp'
                  ? 'webp'
                  : 'jpg';
            formData.append('file', converted.blob, `${photo.id}.${ext}`);
            formData.append('id', photo.id);
            formData.append('date', photo.date);
            formData.append('weightKg', String(photo.weightKg));
            formData.append('caption', photo.caption);
            formData.append('pose', photo.pose);
            formData.append('updatedAt', photo.updatedAt);

            const photoRes = await fetch('/api/photos/upload', {
              method: 'POST',
              credentials: 'include',
              body: formData,
            });

            if (photoRes.status === 401) {
              set({
                sessionExpired: true,
                syncStatus: 'error',
                lastError:
                  'Sua sessão expirou. Entre novamente para concluir o envio das fotos.',
              });
              return false;
            }

            if (!photoRes.ok) {
              const errJson = (await photoRes.json().catch(() => ({}))) as {
                error?: string;
              };
              set({
                syncStatus: 'error',
                lastError:
                  errJson.error || 'Falha ao enviar foto de progresso.',
              });
              return false;
            }

            const uploaded = (await photoRes.json()) as UploadedPhotoResponse;
            // Limpa cópia local inline imediatamente após 200 OK (FR-011)
            isApplyingRemotePull = true;
            try {
              registeredAdapters?.replacePhotoUrl(photo.id, uploaded.dataUrl);
            } finally {
              isApplyingRemotePull = false;
            }
            get().removePendingPhoto(photo.id);
          }

          set({
            syncStatus: 'synced',
            lastError: null,
            sessionExpired: false,
          });
          return true;
        } catch {
          set({
            syncStatus: isBrowserOnline() ? 'error' : 'offline_pending',
            lastError: isBrowserOnline()
              ? 'Falha de conexão ao sincronizar. Tente novamente.'
              : null,
          });
          return false;
        }
      },

      pullCloudChanges: async (forceFull = false) => {
        const state = get();
        if (state.mode !== 'authenticated') return true;
        if (!isBrowserOnline()) {
          set({ syncStatus: 'offline_pending' });
          return false;
        }

        set({ syncStatus: 'syncing' });

        try {
          const sinceParam =
            !forceFull && state.lastSyncedAt
              ? `?since=${encodeURIComponent(state.lastSyncedAt)}`
              : '';
          const res = await fetch(`/api/sync/pull${sinceParam}`, {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
          });

          if (res.status === 401) {
            set({
              sessionExpired: true,
              syncStatus: 'error',
              lastError:
                'Sua sessão expirou. Entre novamente para sincronizar com a nuvem.',
            });
            return false;
          }

          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            set({
              syncStatus: 'error',
              lastError:
                errJson.error || 'Não foi possível buscar atualizações da nuvem.',
            });
            return false;
          }

          const pullData = (await res.json()) as SyncPullResponse;
          isApplyingRemotePull = true;
          try {
            registeredAdapters?.applyPull(pullData, get().pendingOps);
          } finally {
            isApplyingRemotePull = false;
          }

          const remaining =
            get().pendingOps.length + get().pendingPhotos.length;
          set({
            lastSyncedAt: pullData.serverTime,
            syncStatus: remaining > 0 ? 'offline_pending' : 'synced',
            lastError: null,
            sessionExpired: false,
          });
          return true;
        } catch {
          set({
            syncStatus: isBrowserOnline() ? 'error' : 'offline_pending',
            lastError: isBrowserOnline()
              ? 'Não foi possível conectar ao servidor para sincronizar.'
              : null,
          });
          return false;
        }
      },

      syncNow: async () => {
        const state = get();
        if (state.mode !== 'authenticated') return true;
        if (state.migrationPrompt?.open) return false;
        const pushed = await get().pushPendingOperations();
        if (!pushed) return false;
        return get().pullCloudChanges(false);
      },

      handleAuthenticated: async (user) => {
        const state = get();

        // Se estava reautenticando a mesma conta que tinha pendências offline
        if (state.boundUserId === user.id && state.sessionExpired) {
          set({
            mode: 'authenticated',
            cachedUser: user,
            sessionExpired: false,
            lastError: null,
          });
          await get().syncNow();
          return;
        }

        set({
          mode: 'authenticated',
          cachedUser: user,
          sessionExpired: false,
          lastError: null,
          syncStatus: 'syncing',
        });

        // Verifica dados locais pré-existentes ainda não vinculados a este usuário (FR-008)
        if (registeredAdapters) {
          const workoutSnap = registeredAdapters.getWorkoutSnapshot();
          const nutritionSnap = registeredAdapters.getNutritionSnapshot();
          const localSummary = detectLegacyLocalData(
            workoutSnap,
            nutritionSnap,
            state.boundUserId,
            user.id,
            getSeedExerciseIds()
          );

          if (localSummary.hasAnyData) {
            let cloudSummary: CloudSummaryResponse | null = null;
            try {
              const summaryRes = await fetch('/api/sync/summary', {
                method: 'GET',
                credentials: 'include',
                cache: 'no-store',
              });
              if (summaryRes.ok) {
                cloudSummary =
                  (await summaryRes.json()) as CloudSummaryResponse;
              }
            } catch {
              // Se offline ao consultar summary, mostra modal mesmo assim para escolha segura
            }

            set({
              migrationPrompt: {
                open: true,
                localSummary,
                cloudSummary,
                isSubmitting: false,
                error: null,
              },
              syncStatus: 'offline_pending',
            });
            return;
          }
        }

        // Conta sem dados legados locais pendentes: vincula conta e faz pull completo
        set({
          boundUserId: user.id,
          lastSyncedAt: null,
          pendingOps: [],
          pendingPhotos: [],
        });
        await get().pullCloudChanges(true);
      },

      executeMigrationChoice: async (choice) => {
        const state = get();
        const user = state.cachedUser;
        if (!user || !registeredAdapters || !state.migrationPrompt) {
          return false;
        }

        set({
          migrationPrompt: {
            ...state.migrationPrompt,
            isSubmitting: true,
            error: null,
          },
          syncStatus: 'syncing',
        });

        try {
          if (choice === 'discard_local') {
            isApplyingRemotePull = true;
            try {
              registeredAdapters.resetWorkoutForLogout();
              registeredAdapters.resetNutritionForLogout();
            } finally {
              isApplyingRemotePull = false;
            }
            set({
              boundUserId: user.id,
              lastSyncedAt: null,
              pendingOps: [],
              pendingPhotos: [],
              migrationPrompt: null,
            });
            await get().pullCloudChanges(true);
            return true;
          }

          const workoutSnap = registeredAdapters.getWorkoutSnapshot();
          const nutritionSnap = registeredAdapters.getNutritionSnapshot();
          const mode: MigrationMode =
            choice === 'replace_cloud' ? 'replace' : 'merge';

          const payload = buildMigrationPayload(
            workoutSnap,
            nutritionSnap,
            getSeedExerciseIds()
          );

          const res = await fetch('/api/sync/migrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ mode, data: payload }),
          });

          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(
              errJson.error ||
                'Não foi possível migrar seus dados. Seus dados locais continuam intactos.'
            );
          }

          // Enfileira fotos locais inline (`data:`) para upload autenticado no Supabase Storage
          const inlinePhotos = workoutSnap.progressPhotos.filter((p) =>
            p.dataUrl.startsWith('data:')
          );
          const photoQueue: PendingPhotoUpload[] = [];
          for (const photo of inlinePhotos) {
            const converted = dataUrlToBlob(photo.dataUrl);
            if (!converted) continue;
            photoQueue.push({
              id: photo.id,
              date: photo.date,
              weightKg: photo.weightKg,
              caption: photo.caption,
              pose: photo.pose,
              dataUrl: photo.dataUrl,
              mimeType: converted.mimeType,
              updatedAt: new Date().toISOString(),
            });
          }

          // Somente após 200 OK da nuvem vincula a conta e limpa o estado legado!
          set({
            boundUserId: user.id,
            lastSyncedAt: null,
            pendingOps: [],
            pendingPhotos: photoQueue,
            migrationPrompt: null,
          });

          if (photoQueue.length > 0) {
            await get().pushPendingOperations();
          }
          await get().pullCloudChanges(true);
          return true;
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Falha de rede durante a migração. Seus dados locais permanecem intactos.';
          set((curr) => ({
            migrationPrompt: curr.migrationPrompt
              ? {
                  ...curr.migrationPrompt,
                  isSubmitting: false,
                  error: message,
                }
              : null,
            syncStatus: 'error',
            lastError: message,
          }));
          return false;
        }
      },

      syncFullSnapshotToCloud: async (mode) => {
        const state = get();
        if (state.mode !== 'authenticated' || !registeredAdapters) return true;
        if (!isBrowserOnline()) {
          set({ syncStatus: 'offline_pending' });
          return false;
        }

        set({ syncStatus: 'syncing', lastError: null });
        try {
          const workoutSnap = registeredAdapters.getWorkoutSnapshot();
          const nutritionSnap = registeredAdapters.getNutritionSnapshot();
          const payload = buildMigrationPayload(
            workoutSnap,
            nutritionSnap,
            getSeedExerciseIds()
          );
          const res = await fetch('/api/sync/migrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ mode, data: payload }),
          });
          if (res.status === 401) {
            set({
              sessionExpired: true,
              syncStatus: 'error',
              lastError: 'Sua sessão expirou. Entre novamente para sincronizar.',
            });
            return false;
          }
          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            set({
              syncStatus: 'error',
              lastError:
                errJson.error || 'Erro ao sincronizar restauração na nuvem.',
            });
            return false;
          }

          // Enfileira fotos restauradas que possuem dataUrl inline
          const inlinePhotos = workoutSnap.progressPhotos.filter((p) =>
            p.dataUrl.startsWith('data:')
          );
          for (const photo of inlinePhotos) {
            const converted = dataUrlToBlob(photo.dataUrl);
            if (!converted) continue;
            get().enqueuePhotoUpload({
              id: photo.id,
              date: photo.date,
              weightKg: photo.weightKg,
              caption: photo.caption,
              pose: photo.pose,
              dataUrl: photo.dataUrl,
              mimeType: converted.mimeType,
              updatedAt: new Date().toISOString(),
            });
          }

          if (inlinePhotos.length > 0) {
            await get().pushPendingOperations();
          }
          await get().pullCloudChanges(true);
          return true;
        } catch {
          set({ syncStatus: 'offline_pending' });
          return false;
        }
      },

      revalidateSessionOnStart: async () => {
        const state = get();
        if (!isBrowserOnline()) {
          if (state.mode === 'authenticated') {
            set({ syncStatus: 'offline_pending' });
          }
          return;
        }

        const result = await fetchCurrentSession();
        if (result.status === 'offline') {
          if (state.mode === 'authenticated') {
            set({ syncStatus: 'offline_pending' });
          }
          return;
        }

        if (result.status === 'authenticated') {
          if (
            state.mode === 'authenticated' &&
            state.boundUserId === result.user.id
          ) {
            set({
              cachedUser: result.user,
              sessionExpired: false,
            });
            await get().syncNow();
          } else {
            await get().handleAuthenticated(result.user);
          }
          return;
        }

        // Servidor respondeu explicitamente sem sessão (401/null)
        if (state.mode === 'authenticated') {
          const hasPending =
            state.pendingOps.length > 0 || state.pendingPhotos.length > 0;
          if (hasPending) {
            // Preserva alterações offline pendentes sob boundUserId até reautenticar (Edge Case)
            set({
              sessionExpired: true,
              syncStatus: 'error',
              lastError:
                'Sua sessão expirou. Entre novamente para sincronizar suas alterações pendentes.',
            });
          } else {
            // Sem pendências locais: volta para tela de acesso limpando sessão expirada
            isApplyingRemotePull = true;
            try {
              registeredAdapters?.resetWorkoutForLogout();
              registeredAdapters?.resetNutritionForLogout();
            } finally {
              isApplyingRemotePull = false;
            }
            set({
              mode: 'uninitialized',
              cachedUser: null,
              boundUserId: null,
              lastSyncedAt: null,
              syncStatus: 'local',
              sessionExpired: false,
              lastError: null,
            });
          }
        }
      },

      logout: async () => {
        if (pushDebounceTimer) {
          clearTimeout(pushDebounceTimer);
          pushDebounceTimer = null;
        }
        try {
          await signOutSession();
        } catch {
          // Mesmo offline, limpa o estado local do dispositivo (FR-013)
        }
        await clearServiceWorkerPrivateCaches();

        isApplyingRemotePull = true;
        try {
          registeredAdapters?.resetWorkoutForLogout();
          registeredAdapters?.resetNutritionForLogout();
        } finally {
          isApplyingRemotePull = false;
        }

        set({
          mode: 'uninitialized',
          cachedUser: null,
          boundUserId: null,
          lastSyncedAt: null,
          pendingOps: [],
          pendingPhotos: [],
          syncStatus: 'local',
          lastError: null,
          sessionExpired: false,
          migrationPrompt: null,
        });
      },
    }),
    {
      name: AUTH_SYNC_STORAGE_KEY,
      partialize: (state) => ({
        mode: state.mode,
        cachedUser: state.cachedUser,
        boundUserId: state.boundUserId,
        lastSyncedAt: state.lastSyncedAt,
        pendingOps: state.pendingOps,
        pendingPhotos: state.pendingPhotos,
      }),
      onRehydrateStorage: () => (state) => {
        state?.markHydrated();
      },
    }
  )
);
