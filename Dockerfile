# Stage 1: Build the WASM encryption module with TinyGo.
# Use the official TinyGo image rather than unpacking a release tarball into
# golang:alpine: newer TinyGo release binaries need glibc and fail on Alpine.
# TinyGo 0.43.0 bundles Go 1.27 and supports go.mod versions up to 1.27.
FROM tinygo/tinygo:0.43.0 AS wasm-builder
USER root

WORKDIR /src
COPY crypto/ ./crypto/
COPY wasm/ ./wasm/

WORKDIR /src/wasm
# -opt=2 optimises for speed (~50% faster AES-GCM than the default -opt=z);
# -panic=trap drops panic-message code, which offsets most of the size cost.
# The module never panics on bad input (errors are returned to JS).
RUN tinygo build -o encryption.wasm -target wasm -no-debug -opt=2 -panic=trap wasm.go
RUN cp /usr/local/tinygo/targets/wasm_exec.js .

# Stage 2: Build the Go backend (embeds HTML templates; no Node.js/Svelte stage needed)
FROM golang:1.27.3-alpine AS backend-builder

ARG TARGETOS
ARG TARGETARCH
ARG TARGETVARIANT

WORKDIR /app/backend

COPY api/go.mod api/go.sum ./
RUN go mod download && go mod verify

COPY api .

RUN CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} go build -a \
    -trimpath \
    -ldflags='-w -s -extldflags "-static"' \
    -tags netgo,osusergo \
    -o paste .

# Empty upload dir, copied with the runtime user's ownership: the scratch
# image has no mkdir, and a root-owned /uploads is not writable by user 101.
RUN mkdir -p /out/uploads

# Stage 3: Final stage
FROM scratch

ENV GIN_MODE=release
ENV UPLOAD_DIR=/uploads
ENV WEB_DIR=/web
ENV FILES_RETENTION_DAYS=7
ENV MAX_FILE_SIZE=2GB
ENV ID_SIZE=128
ENV KEY_SIZE=256

COPY --from=backend-builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/

COPY --from=backend-builder --chown=101:101 /app/backend/paste /paste
COPY --from=backend-builder --chown=101:101 /out/uploads /uploads
COPY --chown=101:101 web/static /web
COPY --from=wasm-builder --chown=101:101 /src/wasm/encryption.wasm /web/encryption.wasm
COPY --from=wasm-builder --chown=101:101 /src/wasm/wasm_exec.js /web/wasm_exec.js

VOLUME ["/uploads"]

USER 101

EXPOSE 8080

ENTRYPOINT ["/paste"]
CMD []

ARG GIT_COMMIT
ARG GIT_BRANCH
ARG BUILD_DATE
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/jonasbg/paste" \
      org.opencontainers.image.revision="$GIT_COMMIT" \
      org.opencontainers.image.ref.name="$GIT_BRANCH" \
      org.opencontainers.image.created="$BUILD_DATE" \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.title="paste" \
      org.opencontainers.image.description="Zero-knowledge file sharing server with client-side encryption" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.vendor="jonasbg" \
      org.opencontainers.image.url="https://github.com/jonasbg/paste" \
      org.opencontainers.image.documentation="https://github.com/jonasbg/paste/tree/main/.github/docs"
