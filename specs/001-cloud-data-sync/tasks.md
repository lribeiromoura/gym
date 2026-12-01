---
description: "Lista de tarefas ordenada por dependências para Persistência em Nuvem e Sincronização entre Dispositivos (IronPulse)"
---

# Tasks: Persistência em Nuvem e Sincronização entre Dispositivos

**Input**: Design documents from `/specs/001-cloud-data-sync/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/api-contracts.md](./contracts/api-contracts.md), [quickstart.md](./quickstart.md)

**Tests**: Incluídos conforme exigido pelo Princípio IV da Constituição (`.specify/memory/constitution.md`): toda regra pura nova em `src/lib/` e ações críticas de persistência/migração devem possuir suítes `*.test.ts` executadas por `npm test` (`vitest run`).

**Organization**: Tarefas agrupadas por história de usuário (`US1`–`US5`) em ordem de prioridade para permitir entrega incremental e validação independente.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos distintos, sem dependência de tarefa incompleta)
- **[Story]**: História de usuário correspondente (`[US1]` a `[US5]`) — apenas nas fases de User Story
- Caminhos exatos de arquivo incluídos em todas as tarefas

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Instalar as dependências mínimas justificadas no plano, configurar variáveis de ambiente, criar os contratos TypeScript compartilhados e proteger o Service Worker contra cache de dados privados.

- [X] T001 Install `better-auth`, `pg`, `@supabase/supabase-js` and dev dependency `@types/pg` in `package.json`
- [X] T002 [P] Create environment variable template with server-only (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PHOTOS_BUCKET`) and client (`NEXT_PUBLIC_BETTER_AUTH_URL`) keys in `.env.example`
- [X] T003 [P] Create shared sync and auth TypeScript contracts (`AppAccessMode`, `SyncStatus`, `SyncEntityType`, `SyncOperation`, summary/pull/push/migrate DTOs) citing `data-model.md` (`SyncOperation.opId`, `SyncOperation.entityType`, `SyncOperation.entityId`, `SyncOperation.action`, `SyncOperation.updatedAt`) in `src/types/sync.ts`
- [X] T004 [P] Update `public/sw.js` to enforce network-only bypass (never cache) for `/api/auth/*`, `/api/sync/*`, and `/api/photos/*`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Infraestrutura central de banco de dados PostgreSQL, autenticação Better Auth, validação de payloads, rate limiting e estado base de sessão/fila offline que bloqueia todas as histórias de usuário.

**⚠️ CRITICAL**: Nenhuma User Story pode iniciar antes da conclusão desta fase.

