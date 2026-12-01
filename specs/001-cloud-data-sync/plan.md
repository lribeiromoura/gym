# Implementation Plan: Persistência em Nuvem e Sincronização entre Dispositivos

**Branch**: `001-cloud-data-sync` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-cloud-data-sync/spec.md`

## Summary

Evoluir o IronPulse de persistência exclusivamente local (`localStorage` + Zustand) para uma arquitetura **Local-First + Cloud Sync** com **Better Auth** (e-mail e senha, sessão persistente de 30 dias com renovação automática, sem confirmação de e-mail nem recuperação de senha) e **Supabase** (**PostgreSQL** para entidades de domínio + **Storage privado** para fotos de progresso), mantendo modo local opcional sem cadastro, resposta imediata offline na academia, migração guiada sem perda dos dados locais pré-existentes e compatibilidade integral com backup JSON e links `?share=`.

Toda comunicação com banco de dados e Storage privado ocorrerá exclusivamente por Route Handlers no Next.js 15 App Router autenticados no servidor via Better Auth (`auth.api.getSession`), garantindo isolamento estrito por `user_id` com RLS restritivo como segunda camada de defesa no Supabase.

## Technical Context

**Language/Version**: TypeScript 5.7 (`strict: true`), React 19, Next.js 15.1 (App Router, `reactStrictMode: true`), Node.js 22+

**Primary Dependencies**:
- Existentes: `next`, `react`, `zustand` 5, `tailwindcss` 4, `@radix-ui/*` (shadcn/ui `new-york`), `vaul`, `sonner`, `lucide-react`, `recharts`, `web-push`, `@zxing/browser`
- Novas (justificadas em *Complexity Tracking*): `better-auth` (autenticação), `pg` + `@types/pg` (pool PostgreSQL no servidor compartilhado entre Better Auth e rotas de sincronização), `@supabase/supabase-js` (uso exclusivo server-side para bucket privado de fotos no Supabase Storage)

**Storage**:
- Nuvem: Supabase PostgreSQL (tabelas Better Auth + 11 tabelas de domínio IronPulse com PK composta `(user_id, id)`, `updated_at` LWW e `deleted_at` tombstone) + Supabase Storage bucket privado `progress-photos`
- Cliente: `localStorage` via Zustand `persist` (`ironpulse-storage-v3`, `ironpulse-nutrition-v1` e novo `ironpulse-auth-sync-v1` com modo de acesso, usuário em cache e fila de mutações offline)

**Testing**: Vitest 2 (`vitest run`, ambiente Node), com testes unitários para motor de sync, migração/mesclagem, validação de API e compressão/validação de imagens + smoke tests SSR (`renderToStaticMarkup`) + gate `npm run build`

**Target Platform**: PWA Web Mobile-First (iOS Safari e Android Chrome) e Desktop modernos, servido via Next.js App Router (Node.js server runtime para rotas `/api/*`)

**Project Type**: Aplicação Web PWA full-stack monolítica (Next.js App Router: UI cliente + Route Handlers servidor)

**Performance Goals**:
- Interações de treino/nutrição offline e online: `< 200ms` percebidos na UI (escrita otimista imediata no Zustand)
- Sincronização multi-dispositivo (abertura/foco/manual): `< 5s` após conclusão do pull/push
- Upload mobile de fotos de progresso: compressão automática no cliente para alvo `<= ~1 MB` (máx. `1920px`)

**Constraints**:
- Cold start offline funcional para contas já autenticadas no aparelho (`FR-002`)
- Modo visitante local opcional sem cadastro (`FR-002`)
- Treino em andamento (`activeWorkout`) estritamente local até finalização (`FR-007`)
- Proteção contra força bruta (`rateLimit` persistido em PostgreSQL no Better Auth + `rate-limit.ts` nas rotas de sync/upload), anti-enumeração no login (`FR-001`), gestão de senha/sessões (`FR-014`), remoção de EXIF/GPS, validação por *magic bytes*, ausência de cache offline para fotos sincronizadas (`Cache-Control: private, no-store` + exclusão no SW) e cota de 200 fotos por conta (`FR-011`, `FR-015`)
- Zero exposição de segredos (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`) ao bundle do cliente
- 100% da interface e mensagens de erro em português do Brasil (`pt-BR`) com WCAG 2.2 AA e temas escuro (padrão) e claro

**Scale/Scope**: Aplicação pessoal/multi-usuário (milhares de contas individuais), ~11 coleções sincronizadas por conta, lotes de push limitados a `200` operações / `2 MB`, fotos privadas até `10 MB` na seleção (`JPEG`/`PNG`/`WebP`) com cota de até `200` fotos ativas por conta

## Constitution Check

*GATE: Evaluated pre-design and re-checked post-Phase 1 design.*

| Princípio | Status | Avaliação Pré & Pós-Design |
| --- | --- | --- |
| **I. Persistência Local-First, Sincronização em Nuvem Opcional e Retrocompatibilidade** | PASS | Alinhado à Constituição `v1.1.0`: mantém `useWorkoutStore` (`ironpulse-storage-v3`) e `useNutritionStore` (`ironpulse-nutrition-v1`) com `partialize`, `merge`/resolvedores defensivos, preservação de customizações frente a seeds, `BACKUP_SCHEMA_VERSION = 2`, modo local sem cadastro e fila offline imediata (`< 200ms`). |
| **II. PWA Mobile-First, Acessibilidade WCAG 2.2 AA e Idioma pt-BR** | PASS | `AuthScreen`, `LocalMigrationModal` (`ResponsiveDialog`) e `SyncStatusIndicator` projetados mobile-first, inputs com `16px`, rótulos acessíveis (`aria-live` no status de sync) e 100% em `pt-BR`. |
| **III. Design System Semântico (shadcn/ui) e Modo Escuro Padrão** | PASS | Todos os novos componentes utilizam exclusivamente primitivos de `src/components/ui/`, `cn()` e tokens CSS de `src/app/globals.css`, sem overrides legados nem cores hardcoded. |
| **IV. Lógica de Domínio Pura, Tipagem Estrita e Verificação com Vitest** | PASS | Regras puras isoladas em `src/lib/sync-engine.ts`, `src/lib/migration.ts`, `src/lib/sync-validation.ts` e `src/lib/image-compression.ts`, com tipos em `src/types/sync.ts`, testes `*.test.ts` e compatibilidade SSR preservada. |
| **V. Segurança de Rotas de API e Higiene de Dados** | PASS | Todas as rotas `/api/sync/*` e `/api/photos/*` verificam sessão Better Auth no servidor, aplicam rate limiting (`rateLimit` em PG no Better Auth + `src/lib/rate-limit.ts`), validam payloads e assinatura binária (*magic bytes*) de imagens, aplicam cota de 200 fotos/conta, retornam `Cache-Control: private, no-store` em fotos, filtram queries parametrizadas por `session.user.id`, aplicam RLS deny-all no Supabase e mantêm segredos estritamente server-side. |
| **VI. Decomposição Modular e Disciplina de Dependências** | PASS | UI de autenticação, migração e sync isolada em `src/components/auth/`; novas dependências (`better-auth`, `pg`, `@types/pg`, `@supabase/supabase-js`) estritamente mínimas e justificadas abaixo. |

## Project Structure

### Documentation (this feature)

```text
specs/001-cloud-data-sync/
├── spec.md                       # Especificação funcional e clarificações
├── plan.md                       # Este arquivo (/speckit-plan)
├── research.md                   # Decisões técnicas e alternativas avaliadas
├── data-model.md                 # Esquema PostgreSQL, Storage e estado offline
├── quickstart.md                 # Guia de setup e validação E2E
├── contracts/
│   └── api-contracts.md          # Contratos HTTP (/api/auth, /api/sync, /api/photos)
├── checklists/
│   └── requirements.md           # Checklist de qualidade da especificação (16/16)
└── tasks.md                      # Gerado na próxima etapa (/speckit-tasks)
```

### Source Code (repository root)

```text
supabase/
└── migrations/
    └── 001_cloud_sync_schema.sql         # Tabelas Better Auth (incl. rateLimit) + 11 tabelas IronPulse + índices + RLS

public/
└── sw.js                                 # Garantir bypass network-only para /api/auth/*, /api/sync/* e /api/photos/*

src/
├── types/
│   ├── workout.ts                        # Contratos existentes de treino/perfil
│   ├── nutrition.ts                      # Contratos existentes de nutrição
│   └── sync.ts                           # Novos contratos de auth mode, sync ops, payloads e migração
├── lib/
│   ├── db.ts                             # Singleton pg.Pool server-side (DATABASE_URL)
│   ├── auth.ts                           # Instância server-side Better Auth (pg.Pool, 30d session, min 8 chars, rateLimit PG)
│   ├── auth-client.ts                    # Cliente React Better Auth (signIn, signUp, signOut, changePassword, revokeOtherSessions)
│   ├── rate-limit.ts                     # Rate limiter server-side de janela deslizante para rotas /api/sync/* e /api/photos/*
│   ├── rate-limit.test.ts                # Testes unitários de janela deslizante e bloqueio 429
│   ├── supabase-storage.ts               # Cliente server-side Supabase Storage (bucket privado progress-photos)
│   ├── sync-validation.ts                # Validação/sanitização pura de payloads + detecção de magic bytes (JPEG/PNG/WebP)
│   ├── sync-validation.test.ts           # Testes unitários de validação, anti-spoofing de imagem e limites de segurança
│   ├── sync-engine.ts                    # Motor puro de enfileiramento, coalescing, LWW pull/apply e tombstones
│   ├── sync-engine.test.ts               # Testes unitários de fila offline, conflitos e exclusões
│   ├── migration.ts                      # Detecção de dados locais legados + mesclagem determinística (FR-008/FR-012)
│   ├── migration.test.ts                 # Testes unitários de detecção e mesclagem (listas, singletons, água)
│   ├── image-compression.ts              # Validação JPEG/PNG/WebP <= 10 MB + remoção EXIF/GPS + compressão canvas <= ~1 MB / 1920px
│   ├── image-compression.test.ts         # Testes unitários de validação de arquivo/formato/dimensões
│   └── backup.ts                         # Atualizado para exportar fotos autenticadas (/api/photos/:id -> dataUrl)
├── store/
│   ├── useAuthSyncStore.ts               # Estado de acesso (uninitialized/guest/authenticated), fila offline e sync loop
│   ├── useWorkoutStore.ts                # Integrado com enfileiramento de mutações, applyPull, resetForLogout e backup sync
│   └── useNutritionStore.ts              # Integrado com enfileiramento de mutações, applyPull e resetForLogout
├── app/
│   ├── page.tsx                          # Gate de acesso (AuthScreen / modo local / cold start offline), sync listeners e indicador
│   └── api/
│       ├── auth/
│       │   └── [...all]/route.ts         # Handler Better Auth (GET, POST: sign-in, sign-up, change-password, revoke-other-sessions)
│       ├── sync/
│       │   ├── summary/route.ts          # GET resumo quantitativo da conta na nuvem
│       │   ├── pull/route.ts             # GET pull completo ou incremental (?since=) com rate limit
│       │   ├── push/route.ts             # POST lote transacional LWW de operações offline com rate limit
│       │   └── migrate/route.ts          # POST migração guiada / restauração backup (merge | replace) com rate limit
│       └── photos/
│           ├── upload/route.ts           # POST upload validado (magic bytes + cota 200 fotos + rate limit) -> Storage privado
│           └── [id]/route.ts             # GET download privado (Cache-Control: private, no-store) / DELETE tombstone + remoção Storage
└── components/
    ├── auth/
    │   ├── AuthScreen.tsx                # Tela mobile-first de Entrar / Criar conta / Continuar sem cadastro (anti-enumeração)
    │   ├── AuthDialog.tsx                # ResponsiveDialog para entrar/cadastrar a partir do modo local ou reautenticar
    │   ├── AccountSecuritySection.tsx    # Controles de Alterar senha (com senha atual) e Sair de todos os outros dispositivos
    │   ├── LocalMigrationModal.tsx       # ResponsiveDialog guiado com contagens, backup JSON preventivo e escolha explícita
    │   └── SyncStatusIndicator.tsx       # Indicador acessível (Sincronizado / Sincronizando / Offline / Erro / Modo local)
    └── profile/
        ├── DataAndSettingsTab.tsx        # Seção de Conta (status, AccountSecuritySection, sincronizar agora, sair com aviso)
        └── ProgressPhotosTab.tsx         # Integrado com validação/remoção EXIF/compressão local e upload/exclusão autenticados
```

**Structure Decision**: Mantida a arquitetura monolítica existente do Next.js 15 App Router sob `src/` (sem separar em subprojetos `frontend/` e `backend/`), adicionando apenas o domínio `src/components/auth/`, os módulos puros em `src/lib/`, o store coordenador `src/store/useAuthSyncStore.ts`, os Route Handlers sob `src/app/api/` e a migração SQL em `supabase/migrations/`.

## Complexity Tracking

| Violation / Extension | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| **Novas dependências** (`better-auth`, `pg`, `@types/pg`, `@supabase/supabase-js`) — Princípio VI | Nenhum pacote atual oferece autenticação segura com hash/sessão, conexão PostgreSQL com pool ou acesso autenticado ao Supabase Storage privado. | Implementar autenticação/hash/sessões manualmente violaria boas práticas de segurança; adicionar um ORM pesado (Drizzle/Prisma) foi evitado usando `pg.Pool` diretamente (compartilhado com Better Auth). |
