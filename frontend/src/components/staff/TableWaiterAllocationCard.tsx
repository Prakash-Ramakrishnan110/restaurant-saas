import React, { useCallback, useEffect, useState } from "react";
import { apiClient } from "../../api/client";
import { Card } from "../ui/card";

interface TableRow {
  id: string;
  label: string;
  capacity: number;
  assigned_waiter?: string | null;
}

interface StaffMember {
  id: string;
  role: string;
  is_active: boolean;
  user?: { full_name?: string; email?: string };
}

export const TableWaiterAllocationCard: React.FC = () => {
  const [tables, setTables] = useState<TableRow[]>([]);
  const [waiters, setWaiters] = useState<StaffMember[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [tRes, sRes] = await Promise.all([
        apiClient.get<any>("/tables/"),
        apiClient.get<any>("/staff/"),
      ]);
      const tList: TableRow[] = Array.isArray(tRes.data) ? tRes.data : tRes.data?.results || [];
      const sList: StaffMember[] = Array.isArray(sRes.data) ? sRes.data : sRes.data?.results || [];
      setTables(tList);
      setWaiters(sList.filter((m) => m.is_active && m.role === "WAITER"));
    } catch {
      // ignore transient fetch errors
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAssign = async (tableId: string, waiterMembershipId: string) => {
    setSavingId(tableId);
    try {
      await apiClient.patch(`/tables/${tableId}/`, {
        assigned_waiter: waiterMembershipId || null,
      });
      await load();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div>
        <h3 className="text-base font-bold">Table-Wise Waiter Allocation</h3>
        <p className="text-xs text-muted-foreground">
          Assign specific tables to each waiter (including QR orders for those tables).
        </p>
      </div>
      {tables.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tables configured yet.</p>
      ) : (
        <div className="divide-y">
          {tables.map((t) => (
            <div key={t.id} className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="font-semibold text-sm">{t.label}</div>
                <div className="text-xs text-muted-foreground">{t.capacity} Seats</div>
              </div>
              <select
                aria-label={`Assign waiter for ${t.label}`}
                disabled={savingId === t.id}
                value={t.assigned_waiter || ""}
                onChange={(e) => handleAssign(t.id, e.target.value)}
                className="h-9 px-3 rounded-lg border bg-card text-sm font-medium"
              >
                <option value="">All Waiters (Unassigned)</option>
                {waiters.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.user?.full_name || w.user?.email || w.id}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};