- [X] T005 Create PostgreSQL migration script defining Better Auth tables (`"user"`, `"session"`, `"account"`, `"verification"`, `"rateLimit"`), all 11 IronPulse domain tables (`user_preferences`, `custom_exercises`, `routine_folders`, `routines`, `workout_sessions`, `body_measurements`, `progress_photos`, `custom_foods`, `food_logs`, `water_logs`, `saved_meals`), composite PKs `(user_id, id)` / `(user_id, date)`, indexes, `ENABLE ROW LEVEL SECURITY` on every table, and column constraints citing `data-model.md` (`"user".id`, `"user".name`, `"user".email`, `"user".emailVerified`, `"session".id`, `"session".userId`, `"session".token`, `"session".expiresAt`, `"account".id`, `"account".userId`, `"account".password`, `"verification".id`, `"verification".identifier`, `"verification".value`, `"verification".expiresAt`, `"rateLimit".id`, `"rateLimit".key`, `"rateLimit".count`, `"rateLimit".lastRequest`, `user_preferences.user_id`, `user_preferences.settings`, `user_preferences.deleted_exercise_ids`, `user_preferences.nutrition_profile`, `user_preferences.nutrition_goals`, `user_preferences.updated_at`, `custom_exercises.user_id`, `custom_exercises.id`, `custom_exercises.payload`, `custom_exercises.updated_at`, `custom_exercises.deleted_at`, `routine_folders.user_id`, `routine_folders.id`, `routine_folders.name`, `routine_folders.sort_order`, `routine_folders.updated_at`, `routine_folders.deleted_at`, `routines.user_id`, `routines.id`, `routines.title`, `routines.description`, `routines.exercises`, `routines.updated_at`, `routines.deleted_at`, `workout_sessions.user_id`, `workout_sessions.id`, `workout_sessions.title`, `workout_sessions.start_time`, `workout_sessions.end_time`, `workout_sessions.duration_seconds`, `workout_sessions.description`, `workout_sessions.exercises`, `workout_sessions.total_volume_kg`, `workout_sessions.total_sets`, `workout_sessions.pr_count`, `workout_sessions.updated_at`, `workout_sessions.deleted_at`, `body_measurements.user_id`, `body_measurements.id`, `body_measurements.date`, `body_measurements.payload`, `body_measurements.updated_at`, `body_measurements.deleted_at`, `progress_photos.user_id`, `progress_photos.id`, `progress_photos.date`, `progress_photos.weight_kg`, `progress_photos.caption`, `progress_photos.pose`, `progress_photos.storage_path`, `progress_photos.mime_type`, `progress_photos.size_bytes`, `progress_photos.updated_at`, `progress_photos.deleted_at`, `custom_foods.user_id`, `custom_foods.id`, `custom_foods.payload`, `custom_foods.updated_at`, `custom_foods.deleted_at`, `food_logs.user_id`, `food_logs.id`, `food_logs.date`, `food_logs.meal_slot`, `food_logs.payload`, `food_logs.updated_at`, `food_logs.deleted_at`, `water_logs.user_id`, `water_logs.date`, `water_logs.water_ml`, `water_logs.updated_at`, `saved_meals.user_id`, `saved_meals.id`, `saved_meals.name`, `saved_meals.items`, `saved_meals.updated_at`, `saved_meals.deleted_at`) in `supabase/migrations/001_cloud_sync_schema.sql`
- [X] T006 [P] Implement singleton `pg.Pool` database connector using `DATABASE_URL` and `globalThis` caching in `src/lib/db.ts`
- [X] T007 [P] Implement sliding-window in-memory server rate limiter (`checkRateLimit`, `Retry-After` calculation) in `src/lib/rate-limit.ts`
- [X] T008 Write Vitest unit tests for sliding-window allowance, burst blocking (`429`), and window reset in `src/lib/rate-limit.test.ts` (depends on T007)
- [X] T009 [P] Implement pure sync/upload payload validation (`validatePushBatch`, `validateMigratePayload`, `detectImageMimeFromMagicBytes`, `isValidStoragePathForUser`, batch limits `200` ops / `2 MB`, quota constant `MAX_PROGRESS_PHOTOS_PER_ACCOUNT = 200`) citing `data-model.md` (`SyncOperation.entityType`, `SyncOperation.action`, `progress_photos.pose`, `progress_photos.mime_type`, `progress_photos.size_bytes`, `progress_photos.storage_path`, `food_logs.meal_slot`, `workout_sessions.duration_seconds`, `water_logs.water_ml`) in `src/lib/sync-validation.ts`
- [X] T010 Write Vitest unit tests covering push batch validation, magic-byte JPEG/PNG/WebP detection, spoofed file rejection, and storage path traversal rejection in `src/lib/sync-validation.test.ts` (depends on T009)
- [X] T011 Configure server-side Better Auth instance (`pg.Pool`, `emailAndPassword` with `minPasswordLength: 8` and `requireEmailVerification: false`, 30-day session with 24h `updateAge`, database-backed `rateLimit` rules for `/sign-in/email`, `/sign-up/email`, `/change-password`, and `getServerSession` helper) citing `data-model.md` (`"account".password`, `"session".expiresAt`, `"rateLimit".key`, `"user".emailVerified`) in `src/lib/auth.ts`
- [X] T012 Expose Better Auth Next.js App Router catch-all handler (`GET`, `POST`) in `src/app/api/auth/[...all]/route.ts`
- [X] T013 [P] Create client-side Better Auth wrapper (`signIn`, `signUp`, `signOut`, `getSession`, `changePassword`, `revokeOtherSessions`, and `pt-BR` error mapper with generic login error `"E-mail ou senha inválidos"`) in `src/lib/auth-client.ts`
- [X] T014 Create foundational persisted auth/sync Zustand store (`ironpulse-auth-sync-v1`) managing `mode`, `cachedUser`, `boundUserId`, `syncStatus`, `pendingOps`, `lastSyncedAt`, and `lastError` in `src/store/useAuthSyncStore.ts`

