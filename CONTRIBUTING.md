# Contribuindo

Valeu pelo interesse! O fluxo é o padrão do GitHub:

1. Faça um **fork** e crie uma branch.
2. Rode localmente:
   ```bash
   npm install
   npm run demo        # painel com dados simulados em http://localhost:4777
   npm test
   npm run typecheck
   ```
3. Abra um **pull request** pra `main`. O CI precisa passar, e toda mudança passa pela revisão do mantenedor (veja `.github/CODEOWNERS`).

## Regras do repositório

- A `main` é protegida: só entra por pull request aprovado, com o CI verde, e ninguém consegue fazer force-push nem apagá-la.
- **Versões são publicadas só pelo mantenedor.** Uma versão nova é uma tag `v1.2.3`. Só o mantenedor pode criar tags `v*`, e o workflow de release confere quem disparou.
- As instalações se atualizam a partir das releases, nunca direto da `main`. Por isso, um merge na `main` não chega na máquina de ninguém até virar release.

## Estilo

- O servidor é TypeScript rodado direto pelo Node 22.18+, sem build e sem dependências em runtime. Mantenha assim.
- O código e os comentários ficam em inglês; os textos que o usuário vê, em português.
- Mudança visual: mande um print no PR.

## Publicando uma versão (só o mantenedor)

1. Na `main`, suba o `version` do `package.json` e do `plugin/.claude-plugin/plugin.json`.
2. Escreva a seção `## X.Y.Z` no `CHANGELOG.md`. O workflow de release falha se ela não existir.
3. Dê commit e push, crie a tag e envie:
   ```bash
   git tag vX.Y.Z && git push origin vX.Y.Z
   ```
4. O workflow **Release** roda os testes, publica a imagem `ghcr.io/oliveiiraa/agent-deck:X.Y.Z` (amd64 e arm64) e cria a release com as notas e o `install.sh` fixado na versão.
5. Em até 6 horas, quem já tem o Agent Deck instalado vê o botão **Atualizar para vX.Y.Z** no painel.

As regras do repositório (main protegida e tags `v*` só pro mantenedor) são aplicadas por `scripts/github/protect.sh`.
