import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Search,
  Plus,
  RefreshCw,
  Heart,
  ShieldCheck,
  Edit2,
  Ticket,
  Stamp,
  Copy,
  ExternalLink,
  Settings,
  MessageCircle,
} from "lucide-react";
import { apiClient } from "../../api/client";
import { unwrapList, ListResponse } from "../../api/pagination";
import { useAuth } from "../../context/AuthContext";
import { formatRupees } from "../../utils/currency";
import { Button } from "../../components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../components/ui/dialog";

interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  consent_given: boolean;
  dietary_preference: "VEG" | "NON_VEG" | "EGG" | "JAIN" | "VEGAN" | "NONE";
  allergies: string;
  notes: string;
  visit_count: number;
  total_spend_paise: number;
  loyalty_points?: number;
  lifetime_points_earned?: number;
  lifetime_points_redeemed?: number;
  last_visit_at: string;
}

interface StampProgramConfig {
  tenant_name: string;
  tenant_slug: string;
  entitled: boolean;
  is_enabled: boolean;
  raw_is_enabled: boolean;
  title: string;
  total_stamps: number;
  reward_1_at: number;
  reward_1_title: string;
  reward_2_at: number;
  reward_2_title: string;
  google_review_url: string;
  instagram_url: string;
}

interface StampCardRow {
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

export const CustomersPage: React.FC = () => {
  const { activeBranchId } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [dietFilter, setDietFilter] = useState<string>("ALL");

  // Create / Edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [consentGiven, setConsentGiven] = useState(true);
  const [dietaryPreference, setDietaryPreference] =
    useState<Customer["dietary_preference"]>("NONE");
  const [allergies, setAllergies] = useState("");
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemResult, setRedeemResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [issuePhone, setIssuePhone] = useState("");
  const [issueName, setIssueName] = useState("");
  const [issueBusy, setIssueBusy] = useState(false);
  const [issuedResult, setIssuedResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Digital Loyalty Stamp Cards state
  const [stampProgram, setStampProgram] = useState<StampProgramConfig | null>(null);
  const [stampCards, setStampCards] = useState<StampCardRow[]>([]);
  const [stampQuery, setStampQuery] = useState("");
  const [stampBusyCode, setStampBusyCode] = useState<string | null>(null);
  const [stampNotice, setStampNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [isStampConfigOpen, setIsStampConfigOpen] = useState(false);
  const [cfgEnabled, setCfgEnabled] = useState(false);
  const [cfgTitle, setCfgTitle] = useState("Loyalty Stamp Card");
  const [cfgTotalStamps, setCfgTotalStamps] = useState(10);
  const [cfgReward1At, setCfgReward1At] = useState(5);
  const [cfgReward1Title, setCfgReward1Title] = useState("Free Coffee / Dessert");
  const [cfgReward2At, setCfgReward2At] = useState(10);
  const [cfgReward2Title, setCfgReward2Title] = useState("Free Signature Treat");
  const [cfgGoogleUrl, setCfgGoogleUrl] = useState("");
  const [cfgInstaUrl, setCfgInstaUrl] = useState("");
  const [cfgSaving, setCfgSaving] = useState(false);

  // WhatsApp Offer Broadcast Modal
  const [isOfferOpen, setIsOfferOpen] = useState(false);
  const [offerPhone, setOfferPhone] = useState("");
  const [offerSendAll, setOfferSendAll] = useState(false);
  const [offerText, setOfferText] = useState("");
  const [offerImage, setOfferImage] = useState<File | null>(null);
  const [offerImagePreview, setOfferImagePreview] = useState<string | null>(null);
  const [offerSending, setOfferSending] = useState(false);
  const [offerResult, setOfferResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const fetchCustomers = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [custRes, progRes, cardsRes] = await Promise.allSettled([
        apiClient.get<ListResponse<Customer>>("/customers/", {
          params: activeBranchId ? { branch_id: activeBranchId } : undefined,
        }),
        apiClient.get<StampProgramConfig>("/orders/loyalty/program/"),
        apiClient.get<StampCardRow[]>("/orders/loyalty/cards/"),
      ]);
      if (custRes.status === "fulfilled") {
        setCustomers(unwrapList(custRes.value.data));
      } else {
        setError("Failed to load customer profiles.");
      }
      if (progRes.status === "fulfilled" && progRes.value?.data) {
        const p = progRes.value.data;
        setStampProgram(p);
        setCfgEnabled(Boolean(p.raw_is_enabled));
        setCfgTitle(p.title || "Loyalty Stamp Card");
        setCfgTotalStamps(p.total_stamps || 10);
        setCfgReward1At(p.reward_1_at || 5);
        setCfgReward1Title(p.reward_1_title || "Free Coffee / Dessert");
        setCfgReward2At(p.reward_2_at || 10);
        setCfgReward2Title(p.reward_2_title || "Free Signature Treat");
        setCfgGoogleUrl(p.google_review_url || "");
        setCfgInstaUrl(p.instagram_url || "");
      }
      if (cardsRes.status === "fulfilled" && Array.isArray(cardsRes.value?.data)) {
        setStampCards(cardsRes.value.data);
      }
    } catch {
      setError("Failed to load customer profiles.");
    } finally {
      setIsLoading(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const handleOpenCreate = () => {
    setEditingId(null);
    setName("");
    setPhone("");
    setEmail("");
    setConsentGiven(true);
    setDietaryPreference("NONE");
    setAllergies("");
    setNotes("");
    setIsModalOpen(true);
  };

  const handleOpenEdit = (c: Customer) => {
    setEditingId(c.id);
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email || "");
    setConsentGiven(c.consent_given);
    setDietaryPreference(c.dietary_preference);
    setAllergies(c.allergies || "");
    setNotes(c.notes || "");
    setIsModalOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;

    setIsSaving(true);
    setError(null);
    try {
      const payload = {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        consent_given: consentGiven,
        dietary_preference: dietaryPreference,
        allergies: allergies.trim(),
        notes: notes.trim(),
      };

      if (editingId) {
        await apiClient.patch(`/customers/${editingId}/`, payload);
      } else {
        await apiClient.post("/customers/", payload);
      }
      setIsModalOpen(false);
      fetchCustomers();
    } catch {
      setError("Failed to save guest profile. Please ensure phone number is unique.");
    } finally {
      setIsSaving(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (dietFilter !== "ALL" && c.dietary_preference !== dietFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          (c.email && c.email.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [customers, dietFilter, searchQuery]);

  return (
    <div className="p-6 w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Heart className="w-6 h-6 text-[#FF6A00]" />
            Guest Profiles &amp; VIP Loyalty
          </h1>
          <p className="text-sm text-muted-foreground">
            Consent-verified guest preferences, allergies, visit history, and dietary tags (H-13,
            H-24).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchCustomers} disabled={isLoading}>
            <RefreshCw className={`w-4 h-4 mr-2 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setOfferResult(null);
              setIsOfferOpen(true);
            }}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
          >
            <MessageCircle className="w-4 h-4 mr-2" />
            WhatsApp Offer
          </Button>
          <Button
            size="sm"
            onClick={handleOpenCreate}
            className="bg-[#FF6A00] text-[#0B1F3B] hover:bg-[#FF6A00]/90 font-semibold"
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Guest Profile
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Next-Visit Coupon Redemption */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!couponCode.trim()) return;
          setRedeemBusy(true);
          setRedeemResult(null);
          try {
            const res = await apiClient.post<{
              code: string;
              offer_text: string;
              customer_name: string;
              customer_phone: string;
              visit_count: number;
            }>("/customers/redeem-coupon/", { code: couponCode.trim() });
            setRedeemResult({
              ok: true,
              text: `Redeemed ${res.data.code} (${res.data.offer_text}) for ${res.data.customer_name} (${res.data.customer_phone}) — Visit #${res.data.visit_count}!`,
            });
            setCouponCode("");
            await fetchCustomers();
          } catch (err: any) {
            setRedeemResult({
              ok: false,
              text:
                err?.response?.data?.error?.message ||
                err?.response?.data?.detail ||
                "Could not redeem coupon.",
            });
          } finally {
            setRedeemBusy(false);
          }
        }}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-[#FF6A00]/30 bg-[#FFF7EF] dark:bg-card"
      >
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] flex items-center justify-center shrink-0">
            <Ticket className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-foreground">Redeem Next-Visit Coupon</p>
            <p className="text-xs text-muted-foreground">
              Verify a returning guest&apos;s code (e.g. SMF-7K2Q) and log their visit.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={couponCode}
            onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
            placeholder="SMF-XXXX"
            className="h-9 w-36 rounded-lg border border-input bg-background px-3 text-xs font-bold uppercase tracking-wider"
          />
          <Button
            type="submit"
            size="sm"
            disabled={redeemBusy || !couponCode.trim()}
            className="bg-[#0B1F3B] text-white hover:bg-[#0B1F3B]/90 h-9 text-xs font-semibold"
          >
            {redeemBusy ? "Checking..." : "Verify & Redeem"}
          </Button>
        </div>
      </form>

      {redeemResult && (
        <div
          className={`p-3 rounded-lg border text-xs font-semibold ${
            redeemResult.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {redeemResult.text}
        </div>
      )}

      {/* Digital Loyalty Stamp Cards */}
      {stampProgram && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] flex items-center justify-center shrink-0">
                <Stamp className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">
                  Digital Loyalty Stamp Card
                  {stampProgram.entitled && (
                    <span
                      className={`ml-2 text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        stampProgram.is_enabled
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {stampProgram.is_enabled ? "ACTIVE" : "PAUSED"}
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {stampProgram.entitled
                    ? `${stampProgram.total_stamps} stamps • ${stampProgram.reward_1_at}th: ${stampProgram.reward_1_title} • ${stampProgram.reward_2_at}th: ${stampProgram.reward_2_title}`
                    : "Upgrade to a paid plan with Loyalty Stamps enabled to offer digital stamp cards, 1-click Google Reviews & Instagram follow."}
                </p>
              </div>
            </div>

            {stampProgram.entitled && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const url = `${window.location.origin}/l/${stampProgram.tenant_slug}`;
                    void navigator.clipboard?.writeText(url);
                    setStampNotice({ ok: true, text: `Copied Counter QR Link: ${url}` });
                  }}
                  className="text-xs gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Counter Link
                </Button>
                <a
                  href={`/l/${stampProgram.tenant_slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-md border border-border hover:bg-muted"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Preview
                </a>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsStampConfigOpen(true)}
                  className="bg-[#0B1F3B] text-white hover:bg-[#0B1F3B]/90 text-xs gap-1.5"
                >
                  <Settings className="w-3.5 h-3.5" />
                  Configure
                </Button>
              </div>
            )}
          </div>

          {stampNotice && (
            <div
              className={`p-2.5 rounded-lg border text-xs font-semibold ${
                stampNotice.ok
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-red-50 border-red-200 text-red-700"
              }`}
            >
              {stampNotice.text}
            </div>
          )}

          {stampProgram.entitled && (
            <div className="space-y-2.5 pt-1">
              <div className="relative max-w-sm">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={stampQuery}
                  onChange={(e) => setStampQuery(e.target.value)}
                  placeholder="Search card code (SMF-...), name, or phone..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-input bg-background text-xs"
                />
              </div>

              {stampCards.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No guest stamp cards yet. Share your counter link{" "}
                  <span className="font-mono">/l/{stampProgram.tenant_slug}</span> for guests to
                  join.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {stampCards
                    .filter((sc) => {
                      const q = stampQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        sc.card_code.toLowerCase().includes(q) ||
                        sc.customer_name.toLowerCase().includes(q) ||
                        sc.customer_phone.toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 8)
                    .map((sc) => (
                      <div
                        key={sc.id}
                        className="rounded-lg border border-border bg-background p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-foreground">{sc.customer_name}</span>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted">
                              {sc.card_code}
                            </span>
                          </div>
                          <div className="text-muted-foreground mt-0.5">
                            {sc.customer_phone} •{" "}
                            <strong className="text-[#FF6A00]">
                              {sc.stamps_count} / {sc.total_stamps} stamps
                            </strong>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            disabled={stampBusyCode === sc.card_code}
                            onClick={async () => {
                              setStampBusyCode(sc.card_code);
                              setStampNotice(null);
                              try {
                                const res = await apiClient.post<StampCardRow>(
                                  `/orders/loyalty/cards/${sc.card_code}/stamp/`,
                                  { action: "STAMP" }
                                );
                                setStampNotice({
                                  ok: true,
                                  text: `+1 Stamp for ${res.data.customer_name} (${res.data.stamps_count}/${res.data.total_stamps})`,
                                });
                                await fetchCustomers();
                              } catch (err: any) {
                                setStampNotice({
                                  ok: false,
                                  text:
                                    err?.response?.data?.error?.message || "Failed to add stamp.",
                                });
                              } finally {
                                setStampBusyCode(null);
                              }
                            }}
                            className="h-7 px-2.5 text-[11px] bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold"
                          >
                            +1 Stamp
                          </Button>
                          {sc.stamps_count >= sc.reward_1_at && !sc.reward_1_claimed && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={stampBusyCode === sc.card_code}
                              onClick={async () => {
                                setStampBusyCode(sc.card_code);
                                try {
                                  await apiClient.post(
                                    `/orders/loyalty/cards/${sc.card_code}/stamp/`,
                                    { action: "REDEEM_1" }
                                  );
                                  setStampNotice({
                                    ok: true,
                                    text: `Redeemed ${sc.reward_1_title} for ${sc.customer_name}!`,
                                  });
                                  await fetchCustomers();
                                } catch (err: any) {
                                  setStampNotice({
                                    ok: false,
                                    text:
                                      err?.response?.data?.error?.message ||
                                      "Failed to claim reward.",
                                  });
                                } finally {
                                  setStampBusyCode(null);
                                }
                              }}
                              className="h-7 px-2 text-[11px] font-bold text-emerald-700 border-emerald-300"
                            >
                              Redeem 1
                            </Button>
                          )}
                          {sc.stamps_count >= sc.reward_2_at && !sc.reward_2_claimed && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={stampBusyCode === sc.card_code}
                              onClick={async () => {
                                setStampBusyCode(sc.card_code);
                                try {
                                  await apiClient.post(
                                    `/orders/loyalty/cards/${sc.card_code}/stamp/`,
                                    { action: "REDEEM_2" }
                                  );
                                  setStampNotice({
                                    ok: true,
                                    text: `Redeemed ${sc.reward_2_title} for ${sc.customer_name}! Card reset.`,
                                  });
                                  await fetchCustomers();
                                } catch (err: any) {
                                  setStampNotice({
                                    ok: false,
                                    text:
                                      err?.response?.data?.error?.message ||
                                      "Failed to claim reward.",
                                  });
                                } finally {
                                  setStampBusyCode(null);
                                }
                              }}
                              className="h-7 px-2 text-[11px] font-bold text-emerald-700 border-emerald-300"
                            >
                              Redeem 2
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Issue Next-Visit Coupon for Walk-in / Button-Phone Guests */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!issuePhone.trim()) return;
          setIssueBusy(true);
          setIssuedResult(null);
          try {
            const res = await apiClient.post<{
              code: string;
              offer_text: string;
              customer_name: string;
              customer_phone: string;
            }>("/customers/issue-coupon/", {
              phone: issuePhone.trim(),
              name: issueName.trim(),
            });
            setIssuedResult({
              ok: true,
              text: `Issued ${res.data.code} (${res.data.offer_text}) for ${res.data.customer_name} (${res.data.customer_phone}) — Valid 14 days!`,
            });
            setIssuePhone("");
            setIssueName("");
            await fetchCustomers();
          } catch (err: any) {
            setIssuedResult({
              ok: false,
              text:
                err?.response?.data?.error?.message ||
                err?.response?.data?.detail ||
                "Could not issue coupon.",
            });
          } finally {
            setIssueBusy(false);
          }
        }}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-border bg-card"
      >
        <div>
          <p className="text-sm font-bold text-foreground">
            Issue Coupon (Walk-in / Button-Phone Guest)
          </p>
          <p className="text-xs text-muted-foreground">
            Enter a guest&apos;s mobile number to generate a 14-day return coupon code for them.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="tel"
            required
            value={issuePhone}
            onChange={(e) => setIssuePhone(e.target.value)}
            placeholder="10-digit mobile *"
            className="h-9 w-36 rounded-lg border border-input bg-background px-3 text-xs font-medium"
          />
          <input
            type="text"
            value={issueName}
            onChange={(e) => setIssueName(e.target.value)}
            placeholder="Name (optional)"
            className="h-9 w-32 rounded-lg border border-input bg-background px-3 text-xs font-medium"
          />
          <Button
            type="submit"
            size="sm"
            disabled={issueBusy || !issuePhone.trim()}
            className="bg-[#FF6A00] text-[#0B1F3B] hover:bg-[#E55F00] h-9 text-xs font-bold"
          >
            {issueBusy ? "Issuing..." : "Issue Coupon"}
          </Button>
        </div>
      </form>

      {issuedResult && (
        <div
          className={`p-3 rounded-lg border text-xs font-semibold ${
            issuedResult.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {issuedResult.text}
        </div>
      )}

      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-muted/30 p-4 rounded-xl border border-border">
        <div className="relative flex-1 sm:w-80">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search by name, phone or email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto w-full sm:w-auto">
          {["ALL", "VEG", "NON_VEG", "JAIN", "VEGAN"].map((d) => (
            <button
              key={d}
              onClick={() => setDietFilter(d)}
              className={`px-3 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                dietFilter === d
                  ? "bg-[#0B1F3B] text-white border-[#0B1F3B] dark:bg-white dark:text-[#0B1F3B]"
                  : "bg-background text-muted-foreground border-border hover:bg-muted"
              }`}
            >
              {d}
            </button>
          ))}
        </div>
      </div>

      {/* Customer Directory Table */}
      <div className="border border-border rounded-xl overflow-hidden bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground font-semibold">
              <tr>
                <th className="px-4 py-3">Guest Name</th>
                <th className="px-4 py-3">Phone / Contact</th>
                <th className="px-4 py-3">Diet &amp; Allergies</th>
                <th className="px-4 py-3">Special Preferences</th>
                <th className="px-4 py-3 text-right">Visits</th>
                <th className="px-4 py-3 text-right">Total Spend</th>
                <th className="px-4 py-3 text-right">Loyalty Points</th>
                <th className="px-4 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                    Loading guest directory...
                  </td>
                </tr>
              ) : filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                    No guest profiles found matching your search.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 font-semibold text-foreground">
                      <div className="flex items-center gap-1.5">
                        {c.name}
                        {c.consent_given && (
                          <span title="Explicit Consent Given">
                            <ShieldCheck className="w-4 h-4 text-emerald-600" />
                          </span>
                        )}
                      </div>
                      {c.email && (
                        <span className="text-[11px] text-muted-foreground block">{c.email}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-muted-foreground">{c.phone}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {c.dietary_preference !== "NONE" && (
                          <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground font-semibold text-[10px]">
                            {c.dietary_preference}
                          </span>
                        )}
                        {c.allergies && (
                          <span className="px-2 py-0.5 rounded bg-red-500/10 text-red-600 dark:text-red-400 font-medium text-[10px] border border-red-200 dark:border-red-900">
                            Allergic: {c.allergies}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground max-w-xs truncate">
                      {c.notes || "—"}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground text-right">
                      {c.visit_count}
                    </td>
                    <td className="px-4 py-3 font-bold text-foreground text-right">
                      {formatRupees(c.total_spend_paise)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {c.consent_given ? (
                        <span
                          data-testid={`customer-loyalty-pts-${c.id}`}
                          className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300"
                        >
                          {c.loyalty_points ?? 0} pts
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">No Consent</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${c.name}`}
                        onClick={() => handleOpenEdit(c)}
                        className="h-8 w-8 p-0"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Customer Modal */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Edit Guest Profile" : "Register New Guest Profile"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveCustomer} className="space-y-4 pt-2">
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Anand Sundaram"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  required
                  placeholder="+919876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-1">
                  Email (Optional)
                </label>
                <input
                  type="email"
                  placeholder="anand@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-1">
                  Dietary Preference
                </label>
                <select
                  aria-label="Dietary preference"
                  value={dietaryPreference}
                  onChange={(e) =>
                    setDietaryPreference(e.target.value as Customer["dietary_preference"])
                  }
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                >
                  <option value="NONE">No Preference</option>
                  <option value="VEG">Vegetarian</option>
                  <option value="NON_VEG">Non-Vegetarian</option>
                  <option value="EGG">Eggetarian</option>
                  <option value="JAIN">Jain</option>
                  <option value="VEGAN">Vegan</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-1">
                  Allergies (if any)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Peanuts, Gluten"
                  value={allergies}
                  onChange={(e) => setAllergies(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">
                Preferences &amp; Notes
              </label>
              <textarea
                rows={2}
                placeholder="e.g. Prefers quiet booth, extra spicy sambar"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-background border border-input rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={consentGiven}
                onChange={(e) => setConsentGiven(e.target.checked)}
                className="rounded border-border text-[#FF6A00] focus:ring-[#FF6A00]"
              />
              <span>
                Explicit consent obtained from guest to retain profile &amp; visit history
              </span>
            </label>

            <div className="pt-3 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSaving}
                className="bg-[#FF6A00] text-[#0B1F3B] hover:bg-[#FF6A00]/90 font-semibold"
              >
                {isSaving ? "Saving..." : editingId ? "Update Profile" : "Save Profile"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Digital Stamp Card Settings Modal */}
      <Dialog open={isStampConfigOpen} onOpenChange={setIsStampConfigOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Stamp className="w-5 h-5 text-[#FF6A00]" />
              Configure Digital Loyalty Stamp Card
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setCfgSaving(true);
              setStampNotice(null);
              try {
                await apiClient.patch("/orders/loyalty/program/", {
                  is_enabled: cfgEnabled,
                  title: cfgTitle,
                  total_stamps: cfgTotalStamps,
                  reward_1_at: cfgReward1At,
                  reward_1_title: cfgReward1Title,
                  reward_2_at: cfgReward2At,
                  reward_2_title: cfgReward2Title,
                  google_review_url: cfgGoogleUrl,
                  instagram_url: cfgInstaUrl,
                });
                setIsStampConfigOpen(false);
                setStampNotice({ ok: true, text: "Digital Stamp Card settings saved!" });
                await fetchCustomers();
              } catch (err: any) {
                setStampNotice({
                  ok: false,
                  text: err?.response?.data?.error?.message || "Failed to save settings.",
                });
              } finally {
                setCfgSaving(false);
              }
            }}
            className="space-y-3 pt-2 text-xs"
          >
            <label className="flex items-center gap-2 rounded-lg border border-border p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgEnabled}
                onChange={(e) => setCfgEnabled(e.target.checked)}
                className="rounded border-input text-[#FF6A00] focus:ring-[#FF6A00]"
              />
              <span className="font-bold text-foreground">
                Enable Digital Stamp Card for Customers
              </span>
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold text-foreground block mb-1">Card Title</label>
                <input
                  type="text"
                  value={cfgTitle}
                  onChange={(e) => setCfgTitle(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-input bg-background"
                />
              </div>
              <div>
                <label className="font-bold text-foreground block mb-1">Total Stamps</label>
                <input
                  type="number"
                  min={2}
                  max={20}
                  value={cfgTotalStamps}
                  onChange={(e) => setCfgTotalStamps(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg border border-input bg-background"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="font-bold text-foreground block mb-1">1st Reward Stamp #</label>
                <input
                  type="number"
                  min={1}
                  max={cfgTotalStamps}
                  value={cfgReward1At}
                  onChange={(e) => setCfgReward1At(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg border border-input bg-background"
                />
              </div>
              <div className="col-span-2">
                <label className="font-bold text-foreground block mb-1">1st Reward Title</label>
                <input
                  type="text"
                  value={cfgReward1Title}
                  onChange={(e) => setCfgReward1Title(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-input bg-background"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="font-bold text-foreground block mb-1">2nd Reward Stamp #</label>
                <input
                  type="number"
                  min={1}
                  max={cfgTotalStamps}
                  value={cfgReward2At}
                  onChange={(e) => setCfgReward2At(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg border border-input bg-background"
                />
              </div>
              <div className="col-span-2">
                <label className="font-bold text-foreground block mb-1">2nd Reward Title</label>
                <input
                  type="text"
                  value={cfgReward2Title}
                  onChange={(e) => setCfgReward2Title(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-input bg-background"
                />
              </div>
            </div>

            <div>
              <label className="font-bold text-foreground block mb-1">Google Review URL</label>
              <input
                type="url"
                value={cfgGoogleUrl}
                onChange={(e) => setCfgGoogleUrl(e.target.value)}
                placeholder="https://g.page/r/..."
                className="w-full px-3 py-1.5 rounded-lg border border-input bg-background"
              />
            </div>

            <div>
              <label className="font-bold text-foreground block mb-1">Instagram Profile URL</label>
              <input
                type="url"
                value={cfgInstaUrl}
                onChange={(e) => setCfgInstaUrl(e.target.value)}
                placeholder="https://instagram.com/yourcafe"
                className="w-full px-3 py-1.5 rounded-lg border border-input bg-background"
              />
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setIsStampConfigOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={cfgSaving}
                className="bg-[#FF6A00] text-[#0B1F3B] hover:bg-[#FF6A00]/90 font-bold"
              >
                {cfgSaving ? "Saving..." : "Save Stamp Settings"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Send Festival / Special Offer via WhatsApp */}
      <Dialog open={isOfferOpen} onOpenChange={setIsOfferOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-emerald-600" />
              Send Festival / Special Offer on WhatsApp
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!offerText.trim()) return;
              setOfferSending(true);
              setOfferResult(null);
              try {
                let res;
                if (offerImage) {
                  const formData = new FormData();
                  formData.append("offer_text", offerText.trim());
                  formData.append("image", offerImage);
                  if (offerSendAll) {
                    formData.append(
                      "customer_ids",
                      JSON.stringify(customers.filter((c) => c.phone).map((c) => c.id))
                    );
                  } else {
                    formData.append("phone", offerPhone.trim());
                  }
                  res = await apiClient.post<{ sent_count: number; failed_count: number }>(
                    "/customers/send-whatsapp-offer/",
                    formData,
                    { headers: { "Content-Type": "multipart/form-data" } }
                  );
                } else {
                  const payload: Record<string, unknown> = { offer_text: offerText.trim() };
                  if (offerSendAll) {
                    payload.customer_ids = customers.filter((c) => c.phone).map((c) => c.id);
                  } else {
                    payload.phone = offerPhone.trim();
                  }
                  res = await apiClient.post<{ sent_count: number; failed_count: number }>(
                    "/customers/send-whatsapp-offer/",
                    payload
                  );
                }
                setOfferResult({
                  ok: true,
                  msg: `Sent WhatsApp offer to ${res.data.sent_count} guest(s)!`,
                });
              } catch (err: any) {
                setOfferResult({
                  ok: false,
                  msg:
                    err?.response?.data?.error?.message ||
                    err?.response?.data?.message ||
                    "Failed to send WhatsApp offer.",
                });
              } finally {
                setOfferSending(false);
              }
            }}
            className="space-y-4 pt-2"
          >
            <div>
              <label className="text-xs font-bold block mb-1">Offer Details</label>
              <textarea
                rows={3}
                required
                value={offerText}
                onChange={(e) => setOfferText(e.target.value)}
                placeholder="e.g. Set Dosa Combo ₹60 — 2 Set Dosa, Hot Sambar & Fresh Coconut Chutney!"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
              <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs text-slate-700 space-y-1">
                <div className="font-bold text-emerald-900">WhatsApp Template Preview</div>
                <div>🎉 Special Offer from your Restaurant!</div>
                <div className="font-semibold text-slate-900">
                  {offerText.trim() || "Your short offer line appears here"}
                </div>
                <div className="text-[11px] text-slate-500">
                  Order now or visit us today to enjoy this offer! 🍽️✨ · Powered by ServeMyFood
                </div>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold block mb-1">Offer Banner Image (Optional)</label>
              <p className="text-[11px] text-muted-foreground mb-2">
                Tip: Best size is <strong>1200×630 (16:9 landscape)</strong>, PNG or JPG (max 5 MB).
                Pick a preset below or upload your own.
              </p>
              <div className="grid grid-cols-3 gap-2 mb-2.5">
                {[
                  {
                    label: "Restaurant",
                    src: "/offers/offer-restaurant.png",
                    file: "offer-restaurant.png",
                  },
                  {
                    label: "Tea Shop",
                    src: "/offers/offer-teashop.png",
                    file: "offer-teashop.png",
                  },
                  {
                    label: "Festival",
                    src: "/offers/offer-festival.png",
                    file: "offer-festival.png",
                  },
                ].map((preset) => (
                  <button
                    key={preset.src}
                    type="button"
                    onClick={async () => {
                      const resp = await fetch(preset.src);
                      const blob = await resp.blob();
                      const file = new File([blob], preset.file, { type: "image/png" });
                      setOfferImage(file);
                      if (offerImagePreview) URL.revokeObjectURL(offerImagePreview);
                      setOfferImagePreview(preset.src);
                    }}
                    className={`rounded-lg border overflow-hidden text-left transition-all ${
                      offerImagePreview === preset.src
                        ? "border-[#FF6A00] ring-2 ring-[#FF6A00]/40"
                        : "border-border hover:border-[#FF6A00]/60"
                    }`}
                  >
                    <img src={preset.src} alt={preset.label} className="w-full h-12 object-cover" />
                    <span className="block px-1.5 py-0.5 text-[10px] font-semibold truncate bg-muted/40">
                      {preset.label}
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setOfferImage(file);
                    if (offerImagePreview) URL.revokeObjectURL(offerImagePreview);
                    setOfferImagePreview(file ? URL.createObjectURL(file) : null);
                  }}
                  className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#FFF3E0] file:text-[#B84C00] hover:file:bg-[#FFE0B2] cursor-pointer"
                />
                {offerImage && (
                  <button
                    type="button"
                    onClick={() => {
                      setOfferImage(null);
                      if (offerImagePreview) URL.revokeObjectURL(offerImagePreview);
                      setOfferImagePreview(null);
                    }}
                    className="text-xs text-red-600 font-semibold hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
              {offerImagePreview ? (
                <img
                  src={offerImagePreview}
                  alt="Offer banner preview"
                  className="mt-2 h-24 w-auto rounded-lg border border-border object-cover"
                />
              ) : (
                <p className="text-[11px] text-muted-foreground mt-1">
                  If left empty, ServeMyFood automatically generates a branded offer banner.
                </p>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={offerSendAll}
                onChange={(e) => setOfferSendAll(e.target.checked)}
              />
              Send to all saved guests with phone numbers ({customers.filter((c) => c.phone).length}
              )
            </label>

            {!offerSendAll && (
              <div>
                <label className="text-xs font-bold block mb-1">Guest Mobile Number</label>
                <input
                  type="tel"
                  required
                  value={offerPhone}
                  onChange={(e) => setOfferPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
            )}

            {offerResult && (
              <p
                className={`text-xs font-semibold ${
                  offerResult.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"
                }`}
              >
                {offerResult.msg}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setIsOfferOpen(false)}>
                Close
              </Button>
              <Button
                type="submit"
                disabled={
                  offerSending || !offerText.trim() || (!offerSendAll && !offerPhone.trim())
                }
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                {offerSending ? "Sending..." : "Send Offer"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