**Checkpoint**: Infraestrutura de banco, autenticação Better Auth, validação/rate-limit e store coordenador prontos — histórias de usuário podem avançar.

---

## Phase 3: User Story 1 - Acesso por Conta Pessoal, Modo Local e Isolamento de Dados (Priority: P1) 🎯 MVP

**Goal**: Permitir cadastro imediato por e-mail/senha (`>= 8` chars), login com anti-enumeração e anti-força bruta, opção de uso local sem cadastro na tela inicial, cold start offline para sessões prévias, controles de segurança da conta (alterar senha e sair de todos os outros dispositivos) e logout seguro com limpeza completa do aparelho.

**Independent Test**: Abrir em aba anônima limpa, validar "Continuar sem cadastro (modo local)", recarregar e confirmar permanência no modo local; depois criar Conta A e Conta B, testar 6 falhas de login (`"E-mail ou senha inválidos"` + `429`), alterar senha, revogar outras sessões e executar logout verificando limpeza total dos dados locais.

- [X] T015 [P] [US1] Create mobile-first access screen (`AuthScreen`) with **Entrar** / **Criar conta** tabs, `pt-BR` validation (`>= 8` chars), anti-enumeration login error, `429` handling, and **"Continuar sem cadastro (modo local)"** button using shadcn/ui primitives in `src/components/auth/AuthScreen.tsx`
- [X] T016 [P] [US1] Create `AuthDialog` (`ResponsiveDialog`) for guest-to-account sign-in/sign-up and non-destructive session reauthentication in `src/components/auth/AuthDialog.tsx`
- [X] T017 [P] [US1] Create `AccountSecuritySection` component providing **Alterar senha** (current password + `>= 8` chars + `revokeOtherSessions` toggle) and **"Sair de todos os outros dispositivos"** in `src/components/auth/AccountSecuritySection.tsx`
- [X] T018 [P] [US1] Add `resetForLogout` action resetting user workout/profile state to clean initial seed state (clearing private data and `ironpulse-restore-undo`) in `src/store/useWorkoutStore.ts`
- [X] T019 [P] [US1] Add `resetForLogout` action resetting user nutrition state to clean initial defaults in `src/store/useNutritionStore.ts`
- [X] T020 [US1] Integrate initial access gate (`AuthScreen` when `uninitialized`, direct entry in `guest` mode, immediate cold-start offline access for `authenticated` with background `getSession` revalidation) and `AuthDialog` in `src/app/page.tsx`
- [X] T021 [US1] Integrate account card (status, guest sign-in/sign-up button, `AccountSecuritySection`, and logout with unsynced-pending `ConfirmDialog` warning calling `resetForLogout`) in `src/components/profile/DataAndSettingsTab.tsx`

**Checkpoint**: US1 concluída — usuários podem operar sem cadastro em modo local, criar/entrar em contas seguras com Better Auth, gerenciar senha/sessões e sair com limpeza completa do dispositivo.

---

## Phase 4: User Story 2 - Sincronização Completa de Treinos, Perfil e Nutrição entre Dispositivos (Priority: P1)

**Goal**: Sincronizar integralmente todas as entidades de treino, perfil e nutrição (sem duplicar catálogos seed e mantendo `activeWorkout` estritamente local até finalização) com resolução determinística LWW e propagação de exclusões.

