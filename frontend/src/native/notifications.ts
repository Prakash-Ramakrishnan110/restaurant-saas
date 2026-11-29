import { isNativeApp } from "./bridge";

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
