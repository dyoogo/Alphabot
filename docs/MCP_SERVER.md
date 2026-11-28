# Servidor MCP local do Alpha Studio AI

Permite que uma IA externa (Claude Code, Codex ou outro cliente MCP) gerencie os agentes do app em execução: listar, criar, editar instruções, ler o chat individual de cada agente e, se você permitir, enviar mensagens.

Código: `src/backend/mcp-server.ts`. Testes: `src/backend/mcp-server.test.ts`.

## Como funciona

- Transporte MCP **Streamable HTTP** (respostas JSON), em `http://127.0.0.1:<porta>/mcp`. Só escuta no loopback.
- Exige `Authorization: Bearer <token>`. Requisições com cabeçalho `Origin` (navegadores) ou `Host` diferente de localhost são recusadas.
- Cada agente continua com **chat, thread e workspace próprios**. Mensagens vindas do MCP entram no chat do agente com remetente `external` (nome do cliente) e são apresentadas ao modelo como entrada não confiável, que não muda instruções nem permissões.
- Os agentes já conversam entre si pela ferramenta interna `openbot.send_message` (fila e respostas no mailbox). Para fazer dois agentes conversarem pelo MCP, envie a um deles uma mensagem pedindo para contatar o outro.

## Ferramentas

| Ferramenta | Efeito | Inicia turno de modelo? |
| --- | --- | --- |
| `alpha_list_agents` | Lista agentes, modelo, instruções e fila | Não |
| `alpha_list_models` | Modelos descobertos nas contas Codex/Claude | Não |
| `alpha_create_agent` | Cria agente (nome, função, instruções, provedor, modelo, esforço) | Não |
| `alpha_update_agent` | Edita nome, função, instruções, modelo ou esforço | Não |
| `alpha_read_conversation` | Lê as últimas N mensagens do chat de um agente | Não |
| `alpha_send_message` | Enfileira mensagem no chat de um agente | **Sim** — consome a conta do provedor |

Não há ferramenta de exclusão de agentes. `alpha_send_message` fica bloqueada até `allowMessages: true` e tem limite por minuto (`messagesPerMinute`, padrão 6).

## Ativar

1. Abra o app uma vez. Ele cria `mcp-server.json` na pasta de dados (`%APPDATA%\Alpha Studio AI\` no preview Windows) com um token aleatório e `enabled: false`.
2. Feche o app e edite o arquivo:

```json
{
  "version": 1,
  "enabled": true,
  "port": 47821,
  "allowMessages": false,
  "messagesPerMinute": 6,
  "token": "<gerado automaticamente>"
}
```

3. Abra o app de novo. Mude `allowMessages` para `true` só quando quiser que a IA externa dispare tarefas reais.

**Atenção:** os agentes ainda usam as permissões amplas herdadas (Codex `danger-full-access`, Claude `bypassPermissions`). Uma mensagem enviada por MCP roda com essas permissões no workspace do agente. Trate o token como senha e ative `allowMessages` apenas para clientes confiáveis, até a revisão de permissões (P0 do handoff) ser concluída.

## Conectar

Claude Code:

```bash
claude mcp add --transport http alpha-studio http://127.0.0.1:47821/mcp --header "Authorization: Bearer <token>"
```

Codex (`~/.codex/config.toml`), com o token na variável `ALPHA_STUDIO_MCP_TOKEN`:

```toml
[mcp_servers.alpha-studio]
url = "http://127.0.0.1:47821/mcp"
bearer_token_env_var = "ALPHA_STUDIO_MCP_TOKEN"
```

Outros clientes: qualquer cliente MCP com suporte a Streamable HTTP e cabeçalho de autorização.

## Limites atuais

- Sem UI para ativar/copiar o token; a configuração é pelo arquivo.
- Sem SSE/notificações do servidor: o cliente consulta `alpha_read_conversation` para ver respostas.
- Validado com o cliente oficial `@modelcontextprotocol/sdk` 1.30.0 contra backend sintético; ainda não validado no pacote Windows instalado nem com turnos reais.
