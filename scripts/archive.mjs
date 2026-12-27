import { createClient } from "@supabase/supabase-js";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export async function archive(api, mode, path) {
  const bucket = api.storage.from("agora");
  const { data: row, error } = await api
    .from("agora")
    .select("*")
    .eq("id", 1)
    .single();
  if (error) throw error;
  if (mode === "save") {
    const blobs = [];
    for (const { id } of row.data.files) {
      const { data, error } = await bucket.download(id);
      if (error) throw error;
      const bytes = Buffer.from(await data.arrayBuffer());
      blobs.push({ id, sha: sha(bytes), bytes: bytes.toString("base64") });
    }
    await writeFile(path, JSON.stringify({ data: row.data, blobs }), {
      flag: "wx",
      mode: 0o600,
    });
    return;
  }
  assert.equal(mode, "restore-empty");
  assert.ok(
    Object.values(row.data).every((v) => Array.isArray(v) && !v.length),
    "빈 데이터베이스만 복구 가능합니다.",
  );
  const { data, blobs } = JSON.parse(await readFile(path, "utf8"));
  assert.deepEqual(
    blobs.map((b) => b.id),
    data.files.map((f) => f.id),
  );
  for (const b of blobs) {
    assert.match(b.id, /^[a-f0-9-]{36}$/);
    const bytes = Buffer.from(b.bytes, "base64");
    assert.equal(sha(bytes), b.sha);
    const { error } = await bucket.upload(b.id, bytes, {
      upsert: false,
      contentType: "application/octet-stream",
    });
    if (error) throw error;
  }
  for (const u of data.users) {
    delete u.hash;
    delete u.sessions;
    delete u.apiHash;
    delete u.apiIssued;
    delete u.apiLast;
    delete u.apiMailOff;
  }
  for (const m of data.mail) if (m.state !== "발송") m.state = "취소";
  const r = await api
    .from("agora")
    .update({ data, revision: row.revision + 1 })
    .eq("revision", row.revision)
    .eq("id", 1)
    .select("id")
    .single();
  if (r.error) throw r.error;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const { SUPABASE_URL, SERVICE_KEY } = process.env;
  await archive(
    createClient(SUPABASE_URL, SERVICE_KEY),
    process.argv[2],
    process.argv[3],
  );
}
