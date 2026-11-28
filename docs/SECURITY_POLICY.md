# Política de segurança, orçamento e auditoria

Etapas 1 e 2 do [objetivo profissional](PROFESSIONAL_OBJECTIVE.md). Código: `src/backend/security-policy.ts`, `execution-governor.ts`, `audit-log.ts`, integrados em `agent-service.ts` e `claude-client.ts`.

## O que mudou

**Todo agente agora é "restrito" por padrão.** Antes, Codex rodava com `danger-full-access` e Claude com `bypassPermissions`, aprovando tudo sozinho.

| Ação do agente | Restrito (padrão) |
| --- | --- |
| Ler/alterar arquivos no próprio workspace, pasta compartilhada e pastas de projeto aprovadas | Liberado |
| Ler/alterar fora dessas pastas | Pede sua aprovação |
| Arquivos sensíveis (`.env`, `.ssh`, chaves, `auth.json`, credenciais do Codex/Claude) | Pede sua aprovação |
| Comandos de terminal no Claude (exceto `git status/diff/log/show`) | Pede sua aprovação |
| Comandos no Codex | Rodam no sandbox do Codex; escrita fora das pastas e rede pedem aprovação |
| Internet (WebFetch, WebSearch, navegador abrir/agir) | Pede sua aprovação |
| Ferramenta desconhecida | Pede sua aprovação |

A aprovação aparece no chat do agente com três opções: **Aprovar uma vez**, **Aprovar nesta sessão** ou **Negar**. Qualquer outra resposta, o tempo limite do turno ou o fechamento do app contam como **Negar**.

Agentes Claude restritos ignoram configurações de usuário/projeto do Claude Code, para que um repositório de cliente não conceda ferramentas a si mesmo.

## Configuração: `%APPDATA%\Alpha Studio AI\security-policy.json`

```json
{
  "version": 1,
  "allowedProjectRoots": ["C:\\Users\\VOCE\\AlphaProjects"],
  "fullAccessBotIds": [],
  "limits": {
    "maxTurnsPerHour": 20,
    "maxTurnsPerDay": 100,
    "maxConcurrentTurns": 3,
    "maxTurnMinutes": 30,
    "maxAgentMessagesPerHour": 30,
    "maxChainDepth": 8,
    "maxFanout": 6
  }
}
```

- `allowedProjectRoots`: as únicas pastas de onde projetos podem ser atribuídos a agentes. Uma IA via MCP só consegue dar ao agente pastas dentro delas (`alpha_update_agent` com `projectRoots`).
- `fullAccessBotIds`: agentes que mantêm o comportamento antigo sem restrições. Vazio por padrão; use só para agentes internos.
- Edite com o app fechado. Arquivo corrompido volta aos padrões restritivos.

## Orçamento

- Limites por agente de turnos por hora e por dia: ao estourar, a fila daquele agente é **pausada** e aparece um erro; você decide se retoma.
- Turnos simultâneos: os excedentes esperam a vez.
- Turno acima de `maxTurnMinutes` é interrompido e a fila pausada.
- Mensagens entre agentes por hora e profundidade de cadeia de respostas limitadas, contra loops de delegação.
- Contadores persistem em `usage-ledger.json` (reabrir o app não zera). Tokens são registrados quando o provedor informa (Codex); não há conversão para dinheiro.

## Auditoria

`%APPDATA%\Alpha Studio AI\audit\audit-AAAA-MM.jsonl`: cada entrada tem o hash da anterior, então edição ou remoção é detectada. Registra início do app, política carregada, criação/edição de agentes, mensagens (só hash e tamanho, não o texto), turnos, ferramentas usadas, aprovações e decisões, comandos e arquivos alterados pelo Codex, bloqueios de orçamento e chamadas MCP.

Pelo MCP: `alpha_read_audit` (com `verify: true` recalcula a cadeia) e `alpha_get_usage` (uso, limites e escopo do agente).

## Modo "Somente coordenar"

Nas configurações do agente, o interruptor **Somente coordenar** faz o app **bloquear** (não apenas perguntar):
- editar ou criar arquivos;
- rodar comandos, exceto `git status`, `git diff`, `git log` e outros de leitura.

O agente continua podendo ler as pastas aprovadas e falar com os colegas. O bloqueio responde ao agente que ele deve delegar com `openbot.send_message`. Vale mesmo se o agente estiver em `fullAccessBotIds`. Uma IA via MCP pode ligar esse modo, mas só você desliga no app.

## Agentes ACP (OpenCode e futuros)

O adaptador ACP (`src/backend/acp-client.ts`) é escrito pela Alpha a partir da especificação aberta do Agent Client Protocol, versão 1. Ele aplica a mesma política:

- **Pedidos de permissão do agente** (`session/request_permission`) passam pela política:
  - leitura e edição nas pastas aprovadas são liberadas;
  - comandos, internet, edição fora das pastas e ferramentas desconhecidas pedem sua aprovação.
- **Leitura e escrita de arquivos** pedidas ao app (`fs/read_text_file`, `fs/write_text_file`) só acontecem depois da política; quem grava é o próprio app.
- **Terminal:** o app não oferece terminal ao agente.
- **Registro e limites:** auditoria, orçamento e tempo limite valem igual.

**Limite importante:** o agente pode usar ferramentas próprias sem perguntar ao app, se a configuração dele permitir. A documentação do OpenCode diz que, por padrão, ele **permite tudo**. Por isso, **um agente OpenCode em modo restrito é recusado** até essa rota ser verificada. Para usar mesmo assim, coloque o id do agente em `fullAccessBotIds`; ele roda como acesso total, sob sua responsabilidade.

## Limites conhecidos (leia antes de usar com clientes)

1. **O drive `G:\` dá controle total a "Todos".** Teste offline com `codex sandbox` neste PC: a rede e a pasta do seu usuário foram bloqueadas, mas **a escrita em outra pasta do `G:` passou**. O sandbox do Codex no Windows usa token restrito e não protege pastas com essa permissão. **Coloque projetos de clientes numa pasta NTFS com permissões normais**, por exemplo `C:\Users\VOCE\AlphaProjects`, ou corrija as permissões do `G:` (mudança no sistema, faça você mesmo).
2. **O Codex pode ler qualquer arquivo** que seu usuário do Windows lê; o sandbox restringe escrita e rede, não leitura.
3. **Claude no Windows não tem sandbox de comandos**: por isso todo comando de terminal pede aprovação. Um comando aprovado roda com as permissões do seu usuário.
4. A pasta compartilhada é comum a todos os agentes; não coloque dados de clientes diferentes nela.
5. Aprovações aparecem uma por vez por agente; uma segunda simultânea do mesmo agente pode ficar sem resposta até o fim do turno (e então é negada).
6. Ainda não validado com turnos reais de modelo neste pacote.
