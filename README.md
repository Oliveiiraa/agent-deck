<div align="center">

<img src="public/icon.svg" width="76" height="76" alt="Agent Deck">

# Agent Deck

**O painel ao vivo dos seus agentes de IA, pra deixar num iPad do lado do monitor.**

Veja num relance quem está trabalhando, quem precisa de você, quanto contexto sobrou e quanto o dia está custando,<br>
no Claude Code e no Codex.

[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-3ee0a1?style=flat-square)](LICENSE)
[![Node 22.18+](https://img.shields.io/badge/node-22.18%2B-7fa8ff?style=flat-square)](https://nodejs.org)
[![Docker](https://img.shields.io/badge/docker-pronto-7fa8ff?style=flat-square)](#instalação)
[![Plugin do Claude Code](https://img.shields.io/badge/Claude%20Code-plugin-e4936c?style=flat-square)](plugin)
[![Sem dependências](https://img.shields.io/badge/depend%C3%AAncias-zero-ffb547?style=flat-square)](package.json)

[**Site do projeto**](https://oliveiiraa.github.io/agent-deck/) · [Instalação](#instalação) · [No iPad](#no-ipad) · [Como funciona](#como-funciona)

<br>

<img src="docs/images/hero.png" alt="Agent Deck rodando num iPad" width="100%">

</div>

---

## Por que existe

Rodar três, quatro ou cinco agentes ao mesmo tempo é ótimo, até um deles ficar parado 20 minutos esperando você aprovar um `git push` numa aba que você nem estava olhando.

O Agent Deck junta tudo numa tela só. Você deixa o painel no iPad e só olha quando algo fica **âmbar**.

<table>
<tr>
<td width="50%" valign="top">

### 🟠 Sabe na hora quando precisam de você
Quando um agente pede permissão, faz uma pergunta ou espera aprovar um plano, o card dele sobe pro topo e ganha borda âmbar, e aparece uma faixa de alerta. Se o som estiver ligado, toca um aviso.

### 🟢 O que cada um está fazendo agora
Ferramenta e comando ao vivo (`Bash · pnpm test`, `Edit · invoice.ts`), com cronômetro, a última mensagem e os subagentes ativos.

</td>
<td width="50%" valign="top">

### 📊 Contexto, tokens e custo
Uma barra de contexto que avisa antes de estourar, os tokens e o custo de cada sessão, o gasto do dia por hora e por modelo, e um orçamento diário opcional.

### 🔒 Local e só leitura
Lê as sessões que já estão no seu computador. Não lê credenciais, não chama nenhum serviço externo e protege o acesso com token.

</td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### 📲 Aviso no celular e aprovação pelo iPad
Quando um agente fica parado esperando você, chega um aviso no celular pelo ntfy, pelo Telegram ou por webhook. Se você ativar, dá pra **permitir ou negar** o pedido de permissão direto no card.

</td>
<td width="50%" valign="top">

### ⏳ Limites do plano
Mostra quanto do limite de 5 horas e do semanal você já usou no Claude (Pro/Max) e no Codex, e quando cada um renova.

</td>
</tr>
</table>

<p align="center">
  <img src="docs/images/needs-you.png" alt="Card de um agente esperando permissão" width="49%">
  &nbsp;
  <img src="docs/images/portrait.png" alt="Agent Deck na vertical" width="34%">
</p>

## Instalação

### 🪄 Peça pro seu agente

Cole no Claude Code (ou no Codex):

```text
Instale o Agent Deck na minha máquina (não neste projeto) e deixe rodando e configurado:
- Repositório: https://github.com/Oliveiiraa/agent-deck
- Rode: curl -fsSL https://github.com/Oliveiiraa/agent-deck/releases/latest/download/install.sh | bash
- Se eu tiver Docker rodando, ele usa Docker; se não, instala como serviço nativo (precisa do Node 22.18+).
- No fim, me mostre o endereço "No iPad" que o instalador imprimir.
```

### ⚡ Um comando

```bash
curl -fsSL https://github.com/Oliveiiraa/agent-deck/releases/latest/download/install.sh | bash
```

### 🐳 Com Docker

```bash
git clone https://github.com/Oliveiiraa/agent-deck.git
cd agent-deck
./install.sh --docker
```

### 🖥️ Nativo, sem Docker

```bash
git clone https://github.com/Oliveiiraa/agent-deck.git
cd agent-deck
./install.sh --node
```

No modo nativo o painel vira um serviço do sistema: LaunchAgent no macOS, `systemd --user` no Linux. Ele sobe no login e reinicia sozinho se cair.

<details>
<summary><b>O que o instalador faz, passo a passo</b></summary>

1. **Sobe o servidor**, que fica sempre ligado:
   - no Docker, com `restart: unless-stopped` e as pastas do Claude Code e do Codex montadas só pra leitura;
   - sem Docker, como serviço nativo.
2. **Instala o plugin `agent-deck` no Claude Code**, usando o próprio `claude plugin`. Ele manda pro painel os eventos de cada sessão: início, ferramentas, pedidos de permissão e fim de turno. Não bloqueia nem altera nada no Claude Code.
3. **Cria a pasta `~/.agent-deck/`** com um token de acesso e uma chave para os hooks.
4. **Publica o endereço `agentdeck.local`** na rede, pro iPad não depender do IP.
5. **Instala o comando `agent-deck`**, que mostra os links e gerencia o painel a qualquer momento.
6. **Imprime o link pro iPad**, já com o token. Se você tiver o `qrencode`, imprime também um QR code.

Opções: `--docker`, `--node`, `--port 4800`, `--name deck`, `--no-mdns`, `--no-statusline`, `--no-hooks`.

Sessões que já estavam abertas precisam de `/reload-plugins` (ou de serem reabertas) pra começar a mandar eventos.

</details>

**Requisitos:** macOS ou Linux, Claude Code e/ou Codex, e Docker **ou** Node 22.18+.

## No iPad

1. Abra o link **"No iPad"** que o instalador mostrou, no Safari.
2. Toque em **Compartilhar → Adicionar à Tela de Início**. Abrindo pelo ícone, o painel ocupa a tela inteira, como um app.
3. No painel, toque em **Manter tela ligada**. Se quiser travar o iPad no painel, use o Acesso Guiado (Ajustes → Acessibilidade).

> [!TIP]
> O iPad e o computador precisam estar na mesma rede. Pra acompanhar de fora de casa, instale o [Tailscale](https://tailscale.com) nos dois e use o IP do Tailscale.

## Conectar outro aparelho pelo próprio painel

No rodapé do painel, o botão **Conectar aparelho** mostra:
- um QR code pra apontar a câmera do iPad;
- os links pelo `agentdeck.local`, pelo IP e pelo `localhost`, com botão de copiar e o status de publicação do nome na rede;
- os passos pra instalar no iPad;
- os comandos do `agent-deck`.

Assim, qualquer aparelho que já está com o painel aberto serve pra conectar o próximo, sem precisar do terminal.

<p align="center"><img src="docs/images/connect.png" alt="Painel Conectar aparelho" width="80%"></p>

## Avisos no celular

O painel avisa no celular quando um agente fica **parado esperando você**, com pedido de permissão, pergunta ou plano pra aprovar. Por padrão, o aviso só sai depois de 15 segundos, pra não chegar quando você já está olhando pro computador.

**ntfy** (o mais simples: gratuito, sem conta):
```bash
agent-deck notify ntfy      # gera um tópico secreto e mostra como assinar
agent-deck notify test
```
Depois, instale o app **ntfy** no celular e assine o tópico que o comando mostrar.

<details>
<summary><b>Telegram, webhook e ajustes</b></summary>

- **Telegram:**
  1. No [@BotFather](https://t.me/BotFather), crie um bot e copie o token.
  2. Mande uma mensagem qualquer pro bot.
  3. Abra `https://api.telegram.org/bot<TOKEN>/getUpdates` e pegue o `chat.id`.
  4. Rode `agent-deck notify telegram <TOKEN> <CHAT_ID>`.
- **Webhook:** `agent-deck notify webhook https://…` recebe um `POST` JSON com `event`, `title`, `text`, `agent` e `at`. Funciona com Slack, Discord, n8n e Zapier.
- `agent-deck notify delay 30`: espera 30 s antes de avisar.
- `agent-deck notify done on`: avisa também quando um agente termina o turno.
- `agent-deck notify details off`: deixa o comando e o arquivo fora da mensagem.
- `agent-deck notify off` desliga tudo, e `agent-deck notify` mostra a configuração atual.

</details>

> [!NOTE]
> No ntfy público, qualquer pessoa que souber o nome do tópico consegue ler os avisos. Por isso o comando gera um nome aleatório. Se não quiser que o comando apareça no aviso, use `notify details off`.

## Limites do plano

Na lateral, o painel mostra quanto do limite **de 5 horas** e **da semana** já foi usado, com o tempo até renovar:
- **Claude:** só em planos Pro/Max, e o número é o mesmo que o Claude Code mostra. Ele só entrega esse dado à *status line*, então o instalador coloca um repassador na frente da sua status line. Ela continua aparecendo igual, e o `uninstall` devolve a original. Pra não mexer nela, use `./install.sh --no-statusline`.
- **Codex:** vem direto dos registros das sessões. Não precisa configurar nada.

## Aprovar pelo iPad

Desligado por padrão. Quando ativado, o card de um agente que pede permissão ganha os botões **Permitir** e **Negar**. Cada botão precisa de dois toques, pra evitar toque acidental.

```bash
agent-deck approvals on        # pede confirmação; agent-deck approvals off desliga
```

- O pedido espera até 60 s por uma resposta no painel (`agent-deck approvals on 120` muda isso). Sem resposta, **nada é permitido**, e o Claude Code pergunta normalmente.
- Se você responder no terminal, o painel percebe e retira os botões.
- **Segurança:** quem tiver o token do painel poderá permitir os comandos que seus agentes pedirem pra rodar. Ative só com o painel na sua rede e em aparelhos seus.

> [!IMPORTANT]
> Dependendo da versão do Claude Code, o pedido pode só aparecer no terminal depois que o painel desiste de esperar. Se isso incomodar quando estiver no computador, reduza a espera (`agent-deck approvals on 20`).

## Atualizações

O painel confere no GitHub a cada 6 horas se saiu uma **release** nova. A `main` não conta: um commit só chega na máquina de alguém depois de virar release, e só o mantenedor pode publicar uma. Quando sai, aparece **Atualizar para vX** no rodapé. Com um toque:

1. O painel deixa um pedido em `~/.agent-deck/requests/`. Ele mesmo não executa nada.
2. Um atualizador pequeno, que roda no computador (launchd no macOS, systemd no Linux), vê o pedido e roda `agent-deck update`.
3. O `agent-deck update` baixa a release nova e reinstala no mesmo modo. **No Docker, ele baixa a imagem pronta do GHCR**, sem compilar nada.
4. O painel fica fora do ar por alguns segundos e recarrega sozinho na versão nova.

Pelo terminal, o mesmo processo é `agent-deck update`. O andamento fica em `~/.agent-deck/update.log`. Pra desligar a checagem de versão, coloque `AGENTDECK_UPDATE_CHECK=0` no `~/.agent-deck/agent-deck.env`. O que mudou em cada versão está no [CHANGELOG](CHANGELOG.md).

## Um link bonito pro iPad

No Mac, o instalador publica o painel na rede como **`agentdeck.local`**, usando o Bonjour, o mesmo mecanismo que acha impressoras e AirPlay. No Linux, o equivalente é o avahi. Assim o iPad abre:

```
http://agentdeck.local:4777
```

Esse endereço não muda quando o IP do Mac muda. Depois do primeiro acesso com o link que tem `?t=`, o iPad guarda o token, e o endereço curto já basta.

- **Trocar o nome:** `agent-deck rename deck` muda o endereço pra `http://deck.local:4777`. Use isso se tiver mais de um computador com o Agent Deck.
- **Tirar a porta do link:** `./install.sh --port 80` deixa o endereço como `http://agentdeck.local`. No macOS isso funciona sem `sudo`; no Linux, só no modo Docker.
- **Desligar:** `./install.sh --no-mdns` deixa o iPad usando o IP.

> [!NOTE]
> **Por que `.local` e não `.localhost`?** Um endereço `*.localhost` sempre aponta pro próprio aparelho que está abrindo. No iPad, ele apontaria pro iPad, não pro Mac. Além disso, o Safari não resolve subdomínios de `.localhost` sem editar o `/etc/hosts`. Já o `.local` funciona no iPad, no Mac e no Safari, sem configurar nada.

## Dando nome aos agentes

Por padrão, cada card usa o nome da pasta do projeto. Pra dar um nome seu a um agente:

```bash
AGENTDECK_LABEL=release-bot claude
```

Também dá pra definir por pasta, com cor própria, em `~/.agent-deck/config.json`:

```json
{
  "dailyBudgetUsd": 40,
  "labels": [
    { "name": "release-bot", "color": "#5eead4", "match": { "cwdIncludes": "release-bot" } }
  ]
}
```

## Codex

As sessões do Codex aparecem sozinhas. Pro fim de cada turno aparecer na hora, adicione esta linha ao `~/.codex/config.toml` (o instalador mostra o caminho exato):

```toml
notify = ["/caminho/para/agent-deck/scripts/codex-notify.sh"]
```

## Configuração

<details>
<summary><b><code>~/.agent-deck/agent-deck.env</code></b>: porta, token e chave</summary>

| Variável | O que faz |
|---|---|
| `AGENTDECK_PORT` | Porta do painel. Padrão: `4777`. |
| `AGENTDECK_TOKEN` | Token de acesso. O iPad abre uma vez com `?t=TOKEN` e depois guarda num cookie. |
| `AGENTDECK_HOOK_KEY` | Chave que os hooks enviam. É obrigatória no modo Docker. |

</details>

<details>
<summary><b><code>~/.agent-deck/config.json</code></b>: nomes, orçamento e preços</summary>

| Campo | Padrão | O que faz |
|---|---|---|
| `dailyBudgetUsd` | — | Mostra uma barra com o orçamento do dia. |
| `labels` | `[]` | Nome e cor por pasta. |
| `sessionTtlMinutes` | `90` | Esconde sessões sem atividade há mais tempo que isso. |
| `idleAfterMinutes` | `10` | Depois desse tempo aguardando, o card passa pra "ocioso". |
| `prices` | `[]` | Preço por modelo, em US$ por milhão de tokens. Exemplo: `{ "match": "opus", "input": 5, "output": 25, "cacheWrite": 6.25, "cacheRead": 0.5 }`. |

Depois de mudar alguma coisa, rode `agent-deck restart`.

</details>

> [!NOTE]
> O custo é uma estimativa pelo preço de API. Nos planos Pro/Max e ChatGPT você não paga por token, então leia o número como "quanto isso custaria na API".

## Depois de instalado

O instalador coloca o comando `agent-deck` no seu PATH. Se você perder o histórico do terminal, os links continuam a um comando de distância:

```bash
agent-deck            # mostra de novo os links (deste computador e do iPad)
```

| Comando | O que faz |
|---|---|
| `agent-deck status` | Diz se está rodando, em qual modo e porta, e se o plugin está instalado |
| `agent-deck doctor` | Diagnóstico completo: serviço, porta, token, `.local`, atualizador, plugin e hooks. Cole a saída numa issue se precisar de ajuda |
| `agent-deck open` | Abre o painel no navegador |
| `agent-deck logs` | Acompanha os logs, no Docker, no launchd ou no systemd |
| `agent-deck restart` | Reinicia o servidor |
| `agent-deck stop` / `start` | Para ou inicia o servidor |
| `agent-deck notify` | Avisos no celular: `ntfy`, `telegram`, `webhook`, `test`, `off` |
| `agent-deck approvals on\|off` | Liga ou desliga aprovar pedidos de permissão pelo painel |
| `agent-deck rename deck` | Troca o endereço do iPad pra `http://deck.local` |
| `agent-deck config` | Edita nomes, orçamento e preços |
| `agent-deck update` | Baixa a versão nova e reinstala no mesmo modo |
| `agent-deck uninstall` | Remove tudo; com `--purge`, apaga também `~/.agent-deck` |

Tudo o que o comando precisa saber fica salvo em `~/.agent-deck/agent-deck.env`: porta, token, modo e onde o código está.

## Como funciona

```
~/.claude/projects/**/*.jsonl  ─┐
~/.codex/sessions/**/*.jsonl  ──┼──▶  servidor Node (zero dependências)  ──SSE──▶  iPad / navegador
plugin agent-deck (hooks)  ─────┘      status · contexto · custo · eventos
```

- **Status:** vem dos hooks do Claude Code (`PermissionRequest`, `Notification`, `PreToolUse`, `Stop` e outros) e das transcrições de cada sessão. Sem o plugin, o painel ainda mostra atividade, uso e contexto, mas não vê os pedidos de permissão.
- **Contexto e custo:** são calculados a partir do `usage` gravado em cada mensagem, sem contar a mesma mensagem duas vezes.
- **Segurança:**
  - o painel exige token;
  - os hooks só são aceitos de `localhost` ou com a chave;
  - no Docker, todas as pastas montadas são só leitura.

## Desenvolvimento

```bash
npm install          # só ferramentas de tipo; o servidor não tem dependências em runtime
npm run demo         # dados simulados em http://localhost:4777
npm start            # lê as suas sessões de verdade
npm run typecheck
npm test             # testes da leitura das sessões e dos hooks
claude plugin validate .
```

O Node 22.18+ roda o TypeScript direto, sem etapa de build. PRs e issues são bem-vindos.

## Contribuindo

PRs são bem-vindos. Veja o [CONTRIBUTING](CONTRIBUTING.md). Falhas de segurança devem ser reportadas em privado, como explica o [SECURITY](SECURITY.md).

## Licença

[MIT](LICENSE) © Gabriel Oliveira

O QR code usa a [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT, © Kazuhiko Arase), incluída em `public/vendor/`.
