# Feature Specification: Persistência em Nuvem e Sincronização entre Dispositivos

**Feature Branch**: `001-cloud-data-sync`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "Migrar a persistência de dados do IronPulse do armazenamento apenas local do navegador para persistência em nuvem com sincronização entre dispositivos (usando Supabase), permitindo que cada usuário acesse e mantenha seus dados de treino, perfil e nutrição seguros em qualquer aparelho (celular e desktop). Escopo: 1. Contas e acesso (criar conta, login, logout, isolamento entre usuários, comportamento não autenticado); 2. Dados sincronizados na nuvem (módulo de treino/perfil, módulo de nutrição, catálogos base sem duplicação por usuário); 3. Migração de dados locais existentes sem perda de histórico; 4. Uso na academia e resiliência offline com indicador de sincronização; 5. Compatibilidade com backup JSON, links compartilhados (?share=) e fotos de progresso privadas e performáticas no celular." Clarificações do usuário: tela inicial oferece login/cadastro e opção de uso local sem cadastro (com cadastro opcional a qualquer momento); autenticação por e-mail e senha sem fluxo de recuperação (com preferência técnica por Better Auth no planejamento); treino em andamento mantido apenas no dispositivo atual até ser finalizado.

## Clarifications

### Session 2026-12-01

- Q: Quando um usuário já autenticado abre o aplicativo sem internet, o acesso deve ser liberado imediatamente com os dados salvos ou exigir conexão para validar o login? → A: Liberar acesso imediato offline para a última conta autenticada no aparelho (usando dados sincronizados localmente) e revalidar a sessão em segundo plano ao reconectar.
- Q: Ao criar uma nova conta com e-mail e senha, o acesso deve ser liberado imediatamente ou somente após confirmação de e-mail? → A: Liberar o acesso imediatamente após o cadastro, sem exigir confirmação de e-mail nesta primeira versão.
- Q: Quando o usuário faz uma alteração em um aparelho enquanto outro já está aberto, como o segundo aparelho deve receber essa atualização? → A: Sincronizar automaticamente ao abrir o app, ao voltar o foco para a janela/aba, ao reconectar a internet e mediante botão manual de "Sincronizar agora" (sem sincronização em tempo real contínua).
- Q: Qual deve ser o limite de tamanho e o tratamento aplicado ao enviar fotos de progresso corporal para a nuvem? → A: Aceitar imagens JPEG, PNG e WebP de até 10 MB na seleção e comprimir/redimensionar automaticamente no dispositivo antes do envio (alvo de até ~1 MB e máximo de 1920 px no maior lado).
- Q: Quais devem ser os requisitos mínimos de senha e a duração da sessão mantida conectada no aparelho? → A: Senha com no mínimo 8 caracteres e sessão persistente por 30 dias com renovação automática durante o uso ativo.
- Q: Ao fazer login em um aparelho com dados locais antigos, o usuário pode pular a migração ou precisa escolher o destino no assistente inicial? → A: Exigir escolha explícita no assistente inicial (enviar/mesclar agora ou descartar com opção de baixar backup JSON de segurança antes) e limpar o armazenamento legado somente após confirmação de sucesso na nuvem.
- Q: Ao mesclar dados locais antigos (ou backup JSON) com uma conta que já possui dados na nuvem, como tratar preferências, perfil nutricional, metas e água do mesmo dia? → A: Mesclar todas as listas sem duplicar por identificador, manter as preferências, perfil e metas já existentes na nuvem e preservar o maior valor de água registrado para o mesmo dia.
- Q: O aplicativo deve permitir uso local sem cadastro na tela inicial, além da opção de criar conta ou fazer login? → A: Sim — a tela de acesso oferece login/cadastro e também a opção de continuar sem cadastro (modo local); quem usa localmente pode criar conta ou fazer login a qualquer momento para migrar e sincronizar na nuvem.
- Q: Qual proteção contra tentativas repetidas de invasão (força bruta) e descoberta de e-mails cadastrados deve ser aplicada no login e cadastro? → A: Aplicar limite de tentativas (rate limiting com bloqueio temporário após falhas consecutivas) no login e cadastro e usar mensagem genérica no login ("E-mail ou senha inválidos") para não revelar se o e-mail existe.
- Q: Quais controles de segurança de conta o usuário deve ter na aba de Perfil para lidar com sessões de 30 dias em múltiplos aparelhos? → A: Incluir na aba de Perfil as opções de alterar senha (exigindo a senha atual, com opção de desconectar outros aparelhos) e sair de todos os outros dispositivos.
- Q: Como o aplicativo deve tratar o armazenamento local das fotos de progresso corporal em contas autenticadas após o envio para a nuvem? → A: Carregar fotos já sincronizadas sob demanda apenas com sessão autenticada (sem cache offline persistente), mantendo localmente apenas fotos pendentes de envio e limpando-as imediatamente após confirmação do upload e no logout.
- Q: Quais proteções adicionais contra abuso de recursos e vazamento de metadados devem ser aplicadas aos envios de fotos e às operações de sincronização? → A: Remover metadados ocultos (EXIF/GPS) das fotos antes do envio, validar o conteúdo real do arquivo no servidor (JPEG/PNG/WebP), aplicar limite de taxa (rate limiting) nas operações de sincronização e upload e definir cota de proteção de até 200 fotos por conta.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Acesso por Conta Pessoal e Isolamento de Dados (Priority: P1)

