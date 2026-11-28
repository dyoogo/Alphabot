# Objetivo: Alpha Studio AI de uso profissional

Registrado em 26/11/2026, a pedido do usuário.

## Objetivo

Tornar o Alpha Studio AI uma plataforma profissional da Alpha Studio, confiável para **qualquer projeto e sistema**, inclusive projetos reais e dados de clientes. A plataforma deve:

1. **Ser segura para o computador:** agentes trabalham só nas pastas autorizadas, sem acesso a credenciais, rede ou comandos perigosos sem aprovação.
2. **Ser segura para dados de clientes:** cada cliente em projeto separado, com retenção, exclusão e registro de para onde cada dado vai (LGPD).
3. **Funcionar com qualquer provedor:** Codex e Claude hoje; OpenCode, modelos locais (Ollama, LM Studio, llama.cpp) e outros por adaptadores versionados, com o mesmo controle de segurança.
4. **Aceitar outras IAs por MCP:** Claude, Codex ou outro cliente criam agentes, distribuem trabalho e acompanham resultados, sem ganhar mais permissão do que o usuário concedeu.
5. **Ter custo controlado:** orçamento por agente e por projeto, com parada automática e decisão do usuário.
6. **Ser auditável:** registro à prova de adulteração de quem pediu, quem fez, o que rodou, o que mudou e quanto custou, com aprovação humana antes de qualquer entrega ao cliente.
7. **Ser entregue como produto:** instalador assinado, atualização, identidade Alpha, interface de projetos, aprovações e auditoria, documentação e suporte.

## Critérios de aceite

Só é "profissional" quando cada item tiver evidência real (exit codes, testes, registros), não só código:

| Área | Aceite |
| --- | --- |
| Segurança | Política aplicada pelo app/provedor; testes sintéticos provam bloqueio de escrita fora das pastas, leitura de credenciais e rede não autorizada; falha fecha |
| Clientes | Projeto por cliente, raízes permitidas, retenção/exclusão testadas; nenhum dado de um cliente aparece em outro |
| Provedores | Cada provedor com descoberta, autenticação e política verificadas; nenhum botão "conectado" sem backend |
| MCP | Token, loopback, permissões por escopo; nenhuma ferramenta MCP amplia permissões |
| Custo | Limites de turnos, tempo, concorrência e cadeias entre agentes impostos e testados |
| Auditoria | Log encadeado por hash, verificável; aprovações registradas |
| Qualidade | Teste de comportamento repetido com taxa de sucesso e custo medidos antes de uso com cliente |
| Entrega | Instalador assinado e reproduzível; termos de uso comercial dos provedores verificados (API ou plano empresarial para clientes) |

## Etapas

| Etapa | Escopo | Status |
| --- | --- | --- |
| 1 | Permissões e isolamento por agente, aprovações humanas | IMPLEMENTADO; falta teste com turno real e pasta de clientes fora do G: |
| 2 | Orçamento, limites de loop e registro de auditoria | IMPLEMENTADO; falta teste com turno real |
| 3 | Projetos por cliente na interface, retenção e LGPD | PARCIAL: pastas de projeto por agente na interface; falta projeto/cliente como entidade, retenção e LGPD |
| 4 | Provedores adicionais com a mesma política: adaptador ACP próprio (OpenCode, Gemini, Cursor, Copilot, Mistral…) e endpoint compatível com OpenAI (Ollama, LM Studio) | PARCIAL: adaptador ACP e OpenCode prontos e testados com agente sintético; modo restrito do OpenCode bloqueado até verificação; demais provedores e Ollama/LM Studio pendentes |
| 5 | Director/equipe funcional e testes de comportamento medidos | PENDENTE |
| 6 | Produto: instalador assinado, UI de aprovações/auditoria/MCP, docs | PARCIAL: identidade Alpha, ícone, idioma PT/EN; falta instalador assinado e telas de auditoria/MCP |

**Licença:** só a base v0.1.11 (Apache-2.0) pode ser usada. O OpenBot atual (v0.80.0) é PolyForm Noncommercial: nenhum código posterior pode entrar sem licença comercial.

Até as etapas 1 e 2 terem evidência real, usar somente em projetos internos, sem dados de clientes.
