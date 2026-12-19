import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const desktop = process.env.OPENSTREAMDECK_EDITOR;

export default defineConfig({
  plugins: [react()],
  server: desktop ? { proxy: { "/api": { target: desktop, changeOrigin: true } } } : {},
});
