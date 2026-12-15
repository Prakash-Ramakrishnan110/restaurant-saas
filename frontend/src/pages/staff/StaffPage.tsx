import React, { useState, useEffect } from "react";
import {
  Users,
  Plus,
  Edit2,
  Key,
  Shield,
  AlertTriangle,
  Check,
  Copy,
  Power,
  Trash2,
  LayoutGrid,
  Calendar,
  Wallet,
  Utensils,
} from "lucide-react";
import { WaiterActivityCard } from "../../components/staff/WaiterActivityCard";
import { TableWaiterAllocationCard } from "../../components/staff/TableWaiterAllocationCard";
import {
  StaffAttendanceSection,
  StaffPayrollSection,
} from "../../components/staff/StaffAttendancePayrollTabs";
import { PageHeader } from "../../components/app/PageHeader";
import { Card, CardContent } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "../../components/ui/dialog";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { StaffPhonesPanel } from "../../components/native/StaffPhonesPanel";
import { apiClient } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useTranslation } from "react-i18next";
import { mapBackendErrorCode } from "../../lib/errorMapper";

export interface StaffMembership {
  id: string;
  role: string;
  is_active: boolean;
  created_at: string;
  user: {
    id: string;
    email: string;
    full_name: string;
    phone?: string;
  };
  branches: Array<{
    id: string;
    name: string;
  }>;
}

