import { defineConfig } from "vite";

// `npm run dev:web` proxies /api to the local dev server (npm run dev:server).
export default defineConfig({
  root: __dirname,
  build: { outDir: "dist", emptyOutDir: true },
  server: { proxy: { "/api": "http://localhost:8888" } },
});