**Independent Test**: Na Conta A, criar/editar pasta, rotina, exercício customizado, ocultar exercício seed, finalizar treino, registrar medida, ajustar preferências, criar alimento customizado, lançar refeição, água, refeição salva e metas nutricionais no Dispositivo 1; abrir Conta A no Dispositivo 2 e confirmar 100% de paridade em `< 5s`.

- [X] T022 [P] [US2] Implement pure sync engine (`enqueueOperation`, `coalescePendingOperations`, `buildPullPatch`, `applyWorkoutPull`, `applyNutritionPull`, LWW timestamp comparison, tombstone deletion handling) citing `data-model.md` (`SyncOperation.opId`, `SyncOperation.entityType`, `SyncOperation.entityId`, `SyncOperation.action`, `SyncOperation.updatedAt`) in `src/lib/sync-engine.ts`
- [X] T023 [US2] Write Vitest unit tests covering operation coalescing, concurrent LWW resolution, tombstone deletes, and seed catalog preservation without duplication in `src/lib/sync-engine.test.ts` (depends on T022)
- [X] T024 [P] [US2] Implement `GET /api/sync/pull` (full and incremental `?since=`, rate limited `60/min`, parameterized SQL queries strictly scoped by `session.user.id` across `user_preferences`, `custom_exercises`, `routine_folders`, `routines`, `workout_sessions`, `body_measurements`, `progress_photos`, `custom_foods`, `food_logs`, `water_logs`, `saved_meals`) per `contracts/api-contracts.md` in `src/app/api/sync/pull/route.ts`
- [X] T025 [P] [US2] Implement `POST /api/sync/push` (rate limited `60/min`, payload validated via `src/lib/sync-validation.ts`, single PostgreSQL transaction executing LWW `ON CONFLICT (user_id, id) DO UPDATE ... WHERE EXCLUDED.updated_at >= existing.updated_at` and soft-delete tombstones across all domain tables) per `contracts/api-contracts.md` in `src/app/api/sync/push/route.ts`
- [X] T026 [US2] Implement `pushPendingOperations` (debounced batch push), `pullCloudChanges` (full/incremental), and `syncNow` orchestration in `src/store/useAuthSyncStore.ts`
- [X] T027 [US2] Wire mutation enqueueing and `applyCloudPull` hydration in `src/store/useWorkoutStore.ts` (enqueuing `workout_session` only on `finishActiveWorkout` and keeping `activeWorkout` strictly local per `FR-007`)
- [X] T028 [US2] Wire mutation enqueueing (`custom_food`, `food_log`, `water_log`, `saved_meal`, `preferences`) and `applyCloudPull` hydration in `src/store/useNutritionStore.ts`

**Checkpoint**: US1 + US2 concluídas — sincronização bidirecional completa de treino, perfil e nutrição operacional entre múltiplos dispositivos.

---

## Phase 5: User Story 3 - Migração Guiada de Dados Locais Existentes (Priority: P2)

**Goal**: Detectar dados locais pré-existentes (treinos, rotinas, medidas, fotos e nutrição) no primeiro login em uma conta, exibir resumo quantitativo com opção de backup JSON preventivo e exigir escolha explícita (enviar/mesclar sem duplicar, substituir nuvem ou descartar local) limpando o legado somente após confirmação `200 OK`.

**Independent Test**: Popular o navegador localmente com treinos, rotinas, medidas, alimentos e água; fazer login em conta vazia (validar envio completo e não repetição do assistente) e depois em conta já populada (validar mesclagem sem duplicatas por ID, preservação de preferências/metas da nuvem e maior valor de água no mesmo dia).

