import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import { KeepAwake } from "@capacitor-community/keep-awake";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";

const REFRESH_KEY = "smf_native_refresh_token";
const DEVICE_ID_KEY = "smf_native_device_id";
const EXPLAINER_SEEN_KEY = "smf_native_explainer_seen";

export interface NativeTestShim {
  secureStorage?: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    remove: (key: string) => Promise<void>;
  };
  appVersionCode?: number;
  appVersionName?: string;
}

declare global {
  interface Window {
    __SMF_NATIVE_SHIM__?: NativeTestShim;
  }
}

export function isNativeApp(): boolean {
  if (typeof window !== "undefined" && window.__SMF_NATIVE_SHIM__) {
    return true;
  }
  if (import.meta.env.VITE_NATIVE === "1") {
    return true;
  }
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const DEFAULT_NATIVE_API_ORIGIN = "https://servemyfood.fusionengine.in";

function getNativeApiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
  if (raw) return raw;
  try {
    if (Capacitor.isNativePlatform()) {
      return DEFAULT_NATIVE_API_ORIGIN;
    }
  } catch {
    // Ignore
  }
  return "";
}

export function getApiBaseUrl(): string {
  if (isNativeApp()) {
    const origin = getNativeApiOrigin();
    if (origin) {
      return `${origin}/api/v1`;
    }
  }
  return "/api/v1";
}

export function resolveMediaUrl(url?: string | null): string {
  const clean = (url || "").trim();
  if (!clean) return "";
  if (/^(https?:|data:|blob:)/i.test(clean)) return clean;
  if (isNativeApp() && clean.startsWith("/")) {
    const origin = getNativeApiOrigin();
    if (origin) {
      return `${origin}${clean}`;
    }
  }
  return clean;
}

const SECURE_PROBE_KEY = "smf_secure_storage_probe";
let secureStoreRepaired = false;

function isCorruptedStoreError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || "").toLowerCase();
  return (
    msg.includes("invalid format") ||
    msg.includes("keystore") ||
    msg.includes("badpadding") ||
    msg.includes("securityexception") ||
    msg.includes("generalsecurity")
  );
}

/**
 * Probes the Android Keystore / EncryptedSharedPreferences backing store and
 * clears it once if it is corrupted ("The data in the store is in an invalid
 * format"). Only non-sensitive device keys live here; auth tokens are
 * re-issued via refresh/login and offline orders are stored in IndexedDB +
 * localStorage, so clearing is safe and never loses queued orders.
 */
export async function repairSecureStorageIfNeeded(): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || secureStoreRepaired) return false;
  if (typeof window !== "undefined" && window.__SMF_NATIVE_SHIM__?.secureStorage) {
    return false;
  }
  try {
    const probe = `probe-${Date.now()}`;
    await SecureStorage.set(SECURE_PROBE_KEY, probe);
    const readBack = await SecureStorage.get(SECURE_PROBE_KEY);
    if (readBack === probe) {
      await SecureStorage.remove(SECURE_PROBE_KEY).catch(() => undefined);
      return false;
    }
    throw new Error("Secure storage read-back mismatch");
  } catch (err) {
    if (!isCorruptedStoreError(err) && !String(err).includes("mismatch")) {
      return false;
    }
    try {
      await SecureStorage.clear();
    } catch {
      // Ignore secondary clear failures; fall through to localStorage anyway
    }
    secureStoreRepaired = true;
    return true;
  }
}

async function secureGet(key: string): Promise<string | null> {
  if (typeof window !== "undefined" && window.__SMF_NATIVE_SHIM__?.secureStorage) {
    return window.__SMF_NATIVE_SHIM__.secureStorage.get(key);
  }
  try {
    const val = await SecureStorage.get(key);
    if (typeof val === "string") return val;
  } catch (err) {
    // Corrupted Keystore/EncryptedSharedPreferences: repair once, then retry
    if (isCorruptedStoreError(err) && !secureStoreRepaired) {
      secureStoreRepaired = true;
      try {
        await SecureStorage.clear();
        const val = await SecureStorage.get(key);
        if (typeof val === "string") return val;
      } catch {
        // Fall through to localStorage
      }
    }
    // Fall back to localStorage if Keystore/store is corrupted or unavailable
  }
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

async function secureSet(key: string, value: string): Promise<void> {
  if (typeof window !== "undefined" && window.__SMF_NATIVE_SHIM__?.secureStorage) {
    await window.__SMF_NATIVE_SHIM__.secureStorage.set(key, value);
    return;
  }
  try {
    await SecureStorage.set(key, value);
    return;
  } catch {
    // Self-heal corrupted Android Keystore / EncryptedSharedPreferences ("invalid format")
    try {
      await SecureStorage.clear();
      await SecureStorage.set(key, value);
      return;
    } catch {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(key, value);
        }
      } catch {
        // Ignore storage fallback errors
      }
    }
  }
}

async function secureRemove(key: string): Promise<void> {
  if (typeof window !== "undefined" && window.__SMF_NATIVE_SHIM__?.secureStorage) {
    await window.__SMF_NATIVE_SHIM__.secureStorage.remove(key);
    return;
  }
  try {
    await SecureStorage.remove(key);
  } catch {
    // Ignore missing/corrupted key
  }
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export const nativeTokenStorage = {
  getRefreshToken: () => secureGet(REFRESH_KEY),
  setRefreshToken: (token: string) => secureSet(REFRESH_KEY, token),
  clearRefreshToken: () => secureRemove(REFRESH_KEY),
};

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await secureGet(DEVICE_ID_KEY);
  if (existing) return existing;
  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `and-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  await secureSet(DEVICE_ID_KEY, generated);
  return generated;
}

export async function getInstalledAppVersion(): Promise<{ code: number; name: string }> {
  if (typeof window !== "undefined" && window.__SMF_NATIVE_SHIM__) {
    return {
      code: window.__SMF_NATIVE_SHIM__.appVersionCode ?? 1,
      name: window.__SMF_NATIVE_SHIM__.appVersionName ?? "1.10.0",
    };
  }
  try {
    const info = await CapApp.getInfo();
    return {
      code: Number.parseInt(info.build || "1", 10) || 1,
      name: info.version || "1.10.0",
    };
  } catch {
    return { code: 1, name: "1.10.0" };
  }
}

export async function setNativeKeepAwake(enabled: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    if (enabled) {
      await KeepAwake.keepAwake();
    } else {
      await KeepAwake.allowSleep();
    }
  } catch {
    // Ignore on non-native environments
  }
}

export function hasSeenNativeExplainer(): boolean {
  if (typeof localStorage === "undefined") return true;
  return localStorage.getItem(EXPLAINER_SEEN_KEY) === "1";
}

export function markNativeExplainerSeen(): void {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(EXPLAINER_SEEN_KEY, "1");
  }
}

export async function initNativeShell(handlers: {
  onResume: () => void;
  onBackButton: (canGoBack: boolean) => void;
}): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => undefined;
  }

  try {
    await StatusBar.setStyle({ style: Style.Light });
  } catch {
    // Ignore if unavailable
  }

  try {
    await SplashScreen.hide();
  } catch {
    // Ignore
  }

  // Self-heal a corrupted Android Keystore store before any token reads
  await repairSecureStorageIfNeeded();

  const stateHandle = await CapApp.addListener("appStateChange", ({ isActive }) => {
    if (isActive) {
      handlers.onResume();
    }
  });

  const backHandle = await CapApp.addListener("backButton", ({ canGoBack }) => {
    handlers.onBackButton(canGoBack);
  });

  return () => {
    void stateHandle.remove();
    void backHandle.remove();
  };
}
