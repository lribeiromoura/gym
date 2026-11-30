<!--
Sync Impact Report
- Version change: template (unversioned) -> 1.0.0 (initial ratification)
- Modified principles:
  - [PRINCIPLE_1_NAME] -> I. Persistência Local-First, Resiliência Offline e Retrocompatibilidade
  - [PRINCIPLE_2_NAME] -> II. PWA Mobile-First, Acessibilidade WCAG 2.2 AA e Idioma pt-BR
  - [PRINCIPLE_3_NAME] -> III. Design System Semântico (shadcn/ui) e Modo Escuro Padrão
  - [PRINCIPLE_4_NAME] -> IV. Lógica de Domínio Pura, Tipagem Estrita e Verificação com Vitest
  - [PRINCIPLE_5_NAME] -> V. Segurança de Rotas de API e Higiene de Dados
  - (added) -> VI. Decomposição Modular e Disciplina de Dependências
- Added sections:
  - Restrições Técnicas e Arquitetura
  - Fluxo de Desenvolvimento e Quality Gates
- Removed sections: None
- Follow-up TODOs: None (todos os placeholders resolvidos a partir do repositório atual)
-->

# IronPulse Constitution

## Core Principles

### I. Persistência Local-First, Resiliência Offline e Retrocompatibilidade

Todo estado do usuário (treinos, rotinas, pastas, medidas corporais, fotos de progresso, registros de nutrição, refeições salvas, metas e preferências) DEVE residir localmente em stores Zustand com middleware `persist` (`localStorage`), separando o domínio de treino (`src/store/useWorkoutStore.ts`) do domínio de nutrição (`src/store/useNutritionStore.ts`).

- Cada store DEVE declarar `partialize` para excluir estado efêmero de UI (como confirmações pendentes) e limitar caches de busca externa (ex.: `MAX_CACHED_ONLINE_FOODS`, `MAX_RECENT_FOOD_IDS`).
- Toda função `merge` de hidratação e todo resolvedor de configuração/perfil (`resolveUserSettings`, `resolveNutritionProfile`, `resolveNutritionGoals`) DEVE sanitizar valores ausentes ou inválidos de versões anteriores sem perda de dados nem quebra em tempo de execução.
- Atualizações nos catálogos seed (`src/data/exercises-seed.ts`, `src/data/foods-seed-br.ts`) DEVEM enriquecer metadados sem sobrescrever customizações do usuário nem ressuscitar itens explicitamente excluídos (`deletedExerciseIds`).
- O sistema de backup JSON (`src/lib/backup.ts`) DEVE manter `BACKUP_SCHEMA_VERSION` versionado, omitir estado transitório (`activeWorkout`), suportar restauração nos modos `replace` e `merge` e oferecer reversão (`undo`).
- Integrações de rede opcionais (ExerciseDB, Open Food Facts, Web Push) DEVEM usar timeout explícito (`AbortController`) e degradar graciosamente para funcionamento offline sem bloquear o registro de treinos ou refeições.

### II. PWA Mobile-First, Acessibilidade WCAG 2.2 AA e Idioma pt-BR

O IronPulse é um Progressive Web App (`public/manifest.json`, `public/sw.js`) projetado prioritariamente para uso com uma mão em dispositivos móveis (iOS Safari e Android) durante o treino, com adaptação fluida para desktop via sidebar fixa.

- Toda nova tela ou componente interativo DEVE priorizar ergonomia mobile (alvos de toque confortáveis, respeito a `viewportFit: 'cover'` e áreas seguras iOS, ausência de overflow horizontal) antes de expandir para breakpoints desktop.
- Modais e folhas interativas DEVEM utilizar `ResponsiveDialog` (`src/components/ui/responsive-dialog.tsx`), garantindo Vaul bottom `Drawer` em `< 640px`, Radix `Dialog` centralizado em `>= 640px` e fallback acessível em SSR.
- Campos numéricos de carga, repetições, medidas, calorias e porções DEVEM utilizar os primitivos de `src/components/ui/NumericInputs.tsx` (`inputMode="decimal"` ou numérico) com suporte à vírgula decimal (`pt-BR`) e `font-size: 16px` em inputs para evitar auto-zoom no iOS sem desabilitar pinch-to-zoom (WCAG 1.4.4).
- Requisitos WCAG 2.2 AA (contraste adequado nos modos escuro e claro, rótulos acessíveis `aria-label`/`Label`, foco navegável por teclado e suporte a Escape em diálogos) NÃO SÃO negociáveis.
- Toda copy de interface, notificações, relatórios e traduções de domínio DEVE ser escrita em português do Brasil (`pt-BR`).

