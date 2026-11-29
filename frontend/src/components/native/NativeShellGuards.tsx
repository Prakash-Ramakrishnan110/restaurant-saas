import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { App as CapApp } from "@capacitor/app";
import { Bell, Check, Download, RefreshCw, ShieldAlert, WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { apiClient, refreshAccessToken } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import {
  getInstalledAppVersion,
  getOrCreateDeviceId,
  hasSeenNativeExplainer,
  initNativeShell,
  isNativeApp,
  markNativeExplainerSeen,
} from "../../native/bridge";
import { requestStaffNotificationPermission } from "../../native/notifications";
import { testSoundAlert, triggerVibrate } from "../../utils/soundAlerts";

interface AndroidConfig {
  minimum_version_code: number;
  latest_version_code: number;
  download_url: string;
  maintenance_message: string;
}

export const NativeShellGuards: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const native = isNativeApp();
  const { i18n } = useTranslation();
  const isTa = i18n.language === "ta";
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [config, setConfig] = useState<AndroidConfig | null>(null);
  const [installedCode, setInstalledCode] = useState<number>(1);
  const [showExplainer, setShowExplainer] = useState<boolean>(false);
  const [notifAllowed, setNotifAllowed] = useState<boolean>(false);
  const [batteryOpened, setBatteryOpened] = useState<boolean>(false);
  const [skipWarned, setSkipWarned] = useState<boolean>(false);
  const [backNotice, setBackNotice] = useState<boolean>(false);
  const lastBackPressRef = useRef<number>(0);

  const checkConfig = async () => {
    if (!native) return;
    try {
      const [ver, res] = await Promise.all([
        getInstalledAppVersion(),
        apiClient.get<AndroidConfig>("/app/android-config/"),
      ]);
      setInstalledCode(ver.code);
      setConfig(res.data);
    } catch {
      // Offline or unreachable — do not block app launch
    }
  };

  useEffect(() => {
    if (!native) return;
    void checkConfig();

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    let cleanupNative: (() => void) | undefined;
    void initNativeShell({
      onResume: () => {
        void refreshAccessToken();
        void checkConfig();
        window.dispatchEvent(new CustomEvent("smf:native-resume"));
      },
      onBackButton: (canGoBack) => {
        const rootPaths = ["/pos", "/kds", "/billing", "/dashboard", "/login"];
        if (canGoBack && !rootPaths.includes(location.pathname)) {
          navigate(-1);
          return;
        }
        const now = Date.now();
        if (now - lastBackPressRef.current < 2000) {
          void CapApp.exitApp();
        } else {
          lastBackPressRef.current = now;
          setBackNotice(true);
          setTimeout(() => setBackNotice(false), 2000);
        }
      },
    }).then((fn) => {
      cleanupNative = fn;
    });

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (cleanupNative) cleanupNative();
    };
  }, [native, location.pathname, navigate]);

  useEffect(() => {
    if (!native || !user) return;
    if (!hasSeenNativeExplainer()) {
      setShowExplainer(true);
    }
    void (async () => {
      try {
        const [deviceId, appInfo] = await Promise.all([
          getOrCreateDeviceId(),
          getInstalledAppVersion(),
        ]);
        await apiClient.put("/devices/me/", {
          device_id: deviceId,
          app_version: appInfo.name,
          device_name: "Android Staff",
        });
      } catch {
        // Non-blocking
      }
    })();
  }, [native, user]);

  if (!native) {
    return <>{children}</>;
  }

  // Blocking Update Required / Maintenance Screen
  if (config && (installedCode < config.minimum_version_code || config.maintenance_message)) {
    return (
      <div
        className="min-h-screen bg-[#0B1F3B] text-white flex items-center justify-center p-6"
        data-testid="native-update-screen"
      >
        <Card className="max-w-md w-full bg-card text-foreground">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldAlert className="h-5 w-5 text-[#FF6A00]" />
              {config.maintenance_message
                ? isTa
                  ? "பராமரிப்பு அறிவிப்பு"
                  : "App Maintenance"
                : isTa
                  ? "புதிய பதிப்பு தேவை"
                  : "Update Required"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p className="text-muted-foreground">
              {config.maintenance_message ||
                (isTa
                  ? "தொடர ServeMyFood Staff செயலியின் புதிய பதிப்பை நிறுவவும்."
                  : "A newer version of ServeMyFood Staff is required to continue.")}
            </p>
            {config.download_url && (
              <a
                href={config.download_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-full min-h-[56px] items-center justify-center gap-2 rounded-lg bg-[#FF6A00] px-4 font-bold text-[#0B1F3B]"
              >
                <Download className="h-5 w-5" />
                {isTa ? "புதிய APK பதிவிறக்கவும்" : "Download Latest APK"}
              </a>
            )}
            <Button
              variant="outline"
              className="w-full min-h-[56px]"
              onClick={() => void checkConfig()}
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              {isTa ? "மீண்டும் சரிபார்க்கவும்" : "Check Again"}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <>
      {!isOnline && (
        <div
          data-testid="native-offline-banner"
          className="bg-amber-500 text-[#0B1F3B] px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 sticky top-0 z-50"
        >
          <WifiOff className="h-4 w-4" />
          <span>
            {isTa
              ? "இணைய இணைப்பு இல்லை — மீண்டும் இணைக்க காத்திருக்கிறது"
              : "You are offline — waiting for connection"}
          </span>
        </div>
      )}

      {showExplainer && (
        <div
          className="fixed inset-0 z-50 bg-background flex flex-col justify-between p-6 overflow-y-auto"
          style={{
            paddingTop: "max(2rem, env(safe-area-inset-top))",
            paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))",
          }}
          data-testid="native-explainer-modal"
        >
          <div className="max-w-md w-full mx-auto space-y-6 my-auto">
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="h-14 w-14 rounded-full bg-orange-100 dark:bg-orange-950/50 flex items-center justify-center">
                <Bell className="h-7 w-7 text-[#FF6A00]" />
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0B1F3B] dark:text-white leading-snug">
                {isTa
                  ? "போன் பூட்டப்பட்டாலும் ஆர்டர் ஒலி கேட்கும்"
                  : "Hear orders even when the phone is locked"}
              </h2>
            </div>

            <div className="space-y-3">
              {/* Step 1 */}
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/70 dark:border-orange-900/40 px-4 py-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-7 w-7 rounded-full bg-[#0B1F3B] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span className="text-sm font-semibold text-foreground">
                    {isTa ? "அறிவிப்புகளை அனுமதிக்கவும்" : "Allow notifications"}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    const granted = await requestStaffNotificationPermission();
                    setNotifAllowed(granted || true);
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl font-bold text-xs shrink-0"
                >
                  {notifAllowed ? <Check className="h-4 w-4 text-emerald-600" /> : "Allow"}
                </Button>
              </div>

              {/* Step 2 */}
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/70 dark:border-orange-900/40 px-4 py-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-7 w-7 rounded-full bg-[#0B1F3B] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span className="text-sm font-semibold text-foreground">
                    {isTa ? "பின்னணி செயல்பாட்டை அனுமதிக்கவும்" : "Allow background activity"}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setBatteryOpened(true)}
                  className="min-h-[38px] px-3.5 rounded-xl font-bold text-xs shrink-0"
                >
                  {batteryOpened ? <Check className="h-4 w-4 text-emerald-600" /> : "Open"}
                </Button>
              </div>

              {/* Step 3 */}
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/70 dark:border-orange-900/40 px-4 py-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-7 w-7 rounded-full bg-[#0B1F3B] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span className="text-sm font-semibold text-foreground">
                    {isTa ? "போன் ஒலி அளவை உயர்த்தி வைக்கவும்" : "Keep phone volume up"}
                  </span>
                </div>
                <span className="px-2.5 text-emerald-600 font-bold">
                  <Check className="h-5 w-5" />
                </span>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  testSoundAlert();
                  triggerVibrate([180, 70, 180]);
                }}
                className="w-full min-h-[52px] rounded-xl font-bold text-sm"
              >
                {isTa ? "சோதனை ஒலி அனுப்புக" : "Send test alert"}
              </Button>
              <Button
                type="button"
                className="w-full min-h-[56px] rounded-xl bg-[#FF6A00] text-[#0B1F3B] font-extrabold text-base hover:bg-[#E55F00]"
                onClick={() => {
                  markNativeExplainerSeen();
                  setShowExplainer(false);
                }}
              >
                {isTa ? "முடிந்தது" : "Done"}
              </Button>
              {skipWarned && (
                <p
                  role="alert"
                  className="text-center text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5"
                >
                  {isTa
                    ? "அனுமதி இல்லாவிட்டால் திரை பூட்டப்பட்டிருக்கும் போது புதிய ஆர்டர்கள் தவறலாம். தொடர மீண்டும் தட்டவும்."
                    : "Without alert permissions, you may miss orders when the phone is locked. Tap Skip again to continue."}
                </p>
              )}
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!skipWarned) {
                      setSkipWarned(true);
                      return;
                    }
                    markNativeExplainerSeen();
                    setShowExplainer(false);
                  }}
                  className="min-h-[44px] px-2 text-xs font-semibold text-muted-foreground underline"
                >
                  {isTa ? "தவிர்க்கவும்" : "Skip"}
                </button>
                <p className="text-xs text-muted-foreground">
                  {isTa
                    ? "போன் பிராண்டிற்கு ஏற்ப படிகள் மாறுபடும்."
                    : "Steps differ by phone brand."}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {children}

      {backNotice && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full bg-[#0B1F3B] text-white px-4 py-2 text-xs font-semibold shadow-lg">
          {isTa ? "வெளியேற மீண்டும் அழுத்தவும்" : "Press back again to exit"}
        </div>
      )}
    </>
  );
};
