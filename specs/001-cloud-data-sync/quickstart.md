# Quickstart & Validation Guide: Persistência em Nuvem e Sincronização entre Dispositivos

**Feature**: `001-cloud-data-sync` | **Date**: 2026-12-01

Este guia descreve os pré-requisitos, configuração de ambiente e cenários de validação ponta a ponta para verificar a entrega conforme [spec.md](./spec.md), [data-model.md](./data-model.md) e [contracts/api-contracts.md](./contracts/api-contracts.md).

---

## 1. Pré-requisitos e Configuração do Supabase

1. Criar um projeto no **Supabase** (ou utilizar uma instância PostgreSQL + Storage do Supabase existente).
2. No painel do Supabase, criar um bucket de Storage privado:
   - Nome: `progress-photos`
   - Visibilidade: **Private** (`public = false`)
3. Configurar as variáveis de ambiente no arquivo `.env.local` (nunca commitar):

```env
# PostgreSQL do Supabase (usar string do Session Pooler para ambientes serverless/Next.js)
DATABASE_URL="postgresql://postgres.<ref>:<senha>@aws-0-<regiao>.pooler.supabase.com:6543/postgres"

# Better Auth (segredo aleatório >= 32 caracteres + URL base da aplicação)
BETTER_AUTH_SECRET="gere-um-segredo-aleatorio-forte-com-32-chars"
BETTER_AUTH_URL="http://localhost:3000"
NEXT_PUBLIC_BETTER_AUTH_URL="http://localhost:3000"

# Supabase Storage (uso exclusivo server-side; NUNCA expor SERVICE_ROLE como NEXT_PUBLIC_)
SUPABASE_URL="https://<ref>.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
SUPABASE_PHOTOS_BUCKET="progress-photos"
```

4. Executar a migração SQL inicial no banco PostgreSQL do Supabase (`supabase/migrations/001_cloud_sync_schema.sql`, cobrindo tabelas Better Auth + tabelas de domínio IronPulse + `ENABLE ROW LEVEL SECURITY` conforme [data-model.md](./data-model.md)).

---

## 2. Verificações Automatizadas Obrigatórias

Executar na raiz do repositório antes de considerar qualquer etapa concluída:

```bash
npm test
npm run build
```

Critérios esperados:
- Todos os testes unitários e de fumaça SSR (`src/lib/*.test.ts`, incluindo `sync-engine.test.ts`, `migration.test.ts`, `image-compression.test.ts` e `sync-validation.test.ts`) passam sem falhas.
- `next build` conclui sem erros de TypeScript (`strict: true`), bundling ou SSR.

---

## 3. Cenários de Validação Ponta a Ponta

Subir a aplicação localmente (`npm run dev`) e validar os cenários abaixo em viewport mobile (`< 640px`) e desktop, nos modos escuro e claro:

### Cenário A — Modo Local sem Cadastro + Upgrade Opcional (US-1 / FR-002)
1. Abrir `http://localhost:3000` em uma aba anônima limpa.
2. Confirmar que a tela inicial exibe **Entrar**, **Criar conta** e **"Continuar sem cadastro (modo local)"**.
3. Clicar em **"Continuar sem cadastro"**, criar uma rotina e lançar uma refeição.
4. Recarregar a página e confirmar que o app abre direto nos dados locais (sem exibir novamente a tela de acesso) e mostra o indicador **"Modo local"** com atalho para salvar na nuvem.

### Cenário B — Cadastro, Isolamento de Contas e Multi-Dispositivo (US-1 / US-2)
1. Abrir o fluxo de cadastro pelo indicador ou aba Perfil, criar **Conta A** (e-mail válido + senha `>= 8` caracteres) e confirmar acesso imediato sem confirmação de e-mail.
2. Confirmar que o assistente de migração (`LocalMigrationModal`) detectou a rotina e refeição criadas no Cenário A, baixar o backup JSON de segurança opcional e confirmar **Enviar para a nuvem**.
3. Finalizar um treino, adicionar uma medida corporal, registrar água e atualizar preferências (ex.: meta semanal).
4. Em um segundo navegador/aba anônima, fazer login na **Conta A** e confirmar que 100% dos dados aparecem íntegros após a sincronização (em `< 5s`).
5. Em uma terceira aba anônima, criar **Conta B** e confirmar que nenhum treino, medida, alimento customizado ou foto da **Conta A** é visível (e que `GET /api/photos/<id-da-conta-A>` retorna `404`/`401`).

### Cenário C — Mesclagem com Conta Existente (US-3 / FR-008)
1. Popular o dispositivo em modo local com 1 treino novo, 1 lançamento alimentar novo e um valor de água maior para o dia atual.
2. Fazer login na **Conta A** (que já possui dados na nuvem).
3. Confirmar que o assistente exibe o resumo de conflito e escolher **Mesclar**:
   - Listas combinadas sem duplicatas por ID;
   - Preferências, perfil e metas já existentes na nuvem preservados;
   - Maior valor de água do dia mantido;
   - Ao recarregar, o assistente não reaparece.

### Cenário D — Cold Start Offline e Fila na Academia (US-4 / FR-002 / FR-009 / FR-010)
1. Estando logado na **Conta A**, ativar modo **Offline** no DevTools do navegador e recarregar a página.
2. Confirmar que o app abre imediatamente com os dados da conta (sem travar na tela de login) e exibe indicador **Offline**.
3. Iniciar um treino, marcar séries, finalizar o treino, excluir um lançamento alimentar antigo e adicionar água — todas as ações devem responder imediatamente (`< 200ms`).
4. Desativar o modo Offline e confirmar que a fila sincroniza automaticamente, o indicador volta para **Sincronizado** e, no segundo navegador (ao focar a aba ou clicar em **"Sincronizar agora"**), o novo treino aparece e o item excluído permanece excluído.

### Cenário E — Fotos Privadas, Segurança de Conta, Backup JSON e Link `?share=` (US-5 / FR-011–FR-015)
1. Tentar enviar arquivo inválido, arquivo texto renomeado para `.jpg` (spoofing de extensão) ou imagem `> 10 MB` em Fotos de Progresso e confirmar rejeição com mensagem clara em `pt-BR`.
2. Enviar uma foto válida com EXIF/GPS (JPEG/PNG/WebP), confirmar compressão local + remoção de EXIF/GPS, cabeçalho `Cache-Control: private, no-store` em `/api/photos/<id>`, visualização apenas na **Conta A** e bloqueio total em aba sem sessão (`401`) ou na **Conta B** (`404`).
3. Testar 6 falhas consecutivas de login com e-mail inexistente e com senha errada: confirmar mensagem genérica `"E-mail ou senha inválidos"` e bloqueio temporário (`429`) após atingir o limite.
4. Na aba **Perfil > Conta**, alterar a senha informando a senha atual com revogação de outras sessões e testar **"Sair de todos os outros dispositivos"**, confirmando que o segundo navegador perde a sessão ativa ao tentar sincronizar.
5. Exportar backup JSON com fotos, restaurar no modo mesclar/substituir e importar um link `?share=`, confirmando propagação na nuvem.
6. Clicar em **Sair** (com pendência offline simulada primeiro para validar aviso) e confirmar limpeza completa dos dados locais e retorno à tela de acesso.
