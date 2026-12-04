import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  CreditCard,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ArrowRight,
  Building2,
  Users,
  Plus,
  Pencil,
  Trash2,
  Tent,
  BellRing,
  Bed,
  Sparkles,
  Search,
  CalendarClock,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Card } from "../../components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "../../components/ui/dialog";
import { Skeleton } from "../../components/ui/skeleton";
import { apiClient } from "../../api/client";
import { unwrapList, ListResponse } from "../../api/pagination";
import { formatRupees } from "../../utils/currency";

export interface PlanRecord {
  id: string;
  name: string;
  slug: string;
  price_paise: number;
  quarterly_discount_percent?: number;
  yearly_discount_percent?: number;
  quarterly_price_paise?: number;
  yearly_price_paise?: number;
  is_custom?: boolean;
  entitlements: {
    max_branches?: number;
    max_service_areas?: number;
    max_tables?: number;
    max_menu_items?: number;
    floor_editor?: boolean;
    table_merge?: boolean;
    courses?: boolean;
    loyalty_stamps?: boolean;
    reports?: boolean;
    allows_huts?: boolean;
    allows_waiter_call?: boolean;
    allows_minimum_spend?: boolean;
    outdoor_sections?: boolean;
    allows_room_service?: boolean;
    allows_room_folio?: boolean;
    housekeeping_tracking?: boolean;
    [key: string]: unknown;
  };
  is_active: boolean;
}

interface PlanRequestItem {
  id: string;
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  current_plan_name: string;
  current_status: string;
  current_billing_cycle: string;
  current_starts_at?: string | null;
  current_ends_at?: string | null;
  requested_plan_id: string;
  requested_plan_name: string;
  is_custom: boolean;
  billing_cycle: "MONTHLY" | "QUARTERLY" | "YEARLY";
  quoted_price_paise: number;
  note: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  requested_by_name: string;
  reviewed_by_name: string;
  reviewed_at: string | null;
  created_at: string;
}

