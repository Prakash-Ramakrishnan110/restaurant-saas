import React, { useCallback, useEffect, useState } from "react";
import { apiClient } from "../../api/client";
import { Card } from "../ui/card";

interface TableRow {
  id: string;
  label: string;
  capacity: number;
  assigned_waiter?: string | null;
}

interface ServiceAreaRow {
  id: string;
  name: string;
  area_type?: string;
  is_active?: boolean;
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
  const [areas, setAreas] = useState<ServiceAreaRow[]>([]);
  const [waiters, setWaiters] = useState<StaffMember[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [tRes, aRes, sRes] = await Promise.all([
        apiClient.get<any>("/tables/"),
        apiClient.get<any>("/service-areas/"),
        apiClient.get<any>("/staff/"),
      ]);
      const tList: TableRow[] = Array.isArray(tRes.data) ? tRes.data : tRes.data?.results || [];
      const aList: ServiceAreaRow[] = Array.isArray(aRes.data) ? aRes.data : aRes.data?.results || [];
      const sList: StaffMember[] = Array.isArray(sRes.data) ? sRes.data : sRes.data?.results || [];
      setTables(tList);
      setAreas(aList.filter((a) => a.is_active !== false));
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

  const handleAssignArea = async (areaId: string, waiterMembershipId: string) => {
    setSavingId(areaId);
    try {
      await apiClient.patch(`/service-areas/${areaId}/`, {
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
        <h3 className="text-base font-bold">Table &amp; Parcel Waiter Allocation</h3>
        <p className="text-xs text-muted-foreground">
          Assign specific tables and parcel/counter areas to each waiter.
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

      {areas.length > 0 && (
        <div className="pt-3 border-t space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Parcel &amp; Counter Areas
          </div>
          <div className="divide-y">
            {areas.map((a) => (
              <div key={a.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-sm">{a.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {a.area_type || "COUNTER"} • Parcel Handover
                  </div>
                </div>
                <select
                  aria-label={`Assign waiter for ${a.name}`}
                  disabled={savingId === a.id}
                  value={a.assigned_waiter || ""}
                  onChange={(e) => handleAssignArea(a.id, e.target.value)}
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
        </div>
      )}
    </Card>
  );
};