Um usuário quer criar sua conta pessoal no IronPulse, entrar a partir de qualquer aparelho e encerrar sua sessão com segurança, sabendo que seus treinos, medidas, fotos e registros alimentares pertencem exclusivamente a ele e nunca ficam visíveis a outras pessoas que usem o aplicativo.

**Why this priority**: Sem identidade de usuário e isolamento estrito de dados, nenhuma persistência em nuvem ou sincronização entre dispositivos pode operar com segurança e privacidade.

**Independent Test**: Pode ser testada isoladamente criando duas contas distintas, registrando dados em cada uma, alternando sessões (login/logout) e verificando que cada conta acessa exclusivamente seus próprios registros.

**Acceptance Scenarios**:

1. **Given** um novo usuário sem conta no aplicativo, **When** ele conclui o fluxo de cadastro com credenciais válidas, **Then** sua conta é criada, a sessão é iniciada e ele tem acesso ao aplicativo com um espaço de dados próprio na nuvem.
2. **Given** um usuário com conta cadastrada que já possui dados salvos, **When** ele faz login em um segundo dispositivo, **Then** sua sessão é autenticada e os dados da sua conta são carregados sem exibir informações de nenhum outro usuário.
3. **Given** um usuário autenticado em um dispositivo compartilhado, **When** ele realiza logout, **Then** sua sessão é encerrada e os dados privados daquela conta deixam de ficar acessíveis naquele dispositivo sem apagar os dados armazenados na nuvem.
4. **Given** um visitante que abre o aplicativo sem sessão ativa nem escolha prévia de modo local, **When** a tela inicial carrega, **Then** o aplicativo exibe a tela de acesso com opções de login, cadastro e "Continuar sem cadastro" para uso local no dispositivo.
5. **Given** um usuário que escolheu usar o aplicativo localmente sem cadastro, **When** ele reabre o aplicativo no mesmo dispositivo ou decide criar uma conta depois, **Then** entra diretamente nos seus dados locais (sem novo bloqueio de login) e pode iniciar o cadastro ou login a qualquer momento pelo indicador de sincronização ou pela aba de Perfil, acionando a migração guiada dos seus dados locais para a nuvem.
6. **Given** um usuário autenticado com sessões ativas em mais de um dispositivo, **When** ele altera sua senha confirmando a senha atual (com opção de revogar outras sessões) ou aciona "Sair de todos os outros dispositivos" na aba de Perfil, **Then** as demais sessões são invalidadas imediatamente enquanto a sessão atual permanece operante.

---

### User Story 2 - Sincronização Completa de Treinos, Perfil e Nutrição entre Dispositivos (Priority: P1)

Um usuário que planeja rotinas e analisa relatórios no computador e registra treinos e refeições no celular quer que todas as alterações feitas em um aparelho apareçam automaticamente no outro, sem precisar exportar ou importar arquivos manualmente.

**Why this priority**: É a proposta de valor central da migração para a nuvem — garantir continuidade real entre celular e desktop em todos os módulos do aplicativo.