interface TenantItem {
  id: string;
  name: string;
  slug: string;
  business_type: string;
  plan_name?: string;
  subscription_status?: string;
  billing_cycle?: string;
  subscription_starts_at?: string | null;
  subscription_ends_at?: string | null;
  status: string;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export const PlatformPlansPage: React.FC = () => {
  const navigate = useNavigate();
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [tenants, setTenants] = useState<TenantItem[]>([]);
  const [planRequests, setPlanRequests] = useState<PlanRequestItem[]>([]);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PlanRecord | null>(null);

  // Customer Subscriptions Search, Filter & Quick Extend/Change Modal
  const [tenantSearch, setTenantSearch] = useState("");
  const [nowMs] = useState(() => Date.now());
  const [tenantStatusFilter, setTenantStatusFilter] = useState<
    "ALL" | "ACTIVE" | "TRIAL" | "EXPIRING_SOON" | "EXPIRED"
  >("ALL");
  const [quickEditTenant, setQuickEditTenant] = useState<TenantItem | null>(null);
  const [quickPlanId, setQuickPlanId] = useState("");
  const [quickCycle, setQuickCycle] = useState<"MONTHLY" | "QUARTERLY" | "YEARLY">("MONTHLY");
  const [quickStatus, setQuickStatus] = useState<"ACTIVE" | "TRIAL" | "SUSPENDED">("ACTIVE");
  const [quickExtendDays, setQuickExtendDays] = useState("");
  const [quickReason, setQuickReason] = useState("");
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  // Plan Builder / Editor Dialog state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanRecord | null>(null);
  const [formName, setFormName] = useState("");
  const [formSlug, setFormSlug] = useState("");
  const [formPriceRupees, setFormPriceRupees] = useState(2999);
  const [formQuarterlyDiscount, setFormQuarterlyDiscount] = useState(10);
  const [formYearlyDiscount, setFormYearlyDiscount] = useState(20);
  const [formIsCustom, setFormIsCustom] = useState(false);
  const [formMaxBranches, setFormMaxBranches] = useState(3);
  const [formMaxTables, setFormMaxTables] = useState(35);
  const [formMaxServiceAreas, setFormMaxServiceAreas] = useState(4);
  const [formMaxMenuItems, setFormMaxMenuItems] = useState(250);

  // Feature Toggles
  const [formAllowsHuts, setFormAllowsHuts] = useState(false);
  const [formAllowsWaiterCall, setFormAllowsWaiterCall] = useState(false);
  const [formAllowsMinSpend, setFormAllowsMinSpend] = useState(false);
  const [formOutdoorSections, setFormOutdoorSections] = useState(false);
  const [formAllowsRoomService, setFormAllowsRoomService] = useState(false);
  const [formAllowsRoomFolio, setFormAllowsRoomFolio] = useState(false);
  const [formHousekeeping, setFormHousekeeping] = useState(false);
  const [formFloorEditor, setFormFloorEditor] = useState(true);
  const [formTableMerge, setFormTableMerge] = useState(true);
  const [formCourses, setFormCourses] = useState(false);
  const [formLoyaltyStamps, setFormLoyaltyStamps] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const openCreateModal = () => {
    setEditingPlan(null);
    setFormName("");
    setFormSlug("");
    setFormPriceRupees(2999);
    setFormQuarterlyDiscount(10);
    setFormYearlyDiscount(20);
    setFormIsCustom(false);
    setFormMaxBranches(3);
    setFormMaxTables(35);
    setFormMaxServiceAreas(4);
    setFormMaxMenuItems(250);
    setFormAllowsHuts(false);
    setFormAllowsWaiterCall(false);
    setFormAllowsMinSpend(false);
    setFormOutdoorSections(false);
    setFormAllowsRoomService(false);
    setFormAllowsRoomFolio(false);
    setFormHousekeeping(false);
    setFormFloorEditor(true);
    setFormTableMerge(true);
    setFormCourses(false);
    setFormLoyaltyStamps(false);
    setFormError(null);
    setIsEditorOpen(true);
  };

  const openEditModal = (p: PlanRecord) => {
    setEditingPlan(p);
    setFormName(p.name);
    setFormSlug(p.slug);
    setFormPriceRupees(Math.round(p.price_paise / 100));
    setFormQuarterlyDiscount(p.quarterly_discount_percent ?? 10);
    setFormYearlyDiscount(p.yearly_discount_percent ?? 20);
    setFormIsCustom(!!p.is_custom);
    setFormMaxBranches(p.entitlements.max_branches ?? 1);
    setFormMaxTables(p.entitlements.max_tables ?? 15);
    setFormMaxServiceAreas(p.entitlements.max_service_areas ?? 1);
    setFormMaxMenuItems(p.entitlements.max_menu_items ?? 100);
    setFormAllowsHuts(!!p.entitlements.allows_huts);
    setFormAllowsWaiterCall(!!p.entitlements.allows_waiter_call);
    setFormAllowsMinSpend(!!p.entitlements.allows_minimum_spend);
    setFormOutdoorSections(!!p.entitlements.outdoor_sections);
    setFormAllowsRoomService(!!p.entitlements.allows_room_service);
    setFormAllowsRoomFolio(!!p.entitlements.allows_room_folio);
    setFormHousekeeping(!!p.entitlements.housekeeping_tracking);
    setFormFloorEditor(!!p.entitlements.floor_editor);
    setFormTableMerge(!!p.entitlements.table_merge);
    setFormCourses(!!p.entitlements.courses);
    setFormLoyaltyStamps(!!p.entitlements.loyalty_stamps);
    setFormError(null);
    setIsEditorOpen(true);
  };

  const getUniqueSlug = (baseSlug: string) => {
    let candidate = baseSlug;
    let counter = 2;
    while (plans.some((p) => p.slug === candidate)) {
      candidate = `${baseSlug}-${counter}`;
      counter++;
    }
    return candidate;
  };

  const getUniqueName = (baseName: string) => {
    let candidate = baseName;
    let counter = 2;
    while (plans.some((p) => p.name.toLowerCase() === candidate.toLowerCase())) {
      candidate = `${baseName} ${counter}`;
      counter++;
    }
    return candidate;
  };

  const applyBlueprint = (type: "dhaba" | "hotel" | "dining" | "qsr") => {
    if (type === "dhaba") {
      setFormName(
        editingPlan ? "Dhaba & Outdoor Huts Edition" : getUniqueName("Dhaba & Outdoor Huts Edition")
      );
      if (!editingPlan) setFormSlug(getUniqueSlug("dhaba-huts"));
      setFormPriceRupees(2999);
      setFormMaxBranches(3);
      setFormMaxTables(35);
      setFormMaxServiceAreas(4);
      setFormMaxMenuItems(250);
      setFormAllowsHuts(true);
      setFormAllowsWaiterCall(true);
      setFormAllowsMinSpend(true);
      setFormOutdoorSections(true);
      setFormAllowsRoomService(false);
      setFormAllowsRoomFolio(false);
      setFormHousekeeping(false);
      setFormFloorEditor(true);
      setFormTableMerge(true);
      setFormCourses(false);
    } else if (type === "hotel") {
      setFormName(editingPlan ? "Hotel & Resort Edition" : getUniqueName("Hotel & Resort Edition"));
      if (!editingPlan) setFormSlug(getUniqueSlug("hotel-resort"));
      setFormPriceRupees(4999);
      setFormMaxBranches(5);
      setFormMaxTables(100);
      setFormMaxServiceAreas(6);
      setFormMaxMenuItems(500);
      setFormAllowsHuts(false);
      setFormAllowsWaiterCall(true);
      setFormAllowsMinSpend(false);
      setFormOutdoorSections(true);
      setFormAllowsRoomService(true);
      setFormAllowsRoomFolio(true);
      setFormHousekeeping(true);
      setFormFloorEditor(true);
      setFormTableMerge(true);
      setFormCourses(true);
    } else if (type === "dining") {
      setFormName(editingPlan ? "Casual Dining Edition" : getUniqueName("Casual Dining Edition"));
      if (!editingPlan) setFormSlug(getUniqueSlug("casual-dining"));
      setFormPriceRupees(1999);
      setFormMaxBranches(2);
      setFormMaxTables(50);
      setFormMaxServiceAreas(2);
      setFormMaxMenuItems(200);
      setFormAllowsHuts(false);
      setFormAllowsWaiterCall(false);
      setFormAllowsMinSpend(false);
      setFormOutdoorSections(false);
      setFormAllowsRoomService(false);
      setFormAllowsRoomFolio(false);
      setFormHousekeeping(false);
      setFormFloorEditor(true);
      setFormTableMerge(true);
      setFormCourses(false);
    } else if (type === "qsr") {
      setFormName(
        editingPlan ? "Express Counter Edition" : getUniqueName("Express Counter Edition")
      );
      if (!editingPlan) setFormSlug(getUniqueSlug("express-counter"));
      setFormPriceRupees(999);
      setFormMaxBranches(1);
      setFormMaxTables(0);
      setFormMaxServiceAreas(1);
      setFormMaxMenuItems(100);
      setFormAllowsHuts(false);
      setFormAllowsWaiterCall(false);
      setFormAllowsMinSpend(false);
      setFormOutdoorSections(false);
      setFormAllowsRoomService(false);
      setFormAllowsRoomFolio(false);
      setFormHousekeeping(false);
      setFormFloorEditor(false);
      setFormTableMerge(false);
      setFormCourses(false);
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    setIsSaving(true);
    setFormError(null);

    const payload = {
      name: formName.trim(),
      slug: formSlug.trim() || undefined,
      price_paise: Math.round(formPriceRupees * 100),
      quarterly_discount_percent: formQuarterlyDiscount,
      yearly_discount_percent: formYearlyDiscount,
      is_custom: formIsCustom,
      is_active: true,
      entitlements: {
        max_branches: formMaxBranches,
        max_tables: formMaxTables,
        max_service_areas: formMaxServiceAreas,
        max_menu_items: formMaxMenuItems,
        allows_huts: formAllowsHuts,
        allows_waiter_call: formAllowsWaiterCall,
        allows_minimum_spend: formAllowsMinSpend,
        outdoor_sections: formOutdoorSections,
        allows_room_service: formAllowsRoomService,
        allows_room_folio: formAllowsRoomFolio,
        housekeeping_tracking: formHousekeeping,
        floor_editor: formFloorEditor,
        table_merge: formTableMerge,
        courses: formCourses,
        loyalty_stamps: formLoyaltyStamps,
      },
    };

    try {
      if (editingPlan) {
        await apiClient.patch(`/plans/${editingPlan.id}/`, payload);
      } else {
        await apiClient.post("/plans/", payload);
      }
      setIsEditorOpen(false);
      await fetchPlansAndTenants();
    } catch (err: any) {
      const errorMsg =
        err.error?.message ||
        err.response?.data?.error?.message ||
        err.message ||
        "Failed to save plan.";
      setFormError(errorMsg);
    } finally {
      setIsSaving(false);
    }
  };

  const fetchPlansAndTenants = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [plansRes, tenantsRes, reqsRes] = await Promise.allSettled([
        apiClient.get<PlanRecord[]>("/plans/"),
        apiClient.get<ListResponse<TenantItem> | TenantItem[]>("/tenants/"),
        apiClient.get<PlanRequestItem[]>("/admin/requests/"),
      ]);

      if (plansRes.status === "fulfilled") {
        setPlans(plansRes.value.data);
      } else {
        setError("Failed to load platform subscription plans.");
      }

      if (tenantsRes.status === "fulfilled") {
        setTenants(unwrapList<TenantItem>(tenantsRes.value.data));
      }

      if (reqsRes.status === "fulfilled" && Array.isArray(reqsRes.value.data)) {
        setPlanRequests(reqsRes.value.data);
      }
    } catch {
      setError("Failed to load platform subscription plans.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestAction = async (reqId: string, action: "approve" | "reject") => {
    setProcessingRequestId(reqId);
    setError(null);
    try {
      await apiClient.post(`/admin/requests/${reqId}/${action}/`);
      await fetchPlansAndTenants();
    } catch (err: any) {
      setError(
        err.error?.message ||
          err.response?.data?.error?.message ||
          err.message ||
          `Failed to ${action} plan request.`
      );
    } finally {
      setProcessingRequestId(null);
    }
  };

  const pendingRequests = useMemo(
    () => planRequests.filter((r) => r.status === "PENDING"),
    [planRequests]
  );

  useEffect(() => {
    fetchPlansAndTenants();
  }, []);

  const isTenantExpiringSoon = useCallback(
    (t: TenantItem): boolean => {
      const subStatus = (t.subscription_status || t.status || "").toUpperCase();
      if (subStatus === "EXPIRING" || subStatus === "GRACE") return true;
      if (subStatus === "EXPIRED" || subStatus === "SUSPENDED" || !t.subscription_ends_at) {
        return false;
      }
      const endsAt = new Date(t.subscription_ends_at).getTime();
      if (Number.isNaN(endsAt)) return false;
      const diffDays = (endsAt - nowMs) / (1000 * 60 * 60 * 24);
      return diffDays >= 0 && diffDays <= 7;
    },
    [nowMs]
  );

  const tenantFilterCounts = useMemo(() => {
    let active = 0;
    let trial = 0;
    let expiringSoon = 0;
    let expired = 0;
    tenants.forEach((t) => {
      const s = (t.subscription_status || t.status || "").toUpperCase();
      if (s === "ACTIVE") active++;
      if (s === "TRIAL") trial++;
      if (s === "EXPIRED" || s === "SUSPENDED") expired++;
      if (isTenantExpiringSoon(t)) expiringSoon++;
    });
    return { all: tenants.length, active, trial, expiringSoon, expired };
  }, [tenants, isTenantExpiringSoon]);

  const filteredTenants = useMemo(() => {
    const q = tenantSearch.trim().toLowerCase();
    return tenants.filter((t) => {
      const s = (t.subscription_status || t.status || "").toUpperCase();
      if (tenantStatusFilter === "ACTIVE" && s !== "ACTIVE") return false;
      if (tenantStatusFilter === "TRIAL" && s !== "TRIAL") return false;
      if (tenantStatusFilter === "EXPIRED" && s !== "EXPIRED" && s !== "SUSPENDED") return false;
      if (tenantStatusFilter === "EXPIRING_SOON" && !isTenantExpiringSoon(t)) return false;
      if (q) {
        const hay = `${t.name} ${t.slug} ${t.plan_name || ""} ${t.business_type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tenants, tenantSearch, tenantStatusFilter, isTenantExpiringSoon]);

  const openQuickEditModal = (t: TenantItem) => {
    setQuickEditTenant(t);
    const matchedPlan = plans.find(
      (p) => p.name.toLowerCase() === (t.plan_name || "").toLowerCase()
    );
    setQuickPlanId(matchedPlan?.id || plans[0]?.id || "");
    const c = (t.billing_cycle || "MONTHLY").toUpperCase();
    setQuickCycle(c === "QUARTERLY" || c === "YEARLY" ? c : "MONTHLY");
    const s = (t.subscription_status || t.status || "ACTIVE").toUpperCase();
    setQuickStatus(s === "TRIAL" || s === "SUSPENDED" ? s : "ACTIVE");
    setQuickExtendDays("");
    setQuickReason("");
    setQuickError(null);
  };

  const handleQuickSubscriptionSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickEditTenant || quickSaving) return;
    setQuickSaving(true);
    setQuickError(null);
    try {
      await apiClient.post(`/admin/tenants/${quickEditTenant.id}/subscription/`, {
        plan_id: quickPlanId || undefined,
        billing_cycle: quickCycle,
        status: quickStatus,
        extend_days: quickExtendDays.trim() ? Number(quickExtendDays) : undefined,
        reason: quickReason.trim() || undefined,
      });
      setQuickEditTenant(null);
      await fetchPlansAndTenants();
    } catch (err: any) {
      setQuickError(
        err.error?.message ||
          err.response?.data?.error?.message ||
          err.message ||
          "Failed to update customer subscription."
      );
    } finally {
      setQuickSaving(false);
    }
  };

  // Tenants subscribed to the currently selected plan
  const subscribedTenants = useMemo(() => {
    if (!selectedPlan) return [];
    return tenants.filter((t) => {
      const planName = (t.plan_name || "").toLowerCase();
      const planSlug = selectedPlan.slug.toLowerCase();
      const planTitle = selectedPlan.name.toLowerCase();
      return (
        planName === planSlug ||
        planName === planTitle ||
        planName.includes(planSlug) ||
        planTitle.includes(planName)
      );
    });
  }, [selectedPlan, tenants]);

  const getSubscribersCount = (plan: PlanRecord) => {
    return tenants.filter((t) => {
      const planName = (t.plan_name || "").toLowerCase();
      const planSlug = plan.slug.toLowerCase();
      const planTitle = plan.name.toLowerCase();
      return (
        planName === planSlug ||
        planName === planTitle ||
        planName.includes(planSlug) ||
        planTitle.includes(planName)
      );
    }).length;
  };

  const formatQuota = (val: number | undefined) => {
    if (val === undefined || val === null) return "Unlimited";
    if (val === -1) return "Unlimited";
    return val.toString();
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <span className="text-xs font-bold text-[#FF6A00] uppercase tracking-wider">
            Tier Management &amp; Entitlements
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-heading text-foreground mt-0.5 flex items-center gap-2">
            <CreditCard className="w-7 h-7 text-[#FF6A00]" />
            SaaS Subscription Plans
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Compact pricing cards with operational quotas and feature entitlements. Click any plan
            card to inspect full details.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchPlansAndTenants}
            disabled={isLoading}
            className="text-xs gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          <Button
            size="sm"
            onClick={openCreateModal}
            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
          >
            <Plus className="w-4 h-4" /> Create Plan
          </Button>
          <Button
            size="sm"
            onClick={() => navigate("/admin/tenants/new")}
            className="text-xs bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold gap-1.5"
          >
            <Plus className="w-4 h-4" /> New Customer
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs font-semibold">
          {error}
        </div>
      )}

      {/* Pending Plan Upgrade & Renewal Requests Inbox */}
      {pendingRequests.length > 0 && (
        <Card className="p-4 border-[#FF6A00]/50 bg-[#FF6A00]/5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FF6A00]" />
              <h2 className="text-sm font-extrabold text-foreground">
                Pending Plan &amp; Renewal Requests ({pendingRequests.length})
              </h2>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Click Approve &amp; Activate to immediately switch plan and extend validity.
            </span>
          </div>

          <div className="space-y-2.5">
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                className="rounded-lg border border-border bg-card p-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-foreground">{req.tenant_name}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {req.current_plan_name} ({req.current_status})
                    </Badge>
                    <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
                    <Badge className="bg-[#FF6A00] text-[#0B1F3B] text-[10px] font-bold">
                      {req.requested_plan_name} • {req.billing_cycle}
                    </Badge>
                    {req.is_custom && (
                      <Badge variant="secondary" className="text-[10px]">
                        Custom Plan
                      </Badge>
                    )}
                    <span className="text-xs font-extrabold text-foreground">
                      {formatRupees(req.quoted_price_paise)}
                    </span>
                  </div>
                  {req.note && (
                    <p className="text-xs text-muted-foreground">
                      Note: <span className="text-foreground">{req.note}</span>
                    </p>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    Requested by {req.requested_by_name || "Owner"} •{" "}
                    {new Date(req.created_at).toLocaleString("en-IN")}
                    {(req.current_starts_at || req.current_ends_at) && (
                      <>
                        {" "}
                        • Current Validity: {formatShortDate(req.current_starts_at)} →{" "}
                        {formatShortDate(req.current_ends_at)}
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={processingRequestId === req.id}
                    onClick={() => handleRequestAction(req.id, "reject")}
                    className="text-xs text-destructive hover:text-destructive gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={processingRequestId === req.id}
                    onClick={() => handleRequestAction(req.id, "approve")}
                    className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {processingRequestId === req.id ? "Activating..." : "Approve & Activate"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Compact Plans Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-44 w-full rounded-xl" />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <Card className="p-8 text-center text-muted-foreground text-xs">
          No active subscription plans found.
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {plans.map((p) => {
            const isPopular = p.slug.includes("pro") || p.slug.includes("business");
            const subCount = getSubscribersCount(p);

            return (
              <div
                key={p.id}
                onClick={() => setSelectedPlan(p)}
                className={`group relative p-4 rounded-xl border bg-card cursor-pointer transition-all hover:shadow-md hover:scale-[1.02] flex flex-col justify-between ${
                  isPopular
                    ? "border-[#FF6A00] ring-1 ring-[#FF6A00]/40 shadow-xs"
                    : "border-border hover:border-foreground/30"
                }`}
              >
                {isPopular && (
                  <div className="absolute -top-2.5 right-4 px-2 py-0.5 bg-[#FF6A00] text-[#0B1F3B] text-[10px] font-black uppercase tracking-wider rounded-full shadow-xs">
                    Popular
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <h2 className="text-base font-extrabold text-foreground group-hover:text-[#FF6A00] transition-colors">
                      {p.name}
                    </h2>
                    <div className="flex items-center gap-1">
                      {p.is_custom && (
                        <Badge variant="secondary" className="text-[10px] font-bold">
                          Custom
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className="text-[10px] font-mono uppercase bg-muted/30"
                      >
                        {p.slug}
                      </Badge>
                    </div>
                  </div>

                  <div className="mt-2 mb-3">
                    <span className="text-2xl font-black text-foreground">
                      {formatRupees(p.price_paise)}
                    </span>
                    <span className="text-xs text-muted-foreground ml-1 font-medium">/ month</span>
                    {(p.quarterly_price_paise || p.yearly_price_paise) && (
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        Qtr: {formatRupees(p.quarterly_price_paise ?? p.price_paise * 3)} (
                        {p.quarterly_discount_percent ?? 10}% off) • Yr:{" "}
                        {formatRupees(p.yearly_price_paise ?? p.price_paise * 12)} (
                        {p.yearly_discount_percent ?? 20}% off)
                      </div>
                    )}
                  </div>

                  {/* Compact Quick Limits & Feature Highlights */}
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                    <span className="px-2 py-0.5 rounded bg-muted font-semibold">
                      {formatQuota(p.entitlements.max_branches)} outlet(s)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-muted font-semibold">
                      {formatQuota(p.entitlements.max_tables)} units/tables
                    </span>
                    {p.entitlements.allows_huts && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-semibold flex items-center gap-1">
                        <Tent className="w-3 h-3" /> Dhaba Huts
                      </span>
                    )}
                    {p.entitlements.allows_waiter_call && (
                      <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300 font-semibold flex items-center gap-1">
                        <BellRing className="w-3 h-3" /> Waiter Bell
                      </span>
                    )}
                    {(p.entitlements.allows_room_service || p.entitlements.allows_room_folio) && (
                      <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 font-semibold flex items-center gap-1">
                        <Bed className="w-3 h-3" /> Hotel Rooms
                      </span>
                    )}
                    {p.entitlements.floor_editor && (
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-semibold">
                        Visual Floor Plan Editor
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs">
                  <span className="text-[11px] text-muted-foreground font-semibold flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-blue-500" />
                    {subCount} {subCount === 1 ? "Brand" : "Brands"}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(p);
                      }}
                      className="text-xs text-muted-foreground hover:text-[#FF6A00] font-semibold flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-muted transition-colors"
                      title="Edit Plan Settings"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!window.confirm(`Delete plan "${p.name}"? This cannot be undone.`)) {
                          return;
                        }
                        try {
                          await apiClient.delete(`/plans/${p.id}/`);
                          setPlans((prev) => prev.filter((item) => item.id !== p.id));
                        } catch (err: any) {
                          const msg =
                            err?.response?.data?.error?.message ||
                            `Could not delete plan "${p.name}".`;
                          window.alert(msg);
                        }
                      }}
                      className="text-xs text-destructive hover:text-destructive/80 font-semibold flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-destructive/10 transition-colors"
                      title="Delete Plan"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                    <span className="text-[#FF6A00] font-bold text-[11px] group-hover:underline flex items-center gap-0.5">
                      Details <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Customer Subscriptions & Plan Validity Table */}
      {!isLoading && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-foreground">
                Customer Subscriptions &amp; Plan Validity ({filteredTenants.length}
                {filteredTenants.length !== tenants.length ? ` of ${tenants.length}` : ""})
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Start date, end date, billing cycle, and status for every restaurant on the
                platform.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={tenantSearch}
                  onChange={(e) => setTenantSearch(e.target.value)}
                  placeholder="Search hotel or plan..."
                  className="text-xs pl-8 pr-3 py-1.5 rounded-lg border border-input bg-background w-full sm:w-52 focus:outline-none focus:ring-1 focus:ring-[#FF6A00]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { key: "ALL", label: `All (${tenantFilterCounts.all})` },
                    { key: "ACTIVE", label: `Active (${tenantFilterCounts.active})` },
                    { key: "TRIAL", label: `Trial (${tenantFilterCounts.trial})` },
                    {
                      key: "EXPIRING_SOON",
                      label: `Expiring Soon (${tenantFilterCounts.expiringSoon})`,
                    },
                    { key: "EXPIRED", label: `Expired (${tenantFilterCounts.expired})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setTenantStatusFilter(tab.key)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                      tenantStatusFilter === tab.key
                        ? "bg-[#FF6A00] text-[#0B1F3B]"
                        : "bg-muted/50 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {tenants.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center border border-dashed border-border rounded-lg">
              No customer subscriptions loaded yet. Click Refresh or check your Super Admin session.
            </p>
          ) : filteredTenants.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center border border-dashed border-border rounded-lg">
              No restaurants match the current search or status filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-border text-[11px] uppercase text-muted-foreground">
                    <th className="py-2 pr-3 font-bold">Customer</th>
                    <th className="py-2 px-3 font-bold">Plan</th>
                    <th className="py-2 px-3 font-bold">Cycle</th>
                    <th className="py-2 px-3 font-bold">Status</th>
                    <th className="py-2 px-3 font-bold">Start Date</th>
                    <th className="py-2 px-3 font-bold">End Date</th>
                    <th className="py-2 pl-3 text-right font-bold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredTenants.map((t) => {
                    const subStatus = t.subscription_status || t.status;
                    return (
                      <tr
                        key={t.id}
                        onClick={() => navigate(`/admin/tenants/${t.id}`)}
                        className="hover:bg-muted/30 cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 pr-3 font-bold text-foreground">
                          {t.name}
                          <span className="ml-1.5 text-[10px] font-mono font-normal text-muted-foreground">
                            ({t.business_type})
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-foreground">
                          {t.plan_name || "Trial"}
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground">
                          {t.billing_cycle || "MONTHLY"}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            variant={
                              subStatus === "EXPIRED" || subStatus === "SUSPENDED"
                                ? "destructive"
                                : "outline"
                            }
                            className="text-[10px] font-bold"
                          >
                            {subStatus}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-foreground">
                          {formatShortDate(t.subscription_starts_at)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-foreground">
                          {formatShortDate(t.subscription_ends_at)}
                        </td>
                        <td className="py-2.5 pl-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openQuickEditModal(t)}
                            className="h-7 px-2.5 text-[11px] font-bold gap-1 border-[#FF6A00]/40 hover:bg-[#FF6A00]/10"
                          >
                            <CalendarClock className="w-3 h-3 text-[#FF6A00]" />
                            Extend / Change
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Full Entitlements Modal Dialog */}
      <Dialog open={!!selectedPlan} onOpenChange={(open) => !open && setSelectedPlan(null)}>
        {selectedPlan && (
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto font-sans">
            <DialogHeader className="pb-3 border-b border-border">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-[#FF6A00] uppercase tracking-wider">
                    Tier Entitlements &amp; Operational Quotas
                  </span>
                  <DialogTitle className="text-2xl font-black text-foreground flex items-center gap-2 mt-0.5">
                    {selectedPlan.name}
                    <Badge variant="outline" className="text-xs font-mono uppercase">
                      {selectedPlan.slug}
                    </Badge>
                  </DialogTitle>
                </div>
                <div className="text-right">
                  <span className="text-2xl font-black text-foreground">
                    {formatRupees(selectedPlan.price_paise)}
                  </span>
                  <span className="text-xs text-muted-foreground block">
                    per month (billed monthly)
                  </span>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-5 pt-2">
              {/* Quotas Grid */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2.5">
                  Operational Limits &amp; Quotas
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="p-3 rounded-lg border border-border bg-muted/20">
                    <span className="text-[11px] text-muted-foreground block">Max Outlets</span>
                    <span className="text-lg font-black text-foreground mt-0.5 block">
                      {formatQuota(selectedPlan.entitlements.max_branches)}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg border border-border bg-muted/20">
                    <span className="text-[11px] text-muted-foreground block">Dining Tables</span>
                    <span className="text-lg font-black text-foreground mt-0.5 block">
                      {formatQuota(selectedPlan.entitlements.max_tables)}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg border border-border bg-muted/20">
                    <span className="text-[11px] text-muted-foreground block">Service Areas</span>
                    <span className="text-lg font-black text-foreground mt-0.5 block">
                      {formatQuota(selectedPlan.entitlements.max_service_areas)}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg border border-border bg-muted/20">
                    <span className="text-[11px] text-muted-foreground block">Menu Dishes</span>
                    <span className="text-lg font-black text-foreground mt-0.5 block">
                      {formatQuota(selectedPlan.entitlements.max_menu_items)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Feature Flags & Capabilities */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2.5">
                  Platform Feature Entitlements
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {[
                    {
                      label: "Dhaba Huts & Gazebos",
                      enabled: !!selectedPlan.entitlements.allows_huts,
                      desc: "Hut, cottage, gazebo, and cabana units with private ordering",
                    },
                    {
                      label: "QR Waiter Call Bell",
                      enabled: !!selectedPlan.entitlements.allows_waiter_call,
                      desc: "Guest mobile buzzer to call waiter or request water to hut/table",
                    },
                    {
                      label: "Hut Minimum Spend Rules",
                      enabled: !!selectedPlan.entitlements.allows_minimum_spend,
                      desc: "Enforce minimum billing requirement for VIP private huts",
                    },
                    {
                      label: "Outdoor Lawns & Sections",
                      enabled: !!selectedPlan.entitlements.outdoor_sections,
                      desc: "Dedicated lawn, garden hut, and open-air service areas",
                    },
                    {
                      label: "In-Room Dining Service",
                      enabled: !!selectedPlan.entitlements.allows_room_service,
                      desc: "Hotel room delivery orders with guest room identification",
                    },
                    {
                      label: "Room Folio Billing",
                      enabled: !!selectedPlan.entitlements.allows_room_folio,
                      desc: "Transfer dining bill directly to hotel room folio check-in tab",
                    },
                    {
                      label: "Housekeeping Tracking",
                      enabled: !!selectedPlan.entitlements.housekeeping_tracking,
                      desc: "Clean/dirty turnover status tracking for rooms and huts",
                    },
                    {
                      label: "Visual Floor Plan Editor",
                      enabled: !!selectedPlan.entitlements.floor_editor,
                      desc: "Drag-and-drop table layouts and section mapping",
                    },
                    {
                      label: "Dynamic Table Merging",
                      enabled: !!selectedPlan.entitlements.table_merge,
                      desc: "Combine adjacent tables for large party guest seating",
                    },
                    {
                      label: "Multi-Course Pacing (KOT)",
                      enabled: !!selectedPlan.entitlements.courses,
                      desc: "Appetizer, Main, Dessert staged fire tickets",
                    },
                    {
                      label: "Kitchen Station Routing (KDS)",
                      enabled: true,
                      desc: "Direct ticket dispatch to hot kitchen, pantry, and bar",
                    },
                    {
                      label: "QR Dine-In Mobile Ordering",
                      enabled: true,
                      desc: "Guest mobile menu browsing, ordering, and self-service",
                    },
                  ].map((feat) => (
                    <div
                      key={feat.label}
                      className="p-2.5 rounded-lg border border-border bg-card flex items-start gap-2.5"
                    >
                      {feat.enabled ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-muted-foreground/40 mt-0.5 shrink-0" />
                      )}
                      <div>
                        <span
                          className={`font-bold block ${
                            feat.enabled ? "text-foreground" : "text-muted-foreground line-through"
                          }`}
                        >
                          {feat.label}
                        </span>
                        <span className="text-[11px] text-muted-foreground leading-tight">
                          {feat.desc}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Subscribed Brands on this tier */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Subscribed Brands ({subscribedTenants.length})
                  </h3>
                  <span className="text-[11px] text-muted-foreground">Active venue chains</span>
                </div>

                {subscribedTenants.length === 0 ? (
                  <p className="text-xs text-muted-foreground p-3 rounded-lg border border-dashed border-border text-center">
                    No active restaurant brands currently subscribed to this plan.
                  </p>
                ) : (
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                    {subscribedTenants.map((t) => (
                      <div
                        key={t.id}
                        onClick={() => {
                          setSelectedPlan(null);
                          navigate(`/admin/tenants/${t.id}`);
                        }}
                        className="p-2 rounded-md border border-border bg-muted/20 hover:bg-muted/40 transition-colors flex items-center justify-between text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <Building2 className="w-3.5 h-3.5 text-[#FF6A00]" />
                          <div>
                            <span className="font-bold text-foreground">{t.name}</span>
                            <span className="ml-1.5 text-[10px] text-muted-foreground font-mono">
                              ({t.business_type})
                            </span>
                            <div className="text-[10px] text-muted-foreground">
                              {formatShortDate(t.subscription_starts_at)} →{" "}
                              {formatShortDate(t.subscription_ends_at)}
                              {t.billing_cycle ? ` • ${t.billing_cycle}` : ""}
                            </div>
                          </div>
                        </div>
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {t.subscription_status || t.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="pt-3 border-t border-border flex items-center justify-between">
                <Button variant="outline" size="sm" onClick={() => setSelectedPlan(null)}>
                  Close
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const p = selectedPlan;
                      setSelectedPlan(null);
                      openEditModal(p);
                    }}
                    className="text-xs gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit This Plan
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setSelectedPlan(null);
                      navigate("/admin/tenants/new");
                    }}
                    className="bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold text-xs gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Provision Customer
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>

      {/* Plan Builder / Editor Modal */}
      <Dialog open={isEditorOpen} onOpenChange={setIsEditorOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto font-sans">
          <DialogHeader className="pb-3 border-b border-border">
            <DialogTitle className="text-xl font-black text-foreground flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#FF6A00]" />
              {editingPlan ? `Edit Plan: ${editingPlan.name}` : "Create New Subscription Plan"}
            </DialogTitle>
            <p className="text-xs text-muted-foreground">
              Configure operational quotas and feature entitlement toggles for Dhabas, Hotels, or
              Dining.
            </p>
          </DialogHeader>

          {/* 1-Click Blueprints */}
          <div className="pt-2">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block mb-2">
              1-Click Industry Blueprints
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => applyBlueprint("dhaba")}
                className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 hover:bg-amber-100/60 dark:hover:bg-amber-950/40 text-left transition-colors"
              >
                <span className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                  <Tent className="w-3.5 h-3.5 text-amber-600" /> Dhaba &amp; Huts
                </span>
                <span className="text-[10px] text-muted-foreground block mt-0.5">
                  ₹2,999/mo • Huts + Buzzer
                </span>
              </button>

              <button
                type="button"
                onClick={() => applyBlueprint("hotel")}
                className="p-2.5 rounded-lg border border-purple-300 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-950/20 hover:bg-purple-100/60 dark:hover:bg-purple-950/40 text-left transition-colors"
              >
                <span className="text-xs font-bold text-purple-900 dark:text-purple-300 flex items-center gap-1.5">
                  <Bed className="w-3.5 h-3.5 text-purple-600" /> Hotel &amp; Resort
                </span>
                <span className="text-[10px] text-muted-foreground block mt-0.5">
                  ₹4,999/mo • Rooms + Folio
                </span>
              </button>

              <button
                type="button"
                onClick={() => applyBlueprint("dining")}
                className="p-2.5 rounded-lg border border-border bg-muted/30 hover:bg-muted/60 text-left transition-colors"
              >
                <span className="text-xs font-bold text-foreground block">Casual Dining</span>
                <span className="text-[10px] text-muted-foreground block mt-0.5">
                  ₹1,999/mo • 50 Tables + Floor
                </span>
              </button>

              <button
                type="button"
                onClick={() => applyBlueprint("qsr")}
                className="p-2.5 rounded-lg border border-border bg-muted/30 hover:bg-muted/60 text-left transition-colors"
              >
                <span className="text-xs font-bold text-foreground block">Express Counter</span>
                <span className="text-[10px] text-muted-foreground block mt-0.5">
                  ₹999/mo • 1 Outlet + Token
                </span>
              </button>
            </div>
          </div>

          <form onSubmit={handleSavePlan} className="space-y-4 pt-2">
            {formError && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs font-semibold">
                {formError}
              </div>
            )}

            {/* Basic Info */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-bold text-foreground">
                  Plan Display Name <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Dhaba & Outdoor Huts Edition"
                  className="w-full text-xs px-3 py-2 rounded-lg border border-input bg-background focus:outline-none focus:ring-1 focus:ring-[#FF6A00]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-foreground">Slug Identifier</label>
                <input
                  type="text"
                  value={formSlug}
                  onChange={(e) => setFormSlug(e.target.value)}
                  placeholder="e.g. dhaba-huts"
                  className="w-full text-xs px-3 py-2 rounded-lg border border-input bg-background font-mono focus:outline-none focus:ring-1 focus:ring-[#FF6A00]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-foreground">Monthly Price (₹ INR)</label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs font-bold text-muted-foreground">
                    ₹
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={formPriceRupees}
                    onChange={(e) => setFormPriceRupees(Number(e.target.value))}
                    className="w-full text-xs pl-7 pr-3 py-2 rounded-lg border border-input bg-background font-bold focus:outline-none focus:ring-1 focus:ring-[#FF6A00]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-foreground">Quarterly Offer (% Off)</label>
                <input
                  type="number"
                  min="0"
                  max="80"
                  value={formQuarterlyDiscount}
                  onChange={(e) => setFormQuarterlyDiscount(Number(e.target.value))}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-input bg-background font-bold focus:outline-none focus:ring-1 focus:ring-[#FF6A00]"
                />
                <span className="text-[10px] text-muted-foreground block">
                  3 mo: ₹
                  {Math.round(
                    formPriceRupees *
                      3 *
                      (1 - Math.min(80, Math.max(0, formQuarterlyDiscount)) / 100)
                  ).toLocaleString("en-IN")}
                </span>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-foreground">Yearly Offer (% Off)</label>
                <input
                  type="number"
                  min="0"
                  max="80"
                  value={formYearlyDiscount}
                  onChange={(e) => setFormYearlyDiscount(Number(e.target.value))}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-input bg-background font-bold focus:outline-none focus:ring-1 focus:ring-[#FF6A00]"
                />
                <span className="text-[10px] text-muted-foreground block">
                  12 mo: ₹
                  {Math.round(
                    formPriceRupees * 12 * (1 - Math.min(80, Math.max(0, formYearlyDiscount)) / 100)
                  ).toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            <label className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formIsCustom}
                onChange={(e) => setFormIsCustom(e.target.checked)}
                className="rounded border-input text-[#FF6A00] focus:ring-[#FF6A00]"
              />
              <div>
                <span className="text-xs font-bold text-foreground block">
                  Custom Plan (Private / Bespoke Deal)
                </span>
                <span className="text-[10px] text-muted-foreground block">
                  Hidden from the public upgrade catalog; visible only to Super Admins and tenants
                  explicitly assigned to it.
                </span>
              </div>
            </label>

            {/* Quotas */}
            <div>
              <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block mb-2">
                Operational Limits &amp; Quotas (-1 for unlimited)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-muted-foreground font-semibold">
                    Max Outlets
                  </label>
                  <input
                    type="number"
                    value={formMaxBranches}
                    onChange={(e) => setFormMaxBranches(Number(e.target.value))}
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-input bg-background font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-muted-foreground font-semibold">
                    Max Tables / Rooms
                  </label>
                  <input
                    type="number"
                    value={formMaxTables}
                    onChange={(e) => setFormMaxTables(Number(e.target.value))}
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-input bg-background font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-muted-foreground font-semibold">
                    Max Service Areas
                  </label>
                  <input
                    type="number"
                    value={formMaxServiceAreas}
                    onChange={(e) => setFormMaxServiceAreas(Number(e.target.value))}
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-input bg-background font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-muted-foreground font-semibold">
                    Max Menu Items
                  </label>
                  <input
                    type="number"
                    value={formMaxMenuItems}
                    onChange={(e) => setFormMaxMenuItems(Number(e.target.value))}
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-input bg-background font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Feature Checkbox Sections */}
            <div className="space-y-3 pt-2">
              {/* Dhaba Section */}
              <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/30 dark:bg-amber-950/10 space-y-2">
                <span className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                  <Tent className="w-4 h-4 text-amber-600" /> Dhaba &amp; Outdoor Hut Features
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAllowsHuts}
                      onChange={(e) => setFormAllowsHuts(e.target.checked)}
                      className="rounded border-input text-amber-600 focus:ring-amber-500"
                    />
                    <span>
                      <strong>Dhaba Huts &amp; Cabanas</strong> (HUT/CABANA units)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAllowsWaiterCall}
                      onChange={(e) => setFormAllowsWaiterCall(e.target.checked)}
                      className="rounded border-input text-amber-600 focus:ring-amber-500"
                    />
                    <span>
                      <strong>Waiter Call Bell</strong> (QR digital buzzer)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAllowsMinSpend}
                      onChange={(e) => setFormAllowsMinSpend(e.target.checked)}
                      className="rounded border-input text-amber-600 focus:ring-amber-500"
                    />
                    <span>
                      <strong>Minimum Order Spend</strong> (VIP hut rule)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formOutdoorSections}
                      onChange={(e) => setFormOutdoorSections(e.target.checked)}
                      className="rounded border-input text-amber-600 focus:ring-amber-500"
                    />
                    <span>
                      <strong>Outdoor Lawns &amp; Zones</strong>
                    </span>
                  </label>
                </div>
              </div>

              {/* Hotel Section */}
              <div className="p-3 rounded-lg border border-purple-200 dark:border-purple-900 bg-purple-50/30 dark:bg-purple-950/10 space-y-2">
                <span className="text-xs font-bold text-purple-900 dark:text-purple-300 flex items-center gap-1.5">
                  <Bed className="w-4 h-4 text-purple-600" /> Hotel &amp; Resort Room Features
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAllowsRoomService}
                      onChange={(e) => setFormAllowsRoomService(e.target.checked)}
                      className="rounded border-input text-purple-600 focus:ring-purple-500"
                    />
                    <span>
                      <strong>In-Room Dining</strong> (Room food delivery)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formAllowsRoomFolio}
                      onChange={(e) => setFormAllowsRoomFolio(e.target.checked)}
                      className="rounded border-input text-purple-600 focus:ring-purple-500"
                    />
                    <span>
                      <strong>Room Folio Billing</strong> (Post to room tab)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formHousekeeping}
                      onChange={(e) => setFormHousekeeping(e.target.checked)}
                      className="rounded border-input text-purple-600 focus:ring-purple-500"
                    />
                    <span>
                      <strong>Housekeeping Turnover</strong> (Clean/Dirty)
                    </span>
                  </label>
                </div>
              </div>

              {/* Dining & Floor Section */}
              <div className="p-3 rounded-lg border border-border bg-muted/20 space-y-2">
                <span className="text-xs font-bold text-foreground">
                  Floor Plan &amp; Kitchen Workflow
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formFloorEditor}
                      onChange={(e) => setFormFloorEditor(e.target.checked)}
                      className="rounded border-input text-[#FF6A00] focus:ring-[#FF6A00]"
                    />
                    <span>Visual Floor Plan</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formTableMerge}
                      onChange={(e) => setFormTableMerge(e.target.checked)}
                      className="rounded border-input text-[#FF6A00] focus:ring-[#FF6A00]"
                    />
                    <span>Table Merging</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formCourses}
                      onChange={(e) => setFormCourses(e.target.checked)}
                      className="rounded border-input text-[#FF6A00] focus:ring-[#FF6A00]"
                    />
                    <span>Course Pacing (KOT)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formLoyaltyStamps}
                      onChange={(e) => setFormLoyaltyStamps(e.target.checked)}
                      className="rounded border-input text-[#FF6A00] focus:ring-[#FF6A00]"
                    />
                    <span>Digital Loyalty Stamp Card</span>
                  </label>
                </div>
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-border flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsEditorOpen(false)}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSaving}
                className="bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold text-xs gap-1.5"
              >
                {isSaving ? "Saving..." : editingPlan ? "Update Plan" : "Create Plan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Quick Extend / Change Customer Subscription Modal */}
      <Dialog open={!!quickEditTenant} onOpenChange={(open) => !open && setQuickEditTenant(null)}>
        <DialogContent className="max-w-md font-sans">
          <DialogHeader className="pb-2 border-b border-border">
            <DialogTitle className="text-lg font-black text-foreground flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-[#FF6A00]" />
              Extend / Change Plan
            </DialogTitle>
            {quickEditTenant && (
              <p className="text-xs text-muted-foreground">
                <strong>{quickEditTenant.name}</strong> • Current:{" "}
                {quickEditTenant.plan_name || "Trial"} (
                {formatShortDate(quickEditTenant.subscription_starts_at)} →{" "}
                {formatShortDate(quickEditTenant.subscription_ends_at)})
              </p>
            )}
          </DialogHeader>

          <form onSubmit={handleQuickSubscriptionSave} className="space-y-3 pt-2 text-xs">
            {quickError && (
              <div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive font-semibold">
                {quickError}
              </div>
            )}

            <div className="space-y-1">
              <label className="font-bold text-foreground block">Subscription Plan</label>
              <select
                value={quickPlanId}
                onChange={(e) => setQuickPlanId(e.target.value)}
                className="w-full h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatRupees(p.price_paise)}/mo)
                    {p.is_custom ? " [Custom]" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="font-bold text-foreground block">Billing Cycle</label>
                <select
                  value={quickCycle}
                  onChange={(e) =>
                    setQuickCycle(e.target.value as "MONTHLY" | "QUARTERLY" | "YEARLY")
                  }
                  className="w-full h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold"
                >
                  <option value="MONTHLY">Monthly (30d)</option>
                  <option value="QUARTERLY">Quarterly (90d)</option>
                  <option value="YEARLY">Yearly (365d)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-foreground block">Status</label>
                <select
                  value={quickStatus}
                  onChange={(e) =>
                    setQuickStatus(e.target.value as "ACTIVE" | "TRIAL" | "SUSPENDED")
                  }
                  className="w-full h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="TRIAL">TRIAL</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="font-bold text-foreground block">
                Extend Validity (Optional Days — leave blank to reset to selected cycle)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[14, 30, 90, 365].map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setQuickExtendDays(String(days))}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors ${
                      quickExtendDays === String(days)
                        ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                        : "border-border bg-muted/40 text-foreground hover:bg-muted"
                    }`}
                  >
                    +{days} Days
                  </button>
                ))}
                {quickExtendDays && (
                  <button
                    type="button"
                    onClick={() => setQuickExtendDays("")}
                    className="px-2 py-1 rounded-md text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                type="number"
                min="1"
                max="3650"
                value={quickExtendDays}
                onChange={(e) => setQuickExtendDays(e.target.value)}
                placeholder="Custom days (e.g. 45) or leave blank"
                className="w-full text-xs px-3 py-1.5 rounded-lg border border-input bg-background"
              />
            </div>

            <div className="space-y-1">
              <label className="font-bold text-foreground block">Reason / Payment Note</label>
              <input
                type="text"
                value={quickReason}
                onChange={(e) => setQuickReason(e.target.value)}
                placeholder="e.g. Paid via UPI / Extended trial"
                className="w-full text-xs px-3 py-1.5 rounded-lg border border-input bg-background"
              />
            </div>

            <DialogFooter className="pt-3 border-t border-border flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setQuickEditTenant(null)}
                disabled={quickSaving}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={quickSaving}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {quickSaving ? "Updating..." : "Save & Activate"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
