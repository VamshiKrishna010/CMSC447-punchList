# PunchList web image: builds the React app and serves it with Caddy, which also proxies /api
# to the backend (SRS 2.3.2). Build from frontend/: docker build -t punchlist-web frontend
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Production build: real API at /api, mock service worker off.
ENV VITE_API_BASE_URL=/api \
    VITE_USE_MOCKS=false
RUN npm run build

FROM caddy:2-alpine
COPY --from=build /app/dist /srv
# deploy/Caddyfile is mounted at /etc/caddy/Caddyfile by deploy/docker-compose.yml.
