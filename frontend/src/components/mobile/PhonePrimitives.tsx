import React from "react";
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from "lucide-react";
import { NavLink } from "react-router-dom";

export interface TopBarProps {
  title: string;
  subtitle?: string;
  isLive?: boolean;
  soundOn?: boolean;
  onToggleSound?: () => void;
  leftAction?: React.ReactNode;
}

export const TopBar: React.FC<TopBarProps> = ({
  title,
  subtitle,
  isLive = true,
  soundOn = true,
  onToggleSound,
  leftAction,
}) => (
  <header
    data-testid="mobile-topbar"
    className="sticky top-0 z-30 shrink-0 bg-[#0B1F3B] text-white border-b border-white/10 px-3 min-h-[56px] flex items-center justify-between gap-3"
    style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))", paddingBottom: "0.5rem" }}
  >
    <div className="flex items-center gap-2.5 min-w-0 flex-1">
      {leftAction}
      <div className="min-w-0">
        <h1 className="text-[20px] font-extrabold leading-tight text-white break-words">{title}</h1>
        {subtitle && (
          <p className="text-xs font-semibold text-white/80 leading-tight break-words">
            {subtitle}
          </p>
        )}
      </div>
    </div>

    <div className="flex items-center gap-3 shrink-0">
      <span
        data-testid="topbar-live-indicator"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-white"
      >
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            isLive ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
          }`}
        />
        <span>{isLive ? "Live" : "Syncing"}</span>
      </span>

      {onToggleSound && (
        <button
          type="button"
          onClick={onToggleSound}
          aria-label={soundOn ? "Mute order sound alerts" : "Enable order sound alerts"}
          className="min-h-[56px] min-w-[56px] -my-2 flex items-center justify-center rounded-xl text-white hover:bg-white/10 transition-colors"
        >
          {soundOn ? (
            <Volume2 className="h-5 w-5" />
          ) : (
            <VolumeX className="h-5 w-5 text-white/60" />
          )}
        </button>
      )}
    </div>
  </header>
);

export interface TabBarItem {
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  isActive?: boolean;
}

export const TabBar: React.FC<{
  items: TabBarItem[];
  onMore?: () => void;
  moreLabel?: string;
  moreOpen?: boolean;
  moreIcon: React.ComponentType<{ className?: string }>;
}> = ({ items, onMore, moreLabel = "More", moreOpen = false, moreIcon: MoreIcon }) => (
  <nav
    aria-label="Mobile app navigation"
    data-testid="mobile-bottom-nav"
    className="fixed bottom-0 inset-x-0 z-40 bg-card/95 backdrop-blur-md border-t border-border shadow-[0_-4px_20px_rgba(0,0,0,0.08)] select-none"
    style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
  >
    <div className="flex items-stretch justify-around min-h-[64px] px-1 gap-1">
      {items.slice(0, 3).map((tab) => {
        const Icon = tab.icon;
        const active = !moreOpen && Boolean(tab.isActive);
        return (
          <NavLink
            key={tab.path}
            to={tab.path}
            className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[56px] rounded-xl transition-colors ${
              active
                ? "text-[#0B1F3B] dark:text-white font-extrabold"
                : "text-muted-foreground hover:text-foreground font-semibold"
            }`}
          >
            {active && <span className="absolute top-0 inset-x-4 h-1 rounded-full bg-[#FF6A00]" />}
            <div className="relative">
              <Icon className="h-5 w-5" />
              {typeof tab.badge === "number" && tab.badge > 0 && (
                <span className="absolute -top-1.5 -right-3 min-w-[20px] h-[20px] px-1.5 rounded-full bg-[#FF6A00] text-[#0B1F3B] text-xs font-black flex items-center justify-center tabular-nums">
                  {tab.badge > 99 ? "99+" : tab.badge}
                </span>
              )}
            </div>
            <span className="text-xs leading-tight text-center">{tab.label}</span>
          </NavLink>
        );
      })}

      {onMore && (
        <button
          type="button"
          onClick={onMore}
          data-testid="mobile-more-tab"
          className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 min-h-[56px] rounded-xl transition-colors ${
            moreOpen
              ? "text-[#0B1F3B] dark:text-white font-extrabold"
              : "text-muted-foreground hover:text-foreground font-semibold"
          }`}
        >
          {moreOpen && <span className="absolute top-0 inset-x-4 h-1 rounded-full bg-[#FF6A00]" />}
          <MoreIcon className="h-5 w-5" />
          <span className="text-xs leading-tight">{moreLabel}</span>
        </button>
      )}
    </div>
  </nav>
);

export type StatusKind =
  "FREE" | "BUSY" | "RESERVED" | "CLEANING" | "BLOCKED" | "FOOD_READY" | "LATE";

export const StatusChip: React.FC<{ kind: StatusKind; label?: string }> = ({ kind, label }) => {
  const styles: Record<StatusKind, { cls: string; icon: React.ReactNode; defaultText: string }> = {
    FREE: {
      cls: "bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800",
      icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
      defaultText: "Free",
    },
    BUSY: {
      cls: "bg-blue-100 text-blue-900 border-blue-300 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800",
      icon: <Users className="h-3.5 w-3.5 shrink-0" />,
      defaultText: "Busy",
    },
    RESERVED: {
      cls: "bg-purple-100 text-purple-900 border-purple-300 dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800",
      icon: <CalendarClock className="h-3.5 w-3.5 shrink-0" />,
      defaultText: "Reserved",
    },
    CLEANING: {
      cls: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
      icon: <Sparkles className="h-3.5 w-3.5 shrink-0" />,
      defaultText: "Cleaning",
    },
    BLOCKED: {
      cls: "bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
      icon: <Lock className="h-3.5 w-3.5 shrink-0" />,
      defaultText: "Blocked",
    },
    FOOD_READY: {
      cls: "bg-[#0B1F3B] text-white border-[#0B1F3B]",
      icon: <Bell className="h-3.5 w-3.5 shrink-0 text-[#FF6A00]" />,
      defaultText: "Food ready",
    },
    LATE: {
      cls: "bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800",
      icon: <Clock className="h-3.5 w-3.5 shrink-0" />,
      defaultText: "Late",
    },
  };
  const cfg = styles[kind];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${cfg.cls}`}
    >
      {cfg.icon}
      <span>{label || cfg.defaultText}</span>
    </span>
  );
};

