import { build } from "esbuild";
import { readFileSync } from "node:fs";
const version = JSON.parse(
  readFileSync("node_modules/@supabase/supabase-js/package.json"),
).version;
await build({
  entryPoints: ["supabase/functions/agora/index.ts"],
  platform: "neutral",
  format: "esm",
  bundle: true,
  outfile: "dist-edge/index.js",
  alias: { "@supabase/supabase-js": "npm:@supabase/supabase-js@" + version },
  external: ["npm:*"],
});
