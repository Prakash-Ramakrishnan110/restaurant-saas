import { useEffect, useRef } from "react";
import { apiClient, getAccessToken, refreshAccessToken } from "../api/client";
import { getApiBaseUrl } from "../native/bridge";

export interface LiveSyncEvent {
  type?: string;
  event_type?: string;
  order_id?: string;
  table_id?: string;
  [key: string]: unknown;
}

export const LIVE_SYNC_EVENT = "smf:live-sync";

let liveSyncConnected = false;

export function isLiveSyncConnected(): boolean {
  return liveSyncConnected;
}

export function triggerLiveSync(detail?: LiveSyncEvent): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LIVE_SYNC_EVENT, { detail: detail || {} }));
}

function buildStreamUrl(branchId: string): string {
  const apiBase = getApiBaseUrl();
  let wsOrigin: string;
  if (apiBase.startsWith("http://") || apiBase.startsWith("https://")) {
    const parsed = new URL(apiBase);
    const proto = parsed.protocol === "https:" ? "wss:" : "ws:";
    wsOrigin = `${proto}//${parsed.host}`;
  } else {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    wsOrigin = `${proto}//${window.location.host}`;
  }
  return `${wsOrigin}/ws/v1/branch/${branchId}/stream/`;
}

/**
 * Maintains a WebSocket connection to `/ws/v1/branch/<branchId>/stream/`
 * using short-lived one-time ticket auth sent in the first WebSocket message
 * (never in the URL query string).
 */
export function connectBranchLiveSync(
  branchId: string,
  onStatusChange?: (connected: boolean) => void
): () => void {
  if (typeof window === "undefined" || typeof WebSocket === "undefined" || !branchId) {
    return () => undefined;
  }

  let closed = false;
  let ws: WebSocket | null = null;
  let retryDelay = 800;
  let retryTimer: number | null = null;

  const setConnected = (val: boolean) => {
    liveSyncConnected = val;
    onStatusChange?.(val);
  };

  const connect = async () => {
    if (closed) return;
    let token = getAccessToken();
    if (!token) {
      token = await refreshAccessToken();
    }
    if (!token || closed) {
      setConnected(false);
      return;
    }

    let ticket = "";
    try {
      const ticketRes = await apiClient.post<{ ticket: string }>("/orders/ws-ticket/", {
        branch_id: branchId,
      });
      ticket = ticketRes.data?.ticket || "";
    } catch {
      setConnected(false);
      scheduleReconnect();
      return;
    }
    if (!ticket || closed) {
      setConnected(false);
      scheduleReconnect();
      return;
    }

    try {
      ws = new WebSocket(buildStreamUrl(branchId));
    } catch {
      setConnected(false);
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "auth", ticket }));
      }
    };

    ws.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data) as LiveSyncEvent;
        if (data.type === "connected") {
          retryDelay = 800;
          setConnected(true);
          triggerLiveSync({ type: "ws.reconnected" });
          return;
        }
        triggerLiveSync(data);
      } catch {
        triggerLiveSync({});
      }
    };

    ws.onclose = () => {
      setConnected(false);
      if (!closed) {
        scheduleReconnect();
      }
    };

    ws.onerror = () => {
      setConnected(false);
    };
  };

  const scheduleReconnect = () => {
    if (closed || retryTimer !== null) return;
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      retryDelay = Math.min(5000, Math.round(retryDelay * 1.5));
      void connect();
    }, retryDelay);
  };

  void connect();

  return () => {
    closed = true;
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
    }
    if (ws) {
      try {
        ws.close();
      } catch {
        // Ignore close errors
      }
    }
  };
}

/**
 * Subscribe any page/component to instant WebSocket (`smf:live-sync`),
 * Android app resume (`smf:native-resume`), visibility, and online refreshes.
 */
export function useLiveSync(callback: () => void): void {
  const cbRef = useRef(callback);

  useEffect(() => {
    cbRef.current = callback;
  }, [callback]);

  useEffect(() => {
    const handler = () => {
      cbRef.current();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        cbRef.current();
      }
    };
    window.addEventListener(LIVE_SYNC_EVENT, handler);
    window.addEventListener("smf:native-resume", handler);
    window.addEventListener("online", handler);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener(LIVE_SYNC_EVENT, handler);
      window.removeEventListener("smf:native-resume", handler);
      window.removeEventListener("online", handler);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);
}
