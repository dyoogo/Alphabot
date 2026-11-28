# Alpha Studio no Android

O app Android é um cliente do Alpha Studio aberto no computador. O PC executa os agentes; o celular acompanha projetos, tarefas, decisões e conversas e pode enviar mensagens quando essa permissão é concedida no pareamento. Não exige que ambos estejam no mesmo Wi-Fi ao usar o relay HTTPS.

## Pareamento

1. No PC, abra **Conectar celular** e escolha **Conectar app Android por QR code**. Esse botão inicia um relay HTTPS temporário da Cloudflare. Não abre portas no roteador; o tráfego passa pela Cloudflare. A opção avançada usa sua rede Tailscale privada.
2. Em **Instalar o APK Android**, use a câmera do celular para abrir o QR de download e instale o APK de preview.
3. No PC, selecione os projetos que esse celular poderá acessar e, se desejar, **Permitir enviar mensagens**. Essa permissão permite iniciar turnos dos modelos nos limites do projeto.
4. Gere o QR de pareamento. Abra o aplicativo Alpha Studio no Android e use **Ler QR**. O link vale por cinco minutos e só pode ser usado uma vez.
5. Mantenha o PC ligado, conectado à internet e com o Alpha Studio aberto. Reiniciar o app do PC encerra as sessões e exige novo pareamento. A conexão temporária é de preview, sem garantia de disponibilidade de produção.

As sessões duram até 12 horas. Em **Dispositivos pareados**, revogue um celular individualmente; **Desativar acesso** encerra todas as sessões e o relay. Uma mensagem já aceita pela fila não é cancelada pela revogação de acesso.

O Android aceita apenas endereços HTTPS gerados pelo relay ou endereços Tailscale privados. O leitor de QR processa as imagens localmente. O WebView não recebe ponte JavaScript para funções nativas, acesso a arquivos ou autorização para ignorar certificados. A câmera é solicitada ao tocar em Ler QR; também existe a opção de colar o link. O APK de preview é assinado com uma chave de desenvolvimento local, não publicado em loja.

## Mensagens por áudio

No APK, abra uma conversa e toque em **Áudio**. Conceda a permissão de microfone quando solicitada, grave até 90 segundos e toque em **Transcrever**. O arquivo WAV temporário é enviado por HTTPS ao PC pareado; o Whisper base executa a transcrição localmente na CPU, sem API paga de transcrição. O relay continua sendo intermediário do tráfego HTTPS quando ativado.

Revise e corrija a transcrição, toque em **Usar na mensagem** e depois **Enviar mensagem**. A transcrição não envia uma mensagem automaticamente. O áudio é descartado; apenas o texto revisado entra na conversa. O envio desse texto ao agente usa o provedor e os limites normais do projeto. Sair do app cancela a captura; revogar o aparelho ou desativar o acesso cancela a transcrição em andamento. Há uma transcrição por vez no PC e dez solicitações de áudio por sessão. O app precisa permanecer aberto e conectado durante o processo.

O reconhecimento pode errar palavras, nomes e números. Foi verificado com áudio sintético e o motor real na CPU deste PC; o microfone e a gravação ainda precisam de teste em um Android físico.

## Outros limites

- O celular consulta conversas e tarefas e envia mensagens. Excluir projetos, conceder permissões, executar scripts e aprovar pedidos de ferramentas continuam no desktop.
- A atualização da tela ocorre a cada cinco segundos enquanto ela está visível. Rascunhos ficam na memória da tela; não há fila offline persistente no celular.
- O servidor local escuta apenas em 127.0.0.1. Pareamento, sessões, projetos permitidos e envio são verificados no backend. Um link de instalação contém apenas o pacote público do app; o código de pareamento contém uma autorização temporária e deve ser tratado como senha.
- Os testes locais de HTTPS usam uma ponte de protocolo isolada no Electron. Isso valida o cliente e o backend. Um teste separado também abriu um relay HTTPS real da Cloudflare com dados sintéticos e verificou pareamento, leitura e revogação, encerrando a conexão ao final. Ainda não houve teste de câmera em aparelho físico nem conexão por uma operadora móvel real.

## Build e evidências

`scripts/build-android.mjs` usa ferramentas locais em `.alpha-tools/android`, sem instalação global e sem mudar configurações do sistema. Artefatos e chave de preview ficam fora do Git. Dependências: Android platform35/build-tools35.0.0, JRE21 da Azul, compilador Eclipse ECJ e ZXing Core3.5.3. Metadados e checksums ficam no diretório local de ferramentas. Nayuki QR Code Generator MIT é usado no desktop; os avisos são preservados no fonte e na distribuição. O relay usa o binário oficial cloudflared2026.11.2 com verificação SHA-256.

Leia ALPHA_PROGRESS.md e CLAUDE_HANDOFF.md para o estado real de conclusão e os resultados dos comandos, pois este guia não substitui as evidências de build.
