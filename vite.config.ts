import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import wasm from "vite-plugin-wasm";

export default defineConfig({
  base: "",
  build: {
    chunkSizeWarningLimit: 1000,
    // Top-level await (used by the WebAssembly module) is supported natively.
    target: "es2022",
  },
  plugins: [wasm(), react()],
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3030",
        changeOrigin: true,
        secure: false,
        ws: true,
      },
    },
  },
});