- [X] T029 [P] [US3] Implement pure legacy local data detection (`detectLegacyLocalData`, `countLocalMigrationItems`) and deterministic merge (`mergeLocalWithCloud`: lists merged by ID without duplicates, cloud `settings`/`profile`/`goals` preserved when cloud has data, `Math.max` for same-day `waterByDate`) citing `data-model.md` (`user_preferences.settings`, `user_preferences.nutrition_profile`, `user_preferences.nutrition_goals`, `water_logs.water_ml`) in `src/lib/migration.ts`
- [X] T030 [US3] Write Vitest unit tests covering legacy detection, zero-duplicate ID merging, singleton preservation, and same-day `Math.max` water merge in `src/lib/migration.test.ts` (depends on T029)
- [X] T031 [P] [US3] Implement `GET /api/sync/summary` returning `hasCloudData` and per-entity counts for the authenticated user per `contracts/api-contracts.md` in `src/app/api/sync/summary/route.ts`
- [X] T032 [P] [US3] Implement `POST /api/sync/migrate` (rate limited `10/min`, transactional `merge` with `GREATEST(existing.water_ml, incoming.water_ml)` and `replace` modes) citing `data-model.md` (`water_logs.water_ml`, `user_preferences.settings`, `user_preferences.nutrition_profile`, `user_preferences.nutrition_goals`) per `contracts/api-contracts.md` in `src/app/api/sync/migrate/route.ts`
- [X] T033 [US3] Create `LocalMigrationModal` (`ResponsiveDialog`) displaying local vs cloud item counts, **"Baixar backup JSON de segurança"** button, and mandatory explicit actions (Enviar/Mesclar, Substituir nuvem, Descartar locais) in `src/components/auth/LocalMigrationModal.tsx`
- [X] T034 [US3] Wire post-authentication legacy check, `LocalMigrationModal` flow, error recovery (preserving local data untouched on network failure), and post-`200 OK` legacy cleanup in `src/store/useAuthSyncStore.ts` and `src/app/page.tsx`

**Checkpoint**: US3 concluída — usuários existentes migram treinos e nutrição locais para a nuvem com zero perda e zero duplicidade.

---

## Phase 6: User Story 4 - Uso Contínuo na Academia e Resiliência Offline (Priority: P2)

**Goal**: Garantir resposta imediata (`< 200ms`) offline durante treinos e registros alimentares, exibir indicador acessível de status de sincronização em `pt-BR` e sincronizar automaticamente na abertura, retorno de foco, reconexão de rede ou clique em "Sincronizar agora".

**Independent Test**: Ativar modo Offline no navegador já autenticado, recarregar o app (cold start offline), registrar séries, finalizar treino, excluir um lançamento alimentar e registrar água; confirmar indicador "Offline/Pendente", reconectar rede e verificar envio automático + atualização no segundo aparelho ao retomar foco ou clicar "Sincronizar agora".

- [X] T035 [P] [US4] Create accessible `SyncStatusIndicator` (`aria-live="polite"`, `pt-BR` badges for Sincronizado, Sincronizando, Offline/Pendente, Erro com retry/reautenticar, Modo local com atalho para conta, e botão **"Sincronizar agora"**) in `src/components/auth/SyncStatusIndicator.tsx`
- [X] T036 [US4] Mount `SyncStatusIndicator` (mobile header + desktop sidebar) and register `online`, `offline`, and `visibilitychange` sync listeners preserving `pendingOps` when session returns `401` in `src/app/page.tsx`

**Checkpoint**: US4 concluída — fluxo offline na academia e sincronização automática/manual totalmente funcionais.

---

## Phase 7: User Story 5 - Fotos Privadas, Backup JSON e Compartilhamento Compatíveis com a Nuvem (Priority: P3)

**Goal**: Armazenar fotos de progresso no bucket privado `progress-photos` com remoção de EXIF/GPS, compressão local (`<= 1920px`, alvo `<= ~1 MB`), validação por *magic bytes*, cota de 200 fotos/conta e entrega sem cache offline (`Cache-Control: private, no-store`), mantendo 100% de compatibilidade com backup JSON (export/restore/undo) e links `?share=`.

