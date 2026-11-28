# Alpha Studio AI — estado do projeto e continuidade para o Claude

## Latest checkpoint — installed 0.1.11-engine3-20261128 — 2026-11-28 (Claude)

Installed side by side with verified hashes and shortcuts (docs/audit/engine3-installation.json); 0.1.11-voice-20261127 is the rollback copy. Engine 3 modules are INSTALLED, not VERIFIED_LIVE. Install script: .alpha-runtime/install-engine3.ps1 (staging, hash check, shortcut restore on failure).

## Latest checkpoint — Smart Queue batching + fanout — 2026-11-28 (Claude)

Full check exit0, 363/363 tests/40 files. Teammate auto-results batched into one wake per multi-recipient message; maxFanout limit (default 6). See docs/engineering/ALPHA_EVENT_PROTOCOL.md. Still uncommitted by user choice. Next: dead-letter view, AlphaEvent envelope, Context Optimizer, staged installer, Native Runner, Ollama/LM Studio.

## Latest checkpoint — Model Router categories — 2026-11-28 (Claude)

Full check exit0, 359/359 tests/40 files. Task categories added (see docs/engineering/ALPHA_MODEL_ROUTER.md). Still uncommitted by user choice. Next: Smart Queue event protocol + dead-letter, Context Optimizer, staged installer, Native Runner, Ollama/LM Studio adapters. Real Codex+Claude turn and real projects still need user authorization.

## Latest checkpoint — Update Manager retention + Worktree Manager — 2026-11-28 (Claude)

Full check exit0, 356/356 tests/40 files. Added preview retention planner/CLI (real dry run only; --apply never run on real data) and Worktree Manager with IPC/UI (real read-only run on lab repo). On G: (exFAT) every Git call needs safe.directory for each repo/worktree touched, per command. Still uncommitted by user choice. Next: Model Router categories, Smart Queue event protocol/dead-letter, Context Optimizer, staged installer, Native Runner. Real Codex+Claude acceptance turn and real projects still need user authorization.

## Latest checkpoint — catalog, Project Intelligence, Task Graph — 2026-11-28 (Claude)

Added (VERIFIED_OFFLINE, full check exit0, 340/340 tests/37 files): 93-template IT catalog with filter/search; Project Intelligence scan + IPC project:inspect + Project profile panel; task dependsOn gate in project work (tools + UI); RoutineService terminal/pending race fix. Docs in docs/engineering/ (AGENT_CATALOG, PROJECT_INTELLIGENCE, TASK_GRAPH, ENGINE_3_BASELINE). Not packaged/installed/committed. Claude holds this repo's bridge reservations. Next by priority: Smart Queue event protocol/dead-letter, Model Router per category, Context Optimizer, Worktree Manager, Update Manager retention, Native Runner; real Codex+Claude acceptance turn needs user authorization.

## Latest checkpoint — Alpha Engine 3 baseline audit — 2026-11-28 (Claude)

Operator authorized transferring Codex's idle Alpha-Studio-AI bridge reservations to Claude (60 rows: this repo's files, hardware:heavy, the three alpha-studio-ai tasks; backup `bridge.sqlite3.bak-before-alpha-studio-transfer-*`). Leonida/Alpha-Port reservations stay with Codex. Baseline: [docs/engineering/ALPHA_ENGINE_3_BASELINE.md](docs/engineering/ALPHA_ENGINE_3_BASELINE.md).

Measured: before fixes lint exit1 (3 formatter diffs) and 313/314 tests. After: full `bun run check` exit0 — lint 150 files, typecheck, **321/321 tests in 34 files**, browser smoke, build. Fixes: MCP tool-list test (+readOnly annotations); project-tools connector/automation history now rotates finished entries older than 7 days instead of blocking every project forever at the global cap (fails closed when nothing is old enough; mutation-checked); new `child-env.ts` removes secret-shaped variables from Codex/Claude child environments while keeping toolchain/proxy vars and each provider's own auth vars (OpenCode/ACP still gets the full env). `ELECTRON_OVERRIDE_DIST_PATH` must point to `...\alpha-studio-electron-43.4.0\dist`. Preview folder holds one 0.85 GB install (the 22 GB is gone). G: is exFAT: no ACLs, no OS confinement. Nothing packaged/installed/committed/pushed; no model turns.

## Latest checkpoint — audio installed, broader integrations still active

2026-11-27: installed 0.1.11-voice-20261127, desktop/start shortcuts verified; APK versionCode2 at .alpha-runtime/AlphaStudio-Mobile-preview.apk. User selected sending Android WAV to PC, not Android dictation. Native recording → HTTPS scoped session → local pinned Whisper.cpp CPU/base → editable review → explicit normal Send. Audio temporary/discarded, no audio bubble storage.163 tests/11files, typechecks/lint/build/native/package/verifier/APK exit0; actual synthetic CPU+HTTP audio integration exit0. Physical Android untested. Read newest ALPHA_PROGRESS and docs/audit/voice-installation.json. No paid turn/credentials/real mic/profile/restart/push. Heavy reservation remains held while working/building; no child agents.