### III. Design System Semântico (shadcn/ui) e Modo Escuro Padrão

A interface DEVE manter consistência visual através da biblioteca de primitivos instalada em `src/components/ui/` (shadcn/ui estilo `new-york`, Radix UI, Lucide Icons, Vaul, Sonner) combinada com Tailwind CSS v4.

- Toda cor de superfície, texto, borda, feedback e gráfico DEVE consumir os tokens semânticos CSS declarados em `src/app/globals.css` (`--background`, `--card`, `--foreground`, `--primary`, `--secondary`, `--muted`, `--accent`, `--destructive`, `--success`, `--warning`, `--chart-1..5`).
- O modo escuro (`className="dark"`) DEVE permanecer o tema padrão para novos usuários, com suporte integral e paridade de contraste no modo claro.
- Overrides CSS legados (como `.theme-dark`) e cores utilitárias hardcoded que comprometam a alternância de tema NÃO DEVEM ser introduzidos.
- Composição de classes condicionais DEVE usar o utilitário `cn()` (`src/lib/utils.ts`).

### IV. Lógica de Domínio Pura, Tipagem Estrita e Verificação com Vitest

A confiabilidade de cálculos de treino, nutrição e persistência depende da separação entre regras de negócio puras e camada de apresentação React.

- Cálculos e transformações de domínio (1RM, PRs, volume, distribuição muscular, séries de aquecimento, calculadora de anilhas, macros, TDEE/metas, relatórios de IA, serialização de backup, links compartilháveis e validação de push) DEVEM ser implementados como funções puras em `src/lib/` com contratos tipados em `src/types/`.
- O projeto DEVE manter TypeScript em modo estrito (`strict: true`) com alias `@/*` apontando para `src/*`, sem introduzir `any` injustificado nem supressões de erro de compilação.
- Toda regra de negócio nova ou alterada em `src/lib/` e toda migração/ação crítica em `src/store/` DEVE ser acompanhada por testes automatizados em arquivos `*.test.ts` executados por `npm test` (`vitest run` em ambiente Node).
- Views principais e componentes críticos DEVEM continuar compatíveis com renderização estática em Node (`renderToStaticMarkup`) nos testes de fumaça existentes, protegendo contra acessos desprotegidos a `window`/`localStorage` durante SSR.

### V. Segurança de Rotas de API e Higiene de Dados

Mesmo sendo majoritariamente client-side, o IronPulse expõe rotas de servidor em `src/app/api/` que exigem validação rigorosa na fronteira de entrada.

- Toda rota em `src/app/api/` DEVE validar formato, limites de tamanho e domínio dos parâmetros recebidos antes de executar chamadas externas ou agendar tarefas (ex.: `validatePushSubscription` com allowlist estrita de hosts HTTPS oficiais para prevenir SSRF, `MAX_PUSH_DELAY_MS`, `MAX_SCHEDULED_PUSH_JOBS` e truncamento/limite de query em `/api/foods/search`).
- Segredos de servidor (como `VAPID_PRIVATE_KEY`) DEVEM ser lidos apenas de variáveis de ambiente no lado servidor e NUNCA expostos ao cliente; qualquer fallback efêmero em desenvolvimento DEVE registrar aviso claro em log.
- Links de compartilhamento (`?share=`) e arquivos de backup importados DEVEM ser tratados como entrada não confiável, passando por parsing e validação defensiva antes de alterar o estado das stores.

### VI. Decomposição Modular e Disciplina de Dependências

O código DEVE permanecer legível e fácil de evoluir conforme novos módulos são adicionados ao aplicativo.