**Independent Test**: Pode ser testada criando/editando itens em cada domínio (rotina, treino finalizado, exercício customizado, medida corporal, preferência, refeição diária, água, refeição salva e meta nutricional) no dispositivo A e abrindo a mesma conta no dispositivo B para confirmar que todos os dados aparecem íntegros.

**Acceptance Scenarios**:

1. **Given** um usuário autenticado no computador, **When** ele cria uma pasta, adiciona uma rotina com exercícios (incluindo um exercício customizado), oculta um exercício padrão e ajusta suas preferências (como tema, unidade de peso ou meta semanal), **Then** ao abrir o aplicativo no celular com a mesma conta todas essas configurações, pastas, rotinas e customizações aparecem exatamente iguais.
2. **Given** um usuário autenticado que finaliza um treino no celular e registra uma medida corporal, **When** ele acessa o histórico e os gráficos de perfil em outro dispositivo, **Then** o treino finalizado (com séries, cargas, repetições, RPE, notas e PRs) e a medida corporal estão presentes e atualizados.
3. **Given** um usuário autenticado que registra alimentos consumidos, água do dia, um alimento customizado, uma refeição salva e atualiza seu perfil/metas nutricionais, **When** ele abre a aba de nutrição em outro aparelho, **Then** todo o diário alimentar, hidratação, metas e prompts de relatório refletem os mesmos valores.
4. **Given** qualquer usuário autenticado, **When** ele consulta a biblioteca de exercícios ou a busca de alimentos base, **Then** os catálogos padrão continuam integralmente disponíveis sem necessidade de copiar esses catálogos para a conta de cada usuário.

---

### User Story 3 - Migração Guiada de Dados Locais Existentes (Priority: P2)

Um usuário que já utilizava o IronPulse anteriormente no celular ou computador (com histórico de treinos, rotinas, medidas, fotos e registros nutricionais salvos apenas no dispositivo) decide criar ou conectar uma conta na nuvem e espera migrar todo o seu histórico com segurança, sem perder nada nem gerar duplicidades.

**Why this priority**: Protege os dados dos usuários atuais durante a transição e elimina a barreira de adoção da persistência em nuvem.

**Independent Test**: Pode ser testada populando o dispositivo com dados locais pré-existentes (treinos, rotinas, medidas, fotos e nutrição), realizando o primeiro login em uma conta nova e em uma conta já populada, e confirmando que o assistente de migração preserva todos os registros sem duplicação.

**Acceptance Scenarios**:

1. **Given** um dispositivo com dados locais pré-existentes e uma conta recém-criada sem dados na nuvem, **When** o usuário faz login pela primeira vez, **Then** o aplicativo detecta os dados locais, exibe um resumo claro do que foi encontrado (quantidade de treinos, rotinas, medidas, fotos e registros de nutrição) e permite enviá-los para a nuvem com confirmação explícita.
2. **Given** um dispositivo com dados locais pré-existentes e uma conta que já possui dados salvos na nuvem, **When** o usuário faz login, **Then** o aplicativo informa o conflito e oferece escolha explícita entre mesclar os dados locais com a nuvem (evitando duplicar registros idênticos), descartar os dados locais mantendo os da nuvem (com opção de baixar um backup JSON antes) ou substituir os dados da nuvem pelos locais.
3. **Given** uma migração local concluída com sucesso, **When** o usuário reabre o aplicativo ou faz login novamente, **Then** o assistente de migração não é exibido de forma repetitiva e nenhum registro é duplicado.
4. **Given** uma falha de rede durante a migração, **When** o envio é interrompido, **Then** os dados locais originais permanecem intactos no dispositivo e o usuário pode retomar ou tentar novamente a migração sem perda.

---

### User Story 4 - Uso Contínuo na Academia e Resiliência Offline (Priority: P2)

Durante o treino na academia, onde o sinal de internet costuma oscilar ou cair completamente, o usuário quer registrar séries, editar o treino em andamento e lançar refeições de forma imediata e sem travamentos, visualizando claramente se os dados já foram salvos na nuvem ou se aguardam conexão.

**Why this priority**: O IronPulse é usado em tempo real dentro da academia; qualquer bloqueio por latência ou queda de internet prejudicaria a experiência principal do produto.

