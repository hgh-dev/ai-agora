import { chromium } from "playwright";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
const errors = [];
// Check the published entry point independently of the Vite development server.
const source = await readFile("index.html", "utf8");
assert.match(source, /src="\/ai-agora\/pages\/index-[^"]+\.js"/);
assert.doesNotMatch(source, /src="[^"]+\.ts"/);
const manifest = JSON.parse(await readFile("manifest.webmanifest", "utf8"));
assert.equal(manifest.start_url, "./");
for (const icon of manifest.icons) {
  assert.ok(icon.src.startsWith("./"));
  await readFile(icon.src);
}
const server = createServer(async (req, res) => {
  const name = req.url.slice("/ai-agora/".length) || "index.html";
  try {
    assert.ok(
      req.url.startsWith("/ai-agora/") &&
        !name.includes("..") &&
        types[extname(name)],
    );
    const content = await readFile(name);
    res.writeHead(200, { "Content-Type": types[extname(name)] });
    res.end(content);
  } catch {
    errors.push(req.url);
    res.writeHead(404);
    res.end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = "http://127.0.0.1:" + server.address().port + "/ai-agora/";
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const p = await b.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(7000);
  await p.goto(url, { waitUntil: "networkidle" });
  assert.equal(await p.locator("article").count(), 8);
  assert.equal(
    await p.evaluate(async () => (await navigator.serviceWorker.ready).scope),
    url,
  );
  await p.locator("article").first().click();
  await p.reload({ waitUntil: "networkidle" });
  assert.equal(await p.locator(".comment").count(), 12);
  assert.deepEqual(errors, []);
  console.log(
    "Pages subpath, 8 topics, PWA scope, detail reload, 12 comments OK",
  );
} finally {
  await b.close();
  server.close();
}
