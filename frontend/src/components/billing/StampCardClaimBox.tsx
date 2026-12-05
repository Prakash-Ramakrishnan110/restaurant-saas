import React, { useState } from "react";
import { apiClient } from "../../api/client";
import { Button } from "../ui/button";
import { Gift, Search, Stamp } from "lucide-react";

interface StampCardMatch {
  id: string;
  card_code: string;
  customer_name: string;
  customer_phone: string;
  stamps_count: number;
  total_stamps: number;
  reward_1_at: number;
  reward_1_title: string;
  reward_1_claimed: boolean;
  reward_2_at: number;
  reward_2_title: string;
  reward_2_claimed: boolean;
}

export const StampCardClaimBox: React.FC = () => {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [cards, setCards] = useState<StampCardMatch[]>([]);
  const [searched, setSearched] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSearch = async () => {
    const q = query.trim();
    if (!q) return;
    setLoading(true);
    setNotice(null);
    try {
      const res = await apiClient.get<StampCardMatch[]>(
        `/orders/loyalty/cards/?q=${encodeURIComponent(q)}`
      );
      setCards(Array.isArray(res.data) ? res.data : []);
      setSearched(true);
    } catch (err: any) {
      setNotice({
        ok: false,
        text: err?.response?.data?.error?.message || "Could not look up stamp card.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (
    card: StampCardMatch,
    action: "STAMP" | "REDEEM_1" | "REDEEM_2"
  ) => {
    setBusyCode(card.card_code);
    setNotice(null);
    try {
      const res = await apiClient.post<{ card: StampCardMatch }>(
        `/orders/loyalty/cards/${encodeURIComponent(card.card_code)}/stamp/`,
        { action }
      );
      const updated = res.data?.card;
      if (updated) {
        setCards((prev) =>
          prev.map((c) => (c.card_code === card.card_code ? updated : c))
        );
      }
      if (action === "REDEEM_1") {
        setNotice({
          ok: true,
          text: `Claimed "${card.reward_1_title}" for ${card.customer_name}!`,
        });
      } else if (action === "REDEEM_2") {
        setNotice({
          ok: true,
          text: `Claimed "${card.reward_2_title}" for ${card.customer_name}! Stamp card reset.`,
        });
      } else {
        setNotice({
          ok: true,
          text: `Added +1 stamp for ${card.customer_name}.`,
        });
      }
    } catch (err: any) {
      setNotice({
        ok: false,
        text:
          err?.response?.data?.error?.message ||
          err?.response?.data?.detail ||
          "Could not update stamp card.",
      });
    } finally {
      setBusyCode(null);
    }
  };

  return (
    <div className="pt-2 border-t border-border space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold uppercase text-muted-foreground flex items-center gap-1.5">
          <Stamp className="w-3.5 h-3.5 text-[#FF6A00]" />
          Stamp Card &amp; Free Food Claim
        </span>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void handleSearch();
            }
          }}
          placeholder="Card code (SMF-...) or mobile"
          className="flex-1 h-9 rounded-lg border border-input bg-background px-2.5 text-xs"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading || !query.trim()}
          onClick={() => void handleSearch()}
          className="h-9 text-xs font-semibold gap-1"
        >
          <Search className="w-3.5 h-3.5" />
          {loading ? "..." : "Find"}
        </Button>
      </div>

      {notice && (
        <div
          className={`p-2 rounded-lg border text-xs font-semibold ${
            notice.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-destructive/10 border-destructive/30 text-destructive"
          }`}
        >
          {notice.text}
        </div>
      )}

      {searched && cards.length === 0 && (
        <p className="text-[11px] text-muted-foreground">
          No stamp card found for "{query.trim()}".
        </p>
      )}

      {cards.map((sc) => {
        const canRedeem1 = sc.stamps_count >= sc.reward_1_at && !sc.reward_1_claimed;
        const canRedeem2 = sc.stamps_count >= sc.reward_2_at && !sc.reward_2_claimed;
        return (
          <div
            key={sc.card_code}
            className="p-2.5 rounded-lg border border-border bg-muted/20 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="font-bold text-foreground">{sc.customer_name}</span>
                <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                  {sc.card_code}
                </span>
              </div>
              <span className="font-extrabold text-[#FF6A00]">
                {sc.stamps_count} / {sc.total_stamps} stamps
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyCode === sc.card_code}
                onClick={() => void handleAction(sc, "STAMP")}
                className="h-8 px-2.5 text-[11px] font-bold"
              >
                +1 Stamp
              </Button>
              {canRedeem1 && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busyCode === sc.card_code}
                  onClick={() => void handleAction(sc, "REDEEM_1")}
                  className="h-8 px-3 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                >
                  <Gift className="w-3.5 h-3.5" />
                  Claim Free Food: {sc.reward_1_title}
                </Button>
              )}
              {canRedeem2 && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busyCode === sc.card_code}
                  onClick={() => void handleAction(sc, "REDEEM_2")}
                  className="h-8 px-3 text-[11px] font-bold bg-emerald-700 hover:bg-emerald-800 text-white gap-1"
                >
                  <Gift className="w-3.5 h-3.5" />
                  Claim Free Food: {sc.reward_2_title}
                </Button>
              )}
              {!canRedeem1 && !canRedeem2 && (
                <span className="text-[11px] text-muted-foreground">
                  {sc.reward_1_claimed
                    ? `Next reward at ${sc.reward_2_at} stamps (${sc.reward_2_title})`
                    : `Needs ${Math.max(0, sc.reward_1_at - sc.stamps_count)} more stamp(s) for ${sc.reward_1_title}`}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
