# Novidades

O painel avisa quando sai uma versão nova e mostra o link pra esta página.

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