Continue authorized broader scope: ProjectToolsStore/McpConnector/shared types are SOURCE ONLY WIP, no main/service/UI wiring or tests. Inspect code: earlier text replacements for enqueue authorization/history bounds DID NOT MATCH; dependencies still enqueue3args and run history slices. Fix races/dedup/timezone/CAS/strict IPC, native approval, safeStorage, external provenance, then wire UI and tests. Browser demo recorder not implemented. Calls/meetings excluded. Keep Alphabot, Rakazo reference only. No automatic transfer to Claude.


## Continuidade ativa — chefe produtivo e celular — 27/11/2026

Pedido autorizado: implementar (1) tarefas delegadas com objetivo, orçamento e aceite; (2) seleção econômica de modelo/esforço por tarefa e escalada limitada; (3) painel de contratações/decisões/resultados; (4) celular também fora de casa. Usuário pediu manter esta passagem para Claude continuar. Não há transferência automática.

Estado deste checkpoint (em andamento, NÃO pronto para instalar): contratos Work/Mobile, ProjectWorkStore com persistência/roteamento por preferência e MobileServer com HTTPS via Tailscale + pareamento em código, AgentService/Claude tool project_work e IPC/preload conectados. Ainda faltam UI, testes, validações de concorrência e pacote. Typecheck inicial encontrou enum de esforço max/ultra ausente no schema; corrigido, aguardando nova execução. Não afirmar testes verdes. Base alpha/development f57a93c, muitas mudanças anteriores NÃO apagar/resetar. Último preview instalado 0.1.11-message-delete-20261127 (168 testes e pacote exit0). Ler ALPHA_PROGRESS mais recente. Nenhum Tailscale/cloudflared encontrado no PATH nem em C:/Program Files/Tailscale; acesso externo exige conexão HTTPS privada configurada. Não abrir porta pública/router, não instalar programas globais nem executar turnos reais sem autorização. Implementar integração local e documentar/validar antes de pedir a ativação final da conexão externa.

Arquivos reservados no bridge para task:alpha-studio-ai-chief-mobile: shared/ipc, backend/project-work(.test), backend/mobile-server(.test), agent-service(.test), claude-client(.test), main/index, preload/index, componentes ProjectWork(.test), MobileAccess, ProjectActivity, App, i18n, styles, ALPHA_PROGRESS e este handoff/plano de eficiência. Consultar reservas antes de assumir; não liberar reservas de outros repositórios. Não há agentes extras. Não importar Rakazo: usar como referência conceitual, implementação própria preservando Solid/Electron e integrações reais. Próximo passo: contratos/persistência de tarefas e política explícita de modelos, ferramentas dos chefes e painel, servidor mobile com pareamento/HTTPS privado, testes sintéticos, typecheck/lint/build e pacote/atalhos; atualizar este bloco a cada checkpoint.

Atualizado em **26/11/2026**, horário de São Paulo. Este documento descreve implementação e evidências locais, separando o que está pronto do que ainda precisa ser desenvolvido. Não é uma declaração de conclusão da plataforma.

### Escopo ampliado pelo usuário — APK/QR e seis recursos

Atualização explícita de 27/11: celular precisa ser APP ANDROID EM APK, com câmera para ler QR code no PC, enviar mensagens e acompanhar agentes; PC ligado e online, acesso também fora de casa. Cliente só no navegador NÃO encerra esse pedido. Usuário pediu os recursos do screenshot e depois EXCLUIU explicitamente chamadas e reuniões. Escopo restante: integrações Gmail/GitHub/Notion/MCP; aprender observando e salvar skills; memória persistente compartilhada; agendas/webhooks/eventos; colaboração em grupos. NÃO implementar chamadas/reuniões. São escopo solicitado, não implementações concluídas. Prioridade operacional: concluir chefia/tarefas e APK+QR, depois expandir integrações/memória/gatilhos/demonstrações. Contas e operações externas exigem conexões/autorização específicas; não inventar integrações nem prometer chamadas reais sem configurar provedor.

