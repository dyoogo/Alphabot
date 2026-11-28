# Proposta: chefia produtiva, escolha de modelos e uso econômico de skills

Levantamento em 2026-11-27. Este documento é uma proposta; roteamento automático, contratação automática e novas skills não foram ativados. Os avisos de contratação já foram implementados. Após autorização para começar, também foi implementada a primeira etapa do motor de rotinas locais descrita abaixo.

## Implementado: primeira etapa do motor local — 2026-11-27

O aplicativo agora pode executar verificações conhecidas sem usar um modelo para coordenar cada etapa. Esta versão atende projetos com package.json e Bun instalado; não instala dependências, não descobre nem inicia modelos e não expõe execução a agentes/MCP.

Uso: abra Atividade do projeto, escolha Abrir rotinas locais, selecione o Bun instalado e marque as etapas disponíveis (lint, typecheck, test e build). Revisar e executar abre uma confirmação nativa mostrando pasta, executor, comandos e hooks pre/post antes de iniciar. A seleção do Bun fica salva por projeto. Os arquivos e scripts do projeto continuam sendo código local executado com as permissões da conta do usuário, sem sandbox de sistema operacional; a ferramenta não amplia as permissões de agentes. Scripts podem chamar serviços externos, por isso a interface não promete custo zero para comandos arbitrários.

A execução segue a ordem lint → tipos → testes → build, com apenas uma rotina ativa por instância do app e parada na primeira falha. Etapas não executadas são marcadas explicitamente. Timeout de 5 minutos por etapa, cancelamento da árvore de processos e cancelamento durante preparação. Modo de planejamento bloqueia comandos; mudanças na pasta, modo e package.json são conferidas antes de cada etapa. O IPC aceita apenas IDs de etapas e o fingerprint revisado, não comandos/shell/paths enviados pelo renderer. Fechar o painel não cancela a rotina; existe botão próprio para cancelar. Fechar normalmente o app tenta encerrar a rotina.

Histórico persistente (100 execuções recentes no armazenamento, 10 exibidas por projeto), exit codes reais e logs capturados por etapa. A captura limita-se a 2 MiB por etapa e é rotulada quando cortada; o trecho no histórico tem até 4000 caracteres. Artefatos anteriores não são apagados automaticamente. Após reinício, execuções não finalizadas ficam interrompidas e não são reenviadas. Uma interrupção inesperada não comprova que subprocessos órfãos já pararam; o histórico não os declara aprovados ou cancelados.

O objetivo desta etapa é executar procedimentos que já existem. A integração do chefe foi implementada na etapa descrita abaixo. Catálogo de procedimentos/skills, autorização persistente por rotina, consulta de resultados pelo chefe, roteamento de modelos e automação de contratações continuam sendo próximas etapas. As execuções atuais são iniciadas pelo usuário e não fazem contagem fictícia de tokens economizados.

## Implementado: ferramentas do chefe e autorização persistente — 2026-11-27

Em Atividade → Abrir rotinas locais, o usuário seleciona as etapas e o chefe, escolhe o limite horário (padrão 3; entre 1 e 20) e usa Revisar e autorizar chefe. Uma confirmação nativa mostra o escopo. A autorização fica salva por projeto para o ID exato de um chefe do topo, sem conceder shell genérico ou edição a coordenadores. O usuário pode revogar pelo mesmo painel, o que bloqueia novas execuções e cancela a rotina ativa desse chefe. Rotinas iniciadas manualmente pelo usuário permanecem separadas.

Disponível nos adaptadores Codex e Claude. OpenCode/ACP atualmente usa mcpServers vazio e não oferece essas ferramentas; a interface não permite autorizar chefes desse provedor. Atribuir uma skill não cria acesso a um adaptador ou ferramenta ausente. Mudança do chefe ou de seu provedor é conferida no backend.

Ferramentas do agente:
- openbot.run_project_routine: sem argumentos, executa somente a seleção aprovada; não recebe comandos, pastas, scripts extras ou opções de shell.
- openbot.project_routine_result: informa autorização e resultado do projeto; aceita ID da execução e espera local entre 0 e 20 segundos (padrão 20). Isso evita consultas rápidas repetidas. Resultado de outro projeto é recusado.

O início retorna o resultado após esperar localmente até 20 segundos; se ainda estiver executando, o chefe usa a ferramenta de resultado com espera. O app não cria automaticamente outro turno de modelo, mensagem ou nova tentativa ao concluir. O chefe só recebe o retorno dentro da interação em curso. Texto das instruções explica como usar essas ferramentas, preferir a rotina aprovada a delegar comandos conhecidos e tratar a saída como dados não confiáveis.

