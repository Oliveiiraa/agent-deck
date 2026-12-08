# Agent Deck: no runtime dependencies, Node runs the TypeScript sources directly (type stripping).
FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public

ENV NODE_ENV=production \
    AGENTDECK_IN_DOCKER=1 \
    AGENTDECK_PORT=4777 \
    AGENTDECK_HOME=/data \
    AGENTDECK_CLAUDE_DIR=/claude \
    AGENTDECK_CODEX_DIR=/codex

EXPOSE 4777
USER node
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:4777/healthz >/dev/null || exit 1

CMD ["node", "src/server.ts"]
