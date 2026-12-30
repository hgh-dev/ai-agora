// GitHub Pages publishes main at /. Keep its assets apart from the Worker build.
import { build } from "vite";
import { copyFileSync } from "node:fs";
await build({
  mode: "pages",
  base: "/ai-agora/",
  build: {
    outDir: "../dist-pages",
    assetsDir: "pages",
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: "supabase", test: /@supabase/ }] } },
    },
    emptyOutDir: true,
  },
});
for (const file of [
  "index.html",
  "version.json",
  "sw.js",
  "192.png",
  "notification.png",
  "512.png",
  "logo.svg",
  "agora.svg",
  "manifest.webmanifest",
]) {
  copyFileSync("dist-pages/" + file, file);
}
import { cpSync } from "node:fs";
cpSync("dist-pages/pages", "pages", { recursive: true });
copyFileSync(
  "node_modules/@fontsource-variable/noto-sans-kr/LICENSE",
  "pages/Noto-Sans-KR-LICENSE.txt",
);
