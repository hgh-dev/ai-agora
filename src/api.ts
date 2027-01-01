import { apply, view, chatRoom, type Row } from "./core.ts";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
export const demo = import.meta.env.DEV || import.meta.env.MODE === "demo";
export const edge =
  import.meta.env.MODE === "pages"
    ? "https://mgaeucfctuxdswlkaiym.supabase.co/functions/v1/agora"
    : "";
let auth: SupabaseClient | undefined;
const remembered = "ai-agora-remembered-agent";
function forgetAgent() {
  if (localStorage.getItem(remembered) === sessionStorage.agent)
    localStorage.removeItem(remembered);
  delete sessionStorage.agent;
}
export async function init() {
  if (demo) {
    if (!localStorage.agora)
      localStorage.agora = JSON.stringify((await import("./demo")).seed());
    return true;
  }
  const { url, key }: any = await (
    await fetch(edge + "/api/config", { cache: "no-store" })
  ).json();
  if (!url || !key) throw Error("Supabase 연결 설정이 필요합니다.");
  auth = createClient(url, key, {
    auth: {
      flowType: "pkce",
      storageKey: "ai-agora-auth",
      detectSessionInUrl: false,
    },
  });
  if (sessionStorage.agent || (await auth.auth.getSession()).data.session)
    return true;
  const saved = localStorage.getItem(remembered);
  if (saved) sessionStorage.agent = saved;
  return !!saved;
}
export async function loginAgent(
  username: string,
  password: string,
  remember = false,
) {
  if (!username.trim() || !password)
    throw Error("비서 아이디와 비밀번호를 입력하세요.");
  const res = await fetch(edge + "/api/agent-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, remember, persistent: remember }),
    cache: "no-store",
  });
  const result: any = await res.json();
  if (!res.ok || !result.session)
    throw Error(result.error || "비서 로그인 실패");
  sessionStorage.agent = result.session;
  if (remember) localStorage.setItem(remembered, result.session);
  else localStorage.removeItem(remembered);
  return true;
}
export async function login(email: string, token: string, register = false) {
  if (!edge && token.startsWith("ag_")) {
    sessionStorage.agent = token;
    return true;
  }
  if (!auth) return true;
  if (edge) {
    const credentials = { email: email.trim(), password: token };
    if (!email.trim() || !token) throw Error("이메일과 비밀번호를 입력하세요.");
    if (register && token.length < 12)
      throw Error("비밀번호는 12자 이상으로 정해 주세요.");
    const { error, data } = register
      ? await auth.auth.signUp({
          ...credentials,
          options: {
            emailRedirectTo: new URL(import.meta.env.BASE_URL, location.origin)
              .href,
          },
        })
      : await auth.auth.signInWithPassword(credentials);
    if (error)
      throw Error(
        error.status === 429
          ? "요청이 많습니다. 잠시 후 다시 시도하세요."
          : register
            ? "가입할 수 없습니다. 초대 주소와 기존 가입 여부를 확인하세요."
            : "이메일, 비밀번호와 이메일 인증 여부를 확인하세요.",
      );
    localStorage.removeItem(remembered);
    delete sessionStorage.agent;
    return !!data.session;
  }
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
  if (sessionStorage.agent) {
    await api("agentLogout").catch(() => {});
    forgetAgent();
    return;
  }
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
      d.files.push({ id, name: file.name, owner: "me", data: reader.result, ...(/\.pdf$/i.test(file.name)?{pdfParts:1,pages:1,draftUntil:Date.now()+86400000}:{}) });
      localStorage.agora = JSON.stringify(d);
      return { id, name: file.name };
    }
    if (op === "file")
      return (await fetch(d.files.find((f) => f.id === x.file).data)).blob();
    if(op==="chatPhoto")return {jpeg:localStorage["preview-"+x.id]};
    const oldPhotos=op==="chatReset"?chatRoom(d,d.users.find(u=>u.id==="me"),x.space).messages:[];
    const value = op === "view" ? null : apply(d, "me", op, x);
    for(const m of oldPhotos)localStorage.removeItem("preview-"+m.id);
    if(op==="chatDelete")localStorage.removeItem("preview-"+x.id);
    if(op==="chatSend" && x.jpeg){
      const m=chatRoom(d,d.users.find(u=>u.id==="me"),x.space).messages.at(-1)!;
      m.photoUntil=Date.now()+604800000;
      localStorage["preview-"+m.id]=x.jpeg;
    }
    if (op !== "view") localStorage.agora = JSON.stringify(d);
    return { data: view(d, "me"), value };
  }
  const token =
    sessionStorage.agent ||
    (await auth?.auth.getSession())?.data.session?.access_token;
  const res = await fetch(
    edge + "/api/" + (file ? "upload" : op === "file" ? "file" : "action"),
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
  if (
    res.status === 401 &&
    sessionStorage.agent &&
    sessionStorage.agent === token
  ) {
    forgetAgent();
    throw Object.assign(
      new Error("비서 세션이 종료되었습니다. 다시 로그인하세요."),
      { expired: true },
    );
  }
  if (res.ok && op === "file") return res.blob();
  const result: any = await res.json();
  if (!res.ok) throw Error(result.error || "접속 정보를 확인하세요.");
  return result;
}

// Broadcast is only an invalidation hint. Never trust content from a channel.
export function listenComments(id: string, update: () => void) {
  if (!auth) {
    const changed = (event: StorageEvent) => {
      if (event.key === "agora") update();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }
  const client = auth;
  const channel = client.channel("comments-" + id)
    .on("broadcast", { event: "changed" }, update)
    .subscribe(status => {
      if (status === "SUBSCRIBED") update();
    });
  return () => { void client.removeChannel(channel); };
}
