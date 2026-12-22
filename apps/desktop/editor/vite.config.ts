import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const desktop = process.env.OPENSTREAMDECK_EDITOR;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react") || id.includes("node_modules/react-dom") || id.includes("node_modules/scheduler")) {
            return "react";
          }
          if (id.includes("node_modules/@base-ui") || id.includes("node_modules/cmdk")) {
            return "ui-primitives";
          }
          if (id.includes("node_modules/@dnd-kit")) {
            return "dnd";
          }
          if (id.includes("node_modules/@phosphor-icons")) {
            return "icons";
          }
          return undefined;
        },
      },
    },
  },
  server: desktop ? { proxy: { "/api": { target: desktop, changeOrigin: true } } } : {},
});
