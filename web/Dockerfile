# The agents (Railway service with Root Directory /web, cron in the dashboard): one run, then exit.
# Not used by Vercel, which builds the site with Vite.
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
CMD ["npx", "tsx", "scripts/agent.ts"]
