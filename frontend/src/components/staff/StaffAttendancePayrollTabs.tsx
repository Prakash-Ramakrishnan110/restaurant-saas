import React, { useEffect, useState } from "react";
import { apiClient } from "../../api/client";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { formatRupees } from "../../utils/currency";
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Trash2,
  Wallet,
} from "lucide-react";

interface AttendanceRow {
  membership_id: string;
  name: string;
  role: string;
  status: "PRESENT" | "HALF_DAY" | "ABSENT" | "LEAVE" | null;
  notes: string;
}

interface AttendanceHistoryRow {
  membership_id: string;
  name: string;
  role: string;
  days: Record<string, "PRESENT" | "HALF_DAY" | "ABSENT" | "LEAVE">;
  present: number;
  half_day: number;
  absent: number;
  leave: number;
}

interface StaffAdvanceEntry {
  id: string;
  date: string;
  amount_paise: number;
  note: string;
}

interface PayrollRow {
  membership_id: string;
  name: string;
  role: string;
  wage_type: "MONTHLY" | "WEEKLY" | "DAILY";
  monthly_salary_paise: number;
  days_present: number;
  half_days: number;
  absent_days: number;
  leave_days: number;
  base_pay_paise: number;
  advance_deduction_paise: number;
  advances?: StaffAdvanceEntry[];
  overtime_paise?: number;
  bonus_paise: number;
  net_pay_paise: number;
  is_paid: boolean;
  payment_method?: "CASH" | "UPI" | "BANK";
  paid_at: string | null;
}

