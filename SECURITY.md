# Segurança

O Agent Deck lê as sessões do Claude Code e do Codex na sua máquina e roda um servidor na sua rede local. Por isso, falhas de segurança são levadas a sério.

## Como reportar

**Não abra uma issue pública.** Use [Report a vulnerability](https://github.com/Oliveiiraa/agent-deck/security/advisories/new), que manda o relato em privado só pro mantenedor. A resposta vem em até 7 dias.

## O que é proteção esperada

- O painel só abre com o token gerado na instalação.
- Os hooks só são aceitos de `localhost` ou com a chave própria.
- No Docker, as pastas do Claude Code e do Codex são montadas só pra leitura.
- O servidor web nunca executa comandos. O botão de atualizar só deixa um pedido, e quem atualiza é um serviço da sua máquina.
- As atualizações vêm **só de versões publicadas (tags `v*`)**, e só o mantenedor pode criar essas tags.
- Aprovar pedidos de permissão pelo painel vem desligado. Quando ligado, só o token do painel autoriza, e a falta de resposta nunca é tratada como permissão.
- Os avisos no celular nunca levam o token. Os detalhes do comando podem ser desligados.

Se você achou um jeito de contornar qualquer um desses pontos, é exatamente isso que queremos saber.