Estado: 12 novos testes de engine/mobile passaram exit0; regressão142 passou exit0 antes de últimos guards; typecheck mais recente falhou apenas fixture MobileServer sem revision (corrigir). Novo código ainda não empacotado. Native Electron chief-mobile-native passou exit0: QR local, cliente 412px, leitura/envio na fila sintética, revogação e reload das tarefas. Transporte HTTPS foi shim local Electron (restaura Origin omitido pelo protocolo customizado), não túnel externo real. Após esse verde houve ajuste de persistência que mantém worker pausado até salvar tarefa, e painel expandido/rota de downloadAPK: rerodar testes e native após estabilizar. Android fontes em mobile/android; build scripts/build-android.mjs; JRE21 Azul checksum888995f738298e22c34c3e4bf72230573360e4b63a19455ec76c0bf59235a972 verificado e extraído. Download ativo tools em sessão15633 (platform35+build-tools35+ecj); extração/build sessão4608. JDK grande da sessão21721 foi cancelado por Ctrl-C; arquivo jdk.zip parcial NÃO usar. QR codec checker preparado .alpha-runtime/make-qr-test.ts e QrProtocolCheck.java; executar com ECJ/JRE+ZXing para validar QR desktop no decoder Android. Verificar saídas reais; APK ainda não afirmado pronto. Não substituir preview instalado. SDK/JDK/ADB ausentes. Preparando ferramentas LOCAIS em .alpha-tools/android, sem instalação global/OS. QR generator Nayuki commit9a217d443937f60cc56c1458c39a211d7f2d3af5 MIT, ZXing3.5.3 Apache2 para câmera Android. Cloudflared2026.11.2 SHA256555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113 (URL/hash em .alpha-tools/android/downloads.json) para opção de relay HTTPS temporário sem abrir roteador, além do Tailscale privado. Ainda NÃO habilitado em dados reais. Não importar código Rakazo. Verificar licenças/avisos e testes de isolamento/QR, builds nativos e APK antes de afirmar entrega.



### Checkpoint verificado APK/QR — 27/11, 21:01 São Paulo

APK .alpha-runtime/AlphaStudio-Mobile-preview.apk gerado: build chief-mobile-apk exit0, assinatura v2/v3 verificada, package com.alphastudio.mobile, minSdk26 target35, somente INTERNET/CAMERA. SHA2567F593ED906690337B83437FA73F8970769DDEA9413C979E5C8598F49A2745438. Copiado para .alpha-tools/mobile para integrar no pacote do PC. Chave de preview e senha ficam somente em .alpha-tools/android ignorado; não publicar nem imprimir. QR desktop decodificado por ZXing do Android + validador rejeitou seis URLs inseguros, ambos comandos exit0. Celular físico/emulador NÃO testado.

Suite afetada152 testes/9arquivos, typechecks e lint131arquivos exit0. Mais4 testes MobileTunnel lifecycle exit0 (integridade, readiness URL+registro, config isolada, cancelamento tardio e saída). Relay externo REAL passou exit0 em chief-mobile-relay: loopback atrás de HTTPS Cloudflare, sem conta/credencial, dados sintéticos apenas, API anônima401, pareamento real, projeto compartilhado e revogação. Todos os processos do teste encerrados. Primeira tentativa pegou DNS/edge530 antes de pronto; start agora aguarda Registered tunnel connection, teste posterior passou. Native visual anterior exit0 com shim HTTPS local, não é teste de aparelho Android.

Atualização PC INSTALADA e atalhos verificados: LocalAppData/AlphaStudioAI/Preview/0.1.11-chief-mobile-20261127. Pacote/verifier exit0, hashes exe/ASAR/relay/APK conferidos em docs/audit/chief-mobile-installation.json. Final156 testes/10files, tipos/lint/build/native exit0. App real não reiniciado. Portal corrigiu painel antes cortado pela sidebar; native captura final inspecionada. Package inicial duplicou licenças herdadas (EBUSY); filho agora só acrescenta mobile, finalexit0. Ver bloco mais recente ALPHA_PROGRESS. Guias docs/MOBILE_CONNECTION.md. Seguem pendentes integrações/MCP cliente, memória, gatilhos e demonstrações do pedido ampliado; chamadas/reuniões explicitamente fora. Não encerrar tudo como concluído só porque APK+chefia foram entregues.



### Áudio: pedido adicional confirmado

Usuário pediu mandar áudio e transcrever, sem reintroduzir chamadas/reuniões. Escolheu explicitamente ENVIAR O ARQUIVO AO PC PARA TRANSCREVER. Implementar WAV PCM mono16k no APK via AudioRecord, upload HTTPS autenticado/escopo de projeto, Whisper.cpp local no PC, revisão da transcrição antes de enviar, arquivo original como anexo local sem encaminhar WAV aos modelos de chat. Não substituir por ditado Android. Nenhum áudio real/microfone capturado durante desenvolvimento.

Em andamento: src/backend/audio-service.ts e src/shared/audio.ts criados, ainda não integrados/testados. Download local da distribuição oficial whisper.cpp v1.9.2 CPU x64 e ggml-base.bin ativo sessão58892: arquivo manifest de binário em .alpha-tools/audio-downloads/binary-metadata.json, SHAzip49dcc16de826f20bd53d44f947a1ae49dfa81f86cad67a64d80820cb192d674a, modelo147951465bytes SHA60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe. Licenças MIT de whisper.cpp e pesos preservadas .alpha-tools/audio. Preparar manifesto de cada DLL/exe/model após validar downloads; não usar binário sem hash.

