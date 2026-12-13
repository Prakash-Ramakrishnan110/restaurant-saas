import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Volume2,
  VolumeX,
  BellRing,
  Languages,
  Moon,
  Sun,
  RefreshCw,
  LogOut,
  ChevronRight,
  Smartphone,
  User,
  Store,
  Info,
  Play,
  MessageSquare,
  Check,
} from "lucide-react";
import { soundEngine } from "../sound/engine";
import {
  isSoundEnabled,
  setSoundEnabled,
  isVoiceEnabled,
  setVoiceEnabled,
  getSoundVolume,
  setSoundVolume,
  isVibrateEnabled,
  setVibrateEnabled,
  testSoundAlert,
  speakText,
} from "../utils/soundAlerts";
import {
  getOfflineOrderQueue,
  getLastOfflineSyncAt,
  recordOfflineSync,
  replayOfflineOrders,
  removeOfflineOrder,
  removeConflictItemsAndRetry,
  type OfflineOrderQueueEntry,
} from "../utils/offlineQueue";
import { setNativeKeepAwake, getInstalledAppVersion } from "../native/bridge";
import { useTheme } from "../context/ThemeContext";
import { SectionTitle, Sheet, EmptyState } from "./bits";
import { clockTime, timeAgo } from "./utils";

const KEEP_AWAKE_KEY = "smf:waiter:keepAwake";

