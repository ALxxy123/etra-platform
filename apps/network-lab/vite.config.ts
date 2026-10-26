import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  optimizeDeps: { include: ["@etra/network-core"] },
  server: { strictPort: true, proxy: { "/api": "http://127.0.0.1:4100" } },
  build: {
    outDir: "dist",
    commonjsOptions: { include: [/node_modules/, /network-core[\\/]dist/] },
  },
});