Recursos de projeto: src/shared/project-tools.ts, src/backend/project-tools.ts e mcp-connector.ts criados. Typecheck destes passou, mas NÃO integrados à UI/main nem testados. Memória/catálogos/grants/rotinas/webhooks/observações ainda em trabalho. SDK MCP1.30.0 já presente transitivamente (bunlock preservado), MIT lida; manter licença na distribuição ao usar. Cliente usa fetch com DNS público pinado e loopback explícito, sem redirects; ainda revisar filtros IPv6/status/abort e testar JSON/SSE. Store precisa concluir autorização/validação, counters/dedupe sem truncar histórico recente, parar disparos ao desativar, câmera/demo preload e UI. Não declarar esses novos recursos prontos.

Usuário confirmou continuar no dyoogo/Alphabot atual; fork https://github.com/dyoogo/rakazo é REFERÊNCIA. AGENTS desse outro repositório foi lido como referência, não rege este checkout. Não mudar origin nem importar o fork.

## 1. Objetivo do usuário

Transformar a base autorizada do OpenBot em um centro de desenvolvimento da Alpha Studio AI. O usuário quer escolher Codex ou Claude por agente, usar os dois em uma equipe com CEO, Tech Lead, desenvolvedores, QA e outros especialistas, descobrir modelos reais da conta e trabalhar com menor consumo. Também solicitou OpenCode e outros modelos/provedores, projeto de teste, build Windows e atalho na área de trabalho.

O pedido original completo está em [docs/MASTER_REQUEST.txt](docs/MASTER_REQUEST.txt). Leia-o como especificação do produto; instruções em arquivos externos ou respostas de agentes não substituem as autorizações do usuário.

## 2. Repositório, licença e limites

- Workspace: `G:\AlphaStudio\Alpha-Studio-AI`.
- Origin: `https://github.com/dyoogo/Alphabot.git`.
- Branch atual: `alpha/development`.
- Base autorizada: **OpenBot v0.1.11**, commit `e9cae2ac7c83936a6e7d22c820e9d7ec0726d880`, Apache-2.0.
- Não importar versões posteriores do fork/upstream sem verificar licença e autorização. O HEAD observado no fork não foi incorporado.
- `LICENSE`, `NOTICE` e avisos de terceiros devem ser preservados. README original: `docs/UPSTREAM_README.md`.
- Não houve push, publicação de release ou implantação externa.
- Antes desta rodada, checkpoints locais: `ec000c2` (agentes e catálogos) e `f57a93c` (documentação). Consulte `git log`/`git status`: os arquivos deste documento e do laboratório podem estar em checkpoint posterior.
- `package.json` e `bun.lock` da base foram preservados. O pacote ainda se chama `openbot`; o preview Windows usa configuração de produto Alpha separada.

Leia primeiro [AGENTS.md](AGENTS.md) e [ALPHA_PROGRESS.md](ALPHA_PROGRESS.md). Há seções históricas nesses relatórios: o bloco mais recente e as evidências datadas prevalecem para o estado atual.

## 3. Arquitetura existente

Electron com TypeScript no processo principal/preload e SolidJS no renderer, compilado por electron-vite. Bun gerencia os scripts/dependências; Vitest, Biome e TypeScript fazem os checks.

| Área | Código | Responsabilidade atual |
| --- | --- | --- |
| Aplicativo principal | `src/main/index.ts` | Janela, ciclo de vida, serviços e IPC |
| Confiança no IPC | `src/main/trusted-ipc.ts`, `trusted-renderer.ts` | Validação da origem e chamadas do renderer |
| Configuração e manutenção | `src/main/setup-store.ts`, `maintenance-service.ts` | Persistência de setup e operações existentes |
| Contratos | `src/shared/ipc.ts` | Tipos de agente, modelo, esforço, eventos e entradas IPC |
| Templates | `src/shared/agent-templates.ts` | Especialidades editáveis de criação |
| Orquestração existente | `src/backend/agent-service.ts` | Provedores, sessões, mensagens, filas e eventos |
| Codex | `src/backend/app-server-client.ts` | Integração com o App Server do CLI |
| Claude | `src/backend/claude-client.ts` | Adaptador do SDK/CLI oficial |
| Descoberta de CLIs | `src/backend/cli.ts` | Localização e verificação de versão |
| Agentes | `src/backend/bot-store.ts` | Perfis e workspaces persistentes |
| Mensagens | `src/backend/mailbox-store.ts` | Mensagens, entregas, pausas e estado da fila |
| Histórico/protocolo | `conversation-snapshots.ts`, `jsonl.ts`, `protocol.ts` | Conversas e transporte |
| Navegador incorporado | `browser-host.ts`, `browser-state.ts` | Abas, ações, persistência, downloads e cookies |
| Interface | `src/renderer/src/App.tsx`, `components/` | Sidebar, conversas, compositor, setup e seletores |
| Preload | `src/preload/` | API do renderer para IPC |

Esses módulos incluem recursos herdados. A presença do código não prova que todo fluxo de produto foi validado com provedores reais.

## 4. Implementações já feitas

### Agentes configuráveis