O retorno ao modelo contém status, timestamps, etapas e códigos de saída, sem os logs de verificações aprovadas. Falhas podem incluir até 600 caracteres de saída não confiável por etapa e erro até 200 caracteres. Logs capturados continuam disponíveis à pessoa na interface. Não há contagem inventada de tokens economizados; uma chamada de ferramenta ainda usa tokens na interação do modelo.

A seleção fica vinculada ao conteúdo de package.json, pasta real e executor. Metadados do executor integram o fingerprint; o SHA-256 do executável aprovado é salvo e conferido antes da execução e entre etapas. Alterações do binário invalidam a autorização, mesmo que caminho/tamanho/data tenham sido preservados. Isso não é sandbox de sistema operacional nem congela todos os arquivos do projeto: os scripts aprovados executam o código atual do projeto com as permissões da conta.

O limite horário é persistente e não reinicia ao reabrir o app ou reaplicar a autorização. Uma chave da chamada impede duplicar a mesma execução enquanto seu registro estiver no histórico de 100 execuções. Mudanças de política durante gravação bloqueiam uso prematuro; uma falha ao salvar a autorização não concede permissão. Revogação em memória bloqueia imediatamente; falha de gravação é reportada e o estado em disco pode exigir nova conferência ao reiniciar. Não há autorização inferida de texto de chat, retorno de ferramenta ou skill.

Testes de integração usam provedor sintético e executáveis locais sintéticos; não foram executados turnos reais pagos. Próximas etapas continuam sendo catálogo/atribuição de skills, escolha de modelos/esforço, tarefas e QA, contratação automática configurável e medição real de consumo.

## O que existe no código

- AgentService permite contratar com modelo do catálogo, esforço suportado e skills existentes. O líder do topo pede aprovação humana em toda contratação. Atribuir skills pelo nome na contratação já funciona; read_skill carrega o conteúdo sob demanda.
- O chefe ajusta o esforço de seus subordinados diretos por mensagem. O modelo de um subordinado existente permanece o configurado nele: o envio da tarefa não troca seu modelo. Trocar provedor pode exigir uma sessão nova.
- Chefes com subordinados no projeto são coordenadores sem edição/execução de comandos. Há restrições reais de hierarquia, projeto e ferramentas.
- O governor limita turnos, concorrência e mensagens. Tokens informados pelo provedor são registrados, mas não há orçamento monetário confiável nem limite rígido de tokens por tarefa.
- O catálogo não prova qualidade de design, preços ou acesso a geração de imagens. Um modelo de chat não ganha uma ferramenta por receber uma skill.
- Não há registro persistente completo de tarefas com dependências, critérios de aceite e validação de QA. Conversas e entregas não substituem esse registro.

## Política de decisão proposta

1. Classificar tarefa: área (design, código, QA, pesquisa), entregável, ferramentas exigidas, criticidade, contexto necessário e critérios de conclusão. Registrar apenas uma justificativa curta; não expor raciocínio privado.
2. Consultar agentes existentes e sua disponibilidade. Reutilizar alguém compatível antes de criar outro. Descobrir skills por nome e descrição, carregando apenas as necessárias.
3. Filtrar catálogo por provedor realmente disponível, modelo permitido, esforço suportado e ferramentas efetivamente expostas no adaptador. Capacidade desconhecida deve aparecer como desconhecida; não deduzir preço/qualidade por nomes como mini, sol ou opus.
4. Selecionar a opção de menor custo conhecido que atenda aos critérios e ao histórico de qualidade daquela categoria. Sem preços verificados, usar uma preferência econômica configurada pelo usuário e rotular como preferência, não como modelo mais barato.
5. Começar com o menor esforço adequado, verificar o resultado e subir quando houver evidência concreta de falha ou complexidade. Limitar tentativas e evitar repetir chamadas idênticas. Guardar o melhor resultado disponível.
6. Contratar somente se houver lacuna de competência/ferramentas ou necessidade justificada de capacidade. Deduplicar pedidos concorrentes, serializar a verificação/criação e respeitar limites. A opção aprovar/automático fica na criação e configuração do chefe; ausência da opção em JSON antigo preserva aprovação.
7. Registrar decisões do app: contratado, alocado, modelo/esforço escolhido, validação pendente e bloqueios. Não chamar um modelo para escrever essas notificações.

