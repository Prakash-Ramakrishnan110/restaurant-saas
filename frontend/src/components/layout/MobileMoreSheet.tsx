import React, { useContext, useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  Globe,
  LogOut,
  Moon,
  PauseCircle,
  PlayCircle,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { NavGroup } from "../../app/navigation";
import { Button } from "../ui/button";
import { speakText, testSoundAlert } from "../../utils/soundAlerts";
import { apiClient } from "../../api/client";
import { AuthContext } from "../../context/AuthContext";

interface MobileMoreSheetProps {
  open: boolean;
  onClose: () => void;
  navGroups: NavGroup[];
  userName: string;
  roleLabel: string;
  isDark: boolean;
  onToggleTheme: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
  onToggleLanguage: () => void;
  onLogout: () => void;
}

export const MobileMoreSheet: React.FC<MobileMoreSheetProps> = ({
  open,
  onClose,
  navGroups,
  userName,
  roleLabel,
  isDark,
  onToggleTheme,
  soundOn,
  onToggleSound,
  onToggleLanguage,
  onLogout,
}) => {
  const { i18n } = useTranslation();
  const isTa = i18n.language.startsWith("ta");
  const auth = useContext(AuthContext);
  const effectiveRole = (auth?.activeRole || auth?.activeTenant?.role || "").toUpperCase();
  const canToggleQrKillSwitch = effectiveRole === "OWNER" || effectiveRole === "BRANCH_MANAGER";
  const [keepAwake, setKeepAwake] = useState<boolean>(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [qrOrderingEnabled, setQrOrderingEnabled] = useState<boolean>(true);
  const [qrOrderingMode, setQrOrderingMode] = useState<string>("ORDER_WITH_APPROVAL");
  const [qrKillSwitchBusy, setQrKillSwitchBusy] = useState<boolean>(false);

  useEffect(() => {
    if (!open || !canToggleQrKillSwitch) return;
    let cancelled = false;
    const loadCapabilities = async () => {
      try {
        let branchId = auth?.activeTenant?.branch_ids?.[0] || null;
        if (!branchId) {
          const branchRes = await apiClient.get<
            { results?: Array<{ id: string }> } | Array<{ id: string }>
          >("/branches/");
          const list = Array.isArray(branchRes.data)
            ? branchRes.data
            : branchRes.data?.results || [];
          branchId = list[0]?.id || null;
        }
        if (!branchId || cancelled) return;
        setActiveBranchId(branchId);
        const capRes = await apiClient.get<{
          allows_qr_ordering?: boolean;
          qr_ordering_mode?: string;
        }>(`/branches/${branchId}/capabilities/`);
        if (!cancelled) {
          if (typeof capRes.data?.allows_qr_ordering === "boolean") {
            setQrOrderingEnabled(capRes.data.allows_qr_ordering);
          }
          if (capRes.data?.qr_ordering_mode) {
            setQrOrderingMode(capRes.data.qr_ordering_mode);
          }
        }
      } catch {
        // Non-blocking
      }
    };
    loadCapabilities();
    return () => {
      cancelled = true;
    };
  }, [open, canToggleQrKillSwitch, auth?.activeTenant?.branch_ids]);

  const handleToggleQrKillSwitch = async () => {
    if (!activeBranchId || qrKillSwitchBusy) return;
    const nextValue = !qrOrderingEnabled;
    const storageKey = `smf_prev_qr_mode_${activeBranchId}`;
    let nextMode: string;
    if (!nextValue) {
      if (qrOrderingMode === "ORDER_DIRECT" || qrOrderingMode === "ORDER_WITH_APPROVAL") {
        try {
          localStorage.setItem(storageKey, qrOrderingMode);
        } catch {
          // Ignore storage errors
        }
      }
      nextMode = "BROWSE_ONLY";
    } else {
      let savedMode: string | null = null;
      try {
        savedMode = localStorage.getItem(storageKey);
      } catch {
        // Ignore storage errors
      }
      nextMode =
        savedMode === "ORDER_DIRECT" || savedMode === "ORDER_WITH_APPROVAL"
          ? savedMode
          : qrOrderingMode === "ORDER_DIRECT" || qrOrderingMode === "ORDER_WITH_APPROVAL"
            ? qrOrderingMode
            : "ORDER_WITH_APPROVAL";
    }

    setQrKillSwitchBusy(true);
    try {
      const res = await apiClient.patch<{
        allows_qr_ordering?: boolean;
        qr_ordering_mode?: string;
      }>(`/branches/${activeBranchId}/capabilities/`, {
        allows_qr_ordering: nextValue,
        qr_ordering_mode: nextMode,
      });
      setQrOrderingEnabled(
        typeof res.data?.allows_qr_ordering === "boolean" ? res.data.allows_qr_ordering : nextValue
      );
      setQrOrderingMode(res.data?.qr_ordering_mode || nextMode);
    } catch {
      // Keep previous state on error
    } finally {
      setQrKillSwitchBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div
      data-testid="mobile-more-sheet"
      className="fixed inset-0 z-50 bg-background flex flex-col select-none"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-16 border-b border-border bg-card shrink-0">
        <div>
          <h2 className="text-base font-bold text-foreground">
            {isTa ? "அனைத்து விருப்பங்கள்" : "All Options"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {userName} · {roleLabel}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClose}
          className="min-h-[48px] min-w-[48px] rounded-full"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </Button>
      </div>

      {/* Quick Controls */}
      <div className="grid grid-cols-3 gap-2 p-4 border-b border-border bg-muted/30 shrink-0">
        <button
          type="button"
          onClick={onToggleSound}
          className="flex flex-col items-center justify-center gap-1 min-h-[56px] rounded-xl border border-border bg-card p-2 text-xs font-semibold"
        >
          {soundOn ? (
            <Volume2 className="h-5 w-5 text-[#FF6A00]" />
          ) : (
            <VolumeX className="h-5 w-5 text-muted-foreground" />
          )}
          <span>{soundOn ? (isTa ? "ஒலி இயக்கம்" : "Sound On") : isTa ? "அமைதி" : "Muted"}</span>
        </button>

        <button
          type="button"
          onClick={onToggleLanguage}
          className="flex flex-col items-center justify-center gap-1 min-h-[56px] rounded-xl border border-border bg-card p-2 text-xs font-semibold"
        >
          <Globe className="h-5 w-5 text-[#FF6A00]" />
          <span>{isTa ? "English" : "தமிழ்"}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="flex flex-col items-center justify-center gap-1 min-h-[56px] rounded-xl border border-border bg-card p-2 text-xs font-semibold"
        >
          {isDark ? (
            <Sun className="h-5 w-5 text-[#FF6A00]" />
          ) : (
            <Moon className="h-5 w-5 text-foreground" />
          )}
          <span>{isDark ? (isTa ? "வெளிச்சம்" : "Light") : isTa ? "இருள்" : "Dark"}</span>
        </button>
      </div>

      {/* Manager/Owner 1-Tap QR Ordering Kill Switch */}
      {canToggleQrKillSwitch && activeBranchId && (
        <div className="px-4 py-2.5 border-b border-border bg-card shrink-0">
          <button
            type="button"
            data-testid="mobile-qr-kill-switch-btn"
            disabled={qrKillSwitchBusy}
            onClick={handleToggleQrKillSwitch}
            className={`w-full min-h-[48px] px-4 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
              qrOrderingEnabled
                ? "border-red-300 bg-red-50/70 text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
                : "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
            }`}
          >
            {qrOrderingEnabled ? (
              <>
                <PauseCircle className="h-5 w-5" />
                <span>{isTa ? "அனைத்து QR ஆர்டரையும் நிறுத்து" : "Pause All QR Ordering"}</span>
              </>
            ) : (
              <>
                <PlayCircle className="h-5 w-5" />
                <span>{isTa ? "QR ஆர்டரை மீண்டும் தொடங்கு" : "Resume QR Ordering"}</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Sound & Screen Quick Utilities */}
      <div className="px-4 py-2 border-b border-border bg-card flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={async () => {
            const next = !keepAwake;
            setKeepAwake(next);
            const cap = (
              window as unknown as {
                Capacitor?: {
                  Plugins?: {
                    KeepAwake?: {
                      keepAwake?: () => Promise<void>;
                      allowSleep?: () => Promise<void>;
                    };
                  };
                };
              }
            ).Capacitor;
            if (next) {
              await cap?.Plugins?.KeepAwake?.keepAwake?.().catch(() => {});
            } else {
              await cap?.Plugins?.KeepAwake?.allowSleep?.().catch(() => {});
            }
          }}
          className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
            keepAwake
              ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
              : "bg-background text-foreground border-border"
          }`}
        >
          <Smartphone className="h-4 w-4" />
          {keepAwake ? "Screen On: Active" : "Keep Screen On"}
        </button>
        <button
          type="button"
          onClick={() => {
            testSoundAlert();
            const voices =
              typeof window !== "undefined" && "speechSynthesis" in window
                ? window.speechSynthesis.getVoices()
                : [];
            speakText("Test alert ready");
            setVoiceStatus(`${voices.length} speech voice(s) detected`);
          }}
          className="min-h-[44px] px-3 rounded-xl border border-border bg-background text-xs font-bold"
        >
          Test Sound & Voice
        </button>
        {voiceStatus && <span className="text-xs text-muted-foreground">{voiceStatus}</span>}
      </div>

      {/* All Permitted Navigation Options */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.label} className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">
              {group.label}
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={onClose}
                    className={({ isActive }) =>
                      `flex items-center gap-3 min-h-[56px] px-3.5 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${
                        isActive
                          ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                          : "bg-card text-foreground border-border hover:bg-muted/50"
                      }`
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}

        {/* Sign Out */}
        <div className="pt-2 pb-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="w-full min-h-[56px] border-rose-300 text-rose-600 hover:bg-rose-50 font-bold gap-2"
          >
            <LogOut className="h-5 w-5" />
            <span>{isTa ? "வெளியேறு" : "Sign Out"}</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