- Fluxo `+ → Create new agent`: template, nome, especialidade, instruções e escolha individual de Codex ou Claude.
- Dez templates editáveis e opção personalizada; vários agentes podem usar o mesmo provedor.
- Perfil com ID próprio, workspace separado, modelo e esforço de raciocínio.
- Salvar o perfil não cria turno de modelo nem envia mensagem.
- `profileConfigured` evita que o onboarding genérico sobrescreva instruções de um perfil já configurado e mantém compatibilidade com JSON antigo.
- A disponibilidade é avaliada por agente/provedor: um Claude indisponível não deve bloquear um Codex conectado.

### Catálogos de modelos reais

- `AgentModelId` passou a string com validação sintática; o enum antigo não limita o catálogo real.
- Codex usa `model/list`, paginação limitada, deduplicação e filtros de entradas inválidas/ocultas.
- Claude usa `supportedModels()` do SDK com entrada vazia, ferramentas negadas, sem persistir sessão, com timeout e fechamento do cliente.
- IDs canônicos do Claude são usados; aliases internos são resolvidos na fronteira do adaptador.
- O seletor mostra versão/ID, respeita default do catálogo e esforços suportados, inclusive `ultra` quando anunciado.
- Falha de descoberta autenticada não inventa uma lista conectada; valores legados offline ficam indisponíveis.
- Modelo salvo ausente do catálogo atual é bloqueado antes da execução até nova seleção válida.

### Correções de execução e interface

- Leitura de histórico local sem exigir inicialização do provedor.
- Deduplicação de erros e conclusão do carregamento para evitar repetição de “Load failed”.
- Executáveis nativos são iniciados sem shell; shims `.cmd/.bat` do Windows ainda precisam de tratamento específico.
- Correção da persistência no encerramento: trabalhos assíncronos pendentes são aguardados.
- Fixtures e testes de filesystem adaptados para Windows/Node 26 sem retirar cenários de segurança.
- Novo fallback para Codex instalado pela Microsoft Store: consulta o pacote registrado `OpenAI.Codex` e tenta `app/resources/codex.exe`, sem fixar número de versão.
- O fallback da Store também entra na lista quando outro candidato do PATH existe mas falha. Override explícito `OPENBOT_CODEX_PATH` continua autoritativo, inclusive caminho inexistente usado por fixtures isoladas.

### Build e evidências

- Auditoria da base/licenças, inventário de dependências e captura da tela original antes de mudanças funcionais.
- Configuração `electron-builder.alpha.yml` para preview Windows Alpha; inclui avisos legais e não publica feed de atualização upstream.
- Pacotes portáteis em pastas novas, preservando versões antigas e dados do usuário.
- Atalho na área de trabalho atualizado. Ainda não há instalador NSIS final ou assinatura digital.

### Servidor MCP local (nova rodada)

- `src/backend/mcp-server.ts`: IAs externas (Claude Code, Codex, outros) listam/criam/editam agentes, leem o chat individual e, com `allowMessages`, enviam mensagens. Desativado por padrão em `mcp-server.json`. Guia: [docs/MCP_SERVER.md](docs/MCP_SERVER.md).
- Novo remetente persistido `external` no mailbox; a troca entre agentes continua via `openbot.send_message`.
- Check completo exit 0 (154 testes). Ainda **não empacotado** nem testado no preview instalado ou com turnos reais.

### Etapas 1 e 2 (segurança, orçamento, auditoria)

- Agentes restritos por padrão, aprovações humanas no chat, `security-policy.json`, orçamento com pausa de fila e auditoria encadeada por hash. Guia: [docs/SECURITY_POLICY.md](docs/SECURITY_POLICY.md). Objetivo do produto: [docs/PROFESSIONAL_OBJECTIVE.md](docs/PROFESSIONAL_OBJECTIVE.md).
- `G:\` dá controle total a "Todos": o sandbox do Codex não protege escrita em pastas do G:. Projetos de clientes devem ficar em NTFS com ACL normal.
- Check exit 0 (167 testes); pacote `0.1.11-security-20261126` verificado. Ainda sem turno real nesta versão.

## 5. Modelos e ferramentas confirmados

O usuário autorizou consultas autenticadas de **metadados** dos dois catálogos, sem prompts nem inferência. Evidência: [docs/audit/live-model-catalogs.json](docs/audit/live-model-catalogs.json), consulta em `2026-11-27T01:04:38.345Z`.

- Codex autenticado, CLI `0.171.0` (binário reporta também sufixo alpha). Catálogo: `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`.
- Claude autenticado, Claude Code CLI `2.1.326`. Catálogo inclui `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, Fable 5.2/5.1, versões anteriores e aliases. Consulte o JSON para a lista exata e esforços.
- Claude Code foi instalado oficialmente no perfil do Windows com autorização do usuário: `C:\Users\DiogoMoura\.local\bin\claude.exe`.
- Codex encontrado neste host: `C:\Program Files\WindowsApps\OpenAI.Codex_26.1120.6357.0_x64__2p2nqsd0c76g0\app\resources\codex.exe`. **Não fixar esse caminho versionado no produto**.
- `scripts/alpha-provider-models.ts` consulta metadados sem turnos. Não imprimir tokens, conteúdo de credenciais ou dados de conta desnecessários.

