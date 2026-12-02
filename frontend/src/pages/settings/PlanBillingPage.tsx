import React, { useEffect, useState } from "react";
import {
  CreditCard,
  AlertTriangle,
  Layers,
  Calendar,
  Clock,
  CheckCircle2,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";
import { PageHeader } from "../../components/app/PageHeader";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "../../components/ui/card";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { apiClient } from "../../api/client";
import { formatRupees } from "../../utils/currency";
import { mapBackendErrorCode } from "../../lib/errorMapper";

type BillingCycle = "MONTHLY" | "QUARTERLY" | "YEARLY";

interface PendingPlanRequest {
  id: string;
  requested_plan_id: string;
  requested_plan_name: string;
  billing_cycle: BillingCycle;
  quoted_price_paise: number;
  note: string;
  created_at: string;
}

interface PlanOption {
  id: string;
  name: string;
  slug: string;
  price_paise: number;
  quarterly_discount_percent: number;
  yearly_discount_percent: number;
  quarterly_price_paise: number;
  yearly_price_paise: number;
  is_custom: boolean;
  entitlements: {
    max_branches?: number;
    max_tables?: number;
    max_menu_items?: number;
    floor_editor?: boolean;
    [key: string]: unknown;
  };
  is_active: boolean;
}

interface LimitMetric {
  limit: number | null;
  current: number;
  remaining: number | null;
  over_limit: boolean;
}

interface EntitlementsSummary {
  plan_id?: string | null;
  plan_name: string;
  price_paise: number;
  billing_cycle?: BillingCycle;
  status: string;
  starts_at: string | null;
  ends_at: string | null;
  days_remaining: number | null;
  is_expired: boolean;
  is_expiring_soon: boolean;
  pending_request?: PendingPlanRequest | null;
  limits: {
    max_branches?: LimitMetric;
    max_service_areas?: LimitMetric;
    max_tables?: LimitMetric;
    max_menu_items?: LimitMetric;
    max_image_storage_mb?: LimitMetric;
  };
}

const CYCLE_META: Record<BillingCycle, { label: string; suffix: string; months: number }> = {
  MONTHLY: { label: "Monthly", suffix: "/ month", months: 1 },
  QUARTERLY: { label: "Quarterly", suffix: "/ 3 months", months: 3 },
  YEARLY: { label: "Yearly", suffix: "/ year", months: 12 },
};

function getPlanCyclePrice(plan: PlanOption, cycle: BillingCycle): number {
  if (cycle === "QUARTERLY") return plan.quarterly_price_paise;
  if (cycle === "YEARLY") return plan.yearly_price_paise;
  return plan.price_paise;
}

function getPlanCycleDiscount(plan: PlanOption, cycle: BillingCycle): number {
  if (cycle === "QUARTERLY") return plan.quarterly_discount_percent;
  if (cycle === "YEARLY") return plan.yearly_discount_percent;
  return 0;
}

function formatLimitCount(val: number | undefined): string {
  if (val === undefined || val === null || val < 0) return "Unlimited";
  return String(val);
}

const LIMIT_LABELS: Array<{
  key: keyof EntitlementsSummary["limits"];
  label: string;
  unit?: string;
}> = [
  { key: "max_branches", label: "Branches / Outlets" },
  { key: "max_service_areas", label: "Service Areas" },
  { key: "max_tables", label: "Dining Tables / Rooms" },
  { key: "max_menu_items", label: "Menu Items" },
  { key: "max_image_storage_mb", label: "Image Storage", unit: "MB" },
];

function formatDateLabel(iso: string | null | undefined, fallback: string): string {
  if (!iso) return fallback;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatRemainingLabel(
  daysRemaining: number | null | undefined,
  isExpired: boolean | undefined
): string {
  if (daysRemaining === null || daysRemaining === undefined) {
    return isExpired ? "Expired" : "Ongoing";
  }
  if (daysRemaining < 0) {
    const overdue = Math.abs(daysRemaining);
    return `Expired ${overdue} ${overdue === 1 ? "day" : "days"} ago`;
  }
  if (daysRemaining === 0) {
    return isExpired ? "Expired today" : "Expires today";
  }
  return `${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} remaining`;
}

export const PlanBillingPage: React.FC = () => {
  const [summary, setSummary] = useState<EntitlementsSummary | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [selectedCycle, setSelectedCycle] = useState<BillingCycle>("YEARLY");
  const [requestNote, setRequestNote] = useState("");
  const [submittingPlanId, setSubmittingPlanId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [renewalSubmitting, setRenewalSubmitting] = useState(false);
  const [renewalSent, setRenewalSent] = useState(false);
  const [renewalError, setRenewalError] = useState<string | null>(null);

  const submitPlanRequest = async (planId: string, cycle: BillingCycle, note?: string) => {
    const res = await apiClient.post<PendingPlanRequest>("/request-change/", {
      plan_id: planId,
      billing_cycle: cycle,
      note: note ?? requestNote,
    });
    setSummary((prev) => (prev ? { ...prev, pending_request: res.data } : prev));
    setRenewalSent(true);
    setRequestNote("");
  };

  const handleRequestRenewal = async () => {
    if (!summary || renewalSubmitting) return;
    const targetPlanId = summary.plan_id || plans[0]?.id;
    if (!targetPlanId) {
      document.getElementById("plan-selector-section")?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    setRenewalSubmitting(true);
    setRenewalError(null);
    try {
      await submitPlanRequest(
        targetPlanId,
        summary.billing_cycle || "MONTHLY",
        `Renewal requested from ${summary.status} status`
      );
    } catch (err) {
      setRenewalError(mapBackendErrorCode(err));
    } finally {
      setRenewalSubmitting(false);
    }
  };

  const handleSelectPlan = async (planId: string) => {
    if (submittingPlanId) return;
    setSubmittingPlanId(planId);
    setRenewalError(null);
    try {
      await submitPlanRequest(planId, selectedCycle);
    } catch (err) {
      setRenewalError(mapBackendErrorCode(err));
    } finally {
      setSubmittingPlanId(null);
    }
  };

  useEffect(() => {
    let mounted = true;
    const loadPlanData = async () => {
      setLoading(true);
      setError(null);
      try {
        const [entRes, plansRes] = await Promise.all([
          apiClient.get<EntitlementsSummary>("/entitlements/"),
          apiClient.get<PlanOption[]>("/plans/"),
        ]);
        if (!mounted) return;
        setSummary(entRes.data);
        setPlans(Array.isArray(plansRes.data) ? plansRes.data : []);
      } catch (err) {
        if (!mounted) return;
        setError(mapBackendErrorCode(err));
      } finally {
        if (mounted) setLoading(false);
      }
    };
    loadPlanData();
    return () => {
      mounted = false;
    };
  }, []);

  const isExpiredState =
    Boolean(summary?.is_expired) ||
    summary?.status === "EXPIRED" ||
    summary?.status === "SUSPENDED";
  const isExpiringSoonState =
    !isExpiredState &&
    (Boolean(summary?.is_expiring_soon) ||
      summary?.status === "EXPIRING" ||
      summary?.status === "GRACE");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Your Plan & Billing"
        description="Active subscription details, renewal timeline, and live resource usage."
        breadcrumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Settings" },
          { label: "Your Plan & Billing" },
        ]}
      />

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-center gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <Card className="h-44 animate-pulse bg-muted/40" />
          <Card className="h-44 animate-pulse bg-muted/40" />
        </div>
      ) : (
        <>
          {/* Pending Plan Change / Renewal Banner */}
          {summary?.pending_request && (
            <div
              role="status"
              className="rounded-xl border border-blue-500/40 bg-blue-500/10 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <Sparkles className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-bold text-blue-900 dark:text-blue-200">
                    Plan Request Pending Super Admin Activation
                  </p>
                  <p className="text-foreground/90">
                    Requested <strong>{summary.pending_request.requested_plan_name}</strong> (
                    {CYCLE_META[summary.pending_request.billing_cycle]?.label ??
                      summary.pending_request.billing_cycle}
                    {" — "}
                    <strong>{formatRupees(summary.pending_request.quoted_price_paise)}</strong>).
                    Once approved in the platform admin console, your new limits and validity will
                    activate automatically.
                  </p>
                </div>
              </div>
              <Badge className="bg-blue-600 text-white font-semibold shrink-0">
                Pending Approval
              </Badge>
            </div>
          )}

          {/* Expiry / Renewal Lifecycle Alert */}
          {isExpiredState && summary && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-bold text-destructive">
                    Subscription {summary.status === "SUSPENDED" ? "Suspended" : "Expired"} —{" "}
                    {formatRemainingLabel(summary.days_remaining, true)}
                  </p>
                  <p className="text-foreground/90">
                    Your <strong>{summary.plan_name}</strong>{" "}
                    {summary.ends_at
                      ? `ended on ${formatDateLabel(summary.ends_at, "—")}.`
                      : "is currently inactive."}{" "}
                    Operations such as placing new orders, adding branches, or creating tables may
                    be restricted until the subscription is renewed.
                  </p>
                  {renewalError && <p className="text-xs text-destructive">{renewalError}</p>}
                </div>
              </div>
              <div className="shrink-0">
                {renewalSent ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Renewal request sent
                  </span>
                ) : (
                  <Button
                    type="button"
                    onClick={handleRequestRenewal}
                    disabled={renewalSubmitting}
                    className="bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold"
                  >
                    {renewalSubmitting ? "Sending..." : "Request Renewal"}
                  </Button>
                )}
              </div>
            </div>
          )}

          {isExpiringSoonState && summary && (
            <div
              role="status"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <Clock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1 text-sm">
                  <p className="font-bold text-amber-800 dark:text-amber-300">
                    Subscription Expiring Soon —{" "}
                    {formatRemainingLabel(summary.days_remaining, false)}
                  </p>
                  <p className="text-foreground/90">
                    Your <strong>{summary.plan_name}</strong> is scheduled to expire on{" "}
                    <strong>{formatDateLabel(summary.ends_at, "—")}</strong>. Renew before this date
                    to avoid service interruption.
                  </p>
                  {renewalError && <p className="text-xs text-destructive">{renewalError}</p>}
                </div>
              </div>
              <div className="shrink-0">
                {renewalSent ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Renewal request sent
                  </span>
                ) : (
                  <Button
                    type="button"
                    onClick={handleRequestRenewal}
                    disabled={renewalSubmitting}
                    className="bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold"
                  >
                    {renewalSubmitting ? "Sending..." : "Request Renewal"}
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Active Plan Summary */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-[#FF6A00]/15 text-[#FF6A00] shrink-0">
                  <CreditCard className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg">
                    {summary?.plan_name || "Active Subscription"}
                  </CardTitle>
                  <CardDescription>
                    Current subscription status, billing cycle, and monthly plan rate
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {summary?.billing_cycle && (
                  <Badge variant="outline" className="font-semibold">
                    {CYCLE_META[summary.billing_cycle]?.label ?? summary.billing_cycle}
                  </Badge>
                )}
                <Badge
                  variant={
                    isExpiredState
                      ? "destructive"
                      : summary?.status === "ACTIVE"
                        ? "default"
                        : "secondary"
                  }
                  className={
                    !isExpiredState && summary?.status === "ACTIVE"
                      ? "bg-[#FF6A00] text-[#0B1F3B] font-bold"
                      : "font-semibold"
                  }
                >
                  {summary?.status || "UNKNOWN"}
                </Badge>
                {summary && (
                  <span className="font-heading font-extrabold text-xl text-foreground">
                    {formatRupees(summary.price_paise)}
                    <span className="text-xs font-normal text-muted-foreground"> / month</span>
                  </span>
                )}
              </div>
            </CardHeader>

            {summary && (
              <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-0">
                <div className="rounded-lg border border-border bg-background p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Calendar className="h-3.5 w-3.5 text-[#FF6A00]" />
                    Start Date
                  </div>
                  <div className="mt-1 text-sm font-bold text-foreground">
                    {formatDateLabel(summary.starts_at, "—")}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Calendar className="h-3.5 w-3.5 text-[#FF6A00]" />
                    Expiry / Renewal Date
                  </div>
                  <div className="mt-1 text-sm font-bold text-foreground">
                    {formatDateLabel(summary.ends_at, "No expiry set")}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-background p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Clock className="h-3.5 w-3.5 text-[#FF6A00]" />
                    Validity Status
                  </div>
                  <div
                    className={`mt-1 text-sm font-bold ${
                      isExpiredState
                        ? "text-destructive"
                        : isExpiringSoonState
                          ? "text-amber-600"
                          : "text-foreground"
                    }`}
                  >
                    {formatRemainingLabel(summary.days_remaining, isExpiredState)}
                  </div>
                </div>
              </CardContent>
            )}
          </Card>

          {/* Resource Usage & Limits */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#FF6A00]" />
                Resource Usage & Limits
              </CardTitle>
              <CardDescription>
                Live usage counted against your current plan allowances.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {LIMIT_LABELS.map(({ key, label, unit }) => {
                const metric = summary?.limits?.[key];
                if (!metric) return null;
                const limitVal = metric.limit;
                const isUnlimited = limitVal === null || limitVal < 0;
                const pct =
                  !isUnlimited && limitVal > 0
                    ? Math.min(100, Math.round((metric.current / limitVal) * 100))
                    : 0;
                return (
                  <div
                    key={key}
                    className="rounded-lg border border-border p-3.5 bg-background space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
                      {metric.over_limit && (
                        <Badge variant="destructive" className="text-[10px]">
                          Over Limit
                        </Badge>
                      )}
                    </div>
                    <div className="text-base font-bold text-foreground">
                      {metric.current}
                      {unit ? ` ${unit}` : ""}{" "}
                      <span className="text-xs font-normal text-muted-foreground">
                        / {isUnlimited ? "Unlimited" : `${limitVal}${unit ? ` ${unit}` : ""}`}
                      </span>
                    </div>
                    {!isUnlimited && (
                      <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            metric.over_limit ? "bg-destructive" : "bg-[#FF6A00]"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Upgrade or Renew Plan Selector */}
          {plans.length > 0 && (
            <Card id="plan-selector-section">
              <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#FF6A00]" />
                    Upgrade or Renew Subscription
                  </CardTitle>
                  <CardDescription>
                    Choose a billing cycle to unlock multi-month savings, then submit a request for
                    instant admin activation.
                  </CardDescription>
                </div>

                {/* Billing Cycle Switcher */}
                <div className="inline-flex rounded-xl border border-border bg-muted/40 p-1 gap-1 self-start md:self-auto">
                  {(["MONTHLY", "QUARTERLY", "YEARLY"] as BillingCycle[]).map((cycle) => {
                    const active = selectedCycle === cycle;
                    const maxDiscount = Math.max(
                      0,
                      ...plans.map((p) => getPlanCycleDiscount(p, cycle))
                    );
                    return (
                      <button
                        key={cycle}
                        type="button"
                        onClick={() => setSelectedCycle(cycle)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                          active
                            ? "bg-[#FF6A00] text-[#0B1F3B] shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <span>{CYCLE_META[cycle].label}</span>
                        {maxDiscount > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                              active
                                ? "bg-[#0B1F3B] text-white"
                                : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            }`}
                          >
                            Save up to {maxDiscount}%
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {renewalError && (
                  <p className="text-xs font-semibold text-destructive">{renewalError}</p>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="text"
                    value={requestNote}
                    onChange={(e) => setRequestNote(e.target.value)}
                    placeholder="Optional note for platform admin (e.g. UPI ref, custom outlet request)..."
                    className="flex-1 text-xs px-3 py-2 rounded-lg border border-input bg-background focus:outline-none focus:ring-1 focus:ring-[#FF6A00]"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {plans.map((plan) => {
                    const isCurrentPlan = summary?.plan_id === plan.id;
                    const cyclePrice = getPlanCyclePrice(plan, selectedCycle);
                    const discount = getPlanCycleDiscount(plan, selectedCycle);
                    const baseTotal = plan.price_paise * CYCLE_META[selectedCycle].months;
                    const isPendingThis =
                      summary?.pending_request?.requested_plan_id === plan.id &&
                      summary?.pending_request?.billing_cycle === selectedCycle;

                    return (
                      <div
                        key={plan.id}
                        className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-all ${
                          isCurrentPlan
                            ? "border-[#FF6A00] bg-[#FF6A00]/5 ring-1 ring-[#FF6A00]/30"
                            : "border-border bg-background"
                        }`}
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="font-heading font-extrabold text-sm text-foreground">
                                {plan.name}
                              </h3>
                              {plan.is_custom && (
                                <Badge variant="secondary" className="mt-1 text-[10px]">
                                  Custom Plan
                                </Badge>
                              )}
                            </div>
                            {isCurrentPlan && (
                              <Badge className="bg-[#FF6A00] text-[#0B1F3B] text-[10px] font-bold">
                                Current
                              </Badge>
                            )}
                          </div>

                          <div>
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-xl font-black text-foreground">
                                {formatRupees(cyclePrice)}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {CYCLE_META[selectedCycle].suffix}
                              </span>
                            </div>
                            {discount > 0 && baseTotal > cyclePrice && (
                              <div className="flex items-center gap-2 mt-1">
                                <span className="text-[11px] line-through text-muted-foreground">
                                  {formatRupees(baseTotal)}
                                </span>
                                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-1.5 py-0.5 rounded">
                                  {discount}% OFF
                                </span>
                              </div>
                            )}
                          </div>

                          <ul className="space-y-1 text-xs text-muted-foreground pt-1 border-t border-border">
                            <li>
                              • {formatLimitCount(plan.entitlements.max_branches)} Branch /
                              Outlet(s)
                            </li>
                            <li>
                              • {formatLimitCount(plan.entitlements.max_tables)} Tables / Rooms
                            </li>
                            <li>
                              • {formatLimitCount(plan.entitlements.max_menu_items)} Menu Items
                            </li>
                            {plan.entitlements.floor_editor && <li>• Visual Floor Plan Editor</li>}
                          </ul>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          disabled={isPendingThis || submittingPlanId === plan.id}
                          onClick={() => handleSelectPlan(plan.id)}
                          className={`w-full text-xs font-bold gap-1.5 ${
                            isCurrentPlan
                              ? "bg-muted text-foreground hover:bg-muted/80"
                              : "bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B]"
                          }`}
                        >
                          {submittingPlanId === plan.id ? (
                            "Submitting..."
                          ) : isPendingThis ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Requested
                            </>
                          ) : isCurrentPlan ? (
                            "Request Renewal"
                          ) : (
                            <>
                              Request Upgrade
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </>
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
