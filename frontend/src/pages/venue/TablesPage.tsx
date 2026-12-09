import React, { useState, useEffect } from "react";
import {
  Utensils,
  Plus,
  Copy,
  Link2,
  Unlink,
  QrCode,
  Search,
  Power,
  Trash2,
  Armchair,
  Bed,
  Home,
  Trees,
  CheckCircle2,
  CalendarClock,
} from "lucide-react";
import { ReservationsModal } from "../../components/venue/ReservationsModal";
import { PageHeader } from "../../components/app/PageHeader";
import { Card, CardContent } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { TableChairsVisual } from "../../components/venue/TableChairsVisual";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "../../components/ui/dialog";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { apiClient } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { mapBackendErrorCode } from "../../lib/errorMapper";

function extractTableError(err: any): string {
  const details = err?.response?.data?.error?.details;
  if (details && typeof details === "object") {
    for (const val of Object.values(details)) {
      if (Array.isArray(val) && typeof val[0] === "string") return val[0];
      if (typeof val === "string") return val;
    }
  }
  return mapBackendErrorCode(err);
}

function isOutdoorSectionType(sectionType?: string): boolean {
  return sectionType === "OUTDOOR" || sectionType === "GARDEN_HUTS" || sectionType === "DHABA_LAWN";
}

function suggestNextTableLabel(label: string): string {
  const match = label.trim().match(/^(.*?)(\d+)$/);
  if (!match) return "";
  const [, prefix, numStr] = match;
  const nextNum = String(Number(numStr) + 1).padStart(numStr.length, "0");
  return `${prefix}${nextNum}`;
}

export interface DiningTableItem {
  id: string;
  branch?: string;
  label: string;
  label_prefix: string;
  label_number: number;
  capacity: number;
  shape: string;
  table_type: string;
  is_combinable: boolean;
  is_active: boolean;
  status: "AVAILABLE" | "OCCUPIED" | "RESERVED" | "CLEANING" | "BLOCKED";
  section: {
    id: string;
    name: string;
    section_type?: string;
    service_area?: {
      id: string;
      name: string;
    };
  };
  group?: {
    id: string;
    label: string;
  } | null;
}