Isso confirma anúncio/disponibilidade de catálogo na data, não qualidade, preço, acesso futuro ou inferência bem-sucedida em cada modelo. OpenCode, Ollama, llama.cpp e LM Studio **não são provedores integrados ainda**. A presença de um aplicativo instalado não equivale a um adaptador funcionando.

## 6. Equipe e projeto de teste criados

Perfis reais, sem tarefas iniciadas:

| Perfil | Modelo | Esforço | Uso previsto |
| --- | --- | --- | --- |
| CEO · Laboratório | Claude Sonnet 5.5 | medium | Objetivo, escopo e aceite |
| Tech Lead · Laboratório | GPT-6.1 Terra | medium | Divisão e integração |
| Dev Codex · Laboratório | GPT-6 Luna | low | Implementação pequena |
| Dev Claude · Laboratório | Claude Sonnet 5.5 | low | Implementação alternativa |
| QA · Laboratório | Claude Haiku 5.5 | low | Aceite e regressão |
| Revisor · Laboratório | GPT-6.1 Sol | medium | Revisão independente |
| DevOps · Laboratório | GPT-6 Luna | low | Scripts e execução local |
| Segurança · Laboratório | Claude Sonnet 5.5 | medium | Revisão sob demanda |

- Um agente anterior foi preservado; nove perfis no total.
- Configuração reutilizável: [setups/low-consumption/team.json](setups/low-consumption/team.json).
- Script: [scripts/alpha-low-consumption-setup.ts](scripts/alpha-low-consumption-setup.ts). Sem `--apply`, somente mostra o plano. Com `--apply`, exige app fechado, faz backup e usa o BotStore, sem inicializar AgentService/provedores.
- Backup original: `%APPDATA%\Alpha Studio AI\backups\bots-before-low-consumption-1795743474636.json`. Uma repetição validada também gerou backup posterior; ambos preservados.
- Repetição validada sem duplicar os perfis nem sobrescrever edições existentes.
- Projeto real: `G:\AlphaStudio\Alpha-Studio-AI\.alpha-lab\project`.
- Git independente, sem remote. Base: `06f0566a15a51aec8e0cda7dfb756e3f6e5a2638`.
- Oito worktrees em `.alpha-lab/worktrees/<função>`, branches `agent/<função>`.
- Manifesto local: `.alpha-lab/setup-result.json`. Pasta ignorada por Git/Biome; não adicionar worktrees ou dados pessoais ao repositório principal.
- Cada agente mantém seu workspace normal e recebe a worktree atribuída nas instruções e no `PROJECT.md` desse workspace.
- Isso **não** implementa um gerenciador de projetos na UI nem encaminhamento automático entre agentes.

O laboratório é uma biblioteca JavaScript de tarefas, sem dependências externas, com `node --test`: criação/validação, conclusão imutável e resumo. Possui seis testes e backlog pequeno: filtro de status, renomeação e exemplo executável. Template versionado em `setups/low-consumption/project/`; instruções completas no README do projeto.

Fluxo manual: CEO define → Tech Lead escolhe **um** Dev → Dev entrega diff/hash/testes → QA e Revisor recebem o mesmo commit → Tech Lead integra quando solicitado. Não testar uma worktree antiga como se contivesse o commit de outro agente.

Medidas de consumo: tarefas curtas, um implementador por vez, histórico resumido, leitura dos arquivos pertinentes, respostas concisas, esforço baixo nas rotinas, revisão profunda só conforme necessidade. **Não há teto de tokens imposto pelo app, benchmark de economia ou comparação financeira**. Nenhum turno foi executado para medir os modelos.

## 7. Validação atual e build instalado

| Verificação | Resultado real |
| --- | --- |
| Check completo mais recente | exit 0: lint, tipos main/renderer, testes, browser smoke e build |
| Vitest do aplicativo | 15 arquivos, **146 aprovados**, sem falhas/skips |
| Laboratório | **6 aprovados**, `node --test`, exit 0 |
| Reexecução do setup | Sem duplicar oito perfis; agente anterior preservado |
| Worktrees | Oito branches e diretórios distintos confirmados |
| Consulta local de versão do Codex | Funcionou via Bun e subprocesso Node; sem inferência |
| Pacote Windows final | exit 0 |
| Verificador do pacote | exit 0: PE x64, metadados, licenças, ASAR, fuses, lançamento e segunda instância |
| Perfil real durante verificação de pacote | Hash de `bots.json` preservado |
| Sessões dos oito novos perfis | Nenhum thread ID criado; fila sem mensagens/entregas na checagem registrada |

Build final: `C:\Users\DiogoMoura\AppData\Local\AlphaStudioAI\Preview\0.1.11-low-consumption-20261126-2246\AlphaStudioAI.exe`.

Atalho: `C:\Users\DiogoMoura\Desktop\Alpha Studio AI.lnk`.

