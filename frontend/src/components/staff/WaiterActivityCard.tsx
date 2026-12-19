import React, { useEffect, useState } from "react";
import { apiClient } from "../../api/client";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { formatRupees } from "../../utils/currency";
import { RefreshCw, Users, Utensils } from "lucide-react";

interface WaiterActiveTable {
  session_id: string;
  table_label: string;
  guest_count: number;
  opened_at: string | null;
}

interface WaiterActivityRow {
  membership_id: string;
  name: string;
  role: string;
  active_tables_count: number;
  active_tables: WaiterActiveTable[];
  today_orders_count: number;
  today_sales_paise: number;
}

export const WaiterActivityCard: React.FC = () => {
  const [waiters, setWaiters] = useState<WaiterActivityRow[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchActivity = async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<{ waiters?: WaiterActivityRow[] }>(
        "/orders/waiter-activity/"
      );
      setWaiters(res.data?.waiters || []);
    } catch {
      setWaiters([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchActivity();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchActivity();
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <Card className="border border-border">
      <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Users className="w-4 h-4 text-[#FF6A00]" />
            Live Waiter Table Tracker
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">
            See how many tables each waiter is handling right now and today&apos;s served orders.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void fetchActivity()}
          disabled={loading}
          className="h-8 text-xs gap-1"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {loading && waiters.length === 0 ? (
          <p className="text-xs text-muted-foreground py-4 text-center">
            Loading waiter activity...
          </p>
        ) : waiters.length === 0 ? (
          <p className="text-xs text-muted-foreground py-4 text-center">
            No active waiter table activity yet today.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {waiters.map((w) => (
              <div
                key={w.membership_id}
                className={`rounded-xl border p-3.5 space-y-2 ${
                  w.active_tables_count > 0
                    ? "border-[#FF6A00]/40 bg-[#FF6A00]/5"
                    : "border-border bg-card"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-foreground truncate">{w.name}</p>
                    <span className="text-[11px] font-semibold text-muted-foreground uppercase">
                      {w.role}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0 ${
                      w.active_tables_count > 0
                        ? "bg-[#FF6A00] text-[#0B1F3B]"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {w.active_tables_count} {w.active_tables_count === 1 ? "Table" : "Tables"}{" "}
                    Working
                  </span>
                </div>

                {w.active_tables.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {w.active_tables.map((tbl) => (
                      <span
                        key={tbl.session_id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-background border border-border text-[11px] font-bold text-foreground"
                      >
                        <Utensils className="w-3 h-3 text-[#FF6A00]" />
                        {tbl.table_label}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">No active tables right now</p>
                )}

                <div className="pt-2 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    Today: <strong className="text-foreground">{w.today_orders_count}</strong>{" "}
                    orders
                  </span>
                  <span className="font-mono font-bold text-foreground">
                    {formatRupees(w.today_sales_paise)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
