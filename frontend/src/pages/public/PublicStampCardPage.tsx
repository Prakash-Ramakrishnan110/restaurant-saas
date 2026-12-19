import React, { useEffect, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import { Award, CheckCircle2, Gift, Instagram, RefreshCw, Star, Stamp } from "lucide-react";
import { apiClient } from "../../api/client";
import { Button } from "../../components/ui/button";
import { StampLottiePlayer } from "../../components/public/StampLottiePlayer";

interface StampProgramPublic {
  tenant_name: string;
  tenant_slug: string;
  logo_url: string;
  entitled: boolean;
  is_enabled: boolean;
  title: string;
  total_stamps: number;
  reward_1_at: number;
  reward_1_title: string;
  reward_2_at: number;
  reward_2_title: string;
  google_review_url: string;
  instagram_url: string;
  pass_tagline: string;
}

interface StampCardPublic {
  id: string;
  card_code: string;
  customer_name: string;
  customer_phone: string;
  stamps_count: number;
  total_stamps: number;
  total_visits: number;
  reward_1_at: number;
  reward_1_title: string;
  reward_1_claimed: boolean;
  reward_2_at: number;
  reward_2_title: string;
  reward_2_claimed: boolean;
}

export const PublicStampCardPage: React.FC = () => {
  const { slug, cardCode } = useParams<{ slug?: string; cardCode?: string }>();
  const [program, setProgram] = useState<StampProgramPublic | null>(null);
  const [card, setCard] = useState<StampCardPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [joining, setJoining] = useState(false);
  const [animMode, setAnimMode] = useState<"none" | "stamp" | "reward">("none");

  const storageKey = slug ? `smf_stamp_card_${slug}` : "";

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (cardCode) {
        const res = await apiClient.get<{ program: StampProgramPublic; card: StampCardPublic }>(
          `/orders/public/loyalty/card/${encodeURIComponent(cardCode)}/`
        );
        setProgram(res.data.program);
        setCard(res.data.card);
        const hasReward =
          (res.data.card.stamps_count >= res.data.program.reward_2_at &&
            !res.data.card.reward_2_claimed) ||
          (res.data.card.stamps_count >= res.data.program.reward_1_at &&
            !res.data.card.reward_1_claimed);
        if (hasReward) {
          setAnimMode("reward");
        } else if (res.data.card.stamps_count > 0) {
          setAnimMode("stamp");
          window.setTimeout(() => setAnimMode("none"), 4500);
        }
        return;
      }

      if (slug) {
        const progRes = await apiClient.get<StampProgramPublic>(
          `/orders/public/loyalty/${encodeURIComponent(slug)}/`
        );
        setProgram(progRes.data);

        const savedCode = storageKey ? window.localStorage.getItem(storageKey) : null;
        if (savedCode) {
          try {
            const cardRes = await apiClient.get<{
              program: StampProgramPublic;
              card: StampCardPublic;
            }>(`/orders/public/loyalty/card/${encodeURIComponent(savedCode)}/`);
            setProgram(cardRes.data.program);
            setCard(cardRes.data.card);
            const hasReward =
              (cardRes.data.card.stamps_count >= cardRes.data.program.reward_2_at &&
                !cardRes.data.card.reward_2_claimed) ||
              (cardRes.data.card.stamps_count >= cardRes.data.program.reward_1_at &&
                !cardRes.data.card.reward_1_claimed);
            if (hasReward) {
              setAnimMode("reward");
            } else if (cardRes.data.card.stamps_count > 0) {
              setAnimMode("stamp");
              window.setTimeout(() => setAnimMode("none"), 4500);
            }
          } catch {
            if (storageKey) window.localStorage.removeItem(storageKey);
          }
        }
      }
    } catch {
      setError("Digital Stamp Card is currently unavailable for this restaurant.");
    } finally {
      setLoading(false);
    }
  }, [slug, cardCode, storageKey]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || !phone.trim()) return;
    setJoining(true);
    setError(null);
    try {
      const res = await apiClient.post<{ program: StampProgramPublic; card: StampCardPublic }>(
        `/orders/public/loyalty/${encodeURIComponent(slug)}/join/`,
        { name: name.trim(), phone: phone.trim() }
      );
      setProgram(res.data.program);
      setCard(res.data.card);
      setAnimMode("stamp");
      window.setTimeout(() => setAnimMode("none"), 4500);
      if (storageKey) {
        window.localStorage.setItem(storageKey, res.data.card.card_code);
      }
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || "Please enter a valid mobile number.");
    } finally {
      setJoining(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FFFDF9] flex items-center justify-center p-6">
        <div className="w-8 h-8 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!program || !program.is_enabled) {
    return (
      <div className="min-h-screen bg-[#FFFDF9] flex items-center justify-center p-6 font-sans">
        <div className="max-w-sm w-full rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm space-y-2">
          <Stamp className="w-10 h-10 text-[#FF6A00] mx-auto" />
          <h1 className="text-lg font-extrabold text-[#0B1F3B]">
            {program?.tenant_name || "Digital Stamp Card"}
          </h1>
          <p className="text-xs text-slate-500">
            {error || "Digital Loyalty Stamp Card is not active for this restaurant yet."}
          </p>
        </div>
      </div>
    );
  }

  const totalStamps = card?.total_stamps ?? program.total_stamps;
  const currentStamps = card?.stamps_count ?? 0;
  const remainingToFirst = Math.max(0, program.reward_1_at - currentStamps);
  const remainingToFinal = Math.max(0, totalStamps - currentStamps);

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0B1F3B] via-[#0B1F3B] to-[#FFFDF9] p-4 sm:p-6 font-sans flex flex-col items-center justify-center">
      <div className="max-w-md w-full space-y-4">
        {/* Brand Header */}
        <div className="text-center text-white space-y-2 pt-2">
          {program.logo_url ? (
            <img
              src={program.logo_url}
              alt={program.tenant_name}
              className="h-14 w-auto min-w-[56px] max-w-[180px] rounded-2xl object-contain p-1.5 mx-auto border-2 border-white/20 bg-white"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-[#FF6A00] text-[#0B1F3B] flex items-center justify-center mx-auto font-black text-xl">
              {program.tenant_name.slice(0, 1).toUpperCase()}
            </div>
          )}
          <h1 className="text-xl font-black tracking-tight">{program.tenant_name}</h1>
          <p className="text-xs text-white/75 font-medium">{program.title}</p>
        </div>

        {/* Main Card */}
        <div className="rounded-3xl bg-white border border-slate-200 shadow-xl p-5 space-y-5">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold p-3">
              {error}
            </div>
          )}

          {!card ? (
            <form onSubmit={handleJoin} className="space-y-4">
              <div className="text-center space-y-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FF6A00]/15 text-[#FF6A00] text-[11px] font-bold">
                  <Gift className="w-3.5 h-3.5" /> Free Rewards on Every Visit
                </span>
                <h2 className="text-base font-extrabold text-[#0B1F3B]">
                  Get Your Digital Stamp Card
                </h2>
                <p className="text-xs text-slate-500">
                  No app download needed. Collect {totalStamps} stamps and unlock free treats!
                </p>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Your Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Prakash"
                    className="w-full h-11 rounded-xl border border-slate-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="w-full h-11 rounded-xl border border-slate-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                  />
                </div>
              </div>

              <Button
                type="submit"
                disabled={joining}
                className="w-full h-12 rounded-xl bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-extrabold text-sm"
              >
                {joining ? "Creating Card..." : "Claim My Stamp Card"}
              </Button>
            </form>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <p className="text-xs text-slate-500 font-medium">Welcome back,</p>
                  <h2 className="text-base font-extrabold text-[#0B1F3B]">{card.customer_name}</h2>
                </div>
                <div className="text-right">
                  <span className="inline-block px-2.5 py-1 rounded-lg bg-[#0B1F3B] text-white font-mono text-xs font-bold tracking-wider">
                    {card.card_code}
                  </span>
                </div>
              </div>

              {/* Stamp Progress */}
              {animMode !== "none" && (
                <div className="rounded-2xl bg-gradient-to-b from-[#FFF7EF] to-white border border-[#FF6A00]/30 p-3 text-center space-y-1 shadow-sm overflow-hidden">
                  <StampLottiePlayer mode={animMode} loop={animMode === "reward"} />
                  <p
                    className={`text-xs font-extrabold ${
                      animMode === "reward" ? "text-emerald-700" : "text-[#FF6A00]"
                    }`}
                  >
                    {animMode === "reward"
                      ? "Reward Unlocked! Show this card at the counter."
                      : `${currentStamps} / ${totalStamps} Stamps Collected`}
                  </p>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-2xl font-black text-[#0B1F3B]">
                    {currentStamps} <span className="text-sm text-slate-400">/ {totalStamps}</span>
                  </span>
                  <span className="text-xs font-bold text-[#FF6A00]">
                    {remainingToFirst > 0 && !card.reward_1_claimed
                      ? `${remainingToFirst} away from ${program.reward_1_title}!`
                      : remainingToFinal > 0
                        ? `${remainingToFinal} away from ${program.reward_2_title}!`
                        : "Reward Unlocked! Show at counter"}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-2.5">
                  {Array.from({ length: totalStamps }).map((_, idx) => {
                    const num = idx + 1;
                    const filled = num <= currentStamps;
                    const isMilestone = num === program.reward_1_at || num === program.reward_2_at;
                    return (
                      <div
                        key={num}
                        className={`aspect-square rounded-2xl flex flex-col items-center justify-center border-2 transition-all ${
                          filled
                            ? "bg-[#FF6A00] border-[#FF6A00] text-[#0B1F3B] shadow-sm"
                            : isMilestone
                              ? "bg-amber-50 border-dashed border-amber-400 text-amber-700"
                              : "bg-slate-50 border-slate-200 text-slate-400"
                        }`}
                      >
                        {filled ? (
                          <CheckCircle2 className="w-5 h-5" />
                        ) : isMilestone ? (
                          <Gift className="w-4 h-4" />
                        ) : (
                          <span className="text-xs font-bold">{num}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Rewards */}
              <div className="space-y-2 pt-1">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#FF6A00] shrink-0" />
                    <div>
                      <span className="font-bold text-[#0B1F3B] block">
                        {program.reward_1_at}th Stamp: {program.reward_1_title}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      card.reward_1_claimed
                        ? "bg-emerald-100 text-emerald-700"
                        : currentStamps >= program.reward_1_at
                          ? "bg-[#FF6A00] text-[#0B1F3B]"
                          : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {card.reward_1_claimed
                      ? "Claimed"
                      : currentStamps >= program.reward_1_at
                        ? "Ready!"
                        : "Locked"}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Gift className="w-4 h-4 text-[#FF6A00] shrink-0" />
                    <div>
                      <span className="font-bold text-[#0B1F3B] block">
                        {program.reward_2_at}th Stamp: {program.reward_2_title}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      card.reward_2_claimed
                        ? "bg-emerald-100 text-emerald-700"
                        : currentStamps >= program.reward_2_at
                          ? "bg-[#FF6A00] text-[#0B1F3B]"
                          : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {card.reward_2_claimed
                      ? "Claimed"
                      : currentStamps >= program.reward_2_at
                        ? "Ready!"
                        : "Locked"}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 pt-1">
                <span>Show code {card.card_code} at counter to collect stamp</span>
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className="inline-flex items-center gap-1 font-bold text-[#FF6A00] hover:underline"
                >
                  <RefreshCw className="w-3 h-3" /> Refresh
                </button>
              </div>
            </>
          )}

          {/* 1-Click Google Review & Instagram Follow */}
          {(program.google_review_url || program.instagram_url) && (
            <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {program.google_review_url && (
                <a
                  href={program.google_review_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center gap-2 text-xs font-bold text-[#0B1F3B] transition-colors"
                >
                  <Star className="w-4 h-4 text-amber-600 fill-amber-600" />
                  Leave Google Review
                </a>
              )}
              {program.instagram_url && (
                <a
                  href={program.instagram_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 rounded-xl bg-gradient-to-r from-pink-500 to-orange-500 text-white hover:opacity-95 flex items-center justify-center gap-2 text-xs font-bold transition-opacity"
                >
                  <Instagram className="w-4 h-4" />
                  Follow on Instagram
                </a>
              )}
            </div>
          )}
        </div>

        <p className="text-center text-[11px] text-slate-400">Powered by ServeMyFood</p>
      </div>
    </div>
  );
};