**Independent Test**: Pode ser testada desconectando a rede do dispositivo, registrando séries, finalizando um treino e adicionando refeições/água, verificando o indicador de pendência offline e, ao reconectar a rede, confirmando a sincronização automática na nuvem e visibilidade em outro aparelho.

**Acceptance Scenarios**:

1. **Given** um usuário autenticado cuja conexão cai durante o treino, **When** ele marca séries concluídas, altera cargas/repetições, finaliza o treino ou registra refeições e água, **Then** todas as ações respondem imediatamente sem telas de bloqueio e ficam salvas com segurança no dispositivo.
2. **Given** alterações realizadas enquanto o dispositivo está offline ou com conexão instável, **When** o usuário observa a interface, **Then** um indicador discreto e acessível informa o estado atual de sincronização (sincronizado, sincronizando, offline/pendente ou erro).
3. **Given** alterações pendentes acumuladas offline, **When** a conexão com a internet é restabelecida, **Then** o aplicativo retoma automaticamente o envio das alterações pendentes em ordem consistente e atualiza o indicador para sincronizado.
4. **Given** um erro persistente de sincronização (como sessão expirada ou indisponibilidade temporária do servidor), **When** o envio falha, **Then** o usuário é avisado de forma clara em português com opção de tentar novamente ou reautenticar sem perder as alterações pendentes.

---

### User Story 5 - Fotos Privadas, Backup JSON e Compartilhamento Compatíveis com a Nuvem (Priority: P3)

Um usuário autenticado quer continuar usando fotos de progresso com privacidade e bom desempenho no celular, exportar e restaurar backups completos em JSON e importar treinos/rotinas/pastas recebidos por link compartilhado (`?share=`), com tudo refletindo corretamente na nuvem.

**Why this priority**: Mantém 100% de compatibilidade com recursos existentes de alto valor (privacidade visual, portabilidade de dados e compartilhamento social) sem regressões.

**Independent Test**: Pode ser testada enviando uma foto de progresso (verificando inacessibilidade para outra conta), exportando e restaurando um backup JSON completo (nos modos substituir e mesclar) e importando um link `?share=`, confirmando depois em um segundo dispositivo que todas as mudanças foram persistidas na nuvem.

**Acceptance Scenarios**:

1. **Given** um usuário autenticado que adiciona uma foto de progresso corporal, **When** a foto é salva e visualizada em outro dispositivo da mesma conta, **Then** a imagem carrega de forma otimizada para mobile e permanece inacessível a qualquer outro usuário ou acesso público não autorizado.
2. **Given** um usuário autenticado que importa um arquivo de backup JSON (no modo substituir ou mesclar), **When** a restauração é concluída, **Then** os dados restaurados (incluindo fotos, se presentes) são sincronizados com a nuvem e a opção de desfazer a restauração também reverte o estado na nuvem caso acionada.
3. **Given** um usuário autenticado que abre um link compartilhado (`?share=`) contendo um treino, rotina ou pasta, **When** ele confirma a importação, **Then** o conteúdo importado é salvo imediatamente na sua conta em nuvem e aparece em seus outros dispositivos.
4. **Given** um usuário autenticado que exporta um backup JSON, **When** ele baixa o arquivo incluindo ou excluindo fotos, **Then** o backup gerado contém todos os seus dados atuais da conta em formato compatível com o padrão já suportado pelo aplicativo.

---

### Edge Cases