**Independent Test**: Tentar enviar arquivo texto renomeado `.jpg` e imagem `> 10 MB` (rejeitados em `pt-BR`); enviar foto JPEG/PNG/WebP válida com EXIF, confirmar compressão + remoção EXIF + visualização na Conta A via `/api/photos/<id>` (`no-store`) + `401`/`404` fora da Conta A; exportar/restaurar backup JSON com fotos e importar link `?share=` refletindo na nuvem.

- [X] T037 [P] [US5] Implement server-side Supabase Storage helper (`uploadPrivatePhoto`, `downloadPrivatePhoto`, `deletePrivatePhoto` enforcing bucket `progress-photos` and `${userId}/` prefix check) citing `data-model.md` (`progress_photos.storage_path`) in `src/lib/supabase-storage.ts`
- [X] T038 [P] [US5] Implement client-side photo validation (`JPEG`/`PNG`/`WebP`, `<= 10 MB`) and Canvas EXIF/GPS-stripping compression (`<= 1920px`, target `<= ~1 MB`) citing `data-model.md` (`progress_photos.mime_type`, `progress_photos.size_bytes`) in `src/lib/image-compression.ts`
- [X] T039 [US5] Write Vitest unit tests for image format/size validation and proportional resize dimension helpers in `src/lib/image-compression.test.ts` (depends on T038)
- [X] T040 [P] [US5] Implement `POST /api/photos/upload` (auth check, rate limit `20/min`, magic-byte verification via `src/lib/sync-validation.ts`, 200 active photos quota check, Storage upload via `src/lib/supabase-storage.ts`, and `progress_photos` upsert) citing `data-model.md` (`progress_photos.user_id`, `progress_photos.id`, `progress_photos.date`, `progress_photos.weight_kg`, `progress_photos.caption`, `progress_photos.pose`, `progress_photos.storage_path`, `progress_photos.mime_type`, `progress_photos.size_bytes`) per `contracts/api-contracts.md` in `src/app/api/photos/upload/route.ts`
- [X] T041 [P] [US5] Implement `GET` (auth + ownership check, `Cache-Control: private, no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`) and `DELETE` (tombstone + Storage object deletion) per `contracts/api-contracts.md` in `src/app/api/photos/[id]/route.ts`
- [X] T042 [US5] Integrate client-side compression, pending offline photo upload queue with immediate local copy cleanup after `200 OK`, and private photo deletion in `src/components/profile/ProgressPhotosTab.tsx` and `src/store/useAuthSyncStore.ts`
- [X] T043 [US5] Update JSON backup export (converting `/api/photos/<id>` to `dataUrl` when `includePhotos: true`) and restore (`merge`/`replace` + `undo` propagating to `/api/sync/migrate` and `/api/photos/upload`) in `src/lib/backup.ts`, `src/components/profile/RestoreBackupModal.tsx`, and `src/store/useWorkoutStore.ts`
- [X] T044 [P] [US5] Preserve `?share=` query links across `AuthScreen` and ensure imported routines/folders/workouts enqueue cloud sync when authenticated in `src/components/routines/SharedImportModal.tsx` and `src/app/page.tsx`

**Checkpoint**: US5 concluída — fotos privadas seguras, backup JSON completo e links `?share=` integrados à nuvem sem regressões.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Garantir segurança SSR, conformidade WCAG 2.2 AA, paridade de tema escuro/claro, build limpo e validação ponta a ponta.