export const TablesPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { can, activeTenant, activeBranchId } = useAuth();
  const canManage = can("table.manage");
  const canUpdateStatus = can("table.status_update");
  const canMerge = can("table.merge");

  const [tables, setTables] = useState<DiningTableItem[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [areas, setAreas] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isHotelVenue, setIsHotelVenue] = useState<boolean>(false);

  // Entitlements
  const [maxTables, setMaxTables] = useState<number>(50);

  // Filters
  const [selectedLocation, setSelectedLocation] = useState<"" | "INDOOR" | "OUTDOOR">("");
  const [selectedStatus, setSelectedStatus] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Dialogs
  const [isBulkOpen, setIsBulkOpen] = useState<boolean>(false);
  const [isAddOpen, setIsAddOpen] = useState<boolean>(false);
  const [isJoinOpen, setIsJoinOpen] = useState<boolean>(false);
  const [isReservationsOpen, setIsReservationsOpen] = useState<boolean>(false);
  const [deactivateTarget, setDeactivateTarget] = useState<DiningTableItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DiningTableItem | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [lastAddedLabel, setLastAddedLabel] = useState<string | null>(null);

  // Location toggle (Indoor / Outdoor)
  const [bulkLocation, setBulkLocation] = useState<"INDOOR" | "OUTDOOR">("INDOOR");
  const [singleLocation, setSingleLocation] = useState<"INDOOR" | "OUTDOOR">("INDOOR");

  // Bulk form
  const [bulkForm, setBulkForm] = useState({
    section_id: "",
    prefix: "T",
    start_number: 1,
    count: 10,
    capacity: 4,
    shape: "SQUARE",
    table_type: "TABLE",
  });

  // Single form
  const [singleForm, setSingleForm] = useState({
    section_id: "",
    label: "",
    capacity: 4,
    shape: "SQUARE",
    table_type: "TABLE",
    is_combinable: true,
  });

  // Join form
  const [selectedTableIdsForJoin, setSelectedTableIdsForJoin] = useState<string[]>([]);
  const [joinGroupLabel, setJoinGroupLabel] = useState<string>("");

  const fetchData = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const queryParams: Record<string, string> = {};
      if (selectedStatus) queryParams.status = selectedStatus;
      if (searchQuery.trim()) queryParams.search = searchQuery.trim();
      if (activeBranchId) queryParams.branch_id = activeBranchId;
      const branchQuery = activeBranchId ? { branch_id: activeBranchId } : undefined;

      const [tblRes, secRes, areaRes, entRes, bizRes] = await Promise.all([
        apiClient.get<any>("/tables/", { params: queryParams }),
        apiClient.get<any>("/sections/", { params: branchQuery }),
        apiClient.get<any>("/service-areas/", { params: branchQuery }),
        apiClient
          .get<any>("/entitlements/")
          .catch(() => ({ data: { entitlements: { max_tables: 50 } } })),
        apiClient.get<any>("/business/").catch(() => ({ data: {} })),
      ]);

      setTables(tblRes.data?.results || tblRes.data || []);
      setSections(secRes.data?.results || secRes.data || []);
      setAreas(areaRes.data?.results || areaRes.data || []);
      const rawTableLimit =
        entRes.data?.limits?.max_tables?.limit !== undefined
          ? entRes.data.limits.max_tables.limit
          : entRes.data?.entitlements?.max_tables;
      setMaxTables(
        rawTableLimit === null ? 999 : typeof rawTableLimit === "number" ? rawTableLimit : 50
      );

      const biz = bizRes.data;
      if (
        biz?.business_type === "HOTEL" ||
        biz?.venue_profile === "HOTEL_RESTAURANT" ||
        biz?.allows_room_service
      ) {
        setIsHotelVenue(true);
      } else {
        setIsHotelVenue(false);
      }
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStatus, searchQuery, activeTenant?.tenant_id, activeBranchId]);

  const displayedTables = selectedLocation
    ? tables.filter((tbl) =>
        selectedLocation === "OUTDOOR"
          ? isOutdoorSectionType(tbl.section?.section_type)
          : !isOutdoorSectionType(tbl.section?.section_type)
      )
    : tables;

  const getMatchingSections = (location: "INDOOR" | "OUTDOOR") => {
    const active = sections.filter((s) => s.is_active !== false);
    return active.filter((s) =>
      location === "OUTDOOR"
        ? isOutdoorSectionType(s.section_type)
        : !isOutdoorSectionType(s.section_type)
    );
  };

  const resolveOrCreateSection = async (
    location: "INDOOR" | "OUTDOOR",
    explicitSectionId?: string
  ): Promise<{ id: string; branch: string }> => {
    if (explicitSectionId) {
      const existing = sections.find((s) => s.id === explicitSectionId);
      if (existing) return { id: existing.id, branch: existing.branch || "" };
    }

    const matching = getMatchingSections(location);
    const preferred = matching.find((s) => s.section_type === location) || matching[0];
    if (preferred) {
      return { id: preferred.id, branch: preferred.branch || "" };
    }

    // Auto-create an Indoor or Outdoor section so the user never gets blocked
    let targetArea =
      areas.find((a) =>
        location === "OUTDOOR" ? a.area_type === "OUTDOOR" : a.area_type === "DINING"
      ) || areas[0];

    if (!targetArea) {
      const branchRes = await apiClient.get<any>("/branches/");
      const branches = branchRes.data?.results || branchRes.data || [];
      const branchId = branches[0]?.id;
      if (!branchId) {
        throw new Error("Please create a branch first before adding tables.");
      }
      const areaRes = await apiClient.post<any>("/service-areas/", {
        branch: branchId,
        name: location === "OUTDOOR" ? "Outdoor Area" : "Dining Area",
        area_type: location === "OUTDOOR" ? "OUTDOOR" : "DINING",
      });
      targetArea = areaRes.data;
    }

    const secRes = await apiClient.post<any>("/sections/", {
      branch: targetArea.branch,
      service_area: targetArea.id,
      name: location === "OUTDOOR" ? "Outdoor" : "Indoor",
      section_type: location,
    });
    return { id: secRes.data.id, branch: secRes.data.branch || targetArea.branch };
  };

  // Bulk label preview computation
  const getBulkPreviewString = () => {
    const count = Math.min(Math.max(bulkForm.count, 1), 100);
    const start = Math.max(bulkForm.start_number, 1);
    const prefix = bulkForm.prefix || "T";
    if (count <= 4) {
      return Array.from({ length: count }, (_, i) => `${prefix}${start + i}`).join(", ");
    }
    return `${prefix}${start}, ${prefix}${start + 1}, ${prefix}${start + 2} ... ${prefix}${start + count - 1}`;
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setModalError(null);
    try {
      const resolved = await resolveOrCreateSection(bulkLocation, bulkForm.section_id);
      await apiClient.post("/tables/bulk-create/", {
        ...bulkForm,
        section_id: resolved.id,
      });
      setIsBulkOpen(false);
      await fetchData();
    } catch (err: any) {
      setModalError(err?.message && !err?.response ? err.message : extractTableError(err));
    } finally {
      setActionLoading(false);
    }
  };

  const submitSingleTable = async (keepOpen: boolean) => {
    if (!singleForm.label.trim()) return;
    setActionLoading(true);
    setModalError(null);
    try {
      const resolved = await resolveOrCreateSection(singleLocation, singleForm.section_id);
      const createdLabel = singleForm.label.trim();
      await apiClient.post("/tables/", {
        ...singleForm,
        label: createdLabel,
        branch: resolved.branch,
        section: resolved.id,
      });
      if (keepOpen) {
        setLastAddedLabel(createdLabel);
        setSingleForm((prev) => ({
          ...prev,
          section_id: resolved.id,
          label: suggestNextTableLabel(createdLabel),
        }));
      } else {
        setIsAddOpen(false);
      }
      await fetchData();
    } catch (err: any) {
      setModalError(err?.message && !err?.response ? err.message : extractTableError(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitSingleTable(false);
  };

  const handleStatusChange = async (table: DiningTableItem, newStatus: string) => {
    setActionLoading(true);
    setErrorMessage(null);
    try {
      await apiClient.post(`/tables/${table.id}/status/`, {
        status: newStatus,
        reason: `Status updated via tables screen to ${newStatus}`,
      });
      await fetchData();
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedTableIdsForJoin.length < 2) return;
    setActionLoading(true);
    setErrorMessage(null);
    try {
      await apiClient.post("/tables/join/", {
        table_ids: selectedTableIdsForJoin,
        label: joinGroupLabel || `Group-${Date.now().toString().slice(-4)}`,
      });
      setIsJoinOpen(false);
      setSelectedTableIdsForJoin([]);
      setJoinGroupLabel("");
      await fetchData();
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleSplitGroup = async (groupId: string) => {
    setActionLoading(true);
    setErrorMessage(null);
    try {
      await apiClient.post("/tables/split/", { group_id: groupId });
      await fetchData();
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    setActionLoading(true);
    setErrorMessage(null);
    try {
      await apiClient.patch(`/tables/${deactivateTarget.id}/`, {
        is_active: !deactivateTarget.is_active,
      });
      setDeactivateTarget(null);
      await fetchData();
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteTable = async () => {
    if (!deleteTarget) return;
    setActionLoading(true);
    setErrorMessage(null);
    try {
      await apiClient.delete(`/tables/${deleteTarget.id}/`);
      setDeleteTarget(null);
      await fetchData();
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.detail || mapBackendErrorCode(err));
      setDeleteTarget(null);
    } finally {
      setActionLoading(false);
    }
  };

  const statusColors: Record<string, string> = {
    AVAILABLE: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30",
    OCCUPIED: "bg-blue-500/10 text-blue-600 border-blue-500/30",
    RESERVED: "bg-purple-500/10 text-purple-600 border-purple-500/30",
    CLEANING: "bg-amber-500/10 text-amber-700 border-amber-500/30",
    BLOCKED: "bg-slate-500/10 text-slate-600 border-slate-500/30",
  };

  const allowedTransitions: Record<string, string[]> = {
    AVAILABLE: ["OCCUPIED", "RESERVED", "BLOCKED"],
    OCCUPIED: ["CLEANING", "AVAILABLE"],
    CLEANING: ["AVAILABLE"],
    RESERVED: ["OCCUPIED", "AVAILABLE"],
    BLOCKED: ["AVAILABLE"],
  };

  const activeCount = tables.filter((t) => t.is_active).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHotelVenue ? "Dining Tables (Restaurant & Banquet)" : t("tables.title")}
        description={
          isHotelVenue
            ? "Manage dine-in tables, shapes, and seating for your hotel restaurant and banquet hall."
            : t("tables.subtitle")
        }
        breadcrumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: isHotelVenue ? "Dining Tables" : t("tables.title") },
        ]}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {canMerge && (
              <Button
                variant="outline"
                onClick={() => {
                  setSelectedTableIdsForJoin([]);
                  setJoinGroupLabel("");
                  setIsJoinOpen(true);
                }}
                disabled={loading || tables.filter((t) => t.is_combinable && !t.group).length < 2}
                className="min-h-[44px]"
              >
                <Link2 className="w-4 h-4 mr-1.5" />
                {t("tables.joinTables")}
              </Button>
            )}
            {canManage && (
              <>
                <Button
                  variant="outline"
                  onClick={() => setIsReservationsOpen(true)}
                  disabled={loading}
                  className="min-h-[44px]"
                >
                  <CalendarClock className="w-4 h-4 mr-1.5 text-[#FF6A00]" />
                  Reservations
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    const defaultLoc: "INDOOR" | "OUTDOOR" =
                      getMatchingSections("INDOOR").length > 0
                        ? "INDOOR"
                        : getMatchingSections("OUTDOOR").length > 0
                          ? "OUTDOOR"
                          : "INDOOR";
                    const matching = getMatchingSections(defaultLoc);
                    setBulkLocation(defaultLoc);
                    setModalError(null);
                    setBulkForm({
                      ...bulkForm,
                      section_id: matching[0]?.id || "",
                    });
                    setIsBulkOpen(true);
                  }}
                  disabled={loading}
                  className="min-h-[44px]"
                >
                  <Copy className="w-4 h-4 mr-1.5" />
                  Add Multiple Tables
                </Button>
                <Button
                  onClick={() => {
                    const defaultLoc: "INDOOR" | "OUTDOOR" =
                      getMatchingSections("INDOOR").length > 0
                        ? "INDOOR"
                        : getMatchingSections("OUTDOOR").length > 0
                          ? "OUTDOOR"
                          : "INDOOR";
                    const matching = getMatchingSections(defaultLoc);
                    setSingleLocation(defaultLoc);
                    setModalError(null);
                    setLastAddedLabel(null);
                    setSingleForm({
                      ...singleForm,
                      label: "",
                      section_id: matching[0]?.id || "",
                    });
                    setIsAddOpen(true);
                  }}
                  disabled={loading}
                  className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  {t("tables.addTable")}
                </Button>
              </>
            )}
          </div>
        }
      />

      {isHotelVenue && (
        <div className="p-4 rounded-xl bg-[#FF6A00]/5 border border-[#FF6A00]/20 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bed className="w-5 h-5 text-[#FF6A00] flex-shrink-0" />
            <div>
              <span className="font-bold text-foreground block">
                Hotel Venue Mode: Dining Tables & Banquets
              </span>
              <span className="text-muted-foreground">
                You are managing physical dine-in tables for your hotel's ground floor dining and
                banquet hall. To manage hotel guest rooms & suites, visit Hotel Rooms.
              </span>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate("/venue/rooms")}
            className="text-xs shrink-0 font-semibold border-[#FF6A00]/30 hover:bg-[#FF6A00]/10 text-foreground"
          >
            Go to Hotel Rooms &rarr;
          </Button>
        </div>
      )}

      {/* Plan Usage Meter Card */}
      <div className="p-4 rounded-xl border border-border bg-card flex items-center justify-between flex-wrap gap-4">
        <div>
          <span className="text-xs font-semibold text-muted-foreground block">
            {t("tables.planUsage")}
          </span>
          <span className="text-lg font-black text-foreground">
            {activeCount} of {maxTables} tables used
          </span>
        </div>
        <div className="w-full sm:w-64">
          <div className="w-full bg-muted rounded-full h-2.5 overflow-hidden">
            <div
              className={`h-full transition-all ${
                activeCount / maxTables >= 1
                  ? "bg-destructive"
                  : activeCount / maxTables >= 0.8
                    ? "bg-amber-500"
                    : "bg-emerald-500"
              }`}
              style={{ width: `${Math.min((activeCount / maxTables) * 100, 100)}%` }}
            />
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="p-4 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive text-sm font-medium">
          {errorMessage}
        </div>
      )}

      {/* Filter Toolbar */}
      <Card className="border border-border">
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="font-semibold block mb-1 text-muted-foreground">Location</label>
            <select
              aria-label="Filter tables by location"
              value={selectedLocation}
              onChange={(e) => setSelectedLocation(e.target.value as "" | "INDOOR" | "OUTDOOR")}
              className="w-full rounded-md border border-input bg-card p-2 min-h-[40px]"
            >
              <option value="">All Locations (Indoor &amp; Outdoor)</option>
              <option value="INDOOR">Indoor</option>
              <option value="OUTDOOR">Outdoor</option>
            </select>
          </div>

          <div>
            <label className="font-semibold block mb-1 text-muted-foreground">Status</label>
            <select
              aria-label="Filter tables by status"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full rounded-md border border-input bg-card p-2 min-h-[40px]"
            >
              <option value="">{t("tables.filterStatus")}</option>
              <option value="AVAILABLE">Available</option>
              <option value="OCCUPIED">Occupied</option>
              <option value="RESERVED">Reserved</option>
              <option value="CLEANING">Cleaning</option>
              <option value="BLOCKED">Blocked</option>
            </select>
          </div>

          <div>
            <label className="font-semibold block mb-1 text-muted-foreground">Search</label>
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-3" />
              <input
                aria-label="Search tables"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("tables.searchPlaceholder")}
                className="w-full pl-9 rounded-md border border-input bg-card p-2 min-h-[40px]"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tables DataTable */}
      {loading ? (
        <div className="p-12 text-center text-muted-foreground font-medium">
          {t("common.loading")}
        </div>
      ) : displayedTables.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <Utensils className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-40" />
            <h3 className="text-base font-bold text-foreground">
              {tables.length === 0 && !selectedLocation && !selectedStatus && !searchQuery
                ? "No tables added yet"
                : "No tables match your filter"}
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              {tables.length === 0 && !selectedLocation && !selectedStatus && !searchQuery
                ? "Add your first Indoor or Outdoor table in seconds."
                : "Try resetting filters or adding new dining tables."}
            </p>
            {canManage && (
              <div className="flex items-center justify-center gap-2 mt-4 flex-wrap">
                <Button
                  onClick={() => {
                    setSingleLocation("INDOOR");
                    setModalError(null);
                    setLastAddedLabel(null);
                    setSingleForm({
                      ...singleForm,
                      label: "",
                      section_id: getMatchingSections("INDOOR")[0]?.id || "",
                    });
                    setIsAddOpen(true);
                  }}
                  className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  Add Table
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setBulkLocation("INDOOR");
                    setModalError(null);
                    setBulkForm({
                      ...bulkForm,
                      section_id: getMatchingSections("INDOOR")[0]?.id || "",
                    });
                    setIsBulkOpen(true);
                  }}
                  className="min-h-[44px]"
                >
                  <Copy className="w-4 h-4 mr-1.5" />
                  Add Multiple Tables
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="border border-border rounded-xl bg-card overflow-x-auto shadow-sm">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/30 text-muted-foreground font-semibold">
                <th className="p-3.5">Label</th>
                <th className="p-3.5">Location</th>
                <th className="p-3.5">Seats</th>
                <th className="p-3.5">Type & Shape</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5">Group</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {displayedTables.map((table) => (
                <tr key={table.id} className="hover:bg-muted/10 transition">
                  <td className="p-3.5 font-bold text-foreground">
                    <span className="text-sm">{table.label}</span>
                    {!table.is_active && (
                      <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold rounded bg-destructive/10 text-destructive">
                        Inactive
                      </span>
                    )}
                  </td>
                  <td className="p-3.5 text-muted-foreground">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          isOutdoorSectionType(table.section?.section_type)
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "bg-sky-500/10 text-sky-700 dark:text-sky-300"
                        }`}
                      >
                        {isOutdoorSectionType(table.section?.section_type) ? "Outdoor" : "Indoor"}
                      </span>
                      {table.section?.name &&
                        table.section.name.toLowerCase() !== "indoor" &&
                        table.section.name.toLowerCase() !== "outdoor" && (
                          <span className="text-xs text-muted-foreground">
                            ({table.section.name})
                          </span>
                        )}
                    </div>
                  </td>
                  <td className="p-3.5 font-medium">
                    <div className="flex items-center gap-1.5">
                      <Armchair className="w-3.5 h-3.5 text-muted-foreground" />
                      <span>{table.capacity} Chairs</span>
                      <span className="text-[10px] font-bold text-muted-foreground px-1.5 py-0.5 rounded bg-muted/40">
                        {table.capacity === 4
                          ? "4-Seater"
                          : table.capacity === 6
                            ? "6-Seater"
                            : `${table.capacity}S`}
                      </span>
                    </div>
                  </td>
                  <td className="p-3.5 text-muted-foreground">
                    {table.table_type} • {table.shape}
                  </td>
                  <td className="p-3.5">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${statusColors[table.status] || ""}`}
                    >
                      {table.status}
                    </span>
                  </td>
                  <td className="p-3.5">
                    {table.group ? (
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-primary">{table.group.label}</span>
                        {canMerge && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleSplitGroup(table.group!.id)}
                            className="h-6 px-1.5 text-destructive"
                            title={t("tables.splitGroup")}
                          >
                            <Unlink className="w-3 h-3" />
                          </Button>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground italic text-[11px]">Single</span>
                    )}
                  </td>
                  <td className="p-3.5 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {/* Status Transition buttons if permitted */}
                      {canUpdateStatus &&
                        allowedTransitions[table.status]?.map((nextStat) => (
                          <Button
                            key={nextStat}
                            variant="outline"
                            size="sm"
                            disabled={actionLoading}
                            onClick={() => handleStatusChange(table, nextStat)}
                            className="h-8 px-2 text-[10px] font-bold"
                          >
                            → {nextStat}
                          </Button>
                        ))}

                      {/* QR standee link */}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          const branchId =
                            table.branch ||
                            sections.find((s) => s.id === table.section?.id)?.branch ||
                            areas[0]?.branch;
                          if (branchId) {
                            try {
                              await apiClient.post("/qr-codes/generate/", {
                                branch_id: branchId,
                                target_type: "TABLE",
                                table_id: table.id,
                              });
                            } catch {
                              // Navigate to QR page even if generation fails
                            }
                          }
                          navigate("/qr");
                        }}
                        className="h-8 px-2 text-muted-foreground"
                        title={t("tables.qrCode")}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </Button>

                      {/* Deactivate / Delete table */}
                      {canManage && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeactivateTarget(table)}
                            className="h-8 px-2 text-amber-600 hover:bg-amber-50"
                            title={table.is_active ? "Deactivate table" : "Activate table"}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeleteTarget(table)}
                            className="h-8 px-2 text-destructive hover:bg-destructive/10"
                            title="Delete table"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Bulk Create Dialog */}
      <Dialog open={isBulkOpen} onOpenChange={setIsBulkOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleBulkSubmit}>
            <DialogHeader>
              <DialogTitle>Add Multiple Tables</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4 text-xs">
              {modalError && (
                <div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive font-medium">
                  {modalError}
                </div>
              )}

              {/* Indoor / Outdoor Toggle */}
              <div>
                <label className="font-semibold block mb-1.5 text-foreground">
                  Where are these tables? *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBulkLocation("INDOOR");
                      setBulkForm({
                        ...bulkForm,
                        section_id: getMatchingSections("INDOOR")[0]?.id || "",
                      });
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border p-3 font-bold transition min-h-[44px] ${
                      bulkLocation === "INDOOR"
                        ? "border-[#FF6A00] bg-[#FF6A00]/10 text-[#FF6A00]"
                        : "border-border bg-card text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    <Home className="w-4 h-4" />
                    Indoor
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkLocation("OUTDOOR");
                      setBulkForm({
                        ...bulkForm,
                        section_id: getMatchingSections("OUTDOOR")[0]?.id || "",
                      });
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border p-3 font-bold transition min-h-[44px] ${
                      bulkLocation === "OUTDOOR"
                        ? "border-[#FF6A00] bg-[#FF6A00]/10 text-[#FF6A00]"
                        : "border-border bg-card text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    <Trees className="w-4 h-4" />
                    Outdoor
                  </button>
                </div>
              </div>

              {getMatchingSections(bulkLocation).length > 1 && (
                <div>
                  <label className="font-semibold block mb-1 text-muted-foreground">
                    Section (Optional)
                  </label>
                  <select
                    value={bulkForm.section_id}
                    onChange={(e) => setBulkForm({ ...bulkForm, section_id: e.target.value })}
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  >
                    {getMatchingSections(bulkLocation).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="font-semibold block mb-1 text-foreground">Prefix</label>
                  <input
                    value={bulkForm.prefix}
                    onChange={(e) => setBulkForm({ ...bulkForm, prefix: e.target.value })}
                    placeholder="T"
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-foreground">Start From</label>
                  <input
                    type="number"
                    min="1"
                    value={bulkForm.start_number}
                    onChange={(e) =>
                      setBulkForm({ ...bulkForm, start_number: Number(e.target.value) })
                    }
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-foreground">How Many</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={bulkForm.count}
                    onChange={(e) => setBulkForm({ ...bulkForm, count: Number(e.target.value) })}
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  />
                </div>
              </div>

              {/* Label Preview */}
              <div className="p-3 rounded-lg bg-muted/40 border border-border text-xs">
                <span className="font-bold text-muted-foreground block mb-0.5">Will create:</span>
                <span className="font-mono text-primary font-bold">{getBulkPreviewString()}</span>
              </div>

              {/* Seats */}
              <div>
                <label className="font-semibold block mb-1.5 text-foreground flex items-center gap-1.5">
                  <Armchair className="w-3.5 h-3.5 text-[#FF6A00]" />
                  Seats per Table
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {[2, 4, 6, 8].map((cap) => (
                    <Button
                      key={cap}
                      type="button"
                      variant={bulkForm.capacity === cap ? "default" : "outline"}
                      size="sm"
                      onClick={() =>
                        setBulkForm({
                          ...bulkForm,
                          capacity: cap,
                          shape: cap >= 6 ? "RECT" : "SQUARE",
                        })
                      }
                      className={`h-10 text-xs font-bold ${
                        bulkForm.capacity === cap ? "bg-[#FF6A00] text-navy hover:bg-[#E55F00]" : ""
                      }`}
                    >
                      {cap}-Seater
                    </Button>
                  ))}
                  <input
                    type="number"
                    min="1"
                    aria-label="Custom seats"
                    value={bulkForm.capacity}
                    onChange={(e) => {
                      const cap = Math.max(1, Number(e.target.value) || 1);
                      setBulkForm({
                        ...bulkForm,
                        capacity: cap,
                        shape: cap >= 6 ? "RECT" : "SQUARE",
                      });
                    }}
                    className="w-full rounded-md border border-input bg-card px-2 text-center font-semibold h-10"
                  />
                </div>
              </div>

              {/* Live Seat Preview */}
              <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-muted/20 border border-border/50">
                <span className="text-[11px] font-semibold text-muted-foreground mb-1">
                  Seat Layout Preview ({bulkForm.capacity} Seats •{" "}
                  {bulkLocation === "OUTDOOR" ? "Outdoor" : "Indoor"})
                </span>
                <TableChairsVisual
                  label={(bulkForm.prefix || "T") + (bulkForm.start_number || 1)}
                  shape={bulkForm.shape}
                  capacity={bulkForm.capacity}
                  status="AVAILABLE"
                  size="sm"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsBulkOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={actionLoading}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
              >
                {actionLoading ? t("common.saving") : `Create ${bulkForm.count || 1} Tables`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Single Table Dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleSingleSubmit}>
            <DialogHeader>
              <DialogTitle>{isHotelVenue ? "Add Dining Table" : t("tables.addTable")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4 text-xs">
              {lastAddedLabel && (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                  <span>
                    Added <strong>{lastAddedLabel}</strong>! Enter the next table name below.
                  </span>
                </div>
              )}

              {modalError && (
                <div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive font-medium">
                  {modalError}
                </div>
              )}

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  Table Name / Number *
                </label>
                <input
                  required
                  autoFocus
                  value={singleForm.label}
                  onChange={(e) => setSingleForm({ ...singleForm, label: e.target.value })}
                  placeholder="e.g. T1, Table 1, Hut 1"
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px] text-sm font-semibold"
                />
              </div>

              {/* Indoor / Outdoor Toggle */}
              <div>
                <label className="font-semibold block mb-1.5 text-foreground">
                  Indoor or Outdoor *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSingleLocation("INDOOR");
                      setSingleForm({
                        ...singleForm,
                        section_id: getMatchingSections("INDOOR")[0]?.id || "",
                      });
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border p-3 font-bold transition min-h-[44px] ${
                      singleLocation === "INDOOR"
                        ? "border-[#FF6A00] bg-[#FF6A00]/10 text-[#FF6A00]"
                        : "border-border bg-card text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    <Home className="w-4 h-4" />
                    Indoor
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSingleLocation("OUTDOOR");
                      setSingleForm({
                        ...singleForm,
                        section_id: getMatchingSections("OUTDOOR")[0]?.id || "",
                      });
                    }}
                    className={`flex items-center justify-center gap-2 rounded-lg border p-3 font-bold transition min-h-[44px] ${
                      singleLocation === "OUTDOOR"
                        ? "border-[#FF6A00] bg-[#FF6A00]/10 text-[#FF6A00]"
                        : "border-border bg-card text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    <Trees className="w-4 h-4" />
                    Outdoor
                  </button>
                </div>
              </div>

              {getMatchingSections(singleLocation).length > 1 && (
                <div>
                  <label className="font-semibold block mb-1 text-muted-foreground">
                    Section (Optional)
                  </label>
                  <select
                    value={singleForm.section_id}
                    onChange={(e) => setSingleForm({ ...singleForm, section_id: e.target.value })}
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  >
                    {getMatchingSections(singleLocation).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Seats */}
              <div>
                <label className="font-semibold block mb-1.5 text-foreground flex items-center gap-1.5">
                  <Armchair className="w-3.5 h-3.5 text-[#FF6A00]" />
                  Seats
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {[2, 4, 6, 8].map((cap) => (
                    <Button
                      key={cap}
                      type="button"
                      variant={singleForm.capacity === cap ? "default" : "outline"}
                      size="sm"
                      onClick={() =>
                        setSingleForm({
                          ...singleForm,
                          capacity: cap,
                          shape: cap >= 6 ? "RECT" : "SQUARE",
                        })
                      }
                      className={`h-10 text-xs font-bold ${
                        singleForm.capacity === cap
                          ? "bg-[#FF6A00] text-navy hover:bg-[#E55F00]"
                          : ""
                      }`}
                    >
                      {cap}-Seater
                    </Button>
                  ))}
                  <input
                    type="number"
                    min="1"
                    aria-label="Custom seats"
                    value={singleForm.capacity}
                    onChange={(e) => {
                      const cap = Math.max(1, Number(e.target.value) || 1);
                      setSingleForm({
                        ...singleForm,
                        capacity: cap,
                        shape: cap >= 6 ? "RECT" : "SQUARE",
                      });
                    }}
                    className="w-full rounded-md border border-input bg-card px-2 text-center font-semibold h-10"
                  />
                </div>
              </div>

              {/* Live Seat Preview */}
              <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-muted/20 border border-border/50">
                <span className="text-[11px] font-semibold text-muted-foreground mb-1">
                  Live Seating Preview ({singleForm.capacity} Chairs •{" "}
                  {singleLocation === "OUTDOOR" ? "Outdoor" : "Indoor"})
                </span>
                <TableChairsVisual
                  label={singleForm.label.trim() || "T1"}
                  shape={singleForm.shape}
                  capacity={singleForm.capacity}
                  status="AVAILABLE"
                  size="sm"
                />
              </div>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddOpen(false);
                    setBulkLocation(singleLocation);
                    setModalError(null);
                    setBulkForm({
                      ...bulkForm,
                      section_id: getMatchingSections(singleLocation)[0]?.id || "",
                    });
                    setIsBulkOpen(true);
                  }}
                  className="text-xs font-semibold text-[#FF6A00] hover:underline"
                >
                  Adding many tables? Create Multiple Tables at once →
                </button>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button type="button" variant="outline" onClick={() => setIsAddOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={actionLoading || !singleForm.label.trim()}
                onClick={() => submitSingleTable(true)}
                className="min-h-[44px] font-semibold"
              >
                Save &amp; Add Another
              </Button>
              <Button
                type="submit"
                disabled={actionLoading || !singleForm.label.trim()}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
              >
                {actionLoading ? t("common.saving") : "Save Table"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Join Tables Dialog */}
      <Dialog open={isJoinOpen} onOpenChange={setIsJoinOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleJoinSubmit}>
            <DialogHeader>
              <DialogTitle>{t("tables.joinTables")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {t("tables.groupLabel")}
                </label>
                <input
                  value={joinGroupLabel}
                  onChange={(e) => setJoinGroupLabel(e.target.value)}
                  placeholder="e.g. Birthday Party Group"
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  Select joinable tables (min 2):
                </label>
                <div className="max-h-48 overflow-y-auto border border-border rounded-lg p-2 space-y-1.5">
                  {tables
                    .filter((t) => t.is_combinable && !t.group)
                    .map((table) => {
                      const isChecked = selectedTableIdsForJoin.includes(table.id);
                      return (
                        <label
                          key={table.id}
                          className="flex items-center gap-2.5 p-2 rounded hover:bg-muted/30 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedTableIdsForJoin([...selectedTableIdsForJoin, table.id]);
                              } else {
                                setSelectedTableIdsForJoin(
                                  selectedTableIdsForJoin.filter((id) => id !== table.id)
                                );
                              }
                            }}
                            className="rounded border-border text-[#FF6A00] focus:ring-[#FF6A00]"
                          />
                          <span className="font-bold text-foreground">{table.label}</span>
                          <span className="text-muted-foreground text-[11px]">
                            ({table.capacity} seats, {table.section?.name})
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsJoinOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={actionLoading || selectedTableIdsForJoin.length < 2}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
              >
                {actionLoading ? t("common.saving") : t("tables.joinTables")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Deactivate Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onOpenChange={(open) => !open && setDeactivateTarget(null)}
        title={t("tables.deactivateTable")}
        description={t("tables.deactivateConfirm")}
        confirmLabel={t("common.confirm")}
        variant="destructive"
        isLoading={actionLoading}
        onConfirm={handleDeactivate}
      />

      {/* Delete Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Delete Table ${deleteTarget?.label || ""}?`}
        description="This will permanently delete this table and its QR code. Tables with existing order history cannot be deleted."
        confirmLabel="Delete Table"
        variant="destructive"
        isLoading={actionLoading}
        onConfirm={handleDeleteTable}
      />

      {/* Table Reservations Modal */}
      <ReservationsModal
        open={isReservationsOpen}
        onOpenChange={setIsReservationsOpen}
        tables={tables}
        defaultBranchId={areas[0]?.branch}
        onTableStatusChanged={() => void fetchData()}
      />
    </div>
  );
};
