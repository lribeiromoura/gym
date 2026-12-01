# Data Model: Persistência em Nuvem e Sincronização entre Dispositivos

**Feature**: `001-cloud-data-sync` | **Date**: 2026-12-01

## 1. Visão Geral do Esquema PostgreSQL (Supabase)

O banco PostgreSQL no Supabase hospeda dois grupos de tabelas:
1. **Tabelas de Autenticação (Better Auth)**: `"user"`, `"session"`, `"account"`, `"verification"` e `"rateLimit"` (gerenciadas pela migração padrão do Better Auth para PostgreSQL).
2. **Tabelas de Domínio IronPulse**: todas vinculadas a `"user"(id)` com `ON DELETE CASCADE`, chave primária composta `(user_id, ...)` para isolamento e prevenção de colisões de IDs entre contas, `updated_at TIMESTAMPTZ` para resolução determinística Last-Write-Wins (LWW) e `deleted_at TIMESTAMPTZ` (tombstone) para propagação de exclusões offline.

> **Segurança (Defense-in-Depth)**: Todas as tabelas DEVEM ter `ENABLE ROW LEVEL SECURITY` ativo sem políticas abertas para `anon`/`authenticated`, garantindo acesso exclusivamente via servidor Next.js autenticado por Better Auth.

---

## 2. Entidades de Autenticação (Better Auth)

| Tabela | Campos Principais | Regras e Constraints |
| --- | --- | --- |
| `"user"` | `id TEXT PK`, `name TEXT NOT NULL`, `email TEXT UNIQUE NOT NULL`, `emailVerified BOOLEAN NOT NULL DEFAULT false`, `image TEXT`, `createdAt TIMESTAMPTZ`, `updatedAt TIMESTAMPTZ` | E-mail normalizado em minúsculas; sem obrigatoriedade de `emailVerified = true` na v1. |
| `"session"` | `id TEXT PK`, `userId TEXT FK -> "user"(id)`, `token TEXT UNIQUE NOT NULL`, `expiresAt TIMESTAMPTZ NOT NULL`, `ipAddress TEXT`, `userAgent TEXT`, `createdAt TIMESTAMPTZ`, `updatedAt TIMESTAMPTZ` | `expiresIn = 30 dias`, renovação automática (`updateAge = 24h`) durante uso ativo. |
| `"account"` | `id TEXT PK`, `userId TEXT FK -> "user"(id)`, `accountId TEXT`, `providerId TEXT`, `password TEXT` (hash scrypt/Better Auth), `createdAt TIMESTAMPTZ`, `updatedAt TIMESTAMPTZ` | Armazena credencial `emailAndPassword` (mínimo 8 caracteres validado antes do hash). |
| `"verification"` | `id TEXT PK`, `identifier TEXT`, `value TEXT`, `expiresAt TIMESTAMPTZ`, `createdAt TIMESTAMPTZ`, `updatedAt TIMESTAMPTZ` | Tabela padrão do Better Auth (reservada para fluxos futuros). |
| `"rateLimit"` | `id TEXT PK`, `key TEXT NOT NULL`, `count INTEGER NOT NULL`, `lastRequest BIGINT NOT NULL` | Tabela nativa do Better Auth (`storage: 'database'`) para bloqueio persistente contra força bruta em login, cadastro e alteração de senha (`FR-001`). |

---

## 3. Entidades de Domínio IronPulse (PostgreSQL)

### 3.1 `user_preferences` (1:1 por conta)
Armazena configurações únicas do usuário e preferências de catálogo (sem duplicar os seeds `EXERCISES_SEED` e `FOODS_SEED_BR`).

| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE` | Identidade única do dono. |
| `settings` | `JSONB NOT NULL` | Estrutura `UserSettings` sanitizada por `resolveUserSettings` (`theme`, `weightUnit`, `defaultBarWeightKg`, `showRpeColumn`, `weeklyWorkoutGoal`, `aiReportPrompt`, etc.). |
| `deleted_exercise_ids` | `TEXT[] NOT NULL DEFAULT '{}'` | IDs de exercícios seed ocultados/excluídos pelo usuário. |
| `nutrition_profile` | `JSONB NOT NULL` | Estrutura `NutritionProfile` sanitizada por `resolveNutritionProfile`. |
| `nutrition_goals` | `JSONB NOT NULL` | Estrutura `NutritionGoals` sanitizada por `resolveNutritionGoals`. |
| `nutrition_ai_report_prompt` | `TEXT` | Prompt personalizado de relatório nutricional (opcional). |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Carimbo LWW para sincronização. |

### 3.2 `custom_exercises` (1:N)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | ID único do exercício customizado (nunca um ID puro de seed sem modificação). |
| `payload` | `JSONB NOT NULL` | Objeto `Exercise` com `isCustom: true` (ou customização explícita). |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone para exclusão offline. |
| **PK** | `(user_id, id)` | Evita colisão entre contas. |

### 3.3 `routine_folders` (1:N)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | Identificador da pasta. |
| `name` | `TEXT NOT NULL` | Nome não vazio. |
| `sort_order` | `INTEGER NOT NULL DEFAULT 0` | Ordem de exibição. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone. |
| **PK** | `(user_id, id)` | |

### 3.4 `routines` (1:N)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | Identificador da rotina. |
| `folder_id` | `TEXT` | Referência lógica opcional à pasta do mesmo usuário. |
| `title` | `TEXT NOT NULL` | Título da rotina. |
| `description` | `TEXT NOT NULL DEFAULT ''` | Descrição opcional. |
| `exercises` | `JSONB NOT NULL DEFAULT '[]'` | Lista ordenada `WorkoutExercise[]`. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone. |
| **PK** | `(user_id, id)` | |

### 3.5 `workout_sessions` (1:N — Histórico finalizado)
> **Nota (FR-007)**: Treinos em andamento (`activeWorkout`) NÃO são persistidos nesta tabela até o usuário finalizar o treino.

| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | Identificador da sessão. |
| `title` | `TEXT NOT NULL` | Título do treino. |
| `routine_id` | `TEXT` | Rotina de origem (opcional). |
| `start_time` | `TIMESTAMPTZ NOT NULL` | Início do treino. |
| `end_time` | `TIMESTAMPTZ NOT NULL` | Fim do treino. |
| `duration_seconds` | `INTEGER NOT NULL CHECK (duration_seconds >= 0)` | Duração total. |
| `description` | `TEXT NOT NULL DEFAULT ''` | Notas gerais. |
| `photo_url` | `TEXT` | Referência opcional de foto. |
| `exercises` | `JSONB NOT NULL DEFAULT '[]'` | `WorkoutExercise[]` com séries, cargas, reps, RPE e PRs. |
| `total_volume_kg` | `DOUBLE PRECISION NOT NULL DEFAULT 0` | Volume agregado. |
| `total_sets` | `INTEGER NOT NULL DEFAULT 0` | Total de séries válidas. |
| `pr_count` | `INTEGER NOT NULL DEFAULT 0` | Total de PRs na sessão. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)` e `(user_id, start_time DESC)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone. |
| **PK** | `(user_id, id)` | |

### 3.6 `body_measurements` (1:N)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | Identificador da medição. |
| `date` | `TEXT NOT NULL` | Data ISO `YYYY-MM-DD`. |
| `payload` | `JSONB NOT NULL` | Demais campos de `BodyMeasurementEntry` (peso, % gordura, circunferências). |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone. |
| **PK** | `(user_id, id)` | |

### 3.7 `progress_photos` (1:N — Metadados + referência ao Storage privado)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | Identificador da foto. |
| `date` | `TEXT NOT NULL` | Data ISO `YYYY-MM-DD`. |
| `weight_kg` | `DOUBLE PRECISION NOT NULL DEFAULT 0` | Peso associado à foto. |
| `caption` | `TEXT NOT NULL DEFAULT ''` | Legenda opcional. |
| `pose` | `TEXT NOT NULL CHECK (pose IN ('Frente', 'Costas', 'Perfil'))` | Pose padronizada. |
| `storage_path` | `TEXT NOT NULL` | Caminho no bucket privado `progress-photos` no formato `<user_id>/<id>.<ext>`. |
| `mime_type` | `TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp'))` | Formato validado por assinatura binária (*magic bytes*) no servidor (`FR-011`). |
| `size_bytes` | `INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760)` | Tamanho após compressão e remoção EXIF/GPS (alvo <= ~1 MB, teto rígido 10 MB). Limite de cota: máximo de **200 fotos ativas** (`deleted_at IS NULL`) por `user_id` (`FR-015`). |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone (exclusão também remove o objeto do Storage). |
| **PK** | `(user_id, id)` | |

