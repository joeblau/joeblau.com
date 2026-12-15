import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

export default defineConfig({
  appType: "mpa",
  build: {
    rollupOptions: { input: ["index.html", "player/index.html"] },
  },
  plugins: [{
    name: "blaulux-specimen",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        // Both pages render the tester before the module or webfont finishes loading.
        return html.replace("<!-- specimen -->", readFileSync("src/specimen.html", "utf8"));
      },
    },
  }],
});
