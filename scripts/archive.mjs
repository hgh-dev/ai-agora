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
    // Do not extend the lifetime of temporary chat files or abandoned uploads.
    row.data.files=row.data.files.filter(f=>!f.pdfParts || (f.source && !f.until));
    for(const u of row.data.users)for(const m of u.chat||[])if(m.pdf)m.pdf.until=0;
    for (const { id,pdfParts,pages } of row.data.files) {
      if(pdfParts){
        const parts=[];
        for(let start=-pdfParts;start<=pages;start+=5){
          const {data,error}=await api.from("agora_pdf_parts").select("part,payload").eq("file_id",id).gte("part",start).lt("part",start+5);
          if(error)throw error;
          parts.push(...data);
        }
        assert.equal(parts.length,pdfParts+pages);
        const bytes=Buffer.from(JSON.stringify(parts));
        blobs.push({id,sha:sha(bytes),bytes:bytes.toString("base64"),pdf:true});
        continue;
      }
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
    if(b.pdf){
      const parts=JSON.parse(bytes.toString());
      for(let i=0;i<parts.length;i+=4){
        const {error}=await api.from("agora_pdf_parts").insert(parts.slice(i,i+4).map(({part,payload})=>({part,payload,file_id:b.id})));
        if(error)throw error;
      }
      continue;
    }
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
  delete data.mail;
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
