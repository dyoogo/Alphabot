# Comparação com o OpenBot atual (nightly-labs/openbot)

Lido em 27/11/2026 no navegador, só para comparação (README, LICENSE e página de releases). **Nenhum código foi copiado.**

## 1. Licença (decisivo)

| Versão | Licença | Uso comercial com clientes |
| --- | --- | --- |
| **v0.1.11** (nossa base, commit `e9cae2a`) | **Apache-2.0** (confirmado no próprio repositório, tag `v0.1.11`, e idêntico ao nosso `LICENSE`) | **Permitido**, mantendo `LICENSE` e `NOTICE` |
| **main atual (v0.80.0)** | **PolyForm Noncommercial 1.0.0**. Copyright Synthetify Labs. Licença comercial só por contato com eles | **Proibido** sem comprar licença |

**Regra para a Alpha Studio:** não copiar código, textos, ícones ou arquivos de nenhuma versão posterior à v0.1.11. Ideias e recursos podem ser reimplementados do zero, com código nosso, a partir de documentação pública ou de protocolos abertos. Usar qualquer versão nova "como está" exige comprar a licença comercial deles.

## 2. O que o OpenBot atual tem e a Alpha ainda não tem

| Recurso | Como eles fazem (segundo o README) | Prioridade para a Alpha |
| --- | --- | --- |
| **Muitos provedores** | Codex e Claude nativos, mais Grok, OpenCode, Gemini, Cursor, Cline, Kimi, Devin, GitHub Copilot, Mistral e Hermes. Quase todos pelo **ACP (Agent Client Protocol)**, um protocolo aberto | **Alta.** Um adaptador ACP nosso, escrito a partir da especificação pública, abre a maioria desses provedores de uma vez, com a mesma política de segurança |
| **Modelos locais e endpoints próprios** | Endpoints compatíveis com OpenAI, detecção de Ollama e LM Studio | **Alta**, para clientes que exigem dados locais |
| **Download gerenciado dos CLIs** | O app baixa, fixa e atualiza cada CLI; caminho por variável de ambiente tem prioridade | Média. Resolve "CLI não encontrado" |
| **Canais compartilhados** | Conversa em grupo com um dono da tarefa, delegação explícita, histórico comum e controles Parar, Retomar, Reatribuir e Arquivar | **Alta.** É o "diretor/equipe" do nosso objetivo, com um dono claro por tarefa |
| **Criação de agente por prompt** | Descreve o agente e revisa as seções antes de salvar | Média |
| **Computer Use no Windows/Linux** | Driver próprio incluído no pacote | Baixa (risco alto para dados de clientes) |
| **Instaladores assinados** | Windows assinado pela empresa deles; macOS, Linux AppImage, Docker, Nix | **Alta** para uso profissional (etapa 6): precisamos do **nosso** certificado |
| **Servidor sem tela, Docker e app de celular** | Conta própria e API na Cloudflare | Baixa. Envolve nuvem e dados de clientes fora do PC |
| **Temas** | Paletas em arquivo, recarregadas ao vivo | Baixa |

## 3. Onde a Alpha já está à frente

O README atual deles avisa que os agentes rodam com `danger-full-access` e `approvalPolicy: never`, sem confirmação por ação depois do consentimento inicial. A Alpha já tem:

- agentes **restritos por padrão**, com aprovação humana por ação de risco;
- pastas de projeto aprovadas só pelo usuário, nunca por agente ou MCP;
- orçamento (turnos, tempo, concorrência e cadeia entre agentes) com pausa automática;
- auditoria encadeada por hash, verificável;
- servidor MCP local com token, sem envio de mensagens por padrão.

Para clientes, esse é o diferencial a manter: segurança aplicada pelo app, não só um aviso.

## 4. Próximos passos recomendados

1. **Adaptador ACP próprio** (etapa 4), a partir da especificação aberta do protocolo, passando pela mesma política, aprovações, orçamento e auditoria. Primeiro com OpenCode; depois Gemini, Cursor, Copilot e Mistral.
2. **Endpoint compatível com OpenAI** para Ollama e LM Studio locais, com detecção real e teste de conexão. Não mostrar como conectado sem backend.
3. **Canais com dono da tarefa** (etapa 5), em cima do mailbox atual.
4. **Instalador assinado com certificado da Alpha Studio** (etapa 6).

Não há turno de modelo, código ou arquivo do repositório atual envolvido nesta comparação.