function downloadCsvFile(filename: string, rows: Array<Array<string | number>>) {
  const csvContent = rows
    .map((row) =>
      row
        .map((cell) => {
          const text = String(cell ?? "");
          return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(",")
    )
    .join("\n");
  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T12:00:00`);
  dt.setDate(dt.getDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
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

  // Monthly Attendance History Register
  const [historyMonth, setHistoryMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [historyDays, setHistoryDays] = useState(31);
  const [historyRows, setHistoryRows] = useState<AttendanceHistoryRow[]>([]);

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

  const loadHistory = async (m: string) => {
    try {
      const res = await apiClient.get<{
        days_in_month: number;
        staff: AttendanceHistoryRow[];
      }>(`/staff/attendance/history/?month=${encodeURIComponent(m)}`);
      setHistoryDays(res.data?.days_in_month || 31);
      setHistoryRows(res.data?.staff || []);
    } catch {
      setHistoryRows([]);
    }
  };

  useEffect(() => {
    void loadAttendance(date);
    const m = date.slice(0, 7);
    if (m !== historyMonth) setHistoryMonth(m);
  }, [date, historyMonth]);

  useEffect(() => {
    void loadHistory(historyMonth);
  }, [historyMonth]);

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
      await Promise.all([loadAttendance(date), loadHistory(historyMonth)]);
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
      await Promise.all([loadAttendance(date), loadHistory(historyMonth)]);
    } finally {
      setSaving(false);
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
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
          <div className="flex items-center gap-1.5 flex-wrap">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setDate((d) => shiftIsoDate(d, -1))}
              className="h-9 px-2.5 text-xs font-semibold"
              title="Previous Day"
            >
              <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
              Prev Day
            </Button>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-36 h-9 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={date >= todayStr}
              onClick={() => setDate((d) => shiftIsoDate(d, 1))}
              className="h-9 px-2.5 text-xs font-semibold"
              title="Next Day"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
            </Button>
            {date !== todayStr && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDate(todayStr)}
                className="h-9 text-xs font-bold text-[#FF6A00]"
              >
                Today
              </Button>
            )}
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
                        {
                          id: "PRESENT",
                          label: "Present",
                          active: "bg-emerald-600 text-white border-emerald-600",
                        },
                        {
                          id: "HALF_DAY",
                          label: "Half Day",
                          active: "bg-amber-500 text-white border-amber-500",
                        },
                        {
                          id: "ABSENT",
                          label: "Absent",
                          active: "bg-rose-600 text-white border-rose-600",
                        },
                        {
                          id: "LEAVE",
                          label: "Leave",
                          active: "bg-sky-600 text-white border-sky-600",
                        },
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

      {/* Monthly Attendance History Register */}
      <Card className="border border-border">
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-bold">
              Monthly Attendance History ({historyMonth})
            </CardTitle>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              P = Present • H = Half Day • A = Absent • L = Leave
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Input
              type="month"
              value={historyMonth}
              onChange={(e) => setHistoryMonth(e.target.value)}
              className="w-40 h-9 text-xs"
            />
            {historyRows.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const dayNums = Array.from({ length: historyDays }, (_, i) => i + 1);
                  const header = [
                    "Staff",
                    "Role",
                    "Present",
                    "Half Day",
                    "Absent",
                    "Leave",
                    ...dayNums,
                  ];
                  const csvRows = historyRows.map((r) => [
                    r.name,
                    r.role,
                    r.present,
                    r.half_day,
                    r.absent,
                    r.leave,
                    ...dayNums.map((d) => {
                      const st = r.days[String(d)];
                      return st === "PRESENT"
                        ? "P"
                        : st === "HALF_DAY"
                          ? "H"
                          : st === "ABSENT"
                            ? "A"
                            : st === "LEAVE"
                              ? "L"
                              : "-";
                    }),
                  ]);
                  downloadCsvFile(`attendance-${historyMonth}.csv`, [header, ...csvRows]);
                }}
                className="h-9 text-xs font-semibold gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-muted/40 border-b border-border text-muted-foreground">
                  <th className="p-2 text-left sticky left-0 bg-muted/40 min-w-[120px]">Staff</th>
                  <th className="p-2 text-center">P</th>
                  <th className="p-2 text-center">H</th>
                  <th className="p-2 text-center">A</th>
                  {Array.from({ length: historyDays }, (_, i) => i + 1).map((day) => (
                    <th key={day} className="p-1.5 text-center min-w-[26px]">
                      {day}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {historyRows.map((row) => (
                  <tr key={row.membership_id} className="hover:bg-muted/10">
                    <td className="p-2 font-bold text-foreground sticky left-0 bg-card">
                      {row.name}
                    </td>
                    <td className="p-2 text-center font-bold text-emerald-700">{row.present}</td>
                    <td className="p-2 text-center font-bold text-amber-600">{row.half_day}</td>
                    <td className="p-2 text-center font-bold text-rose-600">{row.absent}</td>
                    {Array.from({ length: historyDays }, (_, i) => i + 1).map((day) => {
                      const st = row.days[String(day)];
                      const badge =
                        st === "PRESENT"
                          ? { ch: "P", cls: "bg-emerald-100 text-emerald-800" }
                          : st === "HALF_DAY"
                            ? { ch: "H", cls: "bg-amber-100 text-amber-800" }
                            : st === "ABSENT"
                              ? { ch: "A", cls: "bg-rose-100 text-rose-800" }
                              : st === "LEAVE"
                                ? { ch: "L", cls: "bg-sky-100 text-sky-800" }
                                : null;
                      return (
                        <td key={day} className="p-1 text-center">
                          {badge ? (
                            <span
                              className={`inline-block w-5 h-5 leading-5 rounded font-bold text-[10px] ${badge.cls}`}
                            >
                              {badge.ch}
                            </span>
                          ) : (
                            <span className="text-muted-foreground/40">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export const StaffPayrollSection: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<PayrollRow[]>([]);
  const [totalNetPaise, setTotalNetPaise] = useState(0);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<
    Record<
      string,
      {
        salary: string;
        wageType: "MONTHLY" | "WEEKLY" | "DAILY";
        advance: string;
        overtime: string;
        bonus: string;
        paymentMethod: "CASH" | "UPI" | "BANK";
      }
    >
  >({});
  const [advanceOpenFor, setAdvanceOpenFor] = useState<string | null>(null);
  const [advDate, setAdvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [advAmount, setAdvAmount] = useState("");
  const [advNote, setAdvNote] = useState("");
  const [advSaving, setAdvSaving] = useState(false);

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
          overtime: String(Math.round((r.overtime_paise || 0) / 100)),
          bonus: String(Math.round((r.bonus_paise || 0) / 100)),
          paymentMethod: r.payment_method || "CASH",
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
        overtime_paise: Math.max(0, Math.round((Number(draft.overtime) || 0) * 100)),
        bonus_paise: Math.max(0, Math.round((Number(draft.bonus) || 0) * 100)),
        payment_method: draft.paymentMethod,
        mark_paid: markPaid,
      });
      await loadPayroll(month);
    } finally {
      setSavingId(null);
    }
  };

  const handleGiveAdvance = async (membershipId: string) => {
    const amountPaise = Math.max(0, Math.round((Number(advAmount) || 0) * 100));
    if (amountPaise <= 0) return;
    setAdvSaving(true);
    try {
      await apiClient.post("/staff/advances/", {
        membership_id: membershipId,
        date: advDate,
        amount_paise: amountPaise,
        note: advNote.trim(),
      });
      setAdvanceOpenFor(null);
      setAdvAmount("");
      setAdvNote("");
      await loadPayroll(month);
    } finally {
      setAdvSaving(false);
    }
  };

  const handleDeleteAdvance = async (advanceId: string) => {
    setAdvSaving(true);
    try {
      await apiClient.delete(`/staff/advances/${advanceId}/`);
      await loadPayroll(month);
    } finally {
      setAdvSaving(false);
    }
  };

  return (
    <Card className="border border-border">
      <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#FF6A00]" />
            Monthly Staff Salary (Payroll)
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            1) Set Salary (Monthly or Daily Wage) → 2) Log any Date-Wise Advances / Bonus → 3) Click{" "}
            <strong>Save Salary</strong> or <strong>Mark Paid</strong> (auto-added to Expenses).
            Total Net Payable:{" "}
            <strong className="text-foreground font-mono">{formatRupees(totalNetPaise)}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="w-40 h-9 text-xs"
          />
          {rows.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const header = [
                  "Staff",
                  "Role",
                  "Pay Type",
                  "Base Rate (INR)",
                  "Present",
                  "Half Day",
                  "Absent",
                  "Earned Pay (INR)",
                  "Advances (INR)",
                  "Overtime (INR)",
                  "Bonus (INR)",
                  "Net Payable (INR)",
                  "Payment Mode",
                  "Status",
                ];
                const csvRows = rows.map((r) => [
                  r.name,
                  r.role,
                  r.wage_type,
                  (r.monthly_salary_paise / 100).toFixed(2),
                  r.days_present,
                  r.half_days,
                  r.absent_days,
                  (r.base_pay_paise / 100).toFixed(2),
                  (r.advance_deduction_paise / 100).toFixed(2),
                  ((r.overtime_paise || 0) / 100).toFixed(2),
                  (r.bonus_paise / 100).toFixed(2),
                  (r.net_pay_paise / 100).toFixed(2),
                  r.payment_method || "CASH",
                  r.is_paid ? "PAID" : "UNPAID",
                ]);
                downloadCsvFile(`payroll-${month}.csv`, [header, ...csvRows]);
              }}
              className="h-9 text-xs font-semibold gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              Export Salary CSV
            </Button>
          )}
        </div>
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
                overtime: "0",
                bonus: "0",
                paymentMethod: "CASH" as const,
              };
              const isSaving = savingId === row.membership_id;
              const draftSalaryPaise = Math.max(0, Math.round((Number(draft.salary) || 0) * 100));
              const draftAdvPaise = Math.max(0, Math.round((Number(draft.advance) || 0) * 100));
              const draftOvertimePaise = Math.max(
                0,
                Math.round((Number(draft.overtime) || 0) * 100)
              );
              const draftBonusPaise = Math.max(0, Math.round((Number(draft.bonus) || 0) * 100));
              const effDays = row.days_present + 0.5 * row.half_days;
              const liveBasePaise =
                draft.wageType === "DAILY"
                  ? Math.round(effDays * draftSalaryPaise)
                  : draft.wageType === "WEEKLY"
                    ? effDays > 0
                      ? Math.round(effDays * (draftSalaryPaise / 7))
                      : draftSalaryPaise
                    : draftSalaryPaise === row.monthly_salary_paise
                      ? row.base_pay_paise
                      : draftSalaryPaise;
              const liveNetPaise = Math.max(
                0,
                liveBasePaise + draftOvertimePaise + draftBonusPaise - draftAdvPaise
              );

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
                      <span className="text-[11px] text-muted-foreground block">
                        Net Payable ({draft.wageType === "DAILY" ? `${effDays} days` : "Monthly"})
                      </span>
                      <span className="text-base font-black font-mono text-foreground">
                        {formatRupees(liveNetPaise)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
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
                              wageType: e.target.value as "MONTHLY" | "WEEKLY" | "DAILY",
                            },
                          }))
                        }
                        className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="MONTHLY">Monthly (₹)</option>
                        <option value="WEEKLY">Weekly (₹/wk)</option>
                        <option value="DAILY">Per Day (₹)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        {draft.wageType === "DAILY"
                          ? "Daily Wage (₹)"
                          : draft.wageType === "WEEKLY"
                            ? "Weekly Pay (₹)"
                            : "Monthly Salary (₹)"}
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
                        Overtime (₹)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        disabled={!canManage}
                        value={draft.overtime}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [row.membership_id]: { ...draft, overtime: e.target.value },
                          }))
                        }
                        className="h-9 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        Advance Given (₹)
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
                    <div>
                      <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        Pay Mode
                      </label>
                      <select
                        disabled={!canManage}
                        value={draft.paymentMethod}
                        onChange={(e) =>
                          setDraftEdits((prev) => ({
                            ...prev,
                            [row.membership_id]: {
                              ...draft,
                              paymentMethod: e.target.value as "CASH" | "UPI" | "BANK",
                            },
                          }))
                        }
                        className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="CASH">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="BANK">Bank Transfer</option>
                      </select>
                    </div>
                  </div>

                  {/* Date-wise Advance Log */}
                  <div className="pt-1 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        Date-Wise Advances ({row.advances?.length || 0})
                      </span>
                      {canManage && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setAdvanceOpenFor(
                              advanceOpenFor === row.membership_id ? null : row.membership_id
                            );
                            setAdvDate(new Date().toISOString().slice(0, 10));
                            setAdvAmount("");
                            setAdvNote("");
                          }}
                          className="h-7 px-2.5 text-[11px] font-bold gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          Give Advance
                        </Button>
                      )}
                    </div>

                    {advanceOpenFor === row.membership_id && (
                      <div className="p-2.5 rounded-lg border border-[#FF6A00]/30 bg-[#FF6A00]/5 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                        <div>
                          <label className="text-[10px] font-semibold text-muted-foreground block mb-1">
                            Date
                          </label>
                          <Input
                            type="date"
                            value={advDate}
                            onChange={(e) => setAdvDate(e.target.value)}
                            className="h-8 text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-muted-foreground block mb-1">
                            Amount (₹)
                          </label>
                          <Input
                            type="number"
                            min={1}
                            value={advAmount}
                            onChange={(e) => setAdvAmount(e.target.value)}
                            placeholder="e.g. 500"
                            className="h-8 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-muted-foreground block mb-1">
                            Note (Optional)
                          </label>
                          <Input
                            value={advNote}
                            onChange={(e) => setAdvNote(e.target.value)}
                            placeholder="e.g. Cash advance"
                            className="h-8 text-xs"
                          />
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          disabled={advSaving || !advAmount || Number(advAmount) <= 0}
                          onClick={() => void handleGiveAdvance(row.membership_id)}
                          className="h-8 text-xs font-bold bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B]"
                        >
                          {advSaving ? "Saving..." : "Save Advance"}
                        </Button>
                      </div>
                    )}

                    {row.advances && row.advances.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {row.advances.map((adv) => (
                          <span
                            key={adv.id}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-muted/50 border border-border text-[11px]"
                          >
                            <span className="font-semibold text-muted-foreground">{adv.date}:</span>
                            <span className="font-mono font-bold text-foreground">
                              {formatRupees(adv.amount_paise)}
                            </span>
                            {adv.note && (
                              <span className="text-muted-foreground">({adv.note})</span>
                            )}
                            {canManage && (
                              <button
                                type="button"
                                disabled={advSaving}
                                onClick={() => void handleDeleteAdvance(adv.id)}
                                className="text-destructive hover:opacity-80 ml-0.5"
                                title="Delete advance"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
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
