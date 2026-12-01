import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Addresses come from src/deployment.gen.ts (npm run gen, from contracts/deployments/1301.json).
  server: { fs: { allow: [".."] } },
});
