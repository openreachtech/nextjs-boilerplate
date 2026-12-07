FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json .npmrc ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:24-alpine AS runner

ENV NODE_ENV=production

WORKDIR /app

COPY --from=builder --chown=node:node /app/out ./out
COPY --from=builder --chown=node:node /app/server.mjs ./server.mjs

USER node

CMD ["node", "server.mjs"]
