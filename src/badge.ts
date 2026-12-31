import { ref } from "vue";
import { api, edge } from "./api";

export const supported = !!edge && "serviceWorker" in navigator &&
  "PushManager" in window && "Notification" in window;
export const subscribed = ref(false);
export const changing = ref(false);
const ownerKey = "agora-push-owner";

export async function badge(count: number) {
  try {
    if (count) await navigator.setAppBadge?.(count);
    else await navigator.clearAppBadge?.();
  } catch { /* OS badge settings vary. */ }
  if (!count && "serviceWorker" in navigator) {
    const reg = await navigator.serviceWorker.getRegistration();
    const notices = await reg?.getNotifications?.();
    notices?.filter(n => /^agora-unread(:|$)/.test(n.tag)).forEach(n => n.close());
  }
}

export async function inspectDevice(id: string) {
  if (!supported) return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub && localStorage[ownerKey] !== id) await sub.unsubscribe();
  subscribed.value = !!sub && localStorage[ownerKey] === id;
}
export async function disableDevice() {
  if (!supported || !localStorage[ownerKey]) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await sub.unsubscribe();
    await api("pushDevice", {endpoint:sub.endpoint, remove:true}).catch(() => {});
  }
  localStorage.removeItem(ownerKey);
  subscribed.value = false;
}
export async function toggleDevice(id: string, notify: (text:string) => void) {
  changing.value = true;
  try {
    if (subscribed.value) {
      await disableDevice();
      return notify("이 기기의 푸시 알림을 껐습니다.");
    }
    if (await Notification.requestPermission() !== "granted")
      return notify("기기 설정에서 AI Agora 알림을 허용해 주세요.");
    const reg = await navigator.serviceWorker.ready;
    const {value} = await api("pushKey");
    const sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:value});
    try {
      await api("pushDevice", sub.toJSON());
    } catch (err) {
      await sub.unsubscribe();
      throw err;
    }
    localStorage[ownerKey] = id;
    subscribed.value = true;
    notify("이 기기의 푸시 알림을 켰습니다.");
  } catch (err) {
    notify("푸시 알림 설정 실패 · " + (err as Error).message);
  } finally { changing.value = false; }
}