- [X] T045 [P] Add SSR static-render smoke tests (`renderToStaticMarkup`) for `AuthScreen`, `SyncStatusIndicator`, `LocalMigrationModal`, and `AccountSecuritySection` in `src/lib/sync-engine.test.ts`
- [X] T046 [P] Audit WCAG 2.2 AA contrast, `16px` mobile inputs, `pt-BR` copy, and dark/light semantic tokens across `src/components/auth/AuthScreen.tsx`, `src/components/auth/AuthDialog.tsx`, `src/components/auth/AccountSecuritySection.tsx`, `src/components/auth/LocalMigrationModal.tsx`, and `src/components/auth/SyncStatusIndicator.tsx`
- [X] T047 Run `npm test` (`vitest run`) and `npm run build` (`next build`) resolving any TypeScript `strict: true`, SSR, or unit test issues
- [ ] T048 Execute end-to-end validation scenarios A–E documented in `specs/001-cloud-data-sync/quickstart.md` across mobile (`< 640px`) and desktop viewports

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Sem dependências — inicia imediatamente (`T001` antes de tarefas que importam `better-auth`/`pg`/`@supabase/supabase-js`; `T002`–`T004` em paralelo).
- **Phase 2 (Foundational)**: Depende de Phase 1 — **BLOQUEIA** todas as User Stories.
- **Phase 3 (US1 — P1 🎯 MVP)** e **Phase 4 (US2 — P1)**: Podem iniciar após Phase 2; `US2` integra-se a `useAuthSyncStore` e aos stores existentes, entregando a sincronização real para contas criadas em `US1`.
- **Phase 5 (US3 — P2)**: Depende de Phase 2 + `US1`/`US2` (usa o fluxo pós-login e o mesmo motor de sync/backup).
- **Phase 6 (US4 — P2)**: Depende de `US1` + `US2` (expõe e aciona o ciclo de sync offline/online na UI).
- **Phase 7 (US5 — P3)**: Depende de Phase 2 + `US2`/`US3` (reaproveita auth, sync, migração e backup).
- **Phase 8 (Polish)**: Depende da conclusão de todas as fases desejadas.

### Parallel Opportunities

- **Setup**: `T002`, `T003`, `T004` em paralelo após `T001`.
- **Foundational**: `T006`, `T007`, `T008`, `T009`, `T010`, `T013` em paralelo enquanto `T005` e `T011` avançam.
- **US1**: `T015`, `T016`, `T017`, `T018`, `T019` em paralelo antes de `T020` e `T021`.
- **US2**: `T022`, `T023`, `T024`, `T025` em paralelo antes da integração nos stores (`T026`–`T028`).
- **US3**: `T029`, `T030`, `T031`, `T032` em paralelo antes de `T033` e `T034`.
- **US5**: `T037`, `T038`, `T039`, `T040`, `T041` em paralelo antes de `T042` e `T043`.

### Parallel Example: User Story 2

```bash
# Rodar em paralelo (arquivos independentes):
Task: "T022 [P] [US2] Implement pure sync engine in src/lib/sync-engine.ts"
Task: "T023 [P] [US2] Write Vitest unit tests in src/lib/sync-engine.test.ts"
Task: "T024 [P] [US2] Implement GET /api/sync/pull in src/app/api/sync/pull/route.ts"
Task: "T025 [P] [US2] Implement POST /api/sync/push in src/app/api/sync/push/route.ts"
```

---

## Implementation Strategy

### MVP First (Phase 1 + Phase 2 + US1 + US2)

1. Concluir **Phase 1 (Setup)** e **Phase 2 (Foundational)**.
2. Entregar **Phase 3 (US1)** — autenticação Better Auth + modo local opcional + segurança de conta.
3. Entregar **Phase 4 (US2)** — sincronização completa de treino, perfil e nutrição entre dispositivos.
4. **STOP & VALIDATE**: Rodar `npm test`, `npm run build` e validar Cenários A e B do `quickstart.md`.

### Incremental Delivery

1. **Incremento 1 (MVP)**: Setup + Foundational + US1 + US2 (contas + modo local + sync multi-dispositivo).
2. **Incremento 2 (Migração & Academia)**: US3 (migração guiada dos dados locais atuais) + US4 (resiliência offline e indicador de sync).
3. **Incremento 3 (Mídia & Portabilidade)**: US5 (fotos privadas no Supabase Storage com remoção EXIF/magic bytes/cota + backup JSON + `?share=`) + Phase 8 (Polish e validação completa).

---

## Subagent Model Routing & Parallel Execution Waves

Durante `/speckit-implement`, o agente principal atua como **orquestrador** e despacha tarefas independentes (arquivos disjuntos) em paralelo para subagentes com modelos Gemini mais rápidos/econômicos (`flash_lite` e `flash`), reservando o modelo principal (`inherit`) para arquitetura crítica, segurança, banco/auth e integrações multi-arquivo.

