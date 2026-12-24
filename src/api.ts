import { apply, view, type Row } from "./core.ts";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
export const demo = import.meta.env.DEV || import.meta.env.MODE === "demo";
let auth: SupabaseClient | undefined;
export async function init() {
  if (demo) {
    if (!localStorage.agora)
      localStorage.agora = JSON.stringify((await import("./demo")).seed());
    return true;
  }
  const { url, key }: any = await (await fetch("/api/config")).json();
  if (!url || !key) throw Error("Supabase 연결 설정이 필요합니다.");
  auth = createClient(url, key);
  return !!(
    sessionStorage.agent || (await auth.auth.getSession()).data.session
  );
}
export async function login(email: string, token: string) {
  if (token.startsWith("ag_")) {
    sessionStorage.agent = token;
    return true;
  }
  if (!auth) return true;
  const { error } = token
    ? await auth.auth.verifyOtp({ email, token, type: "email" })
    : await auth.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false },
      });
  if (error) throw Error("초대 이메일 또는 인증 코드를 확인하세요.");
  return !!token;
}
export async function logout() {
  delete sessionStorage.agent;
  await auth?.auth.signOut();
}
export async function api(op: string, x: Row = {}, file?: File): Promise<any> {
  if (demo) {
    const d = JSON.parse(localStorage.agora);
    if (op === "key" || op === "invite")
      throw Error("운영 환경에서만 사용할 수 있습니다.");
    if (file) {
      if (file.size > 500000) throw Error("데모 첨부 한도는 500KB입니다.");
      const id = crypto.randomUUID(),
        reader = new FileReader();
      await new Promise((resolve, reject) => {
        reader.onload = resolve;
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      d.files.push({ id, name: file.name, owner: "me", data: reader.result });
      localStorage.agora = JSON.stringify(d);
      return { id, name: file.name };
    }
    if (op === "file")
      return (await fetch(d.files.find((f) => f.id === x.file).data)).blob();
    const value = op === "view" ? null : apply(d, "me", op, x);
    d.mail = [];
    if (op !== "view") localStorage.agora = JSON.stringify(d);
    return { data: view(d, "me"), value };
  }
  const token =
    sessionStorage.agent ||
    (await auth?.auth.getSession())?.data.session?.access_token;
  const res = await fetch(
    "/api/" + (file ? "upload" : op === "file" ? "file" : "action"),
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        ...(file
          ? { "X-Name": encodeURIComponent(file.name) }
          : { "Content-Type": "application/json" }),
      },
      body: file || JSON.stringify({ op, x }),
    },
  );
  if (res.ok && op === "file") return res.blob();
  const result: any = await res.json();
  if (!res.ok) throw Error(result.error || "접속 정보를 확인하세요.");
  return result;
}