- **Edição concorrente em dois dispositivos:** O usuário edita a mesma rotina ou preferência no celular (offline) e no computador antes de sincronizar; o sistema deve aplicar resolução determinística por registro mais recente (última modificação) sem corromper listas nem apagar registros distintos criados em cada dispositivo.
- **Sessão expirada com alterações offline pendentes:** Se o token de sessão expirar enquanto o usuário treinava offline, as alterações pendentes devem permanecer preservadas localmente até que o usuário faça login novamente na mesma conta para concluir o envio.
- **Troca de conta no mesmo dispositivo:** Ao fazer logout da Conta A e login na Conta B no mesmo aparelho, nenhum dado residual (nem cache de fotos ou treinos) da Conta A pode ser exibido ou misturado na Conta B.
- **Falha parcial no envio de fotos grandes:** Fotos de progresso acima de 10 MB ou em formato não suportado (fora de JPEG, PNG e WebP) devem ser recusadas com mensagem clara em `pt-BR`; fotos válidas são comprimidas no dispositivo antes do envio com feedback de progresso/erro claro, sem bloquear a sincronização dos demais dados textuais (treinos e nutrição).
- **Exclusão de itens offline:** Se o usuário excluir um treino, rotina, foto ou registro alimentar offline e reconectar depois, a exclusão deve ser propagada para a nuvem (não ressuscitar o item excluído ao sincronizar).
- **Backup legado pré-nuvem:** Um arquivo JSON exportado antes da migração para a nuvem deve continuar sendo aceito normalmente na importação para uma conta autenticada.
- **Excesso de tentativas de login ou cadastro:** Após falhas consecutivas acima do limite configurado, o sistema deve bloquear temporariamente novas tentativas e informar em `pt-BR` para aguardar antes de tentar novamente, sem revelar se um e-mail específico está cadastrado.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema DEVE permitir criação de conta, autenticação, encerramento de sessão (logout) e manutenção segura da sessão do usuário utilizando e-mail e senha (com acesso imediato após o cadastro, sem confirmação de e-mail nem fluxo de recuperação de senha nesta primeira versão), exigindo formato válido de e-mail e senha com no mínimo 8 caracteres, aplicando limite de tentativas com bloqueio temporário contra força bruta no login e cadastro, exibindo mensagem genérica no login ("E-mail ou senha inválidos") para evitar enumeração de contas e mantendo a sessão persistente por 30 dias com renovação automática durante o uso ativo.
- **FR-002**: O sistema DEVE exibir a tela de acesso com opções de login, cadastro e "Continuar sem cadastro (modo local)" quando o usuário não possuir sessão ativa nem escolha prévia de uso local. Ao optar por continuar sem cadastro, o sistema DEVE liberar acesso integral ao aplicativo usando apenas o armazenamento local do dispositivo, lembrar essa preferência nas próximas aberturas e disponibilizar acesso discreto para entrar ou criar conta a qualquer momento (no indicador de sincronização e na aba de Perfil). Quando o dispositivo já possuir uma sessão previamente autenticada e estiver sem internet ao abrir o aplicativo, o sistema DEVE liberar acesso imediato aos dados locais daquela conta em modo offline e revalidar a sessão em segundo plano assim que a conexão retornar, exigindo novo login apenas se a sessão tiver expirado ou sido revogada.
- **FR-003**: O sistema DEVE garantir isolamento estrito de dados por conta autenticada, assegurando que cada usuário possa ler, criar, editar e excluir exclusivamente seus próprios registros e arquivos de mídia.
- **FR-004**: O sistema DEVE persistir e sincronizar na nuvem todos os dados do módulo de treino e perfil pertencentes ao usuário: exercícios customizados, identificadores de exercícios padrão excluídos/ocultados, pastas de rotinas, rotinas, histórico completo de treinos (incluindo exercícios, séries, cargas, repetições, distância, duração, RPE, notas e PRs), medidas corporais, fotos de progresso e preferências do usuário (nome, handle, bio, tema, unidade kg/lbs, descanso padrão, peso da barra, som, meta semanal, visibilidade da coluna RPE e prompt de relatório de IA).
- **FR-005**: O sistema DEVE persistir e sincronizar na nuvem todos os dados do módulo de nutrição pertencentes ao usuário: alimentos customizados, registros diários de refeições, consumo diário de água, refeições salvas, perfil nutricional, metas nutricionais e prompt de relatório nutricional de IA.
- **FR-006**: O sistema DEVE manter os catálogos base (exercícios padrão e tabela de alimentos brasileiros) disponíveis para todos os usuários sem duplicá-los no armazenamento individual de cada conta, preservando customizações e exclusões individuais.
- **FR-007**: Para sessões de treino em andamento ainda não finalizadas, o sistema DEVE manter o rascunho ativo exclusivamente no dispositivo atual (persistido localmente contra recarregamentos e quedas de rede) e sincronizar o registro completo com a nuvem assim que o usuário finalizar o treino e salvá-lo no histórico.
- **FR-008**: Ao autenticar um usuário em um dispositivo que contenha dados locais pré-existentes ainda não vinculados à conta, o sistema DEVE detectar esses dados, apresentar um resumo quantitativo (treinos, rotinas, exercícios customizados, medidas, fotos e registros nutricionais) e exigir uma escolha explícita no assistente de migração antes de liberar o uso normal: enviar/mesclar na nuvem sem duplicar (mesclando listas por identificador, preservando preferências/perfil/metas já existentes na nuvem e mantendo o maior valor de água por dia), substituir os dados da nuvem (quando aplicável) ou descartar os dados locais após oferecer o download de um backup JSON de segurança; o armazenamento legado SÓ DEVE ser limpo após confirmação bem-sucedida da operação na nuvem (ou descarte explícito).
- **FR-009**: O sistema DEVE permitir que todas as ações críticas de treino e nutrição (marcar séries, editar cargas/reps, finalizar treino, registrar alimentos e água) funcionem imediatamente mesmo offline ou com conexão lenta, enfileirando alterações (criações, atualizações e exclusões) localmente e sincronizando automaticamente quando a conexão for restabelecida.
- **FR-010**: O sistema DEVE exibir um indicador visual claro e acessível em português (`pt-BR`) comunicando o estado atual — sincronizado, sincronizando, offline/alterações pendentes, erro com ação para tentar novamente ou modo local (sem conta, com atalho para criar conta/entrar e sincronizar na nuvem) —, além de oferecer, para contas autenticadas, uma ação manual de "Sincronizar agora" e buscar atualizações da nuvem automaticamente ao abrir o aplicativo, ao retornar o foco para a janela/aba e ao reconectar a internet.
- **FR-011**: O sistema DEVE armazenar fotos de progresso de forma privada ao dono da conta, garantindo acesso restrito apenas à sessão autenticada proprietária, aceitando arquivos JPEG, PNG e WebP de até 10 MB na seleção, validando o conteúdo real da imagem no servidor (rejeitando arquivos disfarçados), removendo metadados ocultos de privacidade (como EXIF/localização GPS) e aplicando compressão e redimensionamento automáticos no dispositivo antes do envio (máximo de 1920 px no maior lado e alvo de até ~1 MB). Em contas autenticadas, fotos já sincronizadas DEVEM ser carregadas sob demanda apenas com sessão ativa (sem cache offline persistente no dispositivo), mantendo cópia local apenas para fotos pendentes de envio até a confirmação do upload.
- **FR-012**: O sistema DEVE manter total compatibilidade com a exportação e restauração de backup JSON (modos substituir, mesclar — seguindo a mesma regra de listas por identificador, preservação de preferências/perfil/metas existentes e maior valor de água por dia — e desfazer restauração, incluindo fotos de progresso e arquivos legados) e com a importação via link compartilhado (`?share=`), propagando todas as alterações resultantes para a nuvem quando autenticado.
- **FR-013**: Ao encerrar a sessão (logout), o sistema DEVE limpar integralmente os dados privados da conta da memória, do armazenamento local e de eventuais caches de sessão/fotos pendentes no dispositivo e retornar à tela de acesso (permitindo entrar em outra conta ou iniciar um espaço limpo em modo local) para impedir exposição a outro usuário que acesse o mesmo aparelho, avisando previamente caso existam alterações locais ainda não sincronizadas.
- **FR-014**: O sistema DEVE disponibilizar na aba de Perfil controles de segurança para o usuário autenticado alterar sua senha (exigindo confirmação da senha atual, mínimo de 8 caracteres e opção de revogar outras sessões) e encerrar todas as demais sessões ativas em outros dispositivos ("Sair de todos os outros dispositivos").
- **FR-015**: O sistema DEVE aplicar proteção contra abuso nas operações de sincronização e envio de mídia por meio de limite de taxa de requisições (rate limiting) e cota de proteção de até 200 fotos de progresso por conta autenticada, informando claramente em `pt-BR` caso o limite seja atingido.

