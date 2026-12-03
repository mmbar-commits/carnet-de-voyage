export interface SerializedPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const VAPID_PUBLIC_KEY = (
  import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
)?.trim() || '';

export function isVapidConfigured(): boolean {
  return Boolean(VAPID_PUBLIC_KEY);
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosBrowserNotStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const standalone =
    Boolean(nav.standalone) ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;
  return !standalone;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function serializeSubscription(
  sub: PushSubscription | null
): SerializedPushSubscription | null {
  if (!sub) return null;
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!sub.endpoint || !p256dh || !auth) return null;
  return {
    endpoint: sub.endpoint,
    p256dh,
    auth,
  };
}

export async function getExistingPushSubscription(): Promise<SerializedPushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return serializeSubscription(sub);
  } catch {
    return null;
  }
}

export async function subscribeToWebPush(): Promise<SerializedPushSubscription> {
  if (!isPushSupported()) {
    throw new Error('Web Push not supported on this device.');
  }
  if (!VAPID_PUBLIC_KEY) {
    throw new Error('VAPID public key is not configured.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('PERMISSION_DENIED');
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }

  const serialized = serializeSubscription(sub);
  if (!serialized) {
    throw new Error('Unable to serialize push subscription.');
  }
  return serialized;
}

export async function unsubscribeFromWebPush(): Promise<string | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return null;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    return endpoint;
  } catch {
    return null;
  }
}