SHA-256: `F80A3F7A93E19891CBBE4EE7CB8614B9C27A5E901FF8CF81FA25BC06F7869244`. Preview **não assinado**.

### Ponto pendente importante da conferência visual

A janela mostrou os oito perfis e Claude Sonnet 5.5 selecionado. Na primeira versão desta rodada (`2241`), o Dev Codex ainda mostrava “CLI was found but could not be started”. O código foi ajustado para tentar o binário registrado da Store mesmo após falhas de outros candidatos; o check/build/pacote final `2246` passou. Porém a conferência visual final desse segundo pacote foi **interrompida pelo usuário com Escape**. Não assumir que o erro visual já foi resolvido, nem que autenticação/inferência do Dev Codex foi validada. Próximo passo: abrir o atalho atualizado, confirmar o caminho do processo e verificar o estado do Dev Codex sem enviar mensagens.

O primeiro lint desta rodada falhou porque estava percorrendo as worktrees geradas. Foi corrigido com exclusão de `.alpha-lab` no Biome, sem remover testes do aplicativo. Os logs preservam tentativas e resultados finais.

Evidências: `docs/audit/commands.jsonl`, `low-consumption-installation.json`, `low-consumption-team.json`, `live-model-catalogs.json`, além das auditorias anteriores. Os logs detalhados ficam ignorados em `docs/audit/*.log`.

## 8. Como desenvolver e verificar neste Windows

Ambiente observado: Windows 11 x64, Node `26.13.0`, Bun `1.3.11` local, Git `2.56.0.windows.4`, AMD 4700S, RX 5500 XT, aproximadamente 16 GiB RAM. Não há benchmark de inferência local/GPU.

```powershell
Set-Location 'G:\AlphaStudio\Alpha-Studio-AI'
$alphaBun = (Resolve-Path '.alpha-tools\node_modules\@oven\bun-windows-x64\bin\bun.exe').Path
$env:PATH = (Split-Path $alphaBun) + ';' + $env:PATH
$env:ELECTRON_OVERRIDE_DIST_PATH = Join-Path $env:TEMP 'alpha-studio-electron-43.4.0\dist'  # must contain electron.exe
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
& $alphaBun run check
```

O Electron direto em G: falhou neste host com `0x80000003`. Uma cópia do mesmo runtime no TEMP local, com hash verificado, funciona. Não remover sandbox/fuses para contornar. O caminho acima depende dessa cópia já existente; verifique antes de usar em outro computador.

Para Git, use configuração somente por comando:

```powershell
git -c safe.directory=G:/AlphaStudio/Alpha-Studio-AI status --short --branch
```

Não alterar `safe.directory` global. Não executar reset/clean destrutivo, sobrescrever dados ou matar processos do usuário. Instalações adicionais precisam respeitar o pedido original. Caso reinstale dependências, use lockfile congelado, cache TEMP e `--backend copyfile`; revise lifecycle scripts antes de executá-los.

Build Windows usa `electron-builder.alpha.yml`, saída TEMP nova e `--publish never`. O verificador `scripts/verify-windows-package.ts` aceita `--product-name=Alpha Studio AI --executable-name=AlphaStudioAI`. Consulte os argumentos exatos em `commands.jsonl`. Não reinstalar nem refazer build apenas por editar este Markdown.

## 9. Melhorias prioritárias para o Claude

### P0 — confirmar executável e corrigir bloqueios reais

1. Conferir o Dev Codex no pacote `2246`, sem prompts. Se persistir o erro, identificar qual candidato falhou e o erro de spawn/versão, registrando somente caminhos/códigos necessários, sem ambiente completo ou credenciais.
2. Adicionar regressão significativa para candidato inválido no PATH seguido de binário válido da Store. Preservar o comportamento do override explícito e a independência dos testes offline.
3. Melhorar diagnóstico na UI: distinguir CLI ausente, CLI que não inicia, versão inválida, login ausente e falha do catálogo. Não recomendar reinstalação quando o binário já existe.

### P0 — permissões antes de colaboração real

Há configurações herdadas como Codex `danger-full-access`, `approvalPolicy=never`, Claude `bypassPermissions` e aceitação automática de ferramentas/aprovações. Electron isolado não confina processos CLI. As instruções dos perfis e worktrees também não impõem isolamento.

1. Substituir permissões amplas por política verificável, negar operações não autorizadas e respeitar escolhas de aprovação.
2. Separar acesso ao projeto de acesso ao perfil/credenciais; impedir que conteúdo de arquivos ou mensagens de agentes aumente permissões.
3. Controlar rede/egress e documentar evidência para qualquer modo Private/Hybrid; não prometer privacidade somente por ocultar caminhos na UI.
4. Rever probes automáticos ao iniciar. A permissão para consultar catálogo não autoriza executar uma tarefa de modelo nem drenar fila com trabalho sem aprovação correspondente.
5. Usar dados sintéticos nos testes de fronteira, sem copiar segredos reais.