### Key Entities *(include if feature involves data)*

- **Conta de Usuário**: Identidade autenticada proprietária de todos os dados sincronizados; relaciona-se de forma exclusiva (1:N ou 1:1) com todas as entidades abaixo.
- **Preferências e Perfil do Usuário**: Configurações pessoais de treino e interface (nome, handle, bio, tema, unidade de peso, barra padrão, descanso padrão, som, meta semanal, coluna RPE, prompt de IA de treino e prompt de IA de nutrição).
- **Exercício Customizado e Preferência de Catálogo**: Exercícios criados pelo usuário e registro de exercícios do catálogo padrão ocultados/excluídos pelo usuário.
- **Pasta e Rotina de Treino**: Organização hierárquica de treinos planejados com lista ordenada de exercícios, séries planejadas, tempos de descanso, superséries e notas.
- **Sessão de Treino (Histórico)**: Registro completo de um treino realizado, com datas, duração, volume total, contagem de séries/PRs, descrição, exercícios e séries executadas.
- **Medida Corporal e Foto de Progresso**: Registros datados de evolução física (peso, percentual de gordura, circunferências) e registros fotográficos privados associados a data, pose, peso e legenda.
- **Registro Nutricional e Hidratação**: Alimentos customizados do usuário, entradas diárias de refeições por turno (café da manhã, almoço, jantar, lanches), consumo diário de água por data, refeições salvas reutilizáveis, perfil fisiológico e metas de calorias/macros/água.
- **Estado de Sincronização e Fila Offline**: Controle local das alterações pendentes de envio, estado atual da conectividade/sincronização e registro de última sincronização bem-sucedida por dispositivo.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Um usuário consegue criar uma conta ou fazer login e visualizar seus dados sincronizados em menos de 1 minuto em condições normais de conexão.
- **SC-002**: 100% das entidades de treino, perfil e nutrição editadas em um dispositivo (excluindo caches efêmeros de busca) aparecem íntegras ao abrir, retomar o foco ou acionar "Sincronizar agora" em um segundo dispositivo da mesma conta, em até 5 segundos após a conclusão da sincronização.
- **SC-003**: 100% dos usuários com dados locais pré-existentes conseguem concluir a migração guiada para a nuvem sem perda de registros e com 0 registros duplicados ao repetir o login.
- **SC-004**: Durante um treino completo realizado totalmente offline, 100% das interações (registrar séries, concluir treino, lançar refeições e água) respondem de forma imediata (abaixo de 200 ms percebidos na interface) e são sincronizadas integralmente assim que a conexão retorna.
- **SC-005**: 0% dos dados privados ou fotos de progresso de uma conta podem ser acessados por outra conta autenticada ou por requisições não autenticadas.
- **SC-006**: 100% dos fluxos já existentes de backup/restauração JSON (inclusive arquivos exportados antes desta mudança) e importação via link `?share=` continuam funcionando sem regressão e refletem as alterações na nuvem em uma única operação do usuário.

