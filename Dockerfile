# Build stage
#
# Debian-based (not alpine): onnxruntime-node's native binding used for
# background removal ships prebuilt glibc binaries with no musl/Alpine
# support, so the whole image needs a glibc base.
FROM node:24-slim AS builder

# onnxruntime-node 1.17.3's Linux postinstall downloads an optional CUDA
# archive that currently returns 404. This application uses its CPU runtime.
ARG ONNXRUNTIME_NODE_INSTALL_CUDA=skip
ENV npm_config_onnxruntime_node_install_cuda=${ONNXRUNTIME_NODE_INSTALL_CUDA}

# Enable corepack for pnpm
RUN corepack enable && corepack prepare pnpm@12.26.0 --activate

WORKDIR /app

# Install dependencies
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# Copy source code
COPY . .

# Build the application
RUN mkdir -p public && pnpm build

# Development stage
#
# Used by docker-compose.local.yml. Only installs dependencies here; the
# actual source is bind-mounted at runtime so `next dev` picks up edits and
# hot-reloads without rebuilding the image.
FROM node:24-slim AS dev

ARG ONNXRUNTIME_NODE_INSTALL_CUDA=skip
ENV npm_config_onnxruntime_node_install_cuda=${ONNXRUNTIME_NODE_INSTALL_CUDA}

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    zip \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@12.26.0 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

ENV NODE_ENV=development
ENV UPLOAD_DIR=/tmp/uploads
ENV OUTPUT_DIR=/tmp/output
# Bind mounts on macOS/Windows don't propagate native fs change events into
# the container, so Next.js has to fall back to polling to see file edits.
ENV WATCHPACK_POLLING=true

RUN mkdir -p /tmp/uploads /tmp/output

EXPOSE 3003

CMD ["pnpm", "exec", "next", "dev", "-H", "0.0.0.0", "-p", "3003"]

# Production stage
FROM node:24-slim AS runner

# Install FFmpeg, zip, and libgomp1 (OpenMP runtime required by onnxruntime-node)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    zip \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Enable corepack for pnpm
RUN corepack enable && corepack prepare pnpm@12.26.0 --activate

WORKDIR /app

# Set environment variables
ENV NODE_ENV=production
ENV UPLOAD_DIR=/tmp/uploads
ENV OUTPUT_DIR=/tmp/output

# Create necessary directories
RUN mkdir -p /tmp/uploads /tmp/output

# Copy built application
COPY --from=builder /app/package.json ./
COPY --from=builder /app/pnpm-lock.yaml ./
COPY --from=builder /app/pnpm-workspace.yaml ./
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/next.config.js ./
COPY --from=builder /app/tsconfig.json ./
COPY --from=builder /app/mcp ./mcp
COPY --from=builder /app/lib ./lib
COPY --from=builder /app/scripts ./scripts

# Expose port
EXPOSE 3003 3004

# Start the application
CMD ["pnpm", "start"]