export const StaffPage: React.FC = () => {
  const { t } = useTranslation();
  const { user, can, activeTenant, activeRole } = useAuth();
  const canManage = can("staff.manage");
  const [staffTab, setStaffTab] = useState<"list" | "waiters" | "attendance" | "payroll">("list");

  const [staffList, setStaffList] = useState<StaffMembership[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [assignTarget, setAssignTarget] = useState<StaffMembership | null>(null);
  const [shiftForm, setShiftForm] = useState<{
    shift_name: string;
    shift_start: string;
    shift_end: string;
  }>({ shift_name: "FULL_DAY", shift_start: "07:00", shift_end: "23:00" });
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Filters
  const [roleFilter, setRoleFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [branchFilter, setBranchFilter] = useState<string>("");

  // Dialog states
  const [isAddOpen, setIsAddOpen] = useState<boolean>(false);
  const [isEditOpen, setIsEditOpen] = useState<boolean>(false);
  const [editTarget, setEditTarget] = useState<StaffMembership | null>(null);
  const [resetTarget, setResetTarget] = useState<StaffMembership | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<StaffMembership | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffMembership | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);

  // Temporary password modal (SHOWN ONCE)
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  // Add Form
  const [addForm, setAddForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    role: "WAITER",
    shift_label: "FULL_DAY",
    wage_type: "MONTHLY" as "MONTHLY" | "WEEKLY" | "DAILY",
    salary_rupees: "",
    branch_ids: [] as string[],
  });

  // Edit Form
  const [editForm, setEditForm] = useState({
    role: "WAITER",
    shift_label: "FULL_DAY",
    wage_type: "MONTHLY" as "MONTHLY" | "WEEKLY" | "DAILY",
    salary_rupees: "",
    is_active: true,
    branch_ids: [] as string[],
  });

  const fetchStaff = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const queryParams: Record<string, string> = {};
      if (roleFilter) queryParams.role = roleFilter;
      if (statusFilter) queryParams.is_active = statusFilter;
      if (branchFilter) queryParams.branch = branchFilter;

      const [staffRes, branchRes, secRes, assignRes] = await Promise.all([
        Promise.resolve(apiClient.get<any>("/staff/", { params: queryParams })),
        Promise.resolve(apiClient.get<any>("/branches/")),
        Promise.resolve(apiClient.get<any>("/sections/")).catch(() => ({ data: [] })),
        Promise.resolve(apiClient.get<any>("/staff-assignments/")).catch(() => ({ data: [] })),
      ]);

      setStaffList(staffRes.data?.results || staffRes.data || []);
      setBranches(branchRes.data?.results || branchRes.data || []);
      setSections(secRes.data?.results || secRes.data || []);
      setAssignments(assignRes.data?.results || assignRes.data || []);
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStaff();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleFilter, statusFilter, branchFilter, activeTenant?.tenant_id]);

  // Allowed roles based on caller's rank
  const isOwner = activeRole === "OWNER" || user?.is_platform_admin;
  const nonLoginRoles = [
    { value: "CLEANER", label: "Cleaner" },
    { value: "HELPER", label: "Helper / Dishwasher" },
    { value: "HOUSEKEEPING", label: "Housekeeping" },
    { value: "DELIVERY", label: "Delivery Boy" },
    { value: "SECURITY", label: "Security" },
  ];
  const assignableRoles = isOwner
    ? [
        { value: "BRANCH_MANAGER", label: "Branch Manager" },
        { value: "CASHIER", label: "Cashier" },
        { value: "WAITER", label: "Waiter / Captain" },
        { value: "KITCHEN", label: "Kitchen Staff / Chef" },
        { value: "INVENTORY_MANAGER", label: "Inventory Manager" },
        ...nonLoginRoles,
      ]
    : [
        { value: "CASHIER", label: "Cashier" },
        { value: "WAITER", label: "Waiter / Captain" },
        { value: "KITCHEN", label: "Kitchen Staff / Chef" },
        ...nonLoginRoles,
      ];

  const handleOpenAdd = () => {
    setAddForm({
      full_name: "",
      email: "",
      phone: "",
      role: assignableRoles[0]?.value || "WAITER",
      shift_label: "FULL_DAY",
      wage_type: "MONTHLY",
      salary_rupees: "",
      branch_ids: branches.slice(0, 1).map((b) => b.id),
    });
    setIsAddOpen(true);
  };

  const handleOpenEdit = (
    staff: StaffMembership & {
      shift_label?: string;
      wage_type?: "MONTHLY" | "WEEKLY" | "DAILY";
      monthly_salary_paise?: number;
    }
  ) => {
    setEditTarget(staff);
    setEditForm({
      role: staff.role,
      shift_label: staff.shift_label || "FULL_DAY",
      wage_type: staff.wage_type || "MONTHLY",
      salary_rupees: staff.monthly_salary_paise
        ? String(Math.round(staff.monthly_salary_paise / 100))
        : "",
      is_active: staff.is_active,
      branch_ids: staff.branches.map((b) => b.id),
    });
    setIsEditOpen(true);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setErrorMessage(null);
    try {
      const hadEmail = Boolean(addForm.email.trim());
      const res = await apiClient.post("/staff/", {
        full_name: addForm.full_name,
        email: addForm.email.trim(),
        phone: addForm.phone,
        role: addForm.role,
        shift_label: addForm.shift_label,
        wage_type: addForm.wage_type,
        monthly_salary_paise: Math.max(0, Math.round((Number(addForm.salary_rupees) || 0) * 100)),
        branch_ids: addForm.branch_ids,
      });
      setIsAddOpen(false);

      // Requirement B6: Temporary password shown ONCE (only when an app login email was provided)
      if (hadEmail && res.data?.temporary_password) {
        setTempPassword(res.data.temporary_password);
        setCopied(false);
      }

      await fetchStaff();
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setActionLoading(true);
    setErrorMessage(null);
    try {
      await apiClient.patch(`/staff/${editTarget.id}/`, {
        role: editForm.role,
        shift_label: editForm.shift_label,
        wage_type: editForm.wage_type,
        monthly_salary_paise: Math.max(0, Math.round((Number(editForm.salary_rupees) || 0) * 100)),
        is_active: editForm.is_active,
        branch_ids: editForm.branch_ids,
      });
      setIsEditOpen(false);
      setEditTarget(null);
      await fetchStaff();
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetTarget) return;
    setActionLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.post(`/staff/${resetTarget.id}/reset-password/`);
      setResetTarget(null);

      // Show new temporary password ONCE
      if (res.data?.temporary_password) {
        setTempPassword(res.data.temporary_password);
        setCopied(false);
      }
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
      await apiClient.patch(`/staff/${deactivateTarget.id}/`, {
        is_active: !deactivateTarget.is_active,
      });
      setDeactivateTarget(null);
      await fetchStaff();
    } catch (err: any) {
      setErrorMessage(mapBackendErrorCode(err));
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteStaff = async () => {
    if (!deleteTarget) return;
    setActionLoading(true);
    setErrorMessage(null);
    try {
      await apiClient.delete(`/staff/${deleteTarget.id}/?permanent=true`);
      setDeleteTarget(null);
      await fetchStaff();
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.detail || mapBackendErrorCode(err));
      setDeleteTarget(null);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCopyPassword = () => {
    if (!tempPassword) return;
    navigator.clipboard.writeText(tempPassword);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const roleBadges: Record<string, string> = {
    OWNER: "bg-purple-500/10 text-purple-700 border-purple-500/30",
    BRANCH_MANAGER: "bg-blue-500/10 text-blue-700 border-blue-500/30",
    CASHIER: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30",
    WAITER: "bg-[#FF6A00]/10 text-[#0B1F3B] dark:text-white border-[#FF6A00]/30",
    KITCHEN: "bg-amber-500/10 text-amber-800 border-amber-500/30",
    INVENTORY_MANAGER: "bg-slate-500/10 text-slate-700 border-slate-500/30",
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("staff.title")}
        description={t("staff.subtitle")}
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: t("staff.title") }]}
        actions={
          canManage && (
            <Button
              onClick={handleOpenAdd}
              disabled={loading}
              className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              {t("staff.addStaff")}
            </Button>
          )
        }
      />

      {errorMessage && (
        <div className="p-4 rounded-xl border border-destructive/40 bg-destructive/10 text-destructive text-sm font-medium">
          {errorMessage}
        </div>
      )}

      {/* Staff Section Tabs */}
      <div className="bg-card border border-border rounded-xl p-1.5 shadow-sm">
        <div className="flex items-center gap-1 overflow-x-auto">
          {[
            { id: "list" as const, label: "Staff List", icon: Users },
            { id: "waiters" as const, label: "Waiter Tables", icon: Utensils },
            { id: "attendance" as const, label: "Attendance", icon: Calendar },
            { id: "payroll" as const, label: "Payroll", icon: Wallet },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = staffTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStaffTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition whitespace-nowrap min-h-[40px] ${
                  active
                    ? "bg-[#FF6A00] text-[#0B1F3B] shadow-sm font-black"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {staffTab === "waiters" && (
        <div className="space-y-4">
          <TableWaiterAllocationCard />
          <WaiterActivityCard />
        </div>
      )}
      {staffTab === "attendance" && <StaffAttendanceSection canManage={canManage} />}
      {staffTab === "payroll" && <StaffPayrollSection canManage={canManage} />}

      {staffTab === "list" && (
        <>
          {/* Filter Toolbar */}
          <Card className="border border-border">
            <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-muted-foreground">
                  {t("staff.filterRole")}
                </label>
                <select
                  aria-label="Filter staff by role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="w-full rounded-md border border-input bg-card p-2 min-h-[40px]"
                >
                  <option value="">{t("staff.filterRole")}</option>
                  <option value="OWNER">Owner</option>
                  <option value="BRANCH_MANAGER">Branch Manager</option>
                  <option value="CASHIER">Cashier</option>
                  <option value="WAITER">Waiter</option>
                  <option value="KITCHEN">Kitchen Staff</option>
                </select>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-muted-foreground">
                  {t("staff.filterActive")}
                </label>
                <select
                  aria-label="Filter staff by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full rounded-md border border-input bg-card p-2 min-h-[40px]"
                >
                  <option value="">{t("staff.filterActive")}</option>
                  <option value="true">{t("staff.active")}</option>
                  <option value="false">{t("staff.inactive")}</option>
                </select>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-muted-foreground">
                  {t("staff.filterBranch")}
                </label>
                <select
                  aria-label="Filter staff by branch"
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  className="w-full rounded-md border border-input bg-card p-2 min-h-[40px]"
                >
                  <option value="">{t("staff.filterBranch")}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </CardContent>
          </Card>

          {/* Staff DataTable */}
          {loading ? (
            <div className="p-12 text-center text-muted-foreground">{t("common.loading")}</div>
          ) : staffList.length === 0 ? (
            <Card>
              <CardContent className="p-12 text-center">
                <Users className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-40" />
                <h3 className="text-base font-bold text-foreground">No team members found</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Add staff members to grant them role-based access.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="border border-border rounded-xl bg-card overflow-x-auto shadow-sm">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border bg-muted/30 text-muted-foreground font-semibold">
                    <th className="p-3.5">Name</th>
                    <th className="p-3.5">Contact</th>
                    <th className="p-3.5">Role</th>
                    <th className="p-3.5">Branches</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {staffList.map((staff) => (
                    <tr key={staff.id} className="hover:bg-muted/10 transition">
                      <td className="p-3.5 font-bold text-foreground">
                        <span className="text-sm">{staff.user?.full_name || "—"}</span>
                      </td>
                      <td className="p-3.5 text-muted-foreground">
                        <div>{staff.user?.email || "—"}</div>
                        {staff.user?.phone && <div className="text-[11px]">{staff.user.phone}</div>}
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${roleBadges[staff.role] || ""}`}
                        >
                          {staff.role}
                        </span>
                      </td>
                      <td className="p-3.5 text-muted-foreground">
                        <div>
                          {(staff.branches || []).map((b) => b.name).join(", ") || "All Branches"}
                        </div>
                        {assignments.filter((a) => a.membership === staff.id).length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {assignments
                              .filter((a) => a.membership === staff.id)
                              .map((a) => {
                                const sec = sections.find((s) => s.id === a.section);
                                return (
                                  <span
                                    key={a.id}
                                    className="px-1.5 py-0.5 rounded bg-[#FF6A00]/15 text-[#0B1F3B] dark:text-amber-200 text-[10px] font-semibold"
                                  >
                                    {sec?.name || "Section"}
                                    {a.shift_name ? ` • ${a.shift_name.replace(/_/g, " ")}` : ""}
                                    {a.shift_start && a.shift_end
                                      ? ` (${a.shift_start}-${a.shift_end})`
                                      : ""}
                                  </span>
                                );
                              })}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`px-2 py-0.5 text-xs font-bold rounded-full border ${
                            staff.is_active
                              ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                              : "bg-muted text-muted-foreground border-border"
                          }`}
                        >
                          {staff.is_active ? t("staff.active") : t("staff.inactive")}
                        </span>
                      </td>
                      <td className="p-3.5 text-right">
                        {canManage && (
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setAssignTarget(staff)}
                              className="h-8 px-2 text-xs font-semibold"
                              title="Assign dining sections"
                            >
                              <LayoutGrid className="w-3.5 h-3.5 mr-1" />
                              Sections
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setResetTarget(staff)}
                              className="h-8 px-2 text-xs font-semibold"
                              title={t("staff.resetPassword")}
                            >
                              <Key className="w-3.5 h-3.5 mr-1" />
                              Reset
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenEdit(staff)}
                              className="h-8 px-2"
                              aria-label={`Edit ${staff.user?.full_name || "staff"}`}
                              title={`Edit ${staff.user?.full_name || "staff"}`}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeactivateTarget(staff)}
                              className="h-8 px-2 text-amber-700 hover:bg-amber-50"
                              aria-label={`${staff.is_active ? "Deactivate" : "Activate"} ${staff.user?.full_name || "staff"}`}
                              title={staff.is_active ? "Deactivate staff" : "Activate staff"}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </Button>
                            {staff.user?.id !== user?.id && staff.role !== "OWNER" && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeleteTarget(staff)}
                                className="h-8 px-2 text-destructive hover:bg-destructive/10"
                                aria-label={`Delete ${staff.user?.full_name || "staff"}`}
                                title="Delete staff member"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <StaffPhonesPanel />
        </>
      )}

      {/* Add Staff Dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleAddSubmit}>
            <DialogHeader>
              <DialogTitle>{t("staff.addStaff")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {t("staff.fullName")} *
                </label>
                <input
                  required
                  value={addForm.full_name}
                  onChange={(e) => setAddForm({ ...addForm, full_name: e.target.value })}
                  placeholder="e.g. Anand Kumar"
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {t("staff.role")} / Work Type *
                </label>
                <select
                  value={addForm.role}
                  onChange={(e) => setAddForm({ ...addForm, role: e.target.value })}
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                >
                  {assignableRoles.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold block mb-1 text-foreground">Shift</label>
                  <select
                    value={addForm.shift_label}
                    onChange={(e) => setAddForm({ ...addForm, shift_label: e.target.value })}
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  >
                    <option value="FULL_DAY">Full Day</option>
                    <option value="MORNING">Morning Shift</option>
                    <option value="EVENING">Evening Shift</option>
                    <option value="NIGHT">Night Shift</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-foreground">Pay Type</label>
                  <select
                    value={addForm.wage_type}
                    onChange={(e) =>
                      setAddForm({
                        ...addForm,
                        wage_type: e.target.value as "MONTHLY" | "WEEKLY" | "DAILY",
                      })
                    }
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  >
                    <option value="DAILY">Daily Wage (₹/day)</option>
                    <option value="WEEKLY">Weekly (₹/week)</option>
                    <option value="MONTHLY">Monthly Salary (₹)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {addForm.wage_type === "DAILY"
                    ? "Daily Wage (₹ per day)"
                    : addForm.wage_type === "WEEKLY"
                      ? "Weekly Pay (₹ per week)"
                      : "Monthly Salary (₹)"}
                </label>
                <input
                  type="number"
                  min="0"
                  value={addForm.salary_rupees}
                  onChange={(e) => setAddForm({ ...addForm, salary_rupees: e.target.value })}
                  placeholder={
                    addForm.wage_type === "DAILY"
                      ? "e.g. 500"
                      : addForm.wage_type === "WEEKLY"
                        ? "e.g. 3500"
                        : "e.g. 15000"
                  }
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {t("staff.email")} (Optional — only if staff logs into app)
                </label>
                <input
                  type="email"
                  value={addForm.email}
                  onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                  placeholder="anand@example.com"
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {t("staff.phone")}
                </label>
                <input
                  value={addForm.phone}
                  onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {t("staff.branches")}
                </label>
                <div className="space-y-1.5 border border-border rounded-lg p-2 max-h-32 overflow-y-auto">
                  {branches.map((b) => (
                    <label key={b.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={addForm.branch_ids.includes(b.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setAddForm({ ...addForm, branch_ids: [...addForm.branch_ids, b.id] });
                          } else {
                            setAddForm({
                              ...addForm,
                              branch_ids: addForm.branch_ids.filter((id) => id !== b.id),
                            });
                          }
                        }}
                        className="rounded border-border text-[#FF6A00]"
                      />
                      <span>{b.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsAddOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={actionLoading}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
              >
                {actionLoading ? t("common.saving") : t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Staff Dialog */}
      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="max-w-md">
          <form onSubmit={handleEditSubmit}>
            <DialogHeader>
              <DialogTitle>
                {t("staff.editStaff")} ({editTarget?.user.full_name})
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4 text-xs">
              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {t("staff.role")} / Work Type *
                </label>
                <select
                  value={editForm.role}
                  onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                >
                  {assignableRoles.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold block mb-1 text-foreground">Shift</label>
                  <select
                    value={editForm.shift_label}
                    onChange={(e) => setEditForm({ ...editForm, shift_label: e.target.value })}
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  >
                    <option value="FULL_DAY">Full Day</option>
                    <option value="MORNING">Morning Shift</option>
                    <option value="EVENING">Evening Shift</option>
                    <option value="NIGHT">Night Shift</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-foreground">Pay Type</label>
                  <select
                    value={editForm.wage_type}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        wage_type: e.target.value as "MONTHLY" | "WEEKLY" | "DAILY",
                      })
                    }
                    className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                  >
                    <option value="DAILY">Daily Wage (₹/day)</option>
                    <option value="WEEKLY">Weekly (₹/week)</option>
                    <option value="MONTHLY">Monthly Salary (₹)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {editForm.wage_type === "DAILY"
                    ? "Daily Wage (₹ per day)"
                    : editForm.wage_type === "WEEKLY"
                      ? "Weekly Pay (₹ per week)"
                      : "Monthly Salary (₹)"}
                </label>
                <input
                  type="number"
                  min="0"
                  value={editForm.salary_rupees}
                  onChange={(e) => setEditForm({ ...editForm, salary_rupees: e.target.value })}
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[44px]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  {t("staff.branches")}
                </label>
                <div className="space-y-1.5 border border-border rounded-lg p-2 max-h-32 overflow-y-auto">
                  {branches.map((b) => (
                    <label key={b.id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.branch_ids.includes(b.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setEditForm({
                              ...editForm,
                              branch_ids: [...editForm.branch_ids, b.id],
                            });
                          } else {
                            setEditForm({
                              ...editForm,
                              branch_ids: editForm.branch_ids.filter((id) => id !== b.id),
                            });
                          }
                        }}
                        className="rounded border-border text-[#FF6A00]"
                      />
                      <span>{b.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsEditOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={actionLoading}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
              >
                {actionLoading ? t("common.saving") : t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Temporary Password Modal (Shown ONCE with Copy Button) */}
      <Dialog open={Boolean(tempPassword)} onOpenChange={(open) => !open && setTempPassword(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-foreground flex items-center gap-2">
              <Shield className="w-5 h-5 text-[#FF6A00]" />
              {t("staff.tempPasswordModalTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4 text-xs">
            <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>{t("staff.tempPasswordWarning")}</span>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border flex items-center justify-between">
              <span className="font-mono text-base font-black text-primary select-all">
                {tempPassword}
              </span>
              <Button
                size="sm"
                onClick={handleCopyPassword}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold text-xs"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 mr-1" />
                ) : (
                  <Copy className="w-3.5 h-3.5 mr-1" />
                )}
                {copied ? "Copied!" : "Copy"}
              </Button>
            </div>

            <p className="text-xs text-muted-foreground">
              Notice: <strong>{t("staff.tempPasswordNotice")}</strong>
            </p>
          </div>
          <DialogFooter>
            <Button
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold"
              onClick={() => setTempPassword(null)}
            >
              I have saved the password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset Password Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => !open && setResetTarget(null)}
        title={t("staff.resetPassword")}
        description={t("staff.resetPasswordConfirm")}
        confirmLabel="Generate New Password"
        variant="destructive"
        isLoading={actionLoading}
        onConfirm={handleResetPassword}
      />

      {/* Deactivate Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onOpenChange={(open) => !open && setDeactivateTarget(null)}
        title="Deactivate Team Member?"
        description="Deactivating this member will immediately revoke their access and terminate any active sessions."
        confirmLabel={t("common.confirm")}
        variant="destructive"
        isLoading={actionLoading}
        onConfirm={handleDeactivate}
      />

      {/* Delete Staff Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Delete ${deleteTarget?.user.full_name || "Staff Member"}?`}
        description="This will permanently remove this staff member from your restaurant. They will lose all access immediately."
        confirmLabel="Delete Staff"
        variant="destructive"
        isLoading={actionLoading}
        onConfirm={handleDeleteStaff}
      />

      {/* Assign Sections & Shift Plan Dialog */}
      <Dialog open={Boolean(assignTarget)} onOpenChange={(open) => !open && setAssignTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Sections & Shift Plan — {assignTarget?.user.full_name || "Staff"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2 text-xs">
              <div className="font-bold text-foreground">Shift Schedule</div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  aria-label="Shift preset"
                  value={shiftForm.shift_name}
                  onChange={(e) => {
                    const val = e.target.value;
                    const presets: Record<string, { start: string; end: string }> = {
                      MORNING: { start: "07:00", end: "15:00" },
                      AFTERNOON: { start: "12:00", end: "20:00" },
                      EVENING: { start: "15:00", end: "23:00" },
                      FULL_DAY: { start: "07:00", end: "23:00" },
                    };
                    const p = presets[val] || { start: "07:00", end: "23:00" };
                    setShiftForm({ shift_name: val, shift_start: p.start, shift_end: p.end });
                  }}
                  className="col-span-3 sm:col-span-1 rounded border border-input bg-card px-2 py-1.5 min-h-[36px]"
                >
                  <option value="MORNING">Morning</option>
                  <option value="AFTERNOON">Afternoon</option>
                  <option value="EVENING">Evening</option>
                  <option value="FULL_DAY">Full Day</option>
                </select>
                <input
                  type="time"
                  aria-label="Shift start time"
                  value={shiftForm.shift_start}
                  onChange={(e) => setShiftForm({ ...shiftForm, shift_start: e.target.value })}
                  className="rounded border border-input bg-card px-2 py-1.5 min-h-[36px]"
                />
                <input
                  type="time"
                  aria-label="Shift end time"
                  value={shiftForm.shift_end}
                  onChange={(e) => setShiftForm({ ...shiftForm, shift_end: e.target.value })}
                  className="rounded border border-input bg-card px-2 py-1.5 min-h-[36px]"
                />
              </div>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {sections.filter((s) => s.is_active !== false).length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No active dining sections found. Create sections under Venue Layout first.
                </p>
              ) : (
                sections
                  .filter((s) => s.is_active !== false)
                  .map((sec) => {
                    const existing = assignments.find(
                      (a) => a.membership === assignTarget?.id && a.section === sec.id
                    );
                    return (
                      <label
                        key={sec.id}
                        className="flex items-center justify-between p-3 rounded-lg border border-border bg-card hover:bg-muted/40 cursor-pointer text-xs"
                      >
                        <span className="font-semibold text-foreground">{sec.name}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(existing)}
                          disabled={actionLoading}
                          onChange={async () => {
                            if (!assignTarget) return;
                            setActionLoading(true);
                            try {
                              if (existing) {
                                await apiClient.delete(`/staff-assignments/${existing.id}/`);
                              } else {
                                await apiClient.post("/staff-assignments/", {
                                  branch: sec.branch,
                                  membership: assignTarget.id,
                                  section: sec.id,
                                  shift_name: shiftForm.shift_name,
                                  shift_start: shiftForm.shift_start,
                                  shift_end: shiftForm.shift_end,
                                });
                              }
                              await fetchStaff();
                            } catch (err: any) {
                              setErrorMessage(mapBackendErrorCode(err));
                            } finally {
                              setActionLoading(false);
                            }
                          }}
                          className="h-4 w-4 accent-[#FF6A00]"
                        />
                      </label>
                    );
                  })
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAssignTarget(null)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