- Componentes DEVEM ser organizados por domínio funcional em `src/components/<dominio>/` (`workout`, `routines`, `exercises`, `nutrition`, `feed`, `profile`, `analytics`), extraindo diálogos, sheets e abas em arquivos dedicados (como `src/components/workout/dialogs/` e abas de `src/components/profile/`) para evitar arquivos monolíticos.
- Novas dependências em `package.json` SÓ DEVEM ser adicionadas quando nenhum primitivo já instalado (Next.js, React, Tailwind CSS, Radix/shadcn, Zustand, Recharts, Lucide, Vaul, Sonner, ZXing, web-push) atender adequadamente ao requisito, com justificativa explícita no `plan.md`.

## Restrições Técnicas e Arquitetura

- **Stack base:** Next.js 15 (App Router, `reactStrictMode: true`), React 19, TypeScript 5.7 (`strict: true`), Tailwind CSS v4 (`@tailwindcss/postcss`), Vitest 2.
- **Estado e persistência:** Zustand 5 com `persist` em `localStorage` (`ironpulse-storage-v3` para treino/perfil e `ironpulse-nutrition-v1` para nutrição).
- **UI e visualização:** shadcn/ui (`new-york`, `rsc: true`, `cssVariables: true`), Radix UI, Vaul, Sonner, Lucide React e Recharts para gráficos.
- **Recursos PWA e mídia:** Service Worker (`public/sw.js`), Web Push (`web-push` em `/api/push`), leitor de código de barras (`@zxing/browser` + `@zxing/library`) e proxy de busca de alimentos (`/api/foods/search` -> Open Food Facts).
- **Organização de diretórios:**
  - `src/app/` — App Router, layout raiz, CSS global e Route Handlers (`api/`).
  - `src/components/ui/` — Primitivos reutilizáveis do Design System.
  - `src/components/<dominio>/` — Views, modais e componentes específicos de domínio.
  - `src/store/` — Stores Zustand persistentes.
  - `src/lib/` — Lógica de domínio pura, utilitários e suítes `*.test.ts`.
  - `src/types/` — Contratos TypeScript de domínio (`workout.ts`, `nutrition.ts`).
  - `src/data/` — Catálogos seed e dados iniciais.
  - `src/hooks/` — Hooks reutilizáveis de cliente (`use-media-query.ts`).

## Fluxo de Desenvolvimento e Quality Gates

- **Ordem de especificação:** Novas funcionalidades DEVEM seguir o fluxo Spec Kit (`/speckit-specify` -> `/speckit-plan` -> `/speckit-tasks` -> `/speckit-implement`), registrando decisões técnicas e eventuais desvios justificados no `plan.md`.
- **Verificações obrigatórias antes de concluir qualquer entrega:**
  1. `npm test` (`vitest run`) DEVE passar integralmente sem falhas ou testes pulados sem justificativa.
  2. `npm run build` (`next build`) DEVE concluir sem erros de TypeScript, bundling ou SSR.
  3. Fluxos alterados DEVEM ser conferidos em viewport mobile (`< 640px`) e desktop, nos temas escuro e claro, validando ausência de overflow horizontal e integridade dos drawers/modais.
- **Convenção de commits:** Seguir Conventional Commits com escopo de domínio (ex.: `feat(workout): ...`, `fix(ui): ...`, `feat(nutrition): ...`, `docs: ...`), refletindo o histórico do repositório.

## Governance

- Esta constituição prevalece sobre preferências ad-hoc durante especificação, planejamento, implementação e revisão de código no repositório IronPulse.
- Toda especificação (`/speckit-specify`), plano (`/speckit-plan`) e revisão de PR DEVE verificar conformidade com os seis Princípios Fundamentais; qualquer exceção temporária DEVE ser documentada com justificativa e plano de remoção.
- **Procedimento de emenda:** Alterações nesta constituição DEVEM ser propostas via `/speckit-constitution`, registrar o motivo da mudança no Sync Impact Report (removendo o comentário temporário antes do commit final) e manter a documentação dependente alinhada.
- **Política de versionamento (SemVer):**
  - **MAJOR (`X.0.0`):** Remoção ou redefinição incompatível de um princípio ou regra de governança.
  - **MINOR (`x.Y.0`):** Adição de novo princípio/seção ou expansão material de diretrizes existentes.
  - **PATCH (`x.y.Z`):** Clarificações, ajustes redacionais ou correções que não alteram o escopo normativo.

**Version**: 1.0.0 | **Ratified**: 2026-11-30 | **Last Amended**: 2026-11-30