export const VegMark: React.FC<{ foodType?: string }> = ({ foodType }) => {
  const upper = (foodType || "VEG").toUpperCase();
  if (upper === "NON_VEG") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 dark:text-rose-300">
        <span className="h-4 w-4 rounded-xs border-2 border-rose-600 flex items-center justify-center shrink-0">
          <span className="w-0 h-0 border-l-[4px] border-r-[4px] border-b-[7px] border-l-transparent border-r-transparent border-b-rose-600" />
        </span>
        <span>Non-veg</span>
      </span>
    );
  }
  if (upper === "EGG") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
        <span className="h-4 w-4 rounded-xs border-2 border-amber-700 flex items-center justify-center shrink-0">
          <span className="h-2 w-2 rounded-full bg-amber-700" />
        </span>
        <span>Egg</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
      <span className="h-4 w-4 rounded-xs border-2 border-emerald-700 flex items-center justify-center shrink-0">
        <span className="h-2 w-2 rounded-full bg-emerald-700" />
      </span>
      <span>Veg</span>
    </span>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  icon?: React.ReactNode;
}> = ({ title, description, icon }) => (
  <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center space-y-2">
    {icon && <div className="flex justify-center">{icon}</div>}
    <h3 className="text-base font-bold text-foreground">{title}</h3>
    <p className="text-sm text-muted-foreground">{description}</p>
  </div>
);

export const ErrorState: React.FC<{
  message: string;
  onRetry: () => void;
  retryLabel?: string;
}> = ({ message, onRetry, retryLabel = "Retry" }) => (
  <div
    role="alert"
    className="rounded-2xl border border-rose-300 bg-rose-50 dark:bg-rose-950/30 dark:border-rose-900 p-6 text-center space-y-4"
  >
    <AlertTriangle className="h-8 w-8 text-rose-600 mx-auto" />
    <p className="text-base font-semibold text-rose-900 dark:text-rose-200">{message}</p>
    <button
      type="button"
      onClick={onRetry}
      className="min-h-[56px] px-6 rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold text-base inline-flex items-center justify-center gap-2"
    >
      <RefreshCw className="h-5 w-5" />
      {retryLabel}
    </button>
  </div>
);

export const OfflineBanner: React.FC<{ secondsAgo?: number }> = ({ secondsAgo = 12 }) => (
  <div
    data-testid="mobile-offline-banner"
    className="bg-amber-100 text-amber-950 border-b border-amber-300 px-4 py-2 text-xs font-bold flex items-center justify-center gap-2"
  >
    <WifiOff className="h-4 w-4 shrink-0" />
    <span>Offline. Last update {secondsAgo} s ago.</span>
  </div>
);

export const Toast: React.FC<{
  message: string;
  tone?: "success" | "error";
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
}> = ({ message, tone = "success", actionLabel, onAction, onDismiss }) => (
  <div
    role={tone === "error" ? "alert" : "status"}
    className={`fixed top-16 left-3 right-3 z-50 rounded-2xl px-4 py-3 shadow-xl flex items-center justify-between gap-3 ${
      tone === "error" ? "bg-rose-700 text-white" : "bg-emerald-800 text-white"
    }`}
  >
    <span className="text-sm font-bold flex-1">{message}</span>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="min-h-[40px] px-3 rounded-lg bg-white text-[#0B1F3B] text-xs font-extrabold shrink-0"
      >
        {actionLabel}
      </button>
    )}
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Dismiss message"
      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/15 shrink-0"
    >
      <X className="h-4 w-4" />
    </button>
  </div>
);