## Assumptions

- O IronPulse continuará operando como PWA mobile-first em português do Brasil (`pt-BR`), respeitando acessibilidade WCAG 2.2 AA e os modos escuro (padrão) e claro.
- O serviço de nuvem utilizado proverá autenticação de usuários, armazenamento estruturado com isolamento por conta e armazenamento privado para imagens de progresso.
- A busca de alimentos online (Open Food Facts) e o catálogo enriquecido de exercícios continuarão usando cache local descartável apenas para performance, não sendo necessário sincronizar caches temporários de busca entre dispositivos.
- O compartilhamento por link (`?share=`) continuará funcionando como cópia importável para a conta de quem abre o link (não cria colaboração em tempo real sobre a mesma rotina entre dois usuários).
- O envio de e-mails transacionais (confirmação de e-mail e recuperação/redefinição de senha), provedores de login social, exclusão definitiva de conta (LGPD/encerramento completo) e recursos sociais multiusuário (seguir amigos, feed público entre contas diferentes) estão fora do escopo desta entrega inicial, podendo ser especificados em fases futuras.
- Quando um link compartilhado (`?share=`) for aberto por um usuário em modo local ou antes de autenticar-se, o sistema preserva a intenção de importação: usuários já em modo local importam diretamente para o dispositivo, e quem estiver na tela inicial de acesso conclui a importação imediatamente após fazer login, cadastrar-se ou optar por continuar sem cadastro.
