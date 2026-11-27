FROM node:24-bookworm-slim AS builder

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.7.0 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json tsconfig.json ./
COPY packages-common ./packages-common
COPY packages-processing-steps ./packages-processing-steps
COPY packages-datasets ./packages-datasets
COPY packages-pipeline ./packages-pipeline
COPY packages-web-ui ./packages-web-ui
COPY scripts ./scripts

RUN pnpm install --frozen-lockfile && pnpm exec turbo run build --filter=@forge/inspector...

FROM node:24-bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    python3 \
    python3-venv \
    poppler-utils \
    libreoffice-writer-nogui \
  && rm -rf /var/lib/apt/lists/*

COPY packages-processing-steps/document-text/requirements.txt /tmp/document-text-requirements.txt
RUN python3 -m venv /opt/document-text-venv \
  && /opt/document-text-venv/bin/pip install --no-cache-dir -r /tmp/document-text-requirements.txt \
  && rm -f /tmp/document-text-requirements.txt

COPY packages-processing-steps/document-text/certs/russian-trusted-root-ca.pem /usr/local/share/ca-certificates/russian-trusted-root-ca.crt
RUN update-ca-certificates

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages-common ./packages-common
COPY --from=builder /app/packages-processing-steps ./packages-processing-steps
COPY --from=builder /app/packages-datasets/category-evals ./packages-datasets/category-evals
COPY --from=builder /app/packages-pipeline ./packages-pipeline
COPY --from=builder /app/packages-web-ui ./packages-web-ui
COPY --from=builder /app/scripts ./scripts

RUN mkdir -p /app/outputs/web-runs /app/outputs/mail

ENV NODE_ENV=production \
  INSPECTOR_HOST=0.0.0.0 \
  INSPECTOR_PORT=4317 \
  DOCUMENT_TEXT_PYTHON=/opt/document-text-venv/bin/python3 \
  NODE_EXTRA_CA_CERTS=/app/packages-processing-steps/document-text/certs/russian-trusted-root-ca.pem

EXPOSE 4317

CMD ["node", "packages-web-ui/inspector/server.mjs"]
