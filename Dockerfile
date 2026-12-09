FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY frontend/package*.json frontend/
RUN npm ci --prefix frontend --include=dev
COPY frontend/ frontend/
RUN npm run build --prefix frontend

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production CHROME_BIN=/usr/bin/chromium
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 chromium fonts-liberation fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY backend/package*.json backend/
RUN npm ci --prefix backend --omit=dev --ignore-scripts
COPY --chown=node:node backend/ backend/
COPY --from=build --chown=node:node /app/frontend/dist/ frontend/dist/
WORKDIR /app/backend
RUN chown -R node:node /app/backend
USER node
EXPOSE 8888
CMD ["node","src/server.js"]
