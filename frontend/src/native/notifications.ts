import { getInstalledAppVersion, getOrCreateDeviceId, isNativeApp } from "./bridge";
import { apiClient } from "../api/client";

export interface StaffAlertInput {
  kind: "ready" | "request" | "new-orders";
  targetLabel?: string;
  requestType?: string;
  count?: number;
}

export interface FormattedStaffAlert {
  title: string;
  body: string;
  route: string;
}

/**
 * Formats lock-screen notifications for staff phones.
 * Privacy rule: guest names, kitchen notes, and prices are NEVER shown.
 */
export function formatStaffLockScreenAlert(input: StaffAlertInput): FormattedStaffAlert {
  const safeTarget = (input.targetLabel || "Table").trim();
  if (input.kind === "ready") {
    return {
      title: `${safeTarget} ready`,
      body: "Tap to open Ready to serve",
      route: "/orders/ready",
    };
  }
  if (input.kind === "request") {
    const reqWord = (input.requestType || "help").toLowerCase().replace(/_/g, " ");
    return {
      title: `${safeTarget} needs ${reqWord}`,
      body: "Tap to open Requests",
      route: "/orders/ready?tab=requests",
    };
  }
  const count = input.count ?? 1;
  return {
    title: count > 1 ? `${count} new orders` : "New order",
    body: "Tap to open Orders",
    route: "/orders/live",
  };
}

interface CapLocalNotificationsPlugin {
  requestPermissions?: () => Promise<{ display?: string }>;
  schedule?: (options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      extra?: Record<string, string>;
    }>;
  }) => Promise<void>;
}

function getLocalNotificationsPlugin(): CapLocalNotificationsPlugin | null {
  if (typeof window === "undefined") return null;
  const cap = (
    window as unknown as {
      Capacitor?: { Plugins?: { LocalNotifications?: CapLocalNotificationsPlugin } };
    }
  ).Capacitor;
  return cap?.Plugins?.LocalNotifications ?? null;
}

export async function requestStaffNotificationPermission(): Promise<boolean> {
  const plugin = getLocalNotificationsPlugin();
  if (plugin?.requestPermissions) {
    try {
      const res = await plugin.requestPermissions();
      return res?.display === "granted";
    } catch {
      return false;
    }
  }
  if (typeof Notification !== "undefined" && typeof Notification.requestPermission === "function") {
    try {
      const res = await Notification.requestPermission();
      return res === "granted";
    } catch {
      return false;
    }
  }
  return true;
}

export async function dispatchStaffLockScreenAlert(input: StaffAlertInput): Promise<void> {
  if (!isNativeApp()) return;
  const formatted = formatStaffLockScreenAlert(input);
  const plugin = getLocalNotificationsPlugin();
  if (plugin?.schedule) {
    try {
      await plugin.schedule({
        notifications: [
          {
            id: Math.floor(Date.now() % 2147483647),
            title: formatted.title,
            body: formatted.body,
            extra: { route: formatted.route },
          },
        ],
      });
    } catch {
      // Non-blocking fallback
    }
  }
}

interface CapPushNotificationsPlugin {
  requestPermissions?: () => Promise<{ receive?: string }>;
  register?: () => Promise<void>;
  addListener?: (
    eventName: string,
    cb: (data: { value?: string; notification?: { data?: { route?: string } } }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

let pushListenersBound = false;

/**
 * Registers either Android FCM (native Capacitor app) or Chrome Web Push (PWA)
 * so waiters/staff still get notifications when the app is closed or minimized.
 */
export async function registerStaffPushNotifications(
  promptUser = false
): Promise<{ enabled: boolean; mode: "fcm" | "webpush" | "none"; message: string }> {
  if (typeof window === "undefined") {
    return { enabled: false, mode: "none", message: "Unsupported environment." };
  }

  if (isNativeApp()) {
    const cap = (
      window as unknown as {
        Capacitor?: { Plugins?: { PushNotifications?: CapPushNotificationsPlugin } };
      }
    ).Capacitor;
    const pushPlugin = cap?.Plugins?.PushNotifications;
    if (!pushPlugin?.register) {
      return { enabled: false, mode: "none", message: "Native push plugin not available." };
    }
    try {
      if (promptUser && pushPlugin.requestPermissions) {
        const perm = await pushPlugin.requestPermissions();
        if (perm?.receive !== "granted") {
          return { enabled: false, mode: "none", message: "Notification permission denied." };
        }
      }
      if (!pushListenersBound && pushPlugin.addListener) {
        pushListenersBound = true;
        await pushPlugin.addListener("registration", async (tokenData) => {
          const token = (tokenData?.value || "").trim();
          if (!token) return;
          try {
            const [deviceId, appInfo] = await Promise.all([
              getOrCreateDeviceId(),
              getInstalledAppVersion(),
            ]);
            await apiClient.put("/devices/me/", {
              device_id: deviceId,
              app_version: appInfo.name,
              push_enabled: true,
              push_token: token,
            });
          } catch {
            // Best-effort sync
          }
        });
        await pushPlugin.addListener("pushNotificationActionPerformed", (action) => {
          const route = action?.notification?.data?.route;
          if (route && typeof window !== "undefined") {
            window.location.assign(route);
          }
        });
      }
      await pushPlugin.register();
      return { enabled: true, mode: "fcm", message: "Android background alerts enabled." };
    } catch {
      return { enabled: false, mode: "none", message: "Could not register Android push." };
    }
  }

  // Browser / Chrome PWA Web Push
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return {
      enabled: false,
      mode: "none",
      message: "Browser push is not supported on this device.",
    };
  }
  try {
    const cfgRes = await apiClient.get<{ configured: boolean; vapid_public_key: string }>(
      "/push/subscribe/"
    );
    if (!cfgRes.data?.configured || !cfgRes.data?.vapid_public_key) {
      return {
        enabled: false,
        mode: "none",
        message: "Server VAPID keys are not set yet.",
      };
    }

    if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
      if (!promptUser) {
        return { enabled: false, mode: "none", message: "Permission not granted yet." };
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        return { enabled: false, mode: "none", message: "Notification permission denied." };
      }
    }

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const appKey = urlBase64ToUint8Array(cfgRes.data.vapid_public_key);
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appKey.buffer as ArrayBuffer,
      });
    }
    const jsonSub = sub.toJSON();
    await apiClient.post("/push/subscribe/", {
      endpoint: jsonSub.endpoint,
      keys: jsonSub.keys,
    });
    return { enabled: true, mode: "webpush", message: "Chrome background alerts enabled!" };
  } catch {
    return { enabled: false, mode: "none", message: "Could not enable browser push alerts." };
  }
}

export async function sendStaffTestPush(): Promise<{
  delivered: boolean;
  configured: boolean;
  message: string;
}> {
  const res = await apiClient.post<{
    delivered: boolean;
    configured: boolean;
    message: string;
  }>("/devices/me/test-push/", {});
  return res.data;
}
