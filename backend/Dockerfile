FROM golang:1.26.5-alpine AS build
ARG GOPROXY="https://proxy.golang.org|https://goproxy.cn|direct"
WORKDIR /app/backend
ENV GOWORK=off
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/cmd ./cmd
COPY backend/internal ./internal
RUN go generate ./cmd/ai2workspace
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/ai2workspace ./cmd/ai2workspace

FROM node:24.19.0-bookworm-slim AS runtimes
WORKDIR /opt/ai2workspace/pi
COPY backend/internal/agent/adapter/pi/runtime/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --ignore-scripts --no-audit --maxsockets=4 --fetch-retries=4
COPY backend/internal/agent/adapter/pi/runtime/*.ts ./
WORKDIR /opt/ai2workspace/render
COPY backend/internal/creation/adapter/remotion/runtime/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --ignore-scripts --no-audit --maxsockets=4 --fetch-retries=4
COPY backend/internal/creation/adapter/remotion/runtime/episode.jsx ./

FROM node:24.19.0-bookworm-slim
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
RUN sed -i s,http://deb.debian.org,https://deb.debian.org,g /etc/apt/sources.list.d/debian.sources && apt-get -o Acquire::Retries=3 update && apt-get -o Acquire::Retries=3 install -y --no-install-recommends ca-certificates chromium fonts-noto-cjk && rm -rf /var/lib/apt/lists/*
COPY --from=build /out/ai2workspace /usr/local/bin/ai2workspace
COPY --from=runtimes --chown=node:node /opt/ai2workspace /opt/ai2workspace
ENV AI_PI_ENTRY=/opt/ai2workspace/pi/runner.ts
ENV STUDIO_RENDER_RUNTIME=/opt/ai2workspace/render
ENV STUDIO_RENDER_BROWSER=/usr/bin/chromium
USER node
EXPOSE 3123
ENTRYPOINT ["/usr/local/bin/ai2workspace"]