### Classificação por Tier de Modelo

- **`flash_lite` *(mais leve e econômico)***: `T002`, `T004`, `T006`, `T007`, `T008`, `T012`, `T031`, `T039`, `T045`
- **`flash` *(rápido e econômico para módulos/UI/rotas bem especificados)***: `T003`, `T009`, `T010`, `T013`, `T015`, `T016`, `T017`, `T018`, `T019`, `T023`, `T024`, `T025`, `T029`, `T030`, `T032`, `T033`, `T035`, `T037`, `T038`, `T040`, `T041`, `T044`, `T046`
- **`inherit` *(modelo principal — risco alto, estado compartilhado, revisão e gates)***: `T001`, `T005`, `T011`, `T014`, `T020`, `T021`, `T022`, `T026`, `T027`, `T028`, `T034`, `T036`, `T042`, `T043`, `T047`, `T048`

### Ondas Paralelas (Propriedade Exclusiva de Arquivos)

| Onda | Tarefas em Paralelo | Roteamento de Subagentes | Regra de Barreira |
| --- | --- | --- | --- |
| **Onda 1 (Setup)** | `T001`, `T002`, `T003`, `T004` | `inherit`: `T001` · `flash_lite`: `T002`, `T004` · `flash`: `T003` | Concluir antes de qualquer código que importe novos pacotes ou `src/types/sync.ts`. |
| **Onda 2 (Foundational A)** | `T005`, `T006`, `T007`, `T009`, `T013` | `inherit`: `T005` · `flash_lite`: `T006`, `T007` · `flash`: `T009`, `T013` | `T006` desbloqueia `T011`; `T007`/`T009` desbloqueiam seus testes. |
| **Onda 3 (Foundational B + Testes)** | `T008`, `T010`, `T011`, `T014` | `inherit`: `T011`, `T014` · `flash_lite`: `T008` · `flash`: `T010` | `T011` desbloqueia `T012` (`flash_lite`) logo em seguida. |
| **Onda 4 (US1 UI & Reset)** | `T012`, `T015`, `T016`, `T017`, `T018`, `T019` | `flash_lite`: `T012` · `flash`: `T015`, `T016`, `T017`, `T018`, `T019` | Todos arquivos disjuntos; desbloqueiam `T020` e `T021` (`inherit`). |
| **Onda 5 (US1 Integração + US2 Core)** | `T020`, `T021`, `T022`, `T024`, `T025` | `inherit`: `T020`, `T021`, `T022` · `flash`: `T024`, `T025` | `T022` desbloqueia `T023` (`flash`) e `T026`–`T028` (`inherit`). |
| **Onda 6 (US2 Testes + Stores & US3/US4/US5 Isolados)** | `T023`, `T029`, `T031`, `T032`, `T033`, `T035`, `T037`, `T038`, `T040`, `T041` | `flash_lite`: `T031` · `flash`: `T023`, `T029`, `T032`, `T033`, `T035`, `T037`, `T038`, `T040`, `T041` (enquanto `inherit` executa `T026`→`T027`→`T028`) | Arquivos 100% disjuntos entre rotas/UI/módulos puros e stores. |
| **Onda 7 (Testes & Integrações Finais)** | `T030`, `T039`, `T034`, `T036`, `T042`, `T043`, `T044` | `flash_lite`: `T039` · `flash`: `T030`, `T044` · `inherit`: `T034`→`T036`→`T042`→`T043` | Sequenciar edições em `page.tsx` e `useAuthSyncStore.ts` no orquestrador para zero conflito. |
| **Onda 8 (Polish & Quality Gates)** | `T045`, `T046` → `T047` → `T048` | `flash_lite`: `T045` · `flash`: `T046` · `inherit`: `T047`, `T048` | Gate obrigatório: `npm test` + `npm run build` verdes. |
