import React, { useEffect, useState } from "react";
import { apiClient } from "../../api/client";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { formatRupees } from "../../utils/currency";
import { Calendar, CheckCircle2, Wallet } from "lucide-react";

interface AttendanceRow {
  membership_id: string;
  name: string;
  role: string;
  status: "PRESENT" | "HALF_DAY" | "ABSENT" | "LEAVE" | null;
  notes: string;
}

interface PayrollRow {
  membership_id: string;
  name: string;
  role: string;
  wage_type: "MONTHLY" | "DAILY";
  monthly_salary_paise: number;
  days_present: number;
  half_days: number;
  absent_days: number;
  leave_days: number;
  base_pay_paise: number;
  advance_deduction_paise: number;
  bonus_paise: number;
  net_pay_paise: number;
  is_paid: boolean;
  paid_at: string | null;
}

export const StaffAttendanceSection: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [staff, setStaff] = useState<AttendanceRow[]>([]);
  const [summary, setSummary] = useState({
    present: 0,
    half_day: 0,
    absent: 0,
    leave: 0,
    unmarked: 0,
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  const loadAttendance = async (d: string) => {
    setLoading(true);
    try {
      const res = await apiClient.get<{
        summary: typeof summary;
        staff: AttendanceRow[];
      }>(`/staff/attendance/?date=${encodeURIComponent(d)}`);
      setStaff(res.data?.staff || []);
      if (res.data?.summary) setSummary(res.data.summary);
    } catch {
      setStaff([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAttendance(date);
  }, [date]);

  const markStatus = async (
    membershipId: string,
    status: "PRESENT" | "HALF_DAY" | "ABSENT" | "LEAVE"
  ) => {
    setSaving(true);
    setNotice("");
    try {
      await apiClient.post("/staff/attendance/", {
        date,
        membership_id: membershipId,
        status,
      });
      await loadAttendance(date);
    } finally {
      setSaving(false);
    }
  };

  const markAllPresent = async () => {
    if (staff.length === 0) return;
    setSaving(true);
    setNotice("");
    try {
      await apiClient.post("/staff/attendance/", {
        date,
        entries: staff.map((s) => ({ membership_id: s.membership_id, status: "PRESENT" })),
      });
      setNotice("Marked all staff Present!");
      await loadAttendance(date);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border border-border">
      <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#FF6A00]" />
            Daily Staff Attendance
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            Present: <strong>{summary.present}</strong> • Half Day:{" "}
            <strong>{summary.half_day}</strong> • Absent: <strong>{summary.absent}</strong> •
            Unmarked: <strong>{summary.unmarked}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-40 h-9 text-xs"
          />
          {canManage && staff.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => void markAllPresent()}
              className="h-9 text-xs font-bold"
            >
              Mark All Present
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {notice && (
          <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            {notice}
          </div>
        )}

        {loading && staff.length === 0 ? (
          <p className="text-xs text-muted-foreground py-6 text-center">Loading attendance...</p>
        ) : staff.length === 0 ? (
          <p className="text-xs text-muted-foreground py-6 text-center">No active staff found.</p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {staff.map((row) => (
              <div
                key={row.membership_id}
                className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-card"
              >
                <div>
                  <p className="text-sm font-bold text-foreground">{row.name}</p>
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase">
                    {row.role}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: "PRESENT", label: "Present", active: "bg-emerald-600 text-white border-emerald-600" },
                      { id: "HALF_DAY", label: "Half Day", active: "bg-amber-500 text-white border-amber-500" },
                      { id: "ABSENT", label: "Absent", active: "bg-rose-600 text-white border-rose-600" },
                      { id: "LEAVE", label: "Leave", active: "bg-sky-600 text-white border-sky-600" },
                    ] as const
                  ).map((btn) => {
                    const isSelected = row.status === btn.id;
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        disabled={!canManage || saving}
                        onClick={() => void markStatus(row.membership_id, btn.id)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition min-h-[34px] ${
                          isSelected
                            ? btn.active
                            : "border-border bg-background text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {btn.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export const StaffPayrollSection: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<PayrollRow[]>([]);
  const [totalNetPaise, setTotalNetPaise] = useState(0);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<
    Record<string, { salary: string; wageType: "MONTHLY" | "DAILY"; advance: string; bonus: string }>
  >({});

  const loadPayroll = async (m: string) => {
    setLoading(true);
    try {
      const res = await apiClient.get<{
        total_net_paise: number;
        payroll: PayrollRow[];
      }>(`/staff/payroll/?month=${encodeURIComponent(m)}`);
      const list = res.data?.payroll || [];
      setRows(list);
      setTotalNetPaise(res.data?.total_net_paise || 0);
      const nextDrafts: typeof draftEdits = {};
      for (const r of list) {
        nextDrafts[r.membership_id] = {
          salary: String(Math.round((r.monthly_salary_paise || 0) / 100)),
          wageType: r.wage_type || "MONTHLY",
          advance: String(Math.round((r.advance_deduction_paise || 0) / 100)),
          bonus: String(Math.round((r.bonus_paise || 0) / 100)),
        };
      }
      setDraftEdits(nextDrafts);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPayroll(month);
  }, [month]);

  const handleSaveRow = async (row: PayrollRow, markPaid: boolean) => {
    const draft = draftEdits[row.membership_id];
    if (!draft) return;
    setSavingId(row.membership_id);
    try {
      await apiClient.post("/staff/payroll/", {
        membership_id: row.membership_id,
        month,
        monthly_salary_paise: Math.max(0, Math.round((Number(draft.salary) || 0) * 100)),
        wage_type: draft.wageType,
        advance_deduction_paise: Math.max(0, Math.round((Number(draft.advance) || 0) * 100)),
        bonus_paise: Math.max(0, Math.round((Number(draft.bonus) || 0) * 100)),
        mark_paid: markPaid,
      });
      await loadPayroll(month);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Card className="border border-border">
      <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#FF6A00]" />
            Monthly Staff Payroll
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            Total Net Payable for {month}:{" "}
            <strong className="text-foreground font-mono">{formatRupees(totalNetPaise)}</strong>
          </p>
        </div>
        <Input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="w-44 h-9 text-xs"
        />
      </CardHeader>
      <CardContent>
        {loading && rows.length === 0 ? (
          <p className="text-xs text-muted-foreground py-6 text-center">Loading payroll...</p>
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground py-6 text-center">No active staff found.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((row) => {
              const draft = draftEdits[row.membership_id] || {
                salary: "0",
                wageType: "MONTHLY" as const,
                advance: "0",
                bonus: "0",
              };
              const isSaving = savingId === row.membership_id;
              return (
                <div
                  key={row.membership_id}
                  className="rounded-xl border border-border bg-card p-3.5 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-foreground">{row.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {row.role} • Present: <strong>{row.days_present}</strong> • Half:{" "}
                        <strong>{row.half_days}</strong> • Absent:{" "}
                        <strong>{row.absent_days}</strong>
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] text-muted-foreground block">Net Payable</span>
                      <span className="text-base font-black font-mono text-foreground">
                        {formatRupees(row.net_pay_paise)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        Salary Type
                      </label>
                      <select
                        disabled={!canManage}
                        value={draft.wageType}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [row.membership_id]: {
                              ...draft,
                              wageType: e.target.value as "MONTHLY" | "DAILY",
                            },
                          }))
                        }
                        className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="MONTHLY">Monthly (₹)</option>
                        <option value="DAILY">Per Day (₹)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        Salary (₹)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        disabled={!canManage}
                        value={draft.salary}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [row.membership_id]: { ...draft, salary: e.target.value },
                          }))
                        }
                        className="h-9 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        Advance / Deduct (₹)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        disabled={!canManage}
                        value={draft.advance}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [row.membership_id]: { ...draft, advance: e.target.value },
                          }))
                        }
                        className="h-9 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        Bonus (₹)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        disabled={!canManage}
                        value={draft.bonus}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [row.membership_id]: { ...draft, bonus: e.target.value },
                          }))
                        }
                        className="h-9 text-xs font-mono"
                      />
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isSaving}
                        onClick={() => void handleSaveRow(row, row.is_paid)}
                        className="h-8 text-xs font-semibold"
                      >
                        Save Salary
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSaving}
                        onClick={() => void handleSaveRow(row, !row.is_paid)}
                        className={`h-8 text-xs font-bold ${
                          row.is_paid
                            ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                            : "bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B]"
                        }`}
                      >
                        {row.is_paid ? "✓ Paid (Undo)" : "Mark Paid"}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