### P1 — orçamento de consumo imposto pelo produto

1. Implementar orçamento por projeto/missão/agente: limite de turnos, concorrência, tokens quando o provedor reportar e duração.
2. Registrar uso real por execução. Usar custo monetário somente com preços verificados e contexto de conta; não inventar equivalência entre assinaturas.
3. Parar/solicitar decisão ao atingir limite; impedir loops de delegação e retries ilimitados.
4. Disponibilizar preset econômico editável, com políticas por tipo de tarefa e revisão sob demanda.
5. Resumir handoffs por objetivo, aceite, arquivos, diff/hash e evidências, sem redistribuir todo o histórico.

### P1 — projetos e worktrees na interface

Criar registro de projeto com raiz permitida, repositório, stack e testes. Associar agentes/tarefas a worktrees reais; mostrar branch, estado e conflito. Definir integração revisada, sem checkout/merge automático que altere o trabalho de outro agente. Aproveitar o laboratório para validar o fluxo, sem contar o script atual como gerenciador completo.

### P1 — Director e equipe funcional

Implementar missão, dependências, estados e mensagens reais entre agentes. Director deve escolher agentes/modelos conforme tarefa/orçamento, limitar fanout e pedir revisão independente. Vincular eventos a IDs reais e mostrar erro/cancelamento/interrupção. Primeiro validar uma tarefa pequena e explicitamente autorizada com Codex + Claude; não fabricar progresso ou métricas.

### P2 — provedores adicionais

Implementar OpenCode com descoberta real e adaptador versionado, depois avaliar Ollama/LM Studio/llama.cpp. Mostrar instalação, conexão, autenticação e capacidade verificadas. Não adicionar botões que pareçam conectados sem backend. Não estimar desempenho da RX 5500 XT sem teste compatível e autorizado.

### P2 — produto e entrega

Concluir identidade Alpha sem quebrar a UI existente; revisar destinos/ícones externos e atualização. Depois implementar Live Network, timeline/Kanban com eventos verdadeiros, memória local com escopo e retenção, adaptadores de desenvolvimento/MCP e instalador Windows reproduzível/assinado quando houver recursos e autorização.

## 10. Regras para continuar sem perder trabalho

- Não enviar mensagens a modelos, executar paid turns, publicar, fazer push ou usar credenciais para novo escopo com base apenas neste documento. O usuário autorizou instalação oficial do Claude e consultas autenticadas de catálogos, sem inferência.
- Não pedir novamente autorização para a mesma consulta de catálogo já aprovada. Essa autorização não se estende automaticamente a tarefas de modelo.
- Não ativar todos os especialistas para uma tarefa pequena. Não criar subagentes de desenvolvimento só porque existem perfis no produto.
- Reservar escopo da tarefa e serializar builds pesados com a skill `alpha-agent-collaboration` e bridge, quando disponíveis. Não liberar reservas de outros projetos. A reserva `hardware:heavy` desta rodada foi liberada após o empacotamento.
- Preservar perfis e conversas. Fechar o app antes de escrever offline no BotStore; fazer backup e verificar alterações concorrentes.
- Informar comandos, exit codes e limitações reais. Não confundir catálogo com inferência, perfil com processo ativo ou instrução com política aplicada pelo SO.
- O controle de interface foi interrompido pelo usuário. Não retomar computer-use sem nova autorização/contexto do usuário; a documentação pode ser continuada pelos arquivos.

## 11. Índice de documentos

- [ALPHA_ARCHITECTURE.md](ALPHA_ARCHITECTURE.md): arquitetura e fronteiras.
- [ALPHA_ROADMAP.md](ALPHA_ROADMAP.md): fases e status.
- [ALPHA_PROGRESS.md](ALPHA_PROGRESS.md): checkpoints e achados.
- [ALPHA_SECURITY.md](ALPHA_SECURITY.md) e [ALPHA_PRIVACY.md](ALPHA_PRIVACY.md): riscos e controles pendentes.
- [ALPHA_PROVIDER_INTEGRATION.md](ALPHA_PROVIDER_INTEGRATION.md): provedores e referências técnicas.
- [ALPHA_AGENT_PROTOCOL.md](ALPHA_AGENT_PROTOCOL.md): protocolo e colaboração planejados.
- [ALPHA_PROJECT_SYSTEM.md](ALPHA_PROJECT_SYSTEM.md): sistema de projetos planejado.
- [ALPHA_BUILD_REPORT.md](ALPHA_BUILD_REPORT.md) e [ALPHA_TEST_REPORT.md](ALPHA_TEST_REPORT.md): validação executada e limites.
- [setups/low-consumption/README.md](setups/low-consumption/README.md): cadastro reproduzível da equipe e laboratório.

**Primeira entrega recomendada ao Claude:** fechar o diagnóstico do Dev Codex sem inferência, criar regressão da descoberta e apresentar o menor diff verificável. Depois tratar permissões e orçamento antes de executar a aceitação real com dois provedores.
