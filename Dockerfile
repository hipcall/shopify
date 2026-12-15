FROM node:22-alpine AS base
RUN apk add --no-cache openssl
WORKDIR /app

# Build stage: needs devDependencies (vite, typescript) for `react-router build`.
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

# Runtime stage: production dependencies + build output only.
FROM base
ENV NODE_ENV=production
EXPOSE 3000

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY prisma ./prisma
COPY --from=build /app/build ./build
COPY --from=build /app/public ./public

CMD ["npm", "run", "docker-start"]
