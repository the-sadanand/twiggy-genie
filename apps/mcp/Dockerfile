FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @twiggy/mcp build
CMD ["pnpm","--filter","@twiggy/mcp","start"]
