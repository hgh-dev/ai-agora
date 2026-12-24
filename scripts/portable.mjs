import { build } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
const result = await build({
  mode: "demo",
  build: {
    write: false,
    assetsInlineLimit: 1000000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
const svg = (name) =>
  "data:image/svg+xml;base64," +
  readFileSync("public/" + name + ".svg").toString("base64");
const js = result.output
  .find((v) => v.type === "chunk")
  .code.replaceAll("/logo.svg", svg("logo"))
  .replaceAll("</script", "<\\/script");
const css = result.output
  .find((v) => v.fileName.endsWith(".css"))
  .source.replaceAll("/agora.svg", svg("agora"));
writeFileSync(
  "AI-Agora-demo.html",
  '<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AI Agora · 로컬 데모</title><style>body{margin:0}' +
    css +
    '</style><div id="app"></div><script type="module">' +
    js +
    "</script></html>",
);
