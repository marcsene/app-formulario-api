import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// Ensure /api calls during dev go to backend (default port 4000)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiTarget = env.VITE_API_BASE || "http://localhost:4000";
  return {
    plugins: [react()],
    server: {
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
        },
        "/uploads": {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
