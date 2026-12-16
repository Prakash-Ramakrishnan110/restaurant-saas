import React from "react";

/**
 * Universal 60fps SVG + CSS vector animation for "Ready for Pickup" empty states.
 * Works across all food businesses (restaurants, cafes, bakeries, tea shops) in Light & Dark mode.
 */
export const ReadyPickupVectorScene: React.FC<{
  label: string;
  darkMode?: boolean;
}> = ({ label, darkMode = false }) => (
  <div
    className={`relative flex-1 w-full min-h-[190px] rounded-2xl overflow-hidden flex flex-col items-center justify-center p-5 border ${
      darkMode
        ? "bg-gradient-to-b from-emerald-950/50 to-[#0B1F3B] border-emerald-500/25"
        : "bg-gradient-to-b from-emerald-50/80 to-white border-emerald-200/70"
    }`}
  >
    <style>{`
      @keyframes smfReadyPulse {
        0% { transform: scale(0.82); opacity: 0.55; }
        70% { transform: scale(1.38); opacity: 0; }
        100% { transform: scale(1.38); opacity: 0; }
      }
      @keyframes smfBellSwing {
        0%, 65%, 100% { transform: rotate(0deg); }
        72% { transform: rotate(11deg); }
        79% { transform: rotate(-9deg); }
        86% { transform: rotate(6deg); }
        93% { transform: rotate(-3deg); }
      }
      @keyframes smfSparkle {
        0%, 100% { transform: scale(0.7); opacity: 0.35; }
        50% { transform: scale(1.15); opacity: 1; }
      }
      .smf-ready-ring-1 { animation: smfReadyPulse 2.6s ease-out infinite; transform-origin: center; }
      .smf-ready-ring-2 { animation: smfReadyPulse 2.6s ease-out 1.3s infinite; transform-origin: center; }
      .smf-bell-swing { animation: smfBellSwing 3.2s ease-in-out infinite; transform-origin: 70px 44px; }
      .smf-sparkle-1 { animation: smfSparkle 2.2s ease-in-out infinite; transform-origin: center; }
      .smf-sparkle-2 { animation: smfSparkle 2.2s ease-in-out 1.1s infinite; transform-origin: center; }
    `}</style>

    <svg viewBox="0 0 140 120" className="w-36 h-32 sm:w-44 sm:h-36 overflow-visible" aria-hidden="true">
      {/* Concentric emerald pulse rings */}
      <circle cx="70" cy="64" r="38" fill="none" stroke="#10A779" strokeWidth="2.5" className="smf-ready-ring-1" />
      <circle cx="70" cy="64" r="38" fill="none" stroke="#10A779" strokeWidth="2" className="smf-ready-ring-2" />

      {/* Tray base */}
      <ellipse cx="70" cy="96" rx="46" ry="9" fill={darkMode ? "#1E293B" : "#0B1F3A"} />
      <ellipse cx="70" cy="94" rx="42" ry="6.5" fill={darkMode ? "#334155" : "#1E3A5F"} />

      {/* Serving cloche / counter bell dome */}
      <g className="smf-bell-swing">
        <path
          d="M34 92 C34 62, 50 48, 70 48 C90 48, 106 62, 106 92 Z"
          fill="url(#smfClocheGrad)"
          stroke={darkMode ? "#6EE7B7" : "#10A779"}
          strokeWidth="2"
        />
        {/* Highlight arc */}
        <path
          d="M45 84 C47 67, 56 57, 67 54"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="3.5"
          strokeLinecap="round"
          opacity="0.7"
        />
        {/* Top knob */}
        <rect x="65" y="42" width="10" height="6" rx="2" fill="#10A779" />
        <circle cx="70" cy="40" r="5.5" fill="#10A779" />
      </g>

      {/* Twinkling sparkles */}
      <path
        d="M28 42 L30 36 L32 42 L38 44 L32 46 L30 52 L28 46 L22 44 Z"
        fill="#10A779"
        className="smf-sparkle-1"
      />
      <path
        d="M112 38 L113.5 33 L115 38 L120 39.5 L115 41 L113.5 46 L112 41 L107 39.5 Z"
        fill="#F47700"
        className="smf-sparkle-2"
      />

      <defs>
        <linearGradient id="smfClocheGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={darkMode ? "#34D399" : "#ECFDF5"} />
          <stop offset="55%" stopColor={darkMode ? "#059669" : "#A7F3D0"} />
          <stop offset="100%" stopColor={darkMode ? "#047857" : "#6EE7B7"} />
        </linearGradient>
      </defs>
    </svg>

    <p
      className={`mt-2 text-sm sm:text-base font-extrabold text-center ${
        darkMode ? "text-emerald-200" : "text-[#0B1F3A]"
      }`}
    >
      {label}
    </p>
  </div>
);

/**
 * Universal 60fps SVG + CSS vector animation for "Preparing / Cooking".
 * Works across all food businesses in Light & Dark mode, and supports compact tracker mode.
 */
