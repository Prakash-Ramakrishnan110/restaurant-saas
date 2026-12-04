import React, { useEffect, useRef } from "react";
import lottie from "lottie-web";
import stampAddedData from "../../assets/animations/stamp-added.json";
import rewardUnlockedData from "../../assets/animations/reward-unlocked.json";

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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const anim = lottie.loadAnimation({
      container: el,
      renderer: "svg",
      loop,
      autoplay: true,
      animationData: mode === "reward" ? rewardUnlockedData : stampAddedData,
    });

    if (mode === "stamp") {
      anim.setSpeed(1.4);
    }

    const handleComplete = () => {
      onCompleteRef.current?.();
    };
    anim.addEventListener("complete", handleComplete);

    return () => {
      anim.removeEventListener("complete", handleComplete);
      anim.destroy();
    };
  }, [mode, loop]);

  return <div ref={containerRef} className="h-36 w-full max-w-[260px] mx-auto" />;
};