## Esforço por demanda

| Demanda | Ponto de partida proposto | Quando aumentar |
| --- | --- | --- |
| Localizar trecho, resumir retorno curto, ajuste mecânico | Baixo | Ambiguidade ou erro na verificação |
| Implementação delimitada, componente de UI, teste comum | Médio | Dependências inesperadas ou reprovação |
| Arquitetura, falha difícil, segurança, migração crítica | Alto | Evidência de que o esforço anterior é insuficiente |

Esta tabela orienta decisões; não é prova de qualidade de um modelo. Respeitar os níveis suportados. Revisar resultados mesmo em alto esforço. Não aumentar esforço por causa apenas do tamanho do projeto.

## Designer: exemplo de fluxo

Para redesenhar um checkout, o chefe define entregáveis (layout, estados, acessibilidade e validação), verifica se existe designer e se o adaptador tem as ferramentas necessárias. Pode selecionar um modelo OpenAI se os recursos e avaliações do projeto justificarem essa escolha. Isso seria uma preferência verificável por tarefa, não uma regra universal OpenAI = melhor designer. Design de interface, análise de screenshot e geração de bitmap são tarefas diferentes; geração de imagem exige integração real específica, permissões e contabilização próprias.

Designer entrega arquivos/artefatos e critérios; desenvolvedor implementa quando necessário; QA independente valida o fluxo e os estados críticos. Uma tarefa simples pode ser feita por um único agente, sem envolver todo o time.

## Skills propostas para o app

- Coordenação econômica: decompor somente o necessário, consultar equipe, evitar duplicidade e encerrar ciclos de mensagem.
- Seleção de ferramentas: API/conector/CLI quando disponível e suficiente; busca direcionada antes de leituras completas; navegador quando a tarefa exige a interface. Só citar ferramentas efetivamente disponíveis.
- Trabalho com contexto: referências a arquivos/linhas e artefatos, recortes de logs, resumos de decisões, leitura incremental. Saída cortada deve ser identificada e ter caminho para consultar o restante.
- Designer de produto: hierarquia visual, componentes existentes, estados vazios/erro/carregamento, responsividade e acessibilidade; validar a implementação real.
- QA com evidências: critérios, comandos, exit codes, artefatos e defeitos reproduzíveis; diferenciar não executado de aprovado.
- Entrega objetiva: resultado, arquivos/evidências, limitações e próximo passo; não reenviar histórico inteiro ou agradecer em ciclos.

Essas skills devem ser versionadas, editáveis e associadas por função, com descrição curta sempre disponível e conteúdo completo sob demanda. Não sobrescrever instruções/skills do usuário e não dar permissões por meio de texto. Conhecimento de procedimento não garante acesso a uma ferramenta ou qualidade no domínio.

## Visibilidade e avaliação

- Exibir objetivo, responsável, estado real, motivo informado da contratação, modelo/esforço e validação pendente. Uso de tokens/custos somente quando informado ou calculado com tarifa verificada; distinguir estimativas, cache, saídas e raciocínio quando o provedor reportar.
- Comparar tarefas equivalentes por critérios de aceite, retrabalho, tempo e consumo, mantendo baseline. Não alegar porcentagem de economia antes de medir.
- Separar dados de desenvolvimento/teste dos projetos reais. Avaliações com chamadas pagas precisam de autorização específica; testes sintéticos verificam regras, não a inteligência do modelo.
- Persistir tarefas/decisões e recuperar após reinício sem recontratar ou reenviar por engano. Permitir pausar, cancelar e corrigir a memória do projeto.

## Ordem sugerida de implementação

1. Avisos de contratação sem inferência (implementados nesta etapa).
2. Opção de contratação automática/aprovação + catálogo de skills e limites transacionais.
3. Tarefas persistentes, QA e critérios de conclusão.
4. Preferências de modelos/capacidades verificadas, roteamento por esforço e escalonamento limitado.
5. Medição e comparação em uso autorizado, ajustando as regras com evidências.

## Referências primárias

- Anthropic, Effective context engineering for AI agents: https://www.anthropic.com/research/effective-context-engineering-for-ai-agents
- Anthropic, Building effective agents: https://www.anthropic.com/research/building-effective-agents
- OpenAI, Working with evals: https://developers.openai.com/api/docs/guides/evals

As decisões acima são propostas para este app; não são garantias dos provedores nem benchmarks dos modelos disponíveis neste computador.
