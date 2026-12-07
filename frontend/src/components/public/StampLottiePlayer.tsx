import React, { useEffect } from "react";
import { Award, Check, Gift, Sparkles, Stamp } from "lucide-react";

interface StampLottiePlayerProps {
  mode: "stamp" | "reward";
  loop?: boolean;
  onComplete?: () => void;
}

export const StampLottiePlayer: React.FC<StampLottiePlayerProps> = ({
  mode,
  loop = false,
  onComplete,
}) => {
  useEffect(() => {
    if (!onComplete || loop) return;
    const timer = window.setTimeout(() => {
      onComplete();
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [loop, onComplete]);

  const isReward = mode === "reward";

  return (
    <div
      className="relative h-32 w-full max-w-[260px] mx-auto flex items-center justify-center overflow-hidden select-none"
      aria-label={isReward ? "Reward unlocked animation" : "Stamp added animation"}
    >
      <style>{`
        @keyframes smfStampDrop {
          0% { transform: scale(2.1) rotate(-14deg); opacity: 0; }
          45% { transform: scale(0.92) rotate(3deg); opacity: 1; }
          70% { transform: scale(1.06) rotate(-1deg); opacity: 1; }
          100% { transform: scale(1) rotate(0deg); opacity: 1; }
        }
        @keyframes smfRingPulse {
          0% { transform: scale(0.65); opacity: 0.85; }
          100% { transform: scale(1.75); opacity: 0; }
        }
        @keyframes smfFloatUp {
          0%, 100% { transform: translateY(0px) scale(1); opacity: 0.9; }
          50% { transform: translateY(-7px) scale(1.15); opacity: 1; }
        }
        @keyframes smfRewardBounce {
          0%, 100% { transform: translateY(0px) scale(1); }
          40% { transform: translateY(-8px) scale(1.08); }
          65% { transform: translateY(2px) scale(0.97); }
        }
        .smf-stamp-drop {
          animation: smfStampDrop 0.65s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .smf-ring-pulse {
          animation: smfRingPulse 1.6s ease-out infinite;
        }
        .smf-float {
          animation: smfFloatUp 1.8s ease-in-out infinite;
        }
        .smf-reward-bounce {
          animation: smfRewardBounce 1.4s ease-in-out infinite;
        }
      `}</style>

      {/* Expanding pulse rings */}
      <span
        className={`smf-ring-pulse absolute h-20 w-20 rounded-full border-2 ${
          isReward ? "border-emerald-400" : "border-[#FF6A00]"
        }`}
      />
      <span
        className={`smf-ring-pulse absolute h-20 w-20 rounded-full border-2 ${
          isReward ? "border-amber-400" : "border-amber-400"
        }`}
        style={{ animationDelay: "0.5s" }}
      />

      {/* Floating sparkles */}
      <Sparkles
        className={`smf-float absolute left-7 top-4 h-4 w-4 ${
          isReward ? "text-emerald-500" : "text-[#FF6A00]"
        }`}
      />
      <Sparkles
        className="smf-float absolute right-7 top-5 h-4 w-4 text-amber-600"
        style={{ animationDelay: "0.4s" }}
      />
      <Sparkles
        className={`smf-float absolute left-10 bottom-4 h-3.5 w-3.5 ${
          isReward ? "text-amber-600" : "text-emerald-500"
        }`}
        style={{ animationDelay: "0.8s" }}
      />
      <Sparkles
        className={`smf-float absolute right-10 bottom-5 h-3.5 w-3.5 ${
          isReward ? "text-emerald-600" : "text-[#FF6A00]"
        }`}
        style={{ animationDelay: "1.1s" }}
      />

      {/* Center animated badge */}
      {isReward ? (
        <div className="smf-reward-bounce relative flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-lg ring-4 ring-emerald-200">
          <Gift className="h-9 w-9" />
          <span className="absolute -right-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full bg-amber-400 text-[#0B1F3B] shadow">
            <Award className="h-4 w-4" />
          </span>
        </div>
      ) : (
        <div className="smf-stamp-drop relative flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-[#FF6A00] to-amber-500 text-white shadow-lg ring-4 ring-[#FF6A00]/25">
          <Stamp className="h-9 w-9" />
          <span className="absolute -right-1 -bottom-1 flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
            <Check className="h-4 w-4 stroke-[3]" />
          </span>
        </div>
      )}
    </div>
  );
};
