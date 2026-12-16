FROM rust:1.100-alpine AS backend
WORKDIR /home/rust/src
RUN apk --no-cache add musl-dev openssl-dev
COPY . .
# Only the server is built natively; rustpad-wasm is built by wasm-pack below.
RUN cargo test --release --locked -p rustpad-server
RUN cargo build --release --locked -p rustpad-server

# The WebAssembly and frontend outputs are architecture-independent:
# build them natively on the build platform instead of emulating amd64.
FROM --platform=$BUILDPLATFORM rust:1.100-alpine AS wasm
ARG WASM_PACK_VERSION=0.15.1
WORKDIR /home/rust/src
RUN apk --no-cache add curl musl-dev
RUN set -eu; \
    arch="$(uname -m)"; \
    case "$arch" in \
      x86_64)  sha=410101009739b9d01c7d5affaaad6e9c9a24b4cba6791a4805db8e89b9bf7af2 ;; \
      aarch64) sha=7004853c7925ae1984033b5f25866ec604bbc921ef956d5e6c5595bc5af6d30c ;; \
      *) echo "unsupported build architecture: $arch" >&2; exit 1 ;; \
    esac; \
    name="wasm-pack-v${WASM_PACK_VERSION}-${arch}-unknown-linux-musl"; \
    curl -sSfLo /tmp/wasm-pack.tar.gz \
      "https://github.com/rustwasm/wasm-pack/releases/download/v${WASM_PACK_VERSION}/${name}.tar.gz"; \
    echo "${sha}  /tmp/wasm-pack.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/wasm-pack.tar.gz -C /tmp; \
    install -m 0755 "/tmp/${name}/wasm-pack" /usr/local/bin/wasm-pack; \
    rm -rf /tmp/wasm-pack.tar.gz "/tmp/${name}"
COPY . .
RUN wasm-pack build rustpad-wasm

FROM --platform=$BUILDPLATFORM node:26-alpine AS frontend
WORKDIR /usr/src/app
COPY package.json package-lock.json ./
COPY --from=wasm /home/rust/src/rustpad-wasm/pkg rustpad-wasm/pkg
# No install scripts needed (esbuild uses its prebuilt optional package).
RUN npm ci --ignore-scripts
COPY . .
ARG GITHUB_SHA
ENV VITE_SHA=${GITHUB_SHA}
# Release tag (e.g. v1.1.1) for builds of a tag, empty otherwise.
ARG RUSTPAD_VERSION
ENV VITE_VERSION=${RUSTPAD_VERSION}
RUN npm run check
RUN npm run build

FROM scratch
COPY --from=frontend /usr/src/app/dist dist
COPY --from=backend /home/rust/src/target/release/rustpad-server .
USER 1000:1000
CMD [ "./rustpad-server" ]
