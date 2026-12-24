
// AI Agora 즉시 발송 · 기존 Code.gs 맨 아래에 추가
function enableInstant() {
  const url = ScriptApp.getService().getUrl();
  if (!url || !url.endsWith("/exec")) throw Error("먼저 웹 앱으로 새 배포를 완료하세요.");
  const store = PropertiesService.getScriptProperties();
  const key = store.getProperty("agoraWakeKey") || Utilities.getUuid() + Utilities.getUuid();
  store.setProperty("agoraWakeKey", key);
  request_({action:"instant", url:url, key:key});
  console.log("확인 요청을 보냈습니다. 잠시 후 AI Agora 설정에서 즉시 발송 연결 상태를 확인하세요.");
}

function doPost(e) {
  const out = ContentService.createTextOutput("ok");
  if (!e || !e.postData || e.postData.length > 512) return out;
  let signal;
  try { signal = JSON.parse(e.postData.contents); } catch (_) { return out; }
  if (!signal || typeof signal.data !== "string" || !/^(check|send):[0-9]{13}:[0-9a-f-]{36}$/.test(signal.data)) return out;
  const parts = signal.data.split(":");
  if (Math.abs(Date.now() - Number(parts[1])) > 120000) return out;
  const key = PropertiesService.getScriptProperties().getProperty("agoraWakeKey");
  if (!key) return out;
  const mac = Utilities.base64Encode(Utilities.computeHmacSha256Signature(signal.data, key, Utilities.Charset.UTF_8));
  if (mac !== signal.mac) return out;
  const cache = CacheService.getScriptCache();
  if (cache.get(parts[2])) return out;
  cache.put(parts[2], "1", 300);
  if (parts[0] === "check") request_({action:"verified",nonce:parts[2]});
  else deliver();
  return out;
}
