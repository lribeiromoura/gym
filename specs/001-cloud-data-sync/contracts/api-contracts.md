# API Contracts: Persistência em Nuvem e Sincronização entre Dispositivos

**Feature**: `001-cloud-data-sync` | **Date**: 2026-12-01

Todas as rotas abaixo vivem sob `src/app/api/` no Next.js App Router.
- **Autenticação**: Cookie `httpOnly` gerenciado pelo Better Auth. Todas as rotas de `/api/sync/*` e `/api/photos/*` validam a sessão no servidor via `auth.api.getSession({ headers })` e retornam `401 Unauthorized` com `{ "error": "Sessão inválida ou expirada" }` quando ausente/inválida.
- **Idioma de erros**: Mensagens legíveis voltadas ao usuário em português do Brasil (`pt-BR`).

---

## 1. Autenticação (`/api/auth/[...all]`)

Gerenciado integralmente por `toNextJsHandler(auth)` do Better Auth.

| Endpoint | Método | Finalidade | Validações / Regras |
| --- | --- | --- | --- |
| `/api/auth/sign-up/email` | `POST` | Criar conta com e-mail, senha e nome | E-mail válido e único; senha `>= 8` caracteres; acesso imediato sem confirmação de e-mail; rate limit de 5 tentativas / 5 min (`429` em `pt-BR`) (`FR-001`). |
| `/api/auth/sign-in/email` | `POST` | Autenticar usuário existente | Credenciais inválidas retornam `401` com mensagem genérica `"E-mail ou senha inválidos"` no cliente (anti-enumeração); rate limit de 5 tentativas / 60 s (`429`); cookie `httpOnly` de 30 dias (`updateAge: 24h`) (`FR-001`). |
| `/api/auth/change-password` | `POST` | Alterar senha da conta autenticada | Exige sessão ativa + `currentPassword` válida + `newPassword >= 8` caracteres + flag opcional `revokeOtherSessions`; rate limit de 5 tentativas / 60 s (`FR-014`). |
| `/api/auth/revoke-other-sessions` | `POST` | Encerrar sessões em outros dispositivos | Exige sessão ativa; invalida todas as demais sessões da conta no PostgreSQL preservando a sessão atual (`FR-014`). |
| `/api/auth/sign-out` | `POST` | Encerrar sessão atual | Invalida registro da sessão no banco e limpa o cookie. |
| `/api/auth/get-session` | `GET` | Consultar/revalidar sessão ativa | Retorna `{ session, user }` ou `null`; usado na abertura e revalidação pós-offline (`FR-002`). |

---

## 2. Resumo da Conta na Nuvem (`GET /api/sync/summary`)

Usado logo após o login quando há dados locais pré-existentes no dispositivo para informar ao `LocalMigrationModal` se a conta na nuvem já contém dados.

- **Auth**: Obrigatória (`401` se não autenticado).
- **Response `200 OK`**:
```json
{
  "hasCloudData": true,
  "counts": {
    "workoutHistory": 12,
    "routines": 4,
    "folders": 2,
    "customExercises": 3,
    "measurements": 5,
    "progressPhotos": 2,
    "customFoods": 6,
    "foodLogs": 40,
    "savedMeals": 3,
    "waterDays": 14
  },
  "serverTime": "2026-12-01T14:30:00.000Z"
}
```

---

## 3. Sincronização Pull (`GET /api/sync/pull`)

Retorna o estado completo (quando `since` é omitido) ou apenas registros alterados/excluídos (`updated_at > since`) da conta autenticada.

- **Auth**: Obrigatória (`401` se não autenticado).
- **Rate Limit (`FR-015`)**: Máximo de `60` requisições / minuto por usuário em `/api/sync/pull` e `/api/sync/push` (`10` / minuto em `/api/sync/migrate`); excesso retorna `429 Too Many Requests` com `Retry-After` e `{ "error": "Muitas requisições de sincronização. Aguarde alguns segundos e tente novamente." }`.
- **Query Params**:
  - `since` *(opcional)*: timestamp ISO-8601 da última sincronização bem-sucedida.
- **Response `200 OK`**:
```json
{
  "serverTime": "2026-12-01T14:31:00.000Z",
  "fullSync": true,
  "preferences": {
    "settings": {},
    "deletedExerciseIds": [],
    "nutritionProfile": {},
    "nutritionGoals": {},
    "nutritionAIReportPrompt": null,
    "updatedAt": "2026-12-01T14:20:00.000Z"
  },
  "upserts": {
    "customExercises": [],
    "folders": [],
    "routines": [],
    "workoutHistory": [],
    "measurements": [],
    "progressPhotos": [
      {
        "id": "photo-1",
        "date": "2026-11-30",
        "weightKg": 78.5,
        "caption": "Frente",
        "pose": "Frente",
        "dataUrl": "/api/photos/photo-1",
        "updatedAt": "2026-12-01T14:00:00.000Z"
      }
    ],
    "customFoods": [],
    "foodLogs": [],
    "waterByDate": { "2026-12-01": 2500 },
    "savedMeals": []
  },
  "deletes": {
    "customExercises": [],
    "folders": [],
    "routines": [],
    "workoutHistory": [],
    "measurements": [],
    "progressPhotos": [],
    "customFoods": [],
    "foodLogs": [],
    "savedMeals": []
  }
}
```

---

## 4. Sincronização Push (`POST /api/sync/push`)

Recebe um lote ordenado de operações da fila offline do cliente e aplica no PostgreSQL sob transação com resolução LWW (`EXCLUDED.updated_at >= existing.updated_at`).