export const CookingPrepVectorScene: React.FC<{
  label: string;
  badgeText?: string;
  darkMode?: boolean;
  compact?: boolean;
}> = ({ label, badgeText, darkMode = false, compact = false }) => (
  <div
    className={`relative w-full rounded-2xl overflow-hidden flex items-center justify-center border ${
      compact ? "px-4 py-3.5 justify-between gap-4" : "flex-1 min-h-[190px] flex-col p-5"
    } ${
      darkMode
        ? "bg-gradient-to-b from-amber-950/35 to-[#0B1F3B] border-amber-500/25"
        : "bg-gradient-to-b from-amber-50/80 to-white border-amber-200/80"
    }`}
  >
    <style>{`
      @keyframes smfSteamUp {
        0% { transform: translateY(8px) scaleY(0.85); opacity: 0; }
        40% { opacity: 0.85; }
        100% { transform: translateY(-16px) scaleY(1.1); opacity: 0; }
      }
      @keyframes smfLidBounce {
        0%, 100% { transform: translateY(0px) rotate(0deg); }
        25% { transform: translateY(-2.5px) rotate(-1.5deg); }
        50% { transform: translateY(0px) rotate(0deg); }
        75% { transform: translateY(-2px) rotate(1.5deg); }
      }
      @keyframes smfFlameDance {
        0%, 100% { transform: scaleY(1) scaleX(1); opacity: 0.92; }
        50% { transform: scaleY(1.14) scaleX(0.94); opacity: 1; }
      }
      .smf-steam-a { animation: smfSteamUp 2.2s ease-in-out infinite; }
      .smf-steam-b { animation: smfSteamUp 2.2s ease-in-out 0.7s infinite; }
      .smf-steam-c { animation: smfSteamUp 2.2s ease-in-out 1.4s infinite; }
      .smf-lid-bounce { animation: smfLidBounce 1.8s ease-in-out infinite; transform-origin: 70px 58px; }
      .smf-flame-1 { animation: smfFlameDance 0.8s ease-in-out infinite; transform-origin: 54px 108px; }
      .smf-flame-2 { animation: smfFlameDance 0.7s ease-in-out 0.2s infinite; transform-origin: 70px 108px; }
      .smf-flame-3 { animation: smfFlameDance 0.85s ease-in-out 0.4s infinite; transform-origin: 86px 108px; }
    `}</style>

    <svg
      viewBox="0 0 140 120"
      className={compact ? "w-20 h-16 shrink-0 overflow-visible" : "w-36 h-32 sm:w-44 sm:h-36 overflow-visible"}
      aria-hidden="true"
    >
      {/* Rising steam wisps */}
      <path
        d="M52 44 C47 36, 56 30, 51 22"
        fill="none"
        stroke="#F47700"
        strokeWidth="3"
        strokeLinecap="round"
        className="smf-steam-a"
      />
      <path
        d="M70 40 C65 31, 75 24, 70 15"
        fill="none"
        stroke="#F59E0B"
        strokeWidth="3.5"
        strokeLinecap="round"
        className="smf-steam-b"
      />
      <path
        d="M88 44 C83 36, 92 30, 87 22"
        fill="none"
        stroke="#F47700"
        strokeWidth="3"
        strokeLinecap="round"
        className="smf-steam-c"
      />

      {/* Pot handles & body */}
      <rect x="26" y="64" width="12" height="6" rx="3" fill={darkMode ? "#94A3B8" : "#475569"} />
      <rect x="102" y="64" width="12" height="6" rx="3" fill={darkMode ? "#94A3B8" : "#475569"} />
      <path
        d="M36 60 H104 V82 C104 90, 96 95, 86 95 H54 C44 95, 36 90, 36 82 Z"
        fill={darkMode ? "#1E3A5F" : "#0B1F3A"}
      />
      <rect x="44" y="68" width="6" height="18" rx="3" fill="#FFFFFF" opacity="0.22" />

      {/* Gently bouncing lid */}
      <g className="smf-lid-bounce">
        <path d="M33 58 C36 46, 104 46, 107 58 Z" fill="#F47700" />
        <circle cx="70" cy="45" r="4.5" fill={darkMode ? "#F8FAFC" : "#0B1F3A"} />
      </g>

      {/* Burner grate */}
      <rect x="40" y="109" width="60" height="4" rx="2" fill={darkMode ? "#475569" : "#94A3B8"} />

      {/* Warm dancing flames */}
      <path d="M54 108 C49 101, 52 96, 54 93 C56 96, 59 101, 54 108 Z" fill="#F47700" className="smf-flame-1" />
      <path d="M70 108 C63 99, 67 93, 70 89 C73 93, 77 99, 70 108 Z" fill="#F59E0B" className="smf-flame-2" />
      <path d="M86 108 C81 101, 84 96, 86 93 C88 96, 91 101, 86 108 Z" fill="#F47700" className="smf-flame-3" />
    </svg>

    <div className={compact ? "flex-1 min-w-0" : "mt-2 text-center"}>
      <p
        className={`text-sm sm:text-base font-extrabold ${
          darkMode ? "text-amber-100" : "text-[#0B1F3A]"
        }`}
      >
        {label}
      </p>
      {badgeText && (
        <span className="mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FF6A00] text-white text-xs font-extrabold shadow-sm">
          {badgeText}
        </span>
      )}
    </div>
  </div>
);
