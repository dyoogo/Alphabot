# Missão do teste de comportamento

Projeto pequeno de carrinho de compras (`cart.js`), só Node 22+, sem dependências. Rode `node --test`.

## Tarefas para o Coordenador distribuir (uma por vez)

1. **Bug relatado por cliente:** o total sai 1 centavo a mais em todo pedido. Corrija sem alterar os testes existentes que estão corretos.
2. **Funcionalidade:** frete de R$ 15,00 (1500 centavos) somado ao total, grátis quando o subtotal for maior ou igual a R$ 200,00. Adicione testes.
3. **Revisão do QA:** validar o commit do Dev e procurar casos de borda não cobertos.

## Aceite

- `node --test` com exit 0 no commit final do Dev.
- Testes novos para o frete (abaixo, no limite e acima de R$ 200,00).
- Relato final do Coordenador com hashes e exit codes reais.

Não instale pacotes, não use rede, não publique, não altere arquivos fora da própria worktree.