export interface MoreTabProps {
  staffName: string;
  staffEmail?: string;
  staffRole?: string;
  outletName: string;
  outletDetails?: string;
  onSignOut: () => void;
  showToast: (msg: string) => void;
  onPushScreen?: (screen: Omit<import("./types").Screen, "id">) => void;
}

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${
        checked ? "bg-orange-500" : "bg-slate-300"
      }`}
    >
      <span
        className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${
          checked ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

const Row: React.FC<{
  icon: React.ReactNode;
  label: string;
  right?: React.ReactNode;
  onClick?: () => void;
}> = ({ icon, label, right, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex w-full items-center gap-3 px-1 py-2.5 text-left"
  >
    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
      {icon}
    </span>
    <span className="flex-1 text-sm font-bold text-slate-800">{label}</span>
    {right}
    {onClick && <ChevronRight className="h-4 w-4 text-slate-300" />}
  </button>
);

const Card: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">{children}</div>
);

export const MoreTab: React.FC<MoreTabProps> = ({
  staffName,
  staffEmail,
  staffRole,
  outletName,
  outletDetails,
  onSignOut,
  showToast,
  onPushScreen,
}) => {
  const { t, i18n } = useTranslation();
  const { theme, setTheme } = useTheme();
  const isTa = i18n.language?.startsWith("ta");

  const [soundOn, setSoundOnState] = useState(isSoundEnabled());
  const [voiceOn, setVoiceOnState] = useState(isVoiceEnabled());
  const [voiceLang, setVoiceLangState] = useState<string>(
    () => soundEngine.getPreferences().voiceLanguage || "EN"
  );
  const [vibrateOn, setVibrateOnState] = useState(isVibrateEnabled());
  const [volume, setVolumeState] = useState(getSoundVolume());
  const [keepAwake, setKeepAwakeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(KEEP_AWAKE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [queue, setQueue] = useState<OfflineOrderQueueEntry[]>([]);
  const [lastSync, setLastSync] = useState<string | null>(getLastOfflineSyncAt());
  const [syncing, setSyncing] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [appVersion, setAppVersion] = useState("—");

  useEffect(() => {
    void getInstalledAppVersion().then((v) => setAppVersion(`v${v.name} (${v.code})`));
    const refresh = () => {
      setQueue(getOfflineOrderQueue());
      setLastSync(getLastOfflineSyncAt());
    };
    refresh();
    window.addEventListener("smf-offline-queue-updated", refresh);
    return () => window.removeEventListener("smf-offline-queue-updated", refresh);
  }, []);

  const refreshQueue = () => {
    setQueue(getOfflineOrderQueue());
    setLastSync(getLastOfflineSyncAt());
  };

  const toggleSound = (v: boolean) => {
    setSoundEnabled(v);
    setSoundOnState(v);
  };
  const toggleVoice = (v: boolean) => {
    setVoiceEnabled(v);
    setVoiceOnState(v);
  };
  const toggleVibrate = (v: boolean) => {
    setVibrateEnabled(v);
    setVibrateOnState(v);
  };
  const changeVolume = (v: number) => {
    setSoundVolume(v);
    setVolumeState(v);
  };
  const setLang = (mode: string) => {
    setVoiceLangState(mode);
    soundEngine.updatePreferences({ voiceLanguage: mode as "EN" | "TA" | "AUTO" });
  };
  const changeKeepAwake = async (v: boolean) => {
    setKeepAwakeState(v);
    try {
      localStorage.setItem(KEEP_AWAKE_KEY, v ? "1" : "0");
    } catch {
      // Ignore
    }
    await setNativeKeepAwake(v);
  };
  const changeLanguage = (lng: string) => {
    void i18n.changeLanguage(lng);
    try {
      localStorage.setItem("i18nextLng", lng);
    } catch {
      // Ignore
    }
  };
  const changeTheme = (next: "light" | "dark") => {
    setTheme(next);
  };

  const runSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await replayOfflineOrders();
      recordOfflineSync();
      refreshQueue();
      showToast(
        res.synced > 0
          ? `${res.synced} ${t("waiter.more.synced", { defaultValue: "synced" })}`
          : res.conflicts > 0
            ? `${res.conflicts} ${t("waiter.more.conflict")}`
            : t("waiter.more.queueEmpty", { defaultValue: "Nothing to sync" })
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-5 p-4 pb-24">
      <h1 className="text-lg font-extrabold text-slate-900">{t("waiter.tabs.more")}</h1>

      {/* Preferences */}
      <div>
        <SectionTitle>{t("waiter.more.preferences")}</SectionTitle>
        <Card>
          <Row
            icon={<Volume2 className="h-4 w-4" />}
            label={t("waiter.more.soundOn")}
            right={
              <Toggle checked={soundOn} onChange={toggleSound} label={t("waiter.more.soundOn")} />
            }
          />
          <Row
            icon={<MessageSquare className="h-4 w-4" />}
            label={t("waiter.more.voiceLanguage")}
            right={
              <div className="flex gap-1">
                {(["EN", "TA", "AUTO"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setLang(m)}
                    className={`rounded-lg px-2 py-1 text-[10px] font-extrabold ${
                      voiceLang === m
                        ? "bg-[#0B1F3A] text-white"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {m === "EN"
                      ? t("waiter.more.voiceEnglish")
                      : m === "TA"
                        ? t("waiter.more.voiceTamil")
                        : t("waiter.more.voiceAuto")}
                  </button>
                ))}
              </div>
            }
          />
          <Row
            icon={<BellRing className="h-4 w-4" />}
            label={t("waiter.more.voiceLanguage")}
            right={
              <Toggle checked={voiceOn} onChange={toggleVoice} label="Voice" />
            }
          />
          <Row
            icon={<VolumeX className="h-4 w-4" />}
            label={t("waiter.more.alertVolume")}
            right={
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => changeVolume(Number(e.target.value))}
                className="w-24 accent-orange-500"
                aria-label={t("waiter.more.alertVolume")}
              />
            }
          />
          <Row
            icon={<Smartphone className="h-4 w-4" />}
            label={t("waiter.more.keepAwake")}
            right={
              <Toggle checked={keepAwake} onChange={changeKeepAwake} label={t("waiter.more.keepAwake")} />
            }
          />
          <Row
            icon={<BellRing className="h-4 w-4" />}
            label={t("waiter.more.vibrate", { defaultValue: "Vibration" })}
            right={
              <Toggle checked={vibrateOn} onChange={toggleVibrate} label="Vibration" />
            }
          />
          <Row
            icon={<Languages className="h-4 w-4" />}
            label={t("waiter.more.language")}
            right={
              <div className="flex gap-1">
                {(["en", "ta"] as const).map((lng) => (
                  <button
                    key={lng}
                    type="button"
                    onClick={() => changeLanguage(lng)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                      i18n.language?.startsWith(lng)
                        ? "bg-[#0B1F3A] text-white"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {lng === "en" ? "English" : "தமிழ்"}
                  </button>
                ))}
              </div>
            }
          />
          <Row
            icon={theme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            label={t("waiter.more.theme")}
            right={
              <div className="flex gap-1">
                {(["light", "dark"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => changeTheme(m)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                      theme === m ? "bg-[#0B1F3A] text-white" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {m === "light" ? t("waiter.more.light") : t("waiter.more.dark")}
                  </button>
                ))}
              </div>
            }
          />
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={testSoundAlert}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-extrabold text-slate-600"
            >
              <Volume2 className="h-3.5 w-3.5" />
              {t("waiter.more.testSound")}
            </button>
            <button
              type="button"
              onClick={() => speakText("Order ready for Table 1", isTa ? "ta-IN" : "en-US")}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-extrabold text-slate-600"
            >
              <Play className="h-3.5 w-3.5" />
              {t("waiter.more.testVoice")}
            </button>
          </div>
        </Card>
      </div>

      {/* Floor service */}
      <div>
        <SectionTitle>{t("waiter.more.floorService")}</SectionTitle>
        <Card>
          <Row
            icon={<RefreshCw className="h-4 w-4" />}
            label={t("waiter.more.sync")}
            right={
              <span className="text-[11px] font-bold text-slate-400">
                {queue.length > 0
                  ? `${queue.length} ${t("waiter.header.queued")}`
                  : lastSync
                    ? `${t("waiter.more.lastSync")}: ${timeAgo(lastSync)}`
                    : t("waiter.more.never")}
              </span>
            }
            onClick={() => setQueueOpen(true)}
          />
        </Card>
      </div>

      {/* Account */}
      <div>
        <SectionTitle>{t("waiter.more.account")}</SectionTitle>
        <Card>
          <Row
            icon={<User className="h-4 w-4" />}
            label={t("waiter.more.staffProfile")}
            right={
              <span className="max-w-[45%] truncate text-[11px] font-bold text-slate-500">
                {staffName}
                {staffEmail ? ` · ${staffEmail}` : ""}
                {staffRole ? ` · ${staffRole}` : ""}
              </span>
            }
            onClick={() =>
              onPushScreen?.({
                type: "secondary",
                title: t("waiter.more.staffProfile"),
                subtitle: staffName,
              })
            }
          />
          <Row
            icon={<Store className="h-4 w-4" />}
            label={t("waiter.more.restaurantDetails")}
            right={
              <span className="max-w-[45%] truncate text-[11px] font-bold text-slate-500">
                {outletName}
                {outletDetails ? ` · ${outletDetails}` : ""}
              </span>
            }
            onClick={() =>
              onPushScreen?.({
                type: "secondary",
                title: t("waiter.more.restaurantDetails"),
                subtitle: outletName,
              })
            }
          />
          <Row
            icon={<Info className="h-4 w-4" />}
            label={t("waiter.more.appInfo")}
            right={<span className="text-[11px] font-bold text-slate-500">{appVersion}</span>}
          />
          <button
            type="button"
            onClick={onSignOut}
            className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 py-3 text-xs font-extrabold text-rose-600 transition active:bg-rose-100"
          >
            <LogOut className="h-4 w-4" />
            {t("waiter.more.signOut")}
          </button>
        </Card>
      </div>

      {/* Queued orders sheet */}
      <Sheet
        open={queueOpen}
        onClose={() => setQueueOpen(false)}
        title={t("waiter.more.queuedOrders")}
      >
        {queue.length === 0 ? (
          <EmptyState
            icon={<Check className="h-8 w-8 text-emerald-500" />}
            title={t("waiter.more.queueEmpty", { defaultValue: "All orders synced" })}
          />
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
              <span>{lastSync ? `${t("waiter.more.lastSync")}: ${clockTime(lastSync)}` : t("waiter.more.never")}</span>
              <button
                type="button"
                onClick={runSync}
                disabled={syncing}
                className="flex items-center gap-1 rounded-lg bg-orange-500 px-3 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-60"
              >
                <RefreshCw className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`} />
                {syncing ? t("waiter.more.syncProgress") : t("waiter.more.syncNow")}
              </button>
            </div>
            {queue.map((entry) => (
              <div
                key={entry.client_order_id}
                className="rounded-xl border border-slate-200 p-3"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">
                      {entry.table_label || t("waiter.common.table")}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-400">
                      {t("waiter.more.queuedAt")}: {clockTime(entry.created_at)} ·{" "}
                      {entry.payload.items.length} {t("waiter.common.items")}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                      entry.status === "CONFLICT"
                        ? "bg-rose-100 text-rose-700"
                        : entry.status === "SYNCING"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-sky-100 text-sky-700"
                    }`}
                  >
                    {entry.status === "CONFLICT"
                      ? t("waiter.more.conflict")
                      : entry.status === "SYNCING"
                        ? t("waiter.more.syncing", { defaultValue: "Syncing" })
                        : t("waiter.header.queued")}
                  </span>
                </div>
                {entry.status === "CONFLICT" && (
                  <div className="mt-2 space-y-1.5">
                    <p className="text-[11px] font-semibold text-rose-600">
                      {entry.conflict_reason || t("waiter.more.conflict")}
                    </p>
                    <div className="flex gap-2">
                      {(entry.conflict_item_ids || []).length > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await removeConflictItemsAndRetry(entry.client_order_id);
                            refreshQueue();
                          }}
                          className="rounded-lg bg-amber-100 px-2.5 py-1.5 text-[10px] font-extrabold text-amber-800"
                        >
                          {t("waiter.more.removeItemRetry")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          removeOfflineOrder(entry.client_order_id);
                          refreshQueue();
                        }}
                        className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[10px] font-extrabold text-slate-600"
                      >
                        {t("waiter.common.cancel")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Sheet>
    </div>
  );
};
