# Research & Architectural Decisions: Persistência em Nuvem e Sincronização entre Dispositivos

**Feature**: `001-cloud-data-sync` | **Date**: 2026-12-01

## 1. Better Auth + Supabase PostgreSQL no Next.js 15 App Router

- **Decision**: Integrar `better-auth` diretamente com `pg.Pool` conectado ao PostgreSQL do Supabase via `DATABASE_URL` (Session/Transaction Pooler), expondo o handler em `src/app/api/auth/[...all]/route.ts` via `toNextJsHandler(auth)` e configurando:
  - `emailAndPassword: { enabled: true, minPasswordLength: 8, requireEmailVerification: false }`
  - `session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24, cookieCache: { enabled: true, maxAge: 300 } }`
  - `rateLimit: { enabled: true, window: 60, max: 100, storage: 'database', customRules: { '/sign-in/email': { window: 60, max: 5 }, '/sign-up/email': { window: 300, max: 5 }, '/change-password': { window: 60, max: 5 } } }`
  - Endpoints nativos habilitados para gestão de segurança da conta (`FR-014`): `changePassword` (exigindo senha atual + opção `revokeOtherSessions`) e `revokeOtherSessions` ("Sair de todos os outros dispositivos").
  - No cliente (`AuthScreen` / `AuthDialog`), erros de credenciais no login são sempre normalizados para a mensagem genérica `"E-mail ou senha inválidos"` (anti-enumeração, `FR-001`).
- **Rationale**:
  - Better Auth aceita `pg.Pool` nativamente (instanciando seu adaptador Kysely interno sem exigir Drizzle ou Prisma), atendendo diretamente ao Princípio VI (mínimo de dependências).
  - `expiresIn = 30 dias` com `updateAge = 24 horas` implementa a sessão persistente de 30 dias com renovação automática durante o uso ativo (FR-001).
  - `requireEmailVerification: false` e ausência de rotas de recuperação atendem exatamente ao escopo v1 sem depender de provedor de e-mail transacional.
  - O cliente de autenticação (`createAuthClient` de `better-auth/react`) em `src/lib/auth-client.ts` consome `/api/auth/*` no mesmo domínio via cookies `httpOnly`, evitando exposição de tokens no `localStorage`.
- **Alternatives considered**:
  - *Supabase Auth (GoTrue)*: Rejeitado porque o usuário definiu explicitamente o uso de **Better Auth** para autenticação por e-mail/senha.
  - *Drizzle ORM + `@better-auth/drizzle-adapter`*: Rejeitado para evitar adicionar 3+ pacotes extras (`drizzle-orm`, `drizzle-kit`, `@better-auth/drizzle-adapter`) quando `pg.Pool` + SQL parametrizado + tipos TypeScript já existentes em `src/types/` resolvem a camada de dados com menos complexidade.

## 2. Acesso ao Banco de Dados e Isolamento por Conta (Defense-in-Depth)

- **Decision**: Toda leitura e escrita no PostgreSQL do Supabase ocorre exclusivamente através de Route Handlers do Next.js App Router (`src/app/api/sync/*` e `src/app/api/photos/*`) usando o singleton `pg.Pool` em `src/lib/db.ts` (armazenado em `globalThis`, seguindo o mesmo padrão de `src/app/api/push/route.ts`). Cada rota valida a sessão via `auth.api.getSession({ headers })`, extrai `session.user.id` e executa queries parametrizadas sempre filtradas por `user_id = $1`. Como segunda camada de defesa, todas as tabelas recebem `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` sem políticas permissivas para `anon`/`authenticated`, bloqueando completamente o acesso direto via PostgREST público do Supabase.
- **Rationale**:
  - Como Better Auth gerencia sessões fora do Supabase GoTrue, `auth.uid()` do PostgREST não existe no navegador. Centralizar acesso nos Route Handlers do Next.js com verificação de sessão server-side garante isolamento estrito (FR-003, SC-005) e validação centralizada de payloads (Princípio V).
  - Habilitar RLS sem políticas abertas no Supabase impede que alguém usando a URL pública do projeto Supabase acesse qualquer tabela diretamente.
  - Chaves primárias compostas `(user_id, id)` garantem que IDs gerados no cliente (ou importados de backups/links `?share=`) nunca colidam entre contas diferentes.
- **Alternatives considered**:
  - *Mintar JWT customizado compatível com Supabase PostgREST*: Rejeitado por acrescentar complexidade criptográfica, rotação de segredos JWT do Supabase e duplicação de lógica de validação no cliente.

