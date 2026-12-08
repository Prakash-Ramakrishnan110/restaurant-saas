import axios, { AxiosError, AxiosRequestConfig, InternalAxiosRequestConfig } from "axios";
import { getApiBaseUrl, isNativeApp, nativeTokenStorage } from "../native/bridge";

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details: Record<string, any>;
  };
}

let inMemoryAccessToken: string | null = null;
let activeTenantId: string | null = null;

export const setAccessToken = (token: string | null) => {
  inMemoryAccessToken = token;
};

export const getAccessToken = (): string | null => {
  return inMemoryAccessToken;
};

export const setActiveTenantId = (tenantId: string | null) => {
  activeTenantId = tenantId;
};

export const getActiveTenantId = (): string | null => {
  return activeTenantId;
};

export const apiClient = axios.create({
  baseURL: getApiBaseUrl(),
  withCredentials: !isNativeApp(), // Send httpOnly cookies on web; disabled on native APK
  headers: {
    "Content-Type": "application/json",
  },
});

// Deduplicate identical concurrent in-flight GET requests (e.g. React.StrictMode double-mount)
const inFlightGets = new Map<string, Promise<any>>();
const rawGet = apiClient.get.bind(apiClient);
apiClient.get = ((url: string, config?: AxiosRequestConfig): Promise<any> => {
  if (config?.signal) {
    return rawGet(url, config);
  }
  const key = `${activeTenantId || ""}::${inMemoryAccessToken ? "auth" : "anon"}::${url}::${
    config?.params ? JSON.stringify(config.params) : ""
  }`;
  const existing = inFlightGets.get(key);
  if (existing) {
    return existing;
  }
  const reqPromise = rawGet(url, config).finally(() => {
    inFlightGets.delete(key);
  });
  inFlightGets.set(key, reqPromise);
  return reqPromise;
}) as typeof apiClient.get;

// Single-flight refresh mutex
let refreshPromise: Promise<string | null> | null = null;

export const refreshAccessToken = async (): Promise<string | null> => {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      if (isNativeApp()) {
        const storedRefresh = await nativeTokenStorage.getRefreshToken();
        if (!storedRefresh) {
          setAccessToken(null);
          return null;
        }
        const response = await axios.post<{ access: string; refresh: string }>(
          `${getApiBaseUrl()}/auth/native/refresh/`,
          { refresh: storedRefresh },
          { withCredentials: false }
        );
        const { access, refresh } = response.data;
        if (refresh) {
          await nativeTokenStorage.setRefreshToken(refresh);
        }
        setAccessToken(access);
        return access;
      }

      const response = await axios.post<{ access: string }>(
        "/api/v1/auth/refresh/",
        {},
        { withCredentials: true }
      );
      const newAccess = response.data.access;
      setAccessToken(newAccess);
      return newAccess;
    } catch (err) {
      const status = (err as AxiosError)?.response?.status;
      if (isNativeApp() && (status === 401 || status === 403)) {
        await nativeTokenStorage.clearRefreshToken();
        setAccessToken(null);
        return null;
      }
      if (!isNativeApp()) {
        setAccessToken(null);
      }
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
};

// Request interceptor: attach access token and tenant header
apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (inMemoryAccessToken) {
    config.headers.set("Authorization", `Bearer ${inMemoryAccessToken}`);
  }
  if (activeTenantId) {
    config.headers.set("X-Tenant-ID", activeTenantId);
  }
  return config;
});

// Response interceptor: handle 401 with transparent single-flight refresh
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<ApiErrorPayload>) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    if (!originalRequest) {
      return Promise.reject(normalizeApiError(error));
    }

    // Do not attempt refresh on login, refresh, or logout routes
    const isAuthRoute =
      originalRequest.url?.includes("/auth/login/") ||
      originalRequest.url?.includes("/auth/refresh/") ||
      originalRequest.url?.includes("/auth/logout/") ||
      originalRequest.url?.includes("/auth/native/");

    if (error.response?.status === 401 && !originalRequest._retry && !isAuthRoute) {
      originalRequest._retry = true;
      const newAccess = await refreshAccessToken();
      if (newAccess) {
        originalRequest.headers.set("Authorization", `Bearer ${newAccess}`);
        return apiClient(originalRequest);
      } else {
        if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
          window.location.href = "/login?reason=session_expired";
        }
      }
    }

    return Promise.reject(normalizeApiError(error));
  }
);

export function normalizeApiError(error: AxiosError<any>): ApiErrorPayload {
  if (error.response?.data?.error) {
    return error.response.data as ApiErrorPayload;
  }

  // Fallback normalization
  return {
    error: {
      code: error.code || "NETWORK_ERROR",
      message:
        error.response?.data?.detail ||
        error.message ||
        "An unexpected network or server error occurred.",
      details: (error.response?.data as Record<string, unknown>) || {},
    },
  };
}

const NETWORK_ERROR_CODES = new Set(["NETWORK_ERROR", "ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"]);

export function isOfflineNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return true;
  }
  if (!err || typeof err !== "object") {
    return false;
  }
  const e = err as { response?: unknown; error?: { code?: string }; code?: string };
  if (e.response) {
    return false;
  }
  const code = e.error?.code || e.code;
  if (code) {
    return NETWORK_ERROR_CODES.has(code);
  }
  return true;
}

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (!err || typeof err !== "object") return fallback;
  const e = err as {
    error?: { message?: string; details?: { detail?: string; items?: string | string[] } };
    response?: { data?: { error?: { message?: string }; detail?: string; items?: string } };
    message?: string;
  };
  const itemsDetail = Array.isArray(e.error?.details?.items)
    ? e.error.details.items[0]
    : e.error?.details?.items;
  return (
    e.error?.message ||
    e.error?.details?.detail ||
    itemsDetail ||
    e.response?.data?.error?.message ||
    e.response?.data?.detail ||
    e.response?.data?.items ||
    e.message ||
    fallback
  );
}
