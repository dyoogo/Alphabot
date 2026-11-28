# Equipe e laboratório de baixo consumo

Perfis reais para CEO, Tech Lead, Dev Codex, Dev Claude, QA, Revisor, DevOps e Segurança. Configuração em `team.json`; os IDs e esforços foram conferidos no catálogo autenticado registrado em `docs/audit/live-model-catalogs.json`. Não é uma classificação de preço ou benchmark de modelos.

Com o Alpha Studio AI fechado, execute com o Bun local:

```powershell
.\.alpha-tools\node_modules\@oven\bun-windows-x64\bin\bun.exe scripts/alpha-low-consumption-setup.ts
.\.alpha-tools\node_modules\@oven\bun-windows-x64\bin\bun.exe scripts/alpha-low-consumption-setup.ts --apply
```

A primeira chamada apenas exibe o plano. A segunda cria `.alpha-lab/project`, um repositório Git independente sem remote e oito worktrees em `.alpha-lab/worktrees`. Cadastra os perfis pelo BotStore existente, preserva os agentes anteriores e salva backup de `bots.json` no perfil do aplicativo. O manifesto local contém caminhos e IDs, fica ignorado pelo Git e permite repetir o setup sem duplicar perfis. Colisões de nomes e agentes removidos exigem revisão manual; não são sobrescritos.

Abra o atalho do Alpha Studio AI depois do cadastro. Os perfis aparecem na lista de agentes; cada um aponta para sua worktree nas instruções e em `PROJECT.md` de seu workspace. O laboratório ainda não aparece em um gerenciador de projetos: essa integração e a delegação automática não estão implementadas. Nenhuma mensagem, turno ou chamada de inferência é enviada pelo setup.

Execute `node --test` em `.alpha-lab/project` para conferir a base. O README do laboratório contém o backlog e o fluxo manual. Escolha um Dev por tarefa, encaminhe apenas objetivo/aceite/diff/hash, e use QA e revisão após a implementação. Os demais ficam sem tarefa até serem solicitados. Modelos podem ser alterados nas configurações do agente conforme disponibilidade da conta.

Limites de palavras e esforço baixo são medidas de uso, não cotas técnicas de tokens, garantia de economia financeira ou sandbox. O setup não corrige as permissões amplas herdadas dos provedores. Não há teste de inferência nem colaboração automática validada.
