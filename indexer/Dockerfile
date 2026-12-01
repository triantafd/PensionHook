# Built from the repo root (Railway: railway.json), because the indexer reads contracts/deployments/.
FROM node:22-slim
WORKDIR /app

COPY indexer/package.json indexer/package-lock.json ./indexer/
RUN cd indexer && npm ci --no-audit --no-fund

COPY contracts/deployments ./contracts/deployments
COPY indexer ./indexer

WORKDIR /app/indexer
ENV NODE_ENV=production
# Ponder listens on $PORT (set by Railway). One schema per deployment: zero-downtime redeploys.
CMD ["sh", "-c", "npx ponder start --schema ${RAILWAY_DEPLOYMENT_ID:-swaptoretire}"]
