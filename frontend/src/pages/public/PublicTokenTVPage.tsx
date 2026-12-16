import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import QRCode from "qrcode";
import {
  Bell,
  Clock,
  Flame,
  Globe,
  Maximize2,
  Minimize2,
  Moon,
  QrCode,
  Sun,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from "lucide-react";
import { PublicTokenTVResponse, publicQrApi } from "../../api/publicQr";
import { formatRupees } from "../../utils/currency";
import { playTokenCallAlert } from "../../utils/soundAlerts";
import { soundEngine } from "../../sound/engine";

const COPY = {
  EN: {
    nowCalling: "NOW CALLING",
    readyTitle: "Ready for Pickup",
    preparingTitle: "Preparing",
    noneReady: "Ready tokens will appear here",
    nonePrep: "Kitchen queue is clear",
    enableAudio: "Sound & Voice On",
    mutedAudio: "Sound Muted",
    fullscreen: "Fullscreen",
    exitFullscreen: "Exit Fullscreen",
    unavailableTitle: "Display unavailable",
    unavailableBody: "Please ask counter staff for assistance.",
    watchScreen: "Please collect your order at the counter when your number is called.",
    calledCount: "Called",
  },
  TA: {
    nowCalling: "தற்போது அழைக்கப்படுகிறது",
    readyTitle: "எடுக்கத் தயார்",
    preparingTitle: "தயாராகிறது",
    noneReady: "தயாரான எண்கள் இங்கே தோன்றும்",
    nonePrep: "சமையலறை காத்திருப்பு காலியாக உள்ளது",
    enableAudio: "ஒலி & குரல் இயக்கம்",
    mutedAudio: "ஒலி நிறுத்தப்பட்டது",
    fullscreen: "முழு திரை",
    exitFullscreen: "திரையை சிறிதாக்கு",
    unavailableTitle: "திரை கிடைக்கவில்லை",
    unavailableBody: "தயவுசெய்து கவுண்டர் ஊழியரை அணுகவும்.",
    watchScreen: "உங்கள் எண் அழைக்கப்படும்போது கவுண்டரில் உணவை பெற்றுக்கொள்ளவும்.",
    calledCount: "அழைப்பு",
  },
} as const;

export const PublicTokenTVPage: React.FC = () => {
  const { token = "" } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicTokenTVResponse | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [lang, setLang] = useState<"EN" | "TA">("EN");
  const [darkMode, setDarkMode] = useState(false);
  const [soundActive, setSoundActive] = useState(true);
  const [voiceActive, setVoiceActive] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [flashCall, setFlashCall] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() => soundEngine.isUnlocked());
  const [showSoundOffBar, setShowSoundOffBar] = useState<boolean>(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [clockStr, setClockStr] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockStr(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const qrToken = data?.qr_token || token;
    if (!qrToken || typeof window === "undefined") return;
    const orderUrl = `${window.location.origin}/q/${encodeURIComponent(qrToken)}`;
    QRCode.toDataURL(orderUrl, {
      width: 180,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0B1F3B", light: "#FFFFFF" },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(null));
  }, [data?.qr_token, token]);

  useEffect(() => {
    const unsub = soundEngine.subscribe((snap) => {
      if (snap.unlocked) {
        setAudioUnlocked(true);
        setShowSoundOffBar(false);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (audioUnlocked) {
      setShowSoundOffBar(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowSoundOffBar(true);
    }, 60000);
    return () => window.clearTimeout(timer);
  }, [audioUnlocked]);

  const lastCallSigRef = useRef<string | null>(null);
  const soundActiveRef = useRef(soundActive);
  const voiceActiveRef = useRef(voiceActive);
  const langRef = useRef(lang);

  useEffect(() => {
    soundActiveRef.current = soundActive;
  }, [soundActive]);
  useEffect(() => {
    voiceActiveRef.current = voiceActive;
  }, [voiceActive]);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const fetchTV = useCallback(async () => {
    if (!token) {
      setNotFound(true);
      return;
    }
    try {
      const res = await publicQrApi.getTokenTV(token);
      const next = res.data;
      setData(next);
      setNotFound(false);

      if (next.now_calling) {
        const sig = `${next.now_calling.token_number}:${next.now_calling.call_count}:${next.now_calling.last_called_at || ""}`;
        if (lastCallSigRef.current !== null && lastCallSigRef.current !== sig) {
          setFlashCall(true);
          setTimeout(() => setFlashCall(false), 3500);
          if (soundActiveRef.current) {
            playTokenCallAlert(next.now_calling.token_number, langRef.current, {
              bypassMuteSetting: true,
              withVoice: voiceActiveRef.current,
            });
          }
        }
        lastCallSigRef.current = sig;
      } else if (lastCallSigRef.current === null) {
        lastCallSigRef.current = "";
      }
    } catch {
      setNotFound(true);
    }
  }, [token]);

  useEffect(() => {
    fetchTV();
    let timerId: number | undefined;
    const schedule = () => {
      const delay = document.visibilityState === "visible" ? 3000 : 15000;
      timerId = window.setTimeout(async () => {
        await fetchTV();
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [fetchTV]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  };

  const t = COPY[lang];

  if (notFound) {
    return (
      <main
        className={`min-h-screen flex items-center justify-center p-6 ${
          darkMode ? "bg-[#0B1F3B] text-white" : "bg-slate-50 text-[#0B1F3B]"
        }`}
      >
        <div
          className="max-w-md w-full rounded-2xl border border-border/40 p-8 text-center space-y-3 bg-card text-card-foreground shadow-lg"
          data-testid="tv-unavailable"
        >
          <Bell className="h-12 w-12 mx-auto text-[#FF6A00]" />
          <h1 className="text-2xl font-black">{t.unavailableTitle}</h1>
          <p className="text-sm text-muted-foreground">{t.unavailableBody}</p>
        </div>
      </main>
    );
  }

  return (
    <div
      className={`min-h-screen lg:h-screen lg:overflow-hidden w-full flex flex-col overflow-x-hidden ${
        darkMode ? "bg-[#071426] text-white" : "bg-[#F8FAFC] text-[#0B1F3B]"
      }`}
      data-testid="token-tv-page"
    >
      {/* Top Broadcast Header */}
      <header
        className={`shrink-0 px-4 sm:px-6 py-2.5 border-b flex flex-wrap items-center justify-between gap-2.5 ${
          darkMode ? "bg-[#0B1F3B] border-white/10" : "bg-white border-slate-200"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {data?.logo_url ? (
            <img
              src={data.logo_url}
              alt={data.display_name}
              className="h-11 w-11 rounded-xl object-contain bg-white p-1 shrink-0"
            />
          ) : (
            <div className="h-11 w-11 rounded-xl bg-[#FF6A00] text-[#0B1F3B] font-black text-xl flex items-center justify-center shrink-0">
              {(data?.display_name || "S").slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h1
              className={`text-xl sm:text-2xl font-black tracking-tight truncate ${
                darkMode ? "text-white" : "text-[#0B1F3B]"
              }`}
            >
              {data?.display_name || "ServeMyFood"}
            </h1>
            <p
              className={`text-xs sm:text-sm font-medium truncate ${
                darkMode ? "text-slate-300" : "text-slate-600"
              }`}
            >
              {data?.branch_name || ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`hidden md:inline-flex items-center gap-1.5 px-3.5 min-h-[56px] rounded-xl font-mono text-sm font-extrabold border ${
              darkMode
                ? "border-white/15 bg-white/5 text-amber-300"
                : "border-slate-200 bg-slate-50 text-[#0B1F3B]"
            }`}
          >
            <Clock className="h-4 w-4 text-[#FF6A00]" />
            <span>{clockStr}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              const nextSound = !soundActive;
              setSoundActive(nextSound);
              if (nextSound) {
                void soundEngine.unlock();
                setAudioUnlocked(true);
                setShowSoundOffBar(false);
                if (data?.now_calling) {
                  playTokenCallAlert(data.now_calling.token_number, lang, {
                    bypassMuteSetting: true,
                    withVoice: voiceActive,
                  });
                }
              }
            }}
            data-testid="tv-sound-toggle"
            className={`min-h-[56px] px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition ${
              soundActive
                ? "bg-[#FF6A00] text-[#0B1F3B] hover:bg-[#E55F00]"
                : darkMode
                  ? "bg-white/10 text-white hover:bg-white/20"
                  : "bg-slate-200 text-[#0B1F3B] hover:bg-slate-300"
            }`}
          >
            {soundActive ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
            <span>{soundActive ? t.enableAudio : t.mutedAudio}</span>
          </button>

          <button
            type="button"
            onClick={() => setVoiceActive((v) => !v)}
            aria-label="Toggle voice callout"
            className={`min-h-[56px] px-3 rounded-xl text-xs sm:text-sm font-bold border ${
              darkMode
                ? "border-white/20 bg-white/5 text-white hover:bg-white/10"
                : "border-slate-300 bg-white text-[#0B1F3B] hover:bg-slate-100"
            }`}
          >
            {voiceActive ? "Voice: ON" : "Voice: OFF"}
          </button>

          <button
            type="button"
            onClick={() => setLang((prev) => (prev === "EN" ? "TA" : "EN"))}
            data-testid="tv-lang-toggle"
            className={`min-h-[56px] px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 border ${
              darkMode
                ? "border-white/20 bg-white/5 text-white hover:bg-white/10"
                : "border-slate-300 bg-white text-[#0B1F3B] hover:bg-slate-100"
            }`}
          >
            <Globe className="h-4 w-4" />
            <span>{lang === "EN" ? "தமிழ்" : "English"}</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Toggle display theme"
            data-testid="tv-theme-toggle"
            className={`min-h-[56px] min-w-[56px] rounded-xl inline-flex items-center justify-center border ${
              darkMode
                ? "border-white/20 bg-white/5 text-white hover:bg-white/10"
                : "border-slate-300 bg-white text-[#0B1F3B] hover:bg-slate-100"
            }`}
          >
            {darkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? t.exitFullscreen : t.fullscreen}
            data-testid="tv-fullscreen-toggle"
            className={`min-h-[56px] px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 border ${
              darkMode
                ? "border-white/20 bg-white/5 text-white hover:bg-white/10"
                : "border-slate-300 bg-white text-[#0B1F3B] hover:bg-slate-100"
            }`}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            <span className="hidden sm:inline">
              {isFullscreen ? t.exitFullscreen : t.fullscreen}
            </span>
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 w-full px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col gap-3.5 lg:overflow-hidden">
        {showSoundOffBar && (
          <div
            role="alert"
            data-testid="tv-sound-off-warning-bar"
            className="rounded-2xl border-2 border-red-600 bg-red-600 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 shadow-lg"
          >
            <div className="flex items-center gap-2 text-sm sm:text-base font-extrabold">
              <VolumeX className="h-5 w-5 shrink-0" />
              <span>
                {lang === "TA"
                  ? "ஒலி நிறுத்தப்பட்டுள்ளது. ஆர்டர்கள் கேட்காது."
                  : "Sound is off. Orders will not be heard."}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                void soundEngine.unlock();
                setSoundActive(true);
                setAudioUnlocked(true);
                setShowSoundOffBar(false);
              }}
              data-testid="tv-start-sound-btn"
              className="min-h-[56px] px-5 rounded-xl bg-white text-[#0B1F3B] font-extrabold text-sm"
            >
              {lang === "TA" ? "ஒலியைத் தொடங்கு" : "Start Sound"}
            </button>
          </div>
        )}

        {/* NOW CALLING HERO */}
        {data?.now_calling && (
          <section
            aria-live="polite"
            data-testid="tv-now-calling"
            className={`shrink-0 rounded-2xl px-5 py-3 text-center border-4 transition-all flex flex-wrap items-center justify-center gap-4 sm:gap-6 ${
              flashCall
                ? "border-emerald-400 bg-emerald-600 text-white shadow-2xl scale-[1.01]"
                : "border-[#FF6A00] bg-[#FF6A00] text-[#0B1F3B] shadow-xl"
            }`}
          >
            <div className="inline-flex items-center gap-2 text-sm sm:text-base font-black uppercase tracking-widest">
              <Bell className="h-5 w-5" />
              <span>{t.nowCalling}</span>
            </div>
            <div className="text-4xl sm:text-6xl font-black font-mono tracking-tight">
              #{data.now_calling.token_number}
            </div>
            <p className="text-xs sm:text-sm font-bold opacity-90">{t.watchScreen}</p>
          </section>
        )}

        {/* KEYFRAMES FOR COOKING & READY ANIMATIONS */}
        <style>{`
          @keyframes tvSteamRise {
            0% { transform: translateY(6px) scale(0.9); opacity: 0; }
            45% { opacity: 0.75; }
            100% { transform: translateY(-16px) scale(1.15); opacity: 0; }
          }
          @keyframes tvChefBob {
            0%, 100% { transform: translateY(0px); }
            50% { transform: translateY(-4px); }
          }
          @keyframes tvBellRing {
            0%, 70%, 100% { transform: rotate(0deg); }
            75% { transform: rotate(12deg); }
            82% { transform: rotate(-10deg); }
            89% { transform: rotate(7deg); }
            95% { transform: rotate(-4deg); }
          }
          .tv-steam-1 { animation: tvSteamRise 2.4s ease-in-out infinite; }
          .tv-steam-2 { animation: tvSteamRise 2.4s ease-in-out 0.8s infinite; }
          .tv-steam-3 { animation: tvSteamRise 2.4s ease-in-out 1.6s infinite; }
          .tv-chef-bob { animation: tvChefBob 3s ease-in-out infinite; }
          .tv-bell-ring { animation: tvBellRing 3.2s ease-in-out infinite; transform-origin: top center; }
        `}</style>

        {/* SPLIT BOARD: READY vs PREPARING */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* READY COLUMN */}
          <section
            className={`rounded-3xl p-4 sm:p-5 border transition-colors flex flex-col min-h-0 overflow-hidden ${
              darkMode
                ? "bg-[#0B1F3B] border-emerald-500/40"
                : "bg-white border-emerald-200 shadow-md"
            }`}
            data-testid="tv-ready-section"
          >
            <div className="shrink-0 flex items-center justify-between gap-2 pb-3 mb-3 border-b border-emerald-500/25">
              <h2 className="text-xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 flex items-center gap-3">
                <span className="relative flex h-3.5 w-3.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500" />
                </span>
                <span>{t.readyTitle}</span>
              </h2>
              <span
                className={`px-3.5 py-1 rounded-full text-sm font-black ${
                  darkMode
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-emerald-100 text-emerald-700"
                }`}
              >
                {data?.ready_tokens.length || 0}
              </span>
            </div>

            {!data || data.ready_tokens.length === 0 ? (
              <div className="py-4 flex-1 flex flex-col items-center justify-center text-center gap-2.5">
                <div className="relative flex flex-col items-center">
                  <span className="absolute -top-2 -right-2 z-10 inline-flex h-8 w-8 rounded-full bg-emerald-500 text-white items-center justify-center shadow-md">
                    <Bell className="h-4 w-4 tv-bell-ring" />
                  </span>
                  <div
                    className={`rounded-2xl overflow-hidden border p-1.5 ${
                      darkMode
                        ? "bg-white border-emerald-500/35 shadow-lg shadow-emerald-500/10"
                        : "bg-white border-emerald-200/80 shadow-sm"
                    }`}
                  >
                    <img
                      src="/illustrations/food-ready.jpg"
                      alt="Fresh dishes ready for pickup"
                      className="h-28 sm:h-32 w-auto object-contain rounded-xl"
                    />
                  </div>
                </div>
                <p
                  className={`text-base sm:text-lg font-bold ${
                    darkMode ? "text-slate-300" : "text-slate-600"
                  }`}
                >
                  {t.noneReady}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4">
                {data.ready_tokens.map((tok) => (
                  <div
                    key={tok.order_number}
                    data-testid={`tv-ready-token-${tok.token_number}`}
                    className="animate-tv-token-pop rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white p-5 text-center shadow-lg shadow-emerald-600/25 ring-2 ring-emerald-400/40"
                  >
                    <div className="text-4xl sm:text-5xl font-black font-mono">
                      #{tok.token_number}
                    </div>
                    {tok.call_count > 1 && (
                      <div className="text-xs font-bold mt-1 text-emerald-100">
                        {t.calledCount} ×{tok.call_count}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* PREPARING COLUMN */}
          <section
            className={`rounded-3xl p-5 sm:p-7 border transition-colors ${
              darkMode ? "bg-[#0B1F3B] border-white/15" : "bg-white border-slate-200 shadow-md"
            }`}
            data-testid="tv-preparing-section"
          >
            <div className="pb-4 mb-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2
                  className={`text-xl sm:text-3xl font-black flex items-center gap-2.5 ${
                    darkMode ? "text-white" : "text-[#0B1F3B]"
                  }`}
                >
                  <Clock className="h-6 w-6 text-[#FF6A00]" />
                  <span>{t.preparingTitle}</span>
                  {(data?.preparing_tokens.length || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-[#FF6A00]/15 text-[#FF6A00]">
                      <Flame className="h-3.5 w-3.5 animate-pulse" />
                      ~{data?.estimated_wait_minutes || 10} min
                    </span>
                  )}
                </h2>
                <span
                  className={`px-3.5 py-1 rounded-full text-sm font-black ${
                    darkMode ? "bg-white/10 text-slate-200" : "bg-amber-100 text-[#0B1F3B]"
                  }`}
                >
                  {data?.preparing_tokens.length || 0}
                </span>
              </div>
              {/* Animated cooking progress shimmer bar */}
              <div
                className={`h-1 w-full rounded-full overflow-hidden ${
                  darkMode ? "bg-white/10" : "bg-amber-100"
                }`}
              >
                <div className="animate-tv-shimmer h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-[#FF6A00] to-transparent" />
              </div>
            </div>

            {!data || data.preparing_tokens.length === 0 ? (
              <div className="py-4 flex-1 flex flex-col items-center justify-center text-center gap-2.5">
                <div className="relative flex flex-col items-center">
                  {/* Rising animated steam wisps */}
                  <div className="flex items-center gap-3 -mb-2 z-10 pointer-events-none">
                    <span className="tv-steam-1 inline-block w-2 h-4 rounded-full bg-[#FF6A00]/45 blur-[1px]" />
                    <span className="tv-steam-2 inline-block w-2.5 h-5 rounded-full bg-amber-400/55 blur-[1px]" />
                    <span className="tv-steam-3 inline-block w-2 h-4 rounded-full bg-[#FF6A00]/45 blur-[1px]" />
                  </div>
                  <div
                    className={`tv-chef-bob rounded-2xl overflow-hidden border p-1.5 ${
                      darkMode
                        ? "bg-white border-amber-500/30 shadow-lg shadow-amber-500/10"
                        : "bg-white border-amber-200/80 shadow-sm"
                    }`}
                  >
                    <img
                      src="/illustrations/chef-preparing.jpg"
                      alt="Chef preparing fresh food"
                      className="h-28 sm:h-32 w-auto object-contain rounded-xl"
                    />
                  </div>
                </div>
                <p
                  className={`text-base sm:text-lg font-bold ${
                    darkMode ? "text-slate-300" : "text-slate-600"
                  }`}
                >
                  {t.nonePrep}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-4">
                {data.preparing_tokens.map((tok) => (
                  <div
                    key={tok.order_number}
                    data-testid={`tv-preparing-token-${tok.token_number}`}
                    className={`rounded-2xl p-5 text-center border ${
                      darkMode
                        ? "bg-white/5 border-white/15 text-white"
                        : "bg-slate-50 border-slate-200 text-[#0B1F3B] shadow-sm"
                    }`}
                  >
                    <div className="text-3xl sm:text-4xl font-black font-mono">
                      #{tok.token_number}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* SALES-BOOSTING DIGITAL MENU BOARD + SCAN-TO-ORDER QR CARD */}
        {(() => {
          const showcaseItems = data?.menu_showcase || [];
          const hasMenu = showcaseItems.length > 0;
          const loopedItems =
            showcaseItems.length > 1 ? [...showcaseItems, ...showcaseItems] : showcaseItems;

          return (
            <div className="shrink-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              {/* Auto-Scrolling Menu & Bestsellers Marquee */}
              <section
                data-testid="tv-menu-marquee"
                className={`lg:col-span-9 rounded-3xl p-4 border overflow-hidden flex flex-col justify-between ${
                  darkMode ? "bg-[#0B1F3B] border-white/15" : "bg-white border-slate-200 shadow-md"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-8 h-8 rounded-xl bg-[#FF6A00] text-[#0B1F3B] flex items-center justify-center shrink-0">
                      <Flame className="h-4 w-4" />
                    </span>
                    <div>
                      <h2
                        className={`text-sm sm:text-lg font-black tracking-tight ${
                          darkMode ? "text-white" : "text-[#0B1F3B]"
                        }`}
                      >
                        {lang === "TA"
                          ? "சிறப்பு உணவுகள் & இன்றைய மெனு"
                          : "Today's Specials & Popular Picks"}
                      </h2>
                      <p
                        className={`text-[11px] font-medium ${
                          darkMode ? "text-slate-300" : "text-slate-500"
                        }`}
                      >
                        {lang === "TA"
                          ? "புதிதாக தயாரிக்கப்படுகிறது · கவுண்டர் அல்லது QR மூலம் ஆர்டர் செய்யுங்கள்"
                          : "Freshly prepared to order · Ask at the counter or scan QR to add"}
                      </p>
                    </div>
                  </div>
                </div>

                {hasMenu ? (
                  <div className="overflow-hidden relative">
                    <div className="animate-tv-marquee gap-3.5">
                      {loopedItems.map((item, idx) => {
                        const dishName = lang === "TA" && item.name_ta ? item.name_ta : item.name;
                        const isVeg = (item.food_type || "VEG").toUpperCase() === "VEG";
                        return (
                          <div
                            key={`${item.id}-${idx}`}
                            className={`w-52 shrink-0 rounded-2xl border overflow-hidden flex flex-col ${
                              darkMode
                                ? "bg-[#112A4D] border-white/10"
                                : "bg-slate-50 border-slate-200"
                            }`}
                          >
                            <div className="h-24 w-full relative bg-[#0B1F3B]/10 flex items-center justify-center overflow-hidden">
                              {item.image_url ? (
                                <img
                                  src={item.image_url}
                                  alt={dishName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full bg-gradient-to-br from-[#FF6A00]/20 to-[#0B1F3B]/30 flex items-center justify-center">
                                  <UtensilsCrossed className="h-10 w-10 text-[#FF6A00]" />
                                </div>
                              )}
                              {item.is_popular && (
                                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#FF6A00] text-[#0B1F3B] text-[10px] font-black uppercase tracking-wide shadow">
                                  {lang === "TA" ? "பிரபலம்" : "Popular"}
                                </span>
                              )}
                              <span
                                className={`absolute top-2 right-2 w-4 h-4 rounded-sm bg-white border-2 flex items-center justify-center ${
                                  isVeg ? "border-emerald-600" : "border-rose-600"
                                }`}
                                aria-label={isVeg ? "Veg" : "Non-Veg"}
                              >
                                <span
                                  className={`w-2 h-2 rounded-full ${
                                    isVeg ? "bg-emerald-600" : "bg-rose-600"
                                  }`}
                                />
                              </span>
                            </div>
                            <div className="p-3 flex-1 flex flex-col justify-between gap-1.5">
                              <div>
                                {item.category_name && (
                                  <div
                                    className={`text-[10px] font-bold uppercase tracking-wider truncate ${
                                      darkMode ? "text-amber-300" : "text-[#C2410C]"
                                    }`}
                                  >
                                    {item.category_name}
                                  </div>
                                )}
                                <div
                                  className={`text-sm font-extrabold leading-tight line-clamp-2 ${
                                    darkMode ? "text-white" : "text-[#0B1F3B]"
                                  }`}
                                >
                                  {dishName}
                                </div>
                              </div>
                              <div className="text-base font-black text-[#FF6A00]">
                                {formatRupees(item.price_paise)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div
                    className={`py-8 text-center text-sm font-semibold ${
                      darkMode ? "text-slate-300" : "text-slate-500"
                    }`}
                  >
                    {lang === "TA"
                      ? "இன்றைய சிறப்பு உணவுகளை கவுண்டரில் கேளுங்கள்!"
                      : "Ask at the counter for today's fresh specials and combos!"}
                  </div>
                )}
              </section>

              {/* Animated Scan Me & Skip the Line QR Card */}
              <aside
                data-testid="tv-scan-qr-card"
                className={`lg:col-span-3 rounded-3xl p-4 border-2 border-[#FF6A00] flex flex-col items-center justify-center text-center space-y-2 shadow-lg ${
                  darkMode
                    ? "bg-gradient-to-b from-[#0B1F3B] to-[#071426] text-white"
                    : "bg-white text-[#0B1F3B]"
                }`}
              >
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FF6A00] text-[#0B1F3B] text-[11px] font-black uppercase tracking-wider shadow-sm">
                  <QrCode className="h-3.5 w-3.5" />
                  <span>
                    {lang === "TA" ? "வரிசையை தவிர்க்க · ஸ்கேன்" : "Skip the Line · Scan Me"}
                  </span>
                </div>

                {/* QR Container with Corner Viewfinder Brackets + Animated Laser Scan Line */}
                <div className="relative p-2.5 rounded-2xl bg-white shadow-md border border-slate-200">
                  <span className="pointer-events-none absolute top-1.5 left-1.5 w-3.5 h-3.5 border-t-[3px] border-l-[3px] border-[#FF6A00] rounded-tl-md" />
                  <span className="pointer-events-none absolute top-1.5 right-1.5 w-3.5 h-3.5 border-t-[3px] border-r-[3px] border-[#FF6A00] rounded-tr-md" />
                  <span className="pointer-events-none absolute bottom-1.5 left-1.5 w-3.5 h-3.5 border-b-[3px] border-l-[3px] border-[#FF6A00] rounded-bl-md" />
                  <span className="pointer-events-none absolute bottom-1.5 right-1.5 w-3.5 h-3.5 border-b-[3px] border-r-[3px] border-[#FF6A00] rounded-br-md" />
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Scan QR to Order"
                      className="w-28 h-28 object-contain block"
                    />
                  ) : (
                    <div className="w-28 h-28 rounded-xl bg-slate-100 flex items-center justify-center">
                      <QrCode className="h-12 w-12 text-[#FF6A00]" />
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="animate-qr-scanline pointer-events-none absolute left-2.5 right-2.5 h-0.5 rounded-full bg-[#FF6A00] shadow-[0_0_8px_2px_rgba(255,106,0,0.65)]"
                  />
                </div>

                <div className="space-y-0.5 px-1">
                  <div className="text-sm font-black">
                    {lang === "TA" ? "ஸ்கேன் செய்து ஆர்டர் செய்" : "Scan to Order"}
                  </div>
                  <div
                    className={`text-[11px] leading-snug ${
                      darkMode ? "text-slate-300" : "text-slate-600"
                    }`}
                  >
                    {lang === "TA"
                      ? "உங்கள் போனில் உடனே மெனு பார்க்கலாம்"
                      : "Order directly from your phone"}
                  </div>
                </div>
              </aside>
            </div>
          );
        })()}
      </main>

      {/* Bottom Broadcast Ticker Bar */}
      <footer
        className={`shrink-0 px-4 sm:px-8 py-2.5 border-t text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
          darkMode
            ? "bg-[#0B1F3B] border-white/10 text-slate-300"
            : "bg-[#0B1F3B] border-slate-200 text-white"
        }`}
      >
        <span>
          {data?.display_name || "ServeMyFood"}
          {data?.branch_name ? ` • ${data.branch_name}` : ""}
        </span>
        <span className="text-[#FF6A00]">
          {lang === "TA"
            ? "உங்கள் எண் அழைக்கப்படும்போது கவுண்டரில் பெற்றுக்கொள்ளவும்"
            : "Freshly prepared to order • Scan QR to skip the queue"}
        </span>
        <span className="opacity-80">Powered by ServeMyFood</span>
      </footer>
    </div>
  );
};
