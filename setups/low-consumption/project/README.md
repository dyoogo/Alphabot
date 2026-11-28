# Alpha Task Lab

Projeto de teste local, sem dependências externas: biblioteca de tarefas com testes nativos do Node. Não requer conta, chave, rede ou modelo para rodar os testes.

Execute `node --test` nesta pasta. O estado inicial contém seis testes. Não há interface gráfica nem serviço remoto.

## Primeira rodada sugerida

1. CEO: escolher a tarefa T1 e confirmar o aceite, sem pedir implementação.
2. Tech Lead: atribuir T1 a **um** Dev, escolhendo Codex ou Claude.
3. Dev: implementar em sua worktree, executar testes e entregar hash do commit local.
4. QA: receber o hash; usar `git show <hash>` e testar a revisão em sua própria branch. Revisor analisa o mesmo diff. Não avaliar a base antiga como se fosse a implementação.
5. Tech Lead: integrar o commit aprovado na base apenas quando solicitado. CEO recebe resumo final.

Os perfis não se comunicam automaticamente. Encaminhe o hash/resumo manualmente. Worktrees compartilham histórico Git, não arquivos de trabalho; não faça checkout na pasta de outro agente. Não há push configurado.

## Backlog pequeno

- T1: adicionar `filterTasks(tasks, status)` aceitando `all`, `pending` e `done`; preservar a entrada; rejeitar status inválido; testar vazio, misto e inválido.
- T2: adicionar `renameTask(tasks, id, title)` com normalização e rejeição de título vazio/ID ausente; preservar a entrada.
- T3: documentar um exemplo de uso executável e confirmar o resultado com os testes.

## Consumo

Uma tarefa, um implementador e uma rodada de QA/revisão. Enviar objetivo + arquivo + aceite + hash, sem histórico inteiro. Sem consultas periódicas, loops ou ativação coletiva. Segurança e DevOps somente conforme a mudança. O limite de palavras é uma orientação, não um teto de tokens imposto pelo app. Os modelos não foram comparados por preço, qualidade ou medição de consumo.
