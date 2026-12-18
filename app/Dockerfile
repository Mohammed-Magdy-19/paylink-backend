# Stage 1: Install dependencies, generate Prisma Client, and compile TypeScript
FROM node:26-alpine AS builder

WORKDIR /app

# Copy manifests and Prisma schema first to leverage Docker layer caching
COPY package.json package-lock.json tsconfig.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci
RUN DATABASE_URL=postgresql://paylink:paylink@127.0.0.1:5432/paylink npm run prisma:generate

# Copy application source and compile to dist/
COPY src ./src
RUN npm run build

# Stage 2: Minimal production image running as non-root user
FROM node:26-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

# Install only production dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled output from builder stage
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts

# Prepare the Claim Check directory with node ownership for the shared volume
RUN mkdir -p /var/lib/paylink/settlements && chown node:node /var/lib/paylink/settlements

# Run as the built-in non-root 'node' user
USER node

EXPOSE 3000

CMD ["node", "dist/main.js"]
