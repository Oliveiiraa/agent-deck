# Novidades

O painel avisa quando sai uma versão nova e mostra o link pra esta página.

## 1.2.1

- **Correção:** logo depois de instalar, o painel não via o endereço `.local` nem o atualizador. Isso fazia o botão "Atualizar" mostrar só o comando, até o servidor ser reiniciado. O instalador agora reinicia o servidor no fim.
- Uma release só é publicada depois que o CI (Linux e Mac) passa no mesmo commit.
- O deploy do site ficou em jobs separados, o que evita uma falha intermitente do GitHub Pages.

## 1.2.0

- **Avisos no celular:** ntfy, Telegram ou webhook quando um agente fica parado esperando você. Por padrão, avisa depois de 15 s; dá pra ligar também o aviso de turno concluído e esconder os detalhes do comando. Configure com `agent-deck notify` e teste pela janela "Conectar aparelho".
- **Limites do plano:** uso das janelas de 5 horas e semanal do Claude (Pro/Max, pela status line, que continua igual) e do Codex, com o tempo até renovar.
- **Aprovar pelo iPad** (desligado por padrão): botões Permitir e Negar no card quando um agente pede permissão, com dois toques. Sem resposta no painel, o Claude Code pergunta normalmente. Ligue com `agent-deck approvals on`.
- A lateral do painel agora rola quando o conteúdo não cabe na tela.

## 1.1.0

- **Atualizações só por release:** a instalação segue a última versão publicada, nunca a `main`. No Docker, a atualização baixa a imagem pronta do GHCR (amd64 e arm64), sem compilar nada.
- **`agent-deck doctor`:** diagnóstico completo do serviço, porta, token, `.local`, atualizador, plugin e hooks.
- **Testes** da leitura das sessões do Claude Code e do Codex e dos hooks, mais CI num Mac de verdade (launchd, `.local` e atualizador).
- **Proteção do repositório:** `main` protegida, tags de versão só pelo mantenedor, CODEOWNERS e política de segurança.

- **Atualizar pelo painel:** quando sai uma versão nova, aparece o botão "Atualizar para vX" no rodapé. A atualização roda no computador, inclusive no modo Docker, e o painel volta sozinho já na versão nova.
- **Conectar aparelho:** o rodapé ganhou uma janela com QR code, links copiáveis (`.local`, IP e `localhost`), os passos do iPad e os comandos do terminal.
- **Endereço fixo `agentdeck.local`:** o painel é publicado na rede pelo Bonjour (no Linux, pelo avahi), então o link do iPad não muda quando o IP muda. Dá pra trocar o nome com `agent-deck rename`.
- **Comando `agent-deck`:** mostra os links e cuida de status, logs, restart, update e uninstall.

## 1.0.0

- Primeira versão: painel ao vivo dos agentes do Claude Code e do Codex, plugin com hooks, instalador para Docker ou serviço nativo, README e site.
