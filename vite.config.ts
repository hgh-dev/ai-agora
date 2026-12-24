import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
const version = new Date().toISOString();
export default defineConfig({
  root: "src",
  publicDir: "../public",
  build: { outDir: "../dist", emptyOutDir: true },
  define: { __BUILD__: JSON.stringify(version) },
  plugins: [
    vue(),
    {
      name: "version",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify(version),
        });
      },
    },
  ],
});
