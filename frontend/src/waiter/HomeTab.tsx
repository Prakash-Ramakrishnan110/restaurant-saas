import React from "react";
import { useTranslation } from "react-i18next";
import {
  LayoutGrid,
  UtensilsCrossed,
  ClipboardList,
  CheckCircle2,
  Bell,
  BookOpen,
  Clock,
} from "lucide-react";
import { SectionTitle, StatCard, EmptyState } from "./bits";
import { clockTime, orderStatusMeta, tableStatusMeta } from "./utils";
import type { Order, ServiceRequest, WaiterTable } from "./types";

export interface HomeTabProps {
  tables: WaiterTable[];
  activeOrders: Order[];
  readyOrders: Order[];
  pendingRequests: ServiceRequest[];
  staffName: string;
  onNavigate: (tab: "tables" | "orders" | "requests" | "more", sub?: string) => void;
  onPushScreen?: (screen: Omit<import("./types").Screen, "id">) => void;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  tables,
  activeOrders,
  readyOrders,
  pendingRequests,
  staffName,
  onNavigate,
  onPushScreen: _onPushScreen,
}) => {
  const { t } = useTranslation();

  const available = tables.filter(
    (tb) => tableStatusMeta(tb.status).label === "Available"
  ).length;
  const occupied = tables.filter(
    (tb) => tableStatusMeta(tb.status).label === "Occupied"
  ).length;

  const recentActivity = [...activeOrders]
    .sort((a, b) =>
      String(b.placed_at || b.created_at || "").localeCompare(
        String(a.placed_at || a.created_at || "")
      )
    )
    .slice(0, 5);

  const quickActions = [
    {
      key: "tables",
      label: t("waiter.home.openTables"),
      icon: LayoutGrid,
      onClick: () => onNavigate("tables"),
      primary: true,
    },
    {
      key: "new",
      label: t("waiter.home.newOrder"),
      icon: UtensilsCrossed,
      onClick: () => onNavigate("orders", "new"),
      primary: true,
    },
    {
      key: "live",
      label: `${t("waiter.home.liveOrders")} (${activeOrders.length})`,
      icon: ClipboardList,
      onClick: () => onNavigate("orders", "live"),
    },
    {
      key: "ready",
      label: `${t("waiter.home.readyServe")} (${readyOrders.length})`,
      icon: CheckCircle2,
      onClick: () => onNavigate("orders", "ready"),
    },
    {
      key: "requests",
      label: `${t("waiter.home.guestRequests")} (${pendingRequests.length})`,
      icon: Bell,
      onClick: () => onNavigate("requests"),
    },
    {
      key: "menu",
      label: t("waiter.home.menu"),
      icon: BookOpen,
      onClick: () => onNavigate("orders", "new"),
    },
  ];

  return (
    <div className="space-y-5 p-4 pb-24">
      <div>
        <h1 className="text-lg font-extrabold text-slate-900">
          {t("waiter.home.greeting")}, {staffName.split(" ")[0]}
        </h1>
        <p className="text-xs text-slate-500">{new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" })}</p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <StatCard label={t("waiter.home.totalTables")} value={tables.length} icon={<LayoutGrid className="h-4 w-4" />} />
        <StatCard
          label={t("waiter.home.availableTables")}
          value={available}
          sub={`${occupied} ${t("waiter.tables.occupied").toLowerCase()}`}
          accent="text-emerald-600"
          icon={<LayoutGrid className="h-4 w-4" />}
          onClick={() => onNavigate("tables")}
        />
        <StatCard
          label={t("waiter.home.occupiedTables")}
          value={occupied}
          accent="text-orange-500"
          onClick={() => onNavigate("tables")}
        />
        <StatCard
          label={t("waiter.home.activeOrders")}
          value={activeOrders.length}
          accent="text-sky-600"
          onClick={() => onNavigate("orders", "live")}
        />
        <StatCard
          label={t("waiter.home.readyToServe")}
          value={readyOrders.length}
          accent="text-emerald-600"
          onClick={() => onNavigate("orders", "ready")}
        />
        <StatCard
          label={t("waiter.home.pendingRequests")}
          value={pendingRequests.length}
          accent="text-orange-600"
          onClick={() => onNavigate("requests")}
        />
      </div>

      {/* Quick actions */}
      <div>
        <SectionTitle>{t("waiter.home.quickActions")}</SectionTitle>
        <div className="grid grid-cols-3 gap-2">
          {quickActions.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.key}
                type="button"
                onClick={a.onClick}
                className={`flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-3.5 text-center transition active:scale-[0.97] ${
                  a.primary
                    ? "border-orange-200 bg-orange-50 text-orange-700"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                <Icon className={`h-5 w-5 ${a.primary ? "text-orange-500" : "text-slate-500"}`} />
                <span className="text-[11px] font-bold leading-tight">{a.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Recent activity */}
      <div>
        <SectionTitle>{t("waiter.home.recentActivity")}</SectionTitle>
        {recentActivity.length === 0 && pendingRequests.length === 0 ? (
          <EmptyState
            icon={<Clock className="h-8 w-8" />}
            title={t("waiter.home.noActivity")}
          />
        ) : (
          <div className="space-y-2">
            {recentActivity.map((o) => {
              const meta = orderStatusMeta(o.status);
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => onNavigate("orders", "live")}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left shadow-sm transition active:scale-[0.99]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-slate-900">
                        #{o.order_number || o.id.slice(0, 6)}
                      </span>
                      <span className="truncate text-[11px] text-slate-500">
                        {o.token_number ? `Token #${o.token_number}` : o.table_label || t("waiter.common.table")}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] font-semibold text-slate-400">
                      {clockTime(o.placed_at || o.created_at)}
                    </div>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}>
                    {meta.label}
                  </span>
                </button>
              );
            })}
            {pendingRequests.slice(0, 3).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onNavigate("requests")}
                className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-left"
              >
                <div className="min-w-0">
                  <span className="text-xs font-extrabold text-slate-900">{r.table_label}</span>
                  <span className="ml-2 text-[11px] font-semibold text-amber-700">
                    {t(`waiter.requests.${r.request_type}`, { defaultValue: r.request_type })}
                  </span>
                </div>
                <span className="text-[10px] font-bold text-amber-600">
                  {clockTime(r.created_at)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