## 3. Armazenamento Privado de Fotos de Progresso, Remoção de EXIF e Privacidade Local

- **Decision**: Criar um bucket privado `progress-photos` no Supabase Storage (`public = false`) acessado exclusivamente no servidor via `@supabase/supabase-js` com `SUPABASE_SERVICE_ROLE_KEY` (nunca exposta ao cliente).
  - **No cliente (`src/lib/image-compression.ts`)**: validar formato (`image/jpeg`, `image/png`, `image/webp`) e tamanho original (`<= 10 MB`), renderizar em `<canvas>` para redimensionar até `1920px` no maior lado e re-encodar (alvo `<= ~1 MB`), **removendo automaticamente todos os metadados EXIF/GPS** da imagem original (`FR-011`).
  - **No servidor (`POST /api/photos/upload`)**: inspecionar a assinatura binária real (*magic bytes*) dos primeiros bytes do arquivo (JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF....WEBP`) para rejeitar arquivos disfarçados, verificar a cota de proteção de **200 fotos ativas por conta** (`FR-015`) e gravar sob `${session.user.id}/${photoId}.${ext}`.
  - **Visualização e ausência de cache offline (`GET /api/photos/[id]`)**: verifica sessão Better Auth e posse da linha em `progress_photos` (`user_id = session.user.id`), respondendo com `Cache-Control: private, no-store, no-cache, must-revalidate` e `Pragma: no-cache` para impedir cache persistente no navegador ou Service Worker (`FR-011`).
  - **Higiene no Service Worker (`public/sw.js`) e no Logout (`FR-013`)**: o Service Worker nunca faz cache de `/api/auth/*`, `/api/sync/*` ou `/api/photos/*`; fotos pendentes criadas offline têm sua cópia local descartada imediatamente após confirmação `200 OK` do upload e todas as caches/stores privadas são purgadas no logout.
- **Rationale**:
  - Garante 0% de acesso não autorizado ou entre contas (SC-005), elimina vazamento de localização GPS em fotos pessoais, impede uploads falsificados e evita exposição de imagens sensíveis em aparelhos compartilhados.
  - Manter `ProgressPhoto.dataUrl` apontando para `/api/photos/<id>` (quando sincronizado) ou `data:image/...` (apenas em modo local ou enquanto pendente de upload offline) preserva compatibilidade total com `ProgressPhotosTab` e backup JSON.

## 6. Proteção Contra Abuso (Rate Limiting de Sincronização e Upload)

- **Decision**: Criar utilitário puro e testável `src/lib/rate-limit.ts` (janela deslizante em memória via `globalThis`, padrão consistente com `src/app/api/push/route.ts`) aplicado a `/api/sync/pull`, `/api/sync/push`, `/api/sync/migrate` e `/api/photos/upload` por `user_id` autenticado (e por IP quando aplicável), retornando `429 Too Many Requests` com cabeçalho `Retry-After` e mensagem clara em `pt-BR`. Para autenticação (`/api/auth/*`), usar o `rateLimit` nativo do Better Auth com armazenamento na tabela `rateLimit` no PostgreSQL (persistente entre reinícios/instâncias serverless).
- **Rationale**: Combina persistência de bloqueio de força bruta no PostgreSQL (via Better Auth) com proteção leve e sem novas dependências (zero Redis) nas rotas de sincronização e upload (`FR-001`, `FR-015`, Princípio VI).
- **Alternatives considered**:
  - *Redis externo (Upstash)*: Rejeitado na v1 para não introduzir mais uma dependência paga/operacional quando Better Auth já persiste rate limits de auth no PostgreSQL e janelas por instância protegem as rotas autenticadas de sync/upload.
- **Alternatives considered**:
  - *Armazenar base64 (`dataUrl`) direto no PostgreSQL*: Rejeitado porque inflaria payloads de sincronização, degradaria performance mobile e violaria o objetivo de usar Supabase Storage privado.
  - *Bucket público com URLs ofuscadas*: Rejeitado por não oferecer isolamento estrito por conta (FR-003, FR-011).

## 4. Arquitetura Local-First + Fila Offline + Sincronização Pull/Push

- **Decision**: Preservar `useWorkoutStore` (`ironpulse-storage-v3`) e `useNutritionStore` (`ironpulse-nutrition-v1`) como fonte de resposta imediata na UI (`< 200ms`, SC-004), adicionando um coordenador dedicado (`src/store/useAuthSyncStore.ts` + motor puro `src/lib/sync-engine.ts`):
  - **Modo de acesso (`ironpulse-auth-sync-v1`)**: `'uninitialized' | 'guest' | 'authenticated'`, mais `cachedUser`, `lastSyncedAt`, `syncStatus` (`local` | `synced` | `syncing` | `offline_pending` | `error`) e `pendingOps` (fila persistida de mutações `upsert`/`delete` com `updatedAt` ISO).
  - **Cold start offline (FR-002)**: Se `mode === 'authenticated'` e `cachedUser` presente, abre a aplicação imediatamente com os dados em cache local e revalida `/api/auth/get-session` em segundo plano. Erro de rede mantém modo offline; resposta `401`/sem sessão preserva `pendingOps` sob `cachedUser.id` e exibe alerta de reautenticação sem perda de dados.
  - **Push**: Mutações de domínio no modo autenticado atualizam o store Zustand imediatamente, enfileiram a operação em `pendingOps` e disparam envio em lote debounced (`~1.5s`) para `POST /api/sync/push` (ou ficam na fila se offline, retomando no evento `online`).
  - **Pull**: Executado via `GET /api/sync/pull?since=<lastSyncedAt>` ao abrir o app, ao retomar foco (`visibilitychange`), ao reconectar (`online`) e no clique do botão **"Sincronizar agora"** (FR-010).
  - **Resolução de conflitos e exclusões**: `updated_at` por registro (Last-Write-Wins) no servidor (`WHERE EXCLUDED.updated_at >= existing.updated_at`) e soft-delete (`deleted_at`) para propagar exclusões offline sem ressuscitar registros.
  - **Treino em andamento (`activeWorkout`)**: Permanece exclusivamente local no dispositivo atual (FR-007); ao finalizar (`finishActiveWorkout`), a `WorkoutSession` gerada é enfileirada como `upsert` para a nuvem.
- **Rationale**:
  - Mantém zero bloqueio na academia com internet instável, reaproveita 100% dos stores e cálculos já testados e exige apenas 3 endpoints de sincronização (`/api/sync/summary`, `/api/sync/pull`, `/api/sync/push` + `/api/sync/migrate`).
- **Alternatives considered**:
  - *Sincronização em tempo real via WebSockets / Supabase Realtime*: Rejeitado conforme decisão do usuário no `/speckit-clarify` (maior complexidade, consumo de bateria e desnecessário para uso individual alternando entre celular e desktop).
  - *Substituir Zustand por chamadas diretas à rede em cada ação*: Rejeitado por violar o Princípio I (Local-First) e degradar a latência offline na academia (`SC-004`).

## 5. Migração Guiada de Dados Locais Legados e Modo Local sem Cadastro

- **Decision**:
  - Na primeira visita sem sessão e sem preferência prévia (`mode === 'uninitialized'`), exibir `AuthScreen` com abas **Entrar** / **Criar conta** e botão **"Continuar sem cadastro (modo local)"**.
  - Quem escolhe modo local salva `mode = 'guest'` e usa o app normalmente sem novo bloqueio nas próximas aberturas, com atalho discreto para criar conta/entrar no `SyncStatusIndicator` e em `Perfil > Dados & Configurações`.
  - Sempre que um usuário se autentica em um dispositivo com dados locais pré-existentes ainda não vinculados à conta (`detectLegacyLocalData`), o sistema consulta `GET /api/sync/summary` e exibe obrigatoriamente `LocalMigrationModal` com:
    1. Resumo quantitativo (treinos, rotinas, exercícios customizados, medidas, fotos, alimentos/registros nutricionais).
    2. Botão de segurança **"Baixar backup JSON antes"** (reaproveitando `createBackup` + `serializeBackup`).
    3. Ações explícitas: **Enviar / Mesclar na nuvem** (listas por ID sem duplicar, preservando preferências/perfil/metas já existentes na nuvem quando a conta não estiver vazia e `Math.max` para água do mesmo dia), **Substituir nuvem pelos dados locais** (quando a nuvem já tem dados) ou **Descartar dados locais e usar os da nuvem**.
  - A marcação/limpeza dos dados locais legados só acontece após confirmação `200 OK` da nuvem (ou descarte explícito), garantindo integridade total em caso de queda de internet durante a migração.
- **Rationale**:
  - Atende integralmente FR-002, FR-008 e FR-012 com a mesma lógica pura de mesclagem testável em `src/lib/migration.ts`, reaproveitando as funções existentes de `src/lib/backup.ts`.
- **Alternatives considered**:
  - *Migração silenciosa automática sem confirmação*: Rejeitado no `/speckit-clarify` por risco de misturar dados entre contas em dispositivos compartilhados ou sobrescrever histórico existente sem ciência do usuário.
