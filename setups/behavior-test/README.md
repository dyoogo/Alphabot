
## Como rodar

Use o Bun local a partir da raiz do repositório (`.\.alpha-tools\node_modules\@oven\bun-windows-x64\bin\bun.exe`).

1. **Cadastrar (app fechado, sem gastar turnos):** `bun scripts/alpha-low-consumption-setup.ts --setup=behavior-test --apply`. Isso cria `.alpha-lab/behavior-test/project` (Git local sem remote), três worktrees `agent/<função>` e três perfis: Coordenador (Claude Sonnet 5.5), Dev (GPT-6 Luna) e QA (Claude Haiku 5.5), todos com esforço baixo. Faz backup de `bots.json` e não toca nos agentes que já existem.
2. **Ligar o MCP:** em `%APPDATA%\Alpha Studio AI\mcp-server.json`, defina `enabled: true` e reabra o app. A observação só faz leituras.
3. **Observar (sem custo):** `bun scripts/alpha-behavior-observer.ts --run-tests` mostra mensagens por agente, troca entre agentes, commits, `node --test` em cada worktree e se os hashes citados existem de verdade. O relatório fica em `.alpha-lab/behavior-test/observations/`.
4. **Iniciar (gasta uso real):** com `allowMessages: true`, `bun scripts/alpha-behavior-observer.ts --kickoff` envia a missão ao Coordenador. Outra opção é colar o conteúdo de `MISSION.md` no chat do Coordenador pelo app. Depois, repita o passo 3 algumas vezes para acompanhar.

Os agentes rodam com as permissões amplas herdadas do provedor. As instruções pedem que fiquem na própria worktree, mas isso não é um sandbox.
