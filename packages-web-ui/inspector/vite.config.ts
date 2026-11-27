import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: "dist/public",
    emptyOutDir: true,
    reportCompressedSize: false,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:4317",
      "/kley-tokens.css": "http://127.0.0.1:4317",
      "/fonts": "http://127.0.0.1:4317",
      "/benchmarks": "http://127.0.0.1:4317",
    },
  },
});
