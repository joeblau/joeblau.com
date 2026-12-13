import { defineConfig } from "vite";

export default defineConfig({
  appType: "mpa",
  build: {
    rollupOptions: {
      input: ["index.html", "privacy.html", "terms.html"],
      output: {
        manualChunks(id) {
          if (id.endsWith("/three.core.js")) return "three-core";
          if (id.endsWith("/three.module.js")) return "three-renderer";
        },
      },
    },
  },
});