### 3.8 `custom_foods` (1:N)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | Identificador do alimento customizado. |
| `payload` | `JSONB NOT NULL` | Objeto `FoodItem` (`source: 'custom'`). |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone. |
| **PK** | `(user_id, id)` | |

### 3.9 `food_logs` (1:N)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | Identificador do lançamento alimentar. |
| `date` | `TEXT NOT NULL` | Data local `YYYY-MM-DD`. |
| `meal_slot` | `TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner', 'snacks'))` | Refeição do dia. |
| `payload` | `JSONB NOT NULL` | Objeto `FoodLogEntry` completo. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índices `(user_id, updated_at)` e `(user_id, date)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone. |
| **PK** | `(user_id, id)` | |

### 3.10 `water_logs` (1:N por data)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `date` | `TEXT NOT NULL` | Data local `YYYY-MM-DD`. |
| `water_ml` | `INTEGER NOT NULL CHECK (water_ml >= 0)` | Consumo diário em ml. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)`. |
| **PK** | `(user_id, date)` | Em mesclagens (`FR-008`/`FR-012`), aplica `GREATEST(existing.water_ml, incoming.water_ml)`. |

### 3.11 `saved_meals` (1:N)
| Campo | Tipo | Regras / Validação |
| --- | --- | --- |
| `user_id` | `TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE` | Parte da PK composta. |
| `id` | `TEXT NOT NULL` | Identificador da refeição salva. |
| `name` | `TEXT NOT NULL` | Nome da refeição. |
| `default_meal_slot` | `TEXT` | Turno padrão opcional. |
| `items` | `JSONB NOT NULL DEFAULT '[]'` | `SavedMealItem[]`. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Índice `(user_id, updated_at)`. |
| `deleted_at` | `TIMESTAMPTZ` | Tombstone. |
| **PK** | `(user_id, id)` | |

---

## 4. Modelo de Estado Local e Fila Offline (Cliente)

Armazenado em `localStorage` sob a chave `ironpulse-auth-sync-v1` (via `useAuthSyncStore`):

```ts
type AppAccessMode = 'uninitialized' | 'guest' | 'authenticated';

type SyncStatus =
  | 'local'            // Modo visitante sem conta
  | 'synced'           // Autenticado e sem pendências
  | 'syncing'          // Pull/Push em andamento
  | 'offline_pending'  // Offline ou com fila pendente de envio
  | 'error'            // Erro persistente ou sessão expirada
  ;

type SyncEntityType =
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

interface SyncOperation {
  opId: string;
  entityType: SyncEntityType;
  entityId: string;       // Para preferences: 'singleton'; para water_log: YYYY-MM-DD
  action: 'upsert' | 'delete';
  payload?: unknown;
  updatedAt: string;      // ISO-8601 timestamp cliente
}
```

### Transições de Estado de Acesso e Sincronização

1. **`uninitialized` -> `guest`**: Usuário clica em **"Continuar sem cadastro"** na `AuthScreen`. `syncStatus = 'local'`.
2. **`uninitialized` | `guest` -> `authenticated`**: Usuário realiza login ou cadastro com sucesso:
   - Se `detectLegacyLocalData()` retornar registros não vinculados a `userId`, abre `LocalMigrationModal` (escolha obrigatória: `merge` / `replace_cloud` / `discard_local` com opção de download de backup JSON antes).
   - Após confirmação `200 OK` na nuvem (ou quando não há dados legados), marca `boundUserId = session.user.id`, executa `pull` completo e entra em `syncStatus = 'synced'`.
3. **`authenticated` (cold start offline)**: Se `mode === 'authenticated'` e `boundUserId` presente, libera a UI imediatamente com os dados em cache local e dispara revalidação de sessão + sync em segundo plano.
   - Sem rede -> `syncStatus = 'offline_pending'`.
   - `401` (sessão expirada/revogada) -> preserva `pendingOps` sob `boundUserId` e muda para `syncStatus = 'error'` com prompt de reautenticação.
4. **`authenticated` -> `uninitialized` (logout)**:
   - Se `pendingOps.length > 0`, exige confirmação avisando sobre alterações não sincronizadas.
   - Após `signOut()`, limpa dados privados dos stores (`useWorkoutStore`, `useNutritionStore`, `useAuthSyncStore`) e exibe `AuthScreen`.
