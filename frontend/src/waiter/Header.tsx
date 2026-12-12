import React from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw, Volume2, VolumeX, Wifi, WifiOff, Users } from "lucide-react";
import { BrandLogo } from "../components/brand/BrandLogo";

export interface WaiterHeaderProps {
  outletName: string;
  staffName: string;
  role: string;
  isOnline: boolean;
  syncing: boolean;
  liveState: "IDLE" | "LIVE" | "RECONNECTING";
  soundOn: boolean;
  queuedCount: number;
  onToggleSound: () => void;
  onSync: () => void;
  onOpenQueue: () => void;
}

export const WaiterHeader: React.FC<WaiterHeaderProps> = ({
  outletName,
  staffName,
  role,
  isOnline,
  syncing,
  liveState,
  soundOn,
  queuedCount,
  onToggleSound,
  onSync,
  onOpenQueue,
}) => {
  const { t } = useTranslation();
  const showNetPill = !isOnline || queuedCount > 0 || syncing || liveState === "RECONNECTING";

  return (
    <header
      className="sticky top-0 z-30 shrink-0 border-b border-[#16304f] bg-[#0B1F3A] text-white"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <div className="flex min-h-[56px] items-center gap-2 px-3 py-2">
        <BrandLogo variant="icon" size={26} theme="dark" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-extrabold">{outletName}</span>
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                liveState === "RECONNECTING"
                  ? "animate-pulse bg-amber-400"
                  : isOnline
                    ? "bg-emerald-400"
                    : "bg-rose-500"
              }`}
              title={
                liveState === "RECONNECTING"
                  ? t("waiter.header.reconnecting")
                  : isOnline
                    ? t("waiter.header.online")
                    : t("waiter.header.offline")
              }
            />
            {syncing && <RefreshCw className="h-3 w-3 shrink-0 animate-spin text-orange-400" />}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-slate-300">
            <span className="truncate font-semibold">
              {staffName} · {role}
            </span>
            {queuedCount > 0 && (
              <button
                type="button"
                onClick={onOpenQueue}
                className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/15 px-1.5 py-px text-[10px] font-bold text-amber-300"
              >
                <Users className="h-2.5 w-2.5" />
                {queuedCount} {t("waiter.header.queued")}
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {showNetPill && (
            <button
              type="button"
              data-testid="waiter-connection-pill"
              onClick={onOpenQueue}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-bold ${
                !isOnline || liveState === "RECONNECTING"
                  ? "border-amber-400/40 bg-amber-400/10 text-amber-300"
                  : "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
              }`}
            >
              {!isOnline || liveState === "RECONNECTING" ? (
                <WifiOff className="h-3 w-3" />
              ) : (
                <Wifi className="h-3 w-3" />
              )}
              <span className="hidden xs:inline sm:inline">
                {!isOnline
                  ? t("waiter.header.offline")
                  : liveState === "RECONNECTING"
                    ? t("waiter.header.reconnecting")
                    : queuedCount > 0
                      ? `${queuedCount} ${t("waiter.header.queued")}`
                      : t("waiter.header.online")}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundOn ? t("waiter.header.soundOn") : t("waiter.header.soundOff")}
            className={`rounded-xl p-2 transition ${
              soundOn ? "bg-white/10 text-orange-400" : "bg-white/5 text-slate-500"
            }`}
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onSync}
            aria-label={t("waiter.header.syncNow")}
            className="rounded-xl bg-white/10 p-2 text-slate-200 transition hover:bg-white/15"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {!isOnline && (
        <button
          type="button"
          onClick={onOpenQueue}
          className="flex w-full items-center justify-between border-t border-amber-400/20 bg-amber-400/10 px-4 py-1.5 text-left text-[11px] font-bold text-amber-300"
        >
          <span className="flex items-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5" />
            {t("waiter.header.offline")}
            {queuedCount > 0 && ` · ${queuedCount} ${t("waiter.header.queued")}`}
          </span>
          <span className="underline">{t("waiter.more.syncNow")}</span>
        </button>
      )}
    </header>
  );
};
