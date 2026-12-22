FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @twiggy/api build
CMD ["sh","-c","pnpm db:migrate && pnpm --filter @twiggy/api start"]