- **Auth**: Obrigatória (`401` se não autenticado).
- **Limits (Princípio V)**: Máximo de `200` operações por lote e payload máximo de `2 MB` (fotos trafegam por `/api/photos/upload`, não por este endpoint).
- **Request Body**:
```json
{
  "operations": [
    {
      "opId": "op-1733063400-abc",
      "entityType": "workout_session",
      "entityId": "session-123",
      "action": "upsert",
      "payload": { "id": "session-123", "title": "Treino A" },
      "updatedAt": "2026-12-01T14:30:00.000Z"
    },
    {
      "opId": "op-1733063405-def",
      "entityType": "food_log",
      "entityId": "log-456",
      "action": "delete",
      "updatedAt": "2026-12-01T14:30:05.000Z"
    }
  ]
}
```
- **Response `200 OK`**:
```json
{
  "appliedOpIds": ["op-1733063400-abc", "op-1733063405-def"],
  "rejectedOps": [],
  "serverTime": "2026-12-01T14:30:06.000Z"
}
```
- **Errors**:
  - `400 Bad Request`: formato de operação inválido ou lote acima do limite.
  - `401 Unauthorized`: sessão expirada/ausente (cliente preserva fila local).

---

## 5. Migração Guiada e Restauração em Lote (`POST /api/sync/migrate`)

Aplica a decisão do `LocalMigrationModal` (ou restauração de backup JSON / undo em conta autenticada) de forma atômica para os dados textuais, retornando os IDs de fotos pendentes para upload via `/api/photos/upload`.

- **Auth**: Obrigatória (`401` se não autenticado).
- **Request Body**:
```json
{
  "mode": "merge",
  "data": {
    "exercises": [],
    "deletedExerciseIds": [],
    "folders": [],
    "routines": [],
    "workoutHistory": [],
    "measurements": [],
    "settings": {},
    "nutrition": {
      "customFoods": [],
      "foodLogs": [],
      "waterByDate": {},
      "savedMeals": [],
      "profile": {},
      "goals": {},
      "nutritionAIReportPrompt": null
    }
  }
}
```
- **Modos aceitos**:
  - `"merge"`: Insere registros ausentes por `(user_id, id)` sem duplicar; preserva `settings`, `nutrition_profile` e `nutrition_goals` já existentes na nuvem quando a conta já possuir dados (ou grava os locais se a conta estiver vazia); aplica `GREATEST(existing.water_ml, incoming.water_ml)` por data (`FR-008`, `FR-012`).
  - `"replace"`: Marca registros anteriores da conta como excluídos (`deleted_at = NOW()`) / substitui preferências e grava integralmente o snapshot recebido dentro de uma única transação PostgreSQL.
- **Response `200 OK`**:
```json
{
  "ok": true,
  "mode": "merge",
  "serverTime": "2026-12-01T14:32:00.000Z"
}
```

---

## 6. Upload de Foto de Progresso Privada (`POST /api/photos/upload`)

Recebe a imagem já comprimida e sem metadados EXIF/GPS no cliente (ou de restauração de backup) + metadados, valida assinatura binária (*magic bytes* JPEG/PNG/WebP), tamanho (`<= 10 MB`), rate limit (`20` uploads / minuto por usuário) e cota de **200 fotos ativas por conta** (`FR-011`, `FR-015`), envia para o bucket privado `progress-photos` em `<user_id>/<photo_id>.<ext>` e grava/atualiza os metadados em `progress_photos`.

- **Auth**: Obrigatória (`401` se não autenticado).
- **Content-Type**: `multipart/form-data`
  - `file`: Blob de imagem (`image/jpeg`, `image/png` ou `image/webp` validado por *magic bytes*; máximo `10 MB`, esperado `<= ~1 MB` após compressão e remoção EXIF/GPS no cliente)
  - `id`: ID da foto
  - `date`: `YYYY-MM-DD`
  - `weightKg`: número
  - `caption`: string opcional
  - `pose`: `'Frente' | 'Costas' | 'Perfil'`
  - `updatedAt`: ISO-8601
- **Response `200 OK`**:
```json
{
  "id": "photo-1",
  "date": "2026-11-30",
  "weightKg": 78.5,
  "caption": "Frente",
  "pose": "Frente",
  "dataUrl": "/api/photos/photo-1",
  "updatedAt": "2026-12-01T14:32:10.000Z"
}
```
- **Errors**:
  - `400 Bad Request`: formato não suportado, assinatura binária inválida (arquivo disfarçado) ou arquivo acima de 10 MB (`"Arquivo inválido. Envie uma imagem JPEG, PNG ou WebP válida de até 10 MB."`).
  - `401 Unauthorized`: sessão ausente/inválida.
  - `422 Unprocessable Entity`: cota de 200 fotos ativas por conta atingida (`"Limite de 200 fotos de progresso atingido. Exclua uma foto antiga para adicionar novas."`).
  - `429 Too Many Requests`: excesso de envios no intervalo (`Retry-After`).

---

## 7. Download / Exclusão de Foto Privada (`GET` / `DELETE /api/photos/[id]`)

- **`GET /api/photos/[id]`**:
  - Valida sessão Better Auth (`401` se ausente).
  - Consulta `progress_photos WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL` (`404` se não existir ou pertencer a outra conta — sem vazar existência de registros de terceiros).
  - Valida que `storage_path` começa com `${session.user.id}/`, baixa o objeto do bucket privado `progress-photos` no Supabase Storage e retorna a imagem com `Content-Type` original, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store, no-cache, must-revalidate` e `Pragma: no-cache` (garantindo ausência de cache offline persistente no navegador/SW — `FR-011`).
- **`DELETE /api/photos/[id]`**:
  - Valida sessão Better Auth, marca `deleted_at = NOW()` em `progress_photos` para `(session.user.id, id)` e remove o arquivo do bucket `progress-photos`.
  - Retorna `200 OK` `{ "ok": true, "id": "..." }`.
