import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Search,
  Users,
  Clock,
  ArrowRightLeft,
  Armchair,
  CheckCircle2,
  Minus,
  Plus,
} from "lucide-react";
import { apiClient, extractApiErrorMessage } from "../api/client";
import { Sheet, EmptyState, Pill } from "./bits";
import { tableStatusMeta, timeAgo } from "./utils";
import type { WaiterTable, WaiterSession } from "./types";

interface TablesTabProps {
  tables: WaiterTable[];
  sessions: WaiterSession[];
  selectedTableId: string | null;
  onSelectTable: (table: WaiterTable) => void;
  onChanged: () => void;
  showToast: (msg: string) => void;
  onPushScreen?: (screen: Omit<import("./types").Screen, "id">) => void;
}

const STATUS_FILTERS = ["ALL", "AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING"] as const;

export const TablesTab: React.FC<TablesTabProps> = ({
  tables,
  sessions,
  selectedTableId,
  onSelectTable,
  onChanged,
  showToast,
  onPushScreen: _onPushScreen,
}) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [zone, setZone] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [seatTarget, setSeatTarget] = useState<WaiterTable | null>(null);
  const [guestCount, setGuestCount] = useState(2);
  const [seating, setSeating] = useState(false);
  const [moveTarget, setMoveTarget] = useState<WaiterTable | null>(null);
  const [moving, setMoving] = useState(false);
  const [closing, setClosing] = useState(false);

  const zones = useMemo(() => {
    const set = new Set<string>();
    tables.forEach((tb) => {
      const z = tb.area_name || tb.section_name;
      if (z) set.add(z);
    });
    return Array.from(set).sort();
  }, [tables]);

  const sessionFor = (tb: WaiterTable) =>
    sessions.find((s) => {
      const tid = typeof s.table === "object" ? s.table?.id : s.table;
      return tid === tb.id && s.status === "OPEN";
    });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tables.filter((tb) => {
      const meta = tableStatusMeta(tb.status);
      const matchesZone = zone === "ALL" || (tb.area_name || tb.section_name) === zone;
      const matchesStatus = statusFilter === "ALL" || meta.label.toUpperCase() === statusFilter;
      const matchesSearch =
        !q ||
        tb.label.toLowerCase().includes(q) ||
        (tb.area_name || "").toLowerCase().includes(q) ||
        (tb.section_name || "").toLowerCase().includes(q);
      return matchesZone && matchesStatus && matchesSearch;
    });
  }, [tables, search, zone, statusFilter]);

  const freeTables = useMemo(
    () => tables.filter((tb) => tableStatusMeta(tb.status).label === "Available"),
    [tables]
  );

  const handleCardTap = (tb: WaiterTable) => {
    const meta = tableStatusMeta(tb.status);
    if (meta.label === "Available") {
      setSeatTarget(tb);
      setGuestCount(Math.min(20, Math.max(1, tb.capacity || 2)));
    } else {
      onSelectTable(tb);
    }
  };

  const confirmSeat = async () => {
    if (!seatTarget) return;
    setSeating(true);
    try {
      await apiClient.post("/table-sessions/open/", {
        table_id: seatTarget.id,
        guest_count: guestCount,
      });
      setSeatTarget(null);
      showToast(`${t("waiter.tables.openTable")}: ${seatTarget.label}`);
      onChanged();
    } catch (err) {
      showToast(extractApiErrorMessage(err, t("waiter.common.error")));
    } finally {
      setSeating(false);
    }
  };

  const confirmClose = async () => {
    const session = moveTarget ? sessionFor(moveTarget) : null;
    if (!session || !moveTarget) return;
    setClosing(true);
    try {
      await apiClient.post(`/table-sessions/${session.id}/close/`);
      setMoveTarget(null);
      showToast(`${moveTarget.label} · ${t("waiter.tables.sessionClosed", { defaultValue: "Session closed" })}`);
      onChanged();
    } catch (err) {
      showToast(extractApiErrorMessage(err, t("waiter.common.error")));
    } finally {
      setClosing(false);
    }
  };

  const confirmMove = async (target: WaiterTable) => {
    const session = moveTarget ? sessionFor(moveTarget) : null;
    if (!session || !moveTarget) return;
    setMoving(true);
    try {
      await apiClient.post(`/table-sessions/${session.id}/transfer/`, {
        new_table_id: target.id,
      });
      setMoveTarget(null);
      showToast(`${moveTarget.label} → ${target.label}`);
      onChanged();
    } catch (err) {
      showToast(extractApiErrorMessage(err, t("waiter.common.error")));
    } finally {
      setMoving(false);
    }
  };

  return (
    <div className="space-y-3 p-4 pb-24">
      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("waiter.tables.search")}
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
        />
      </div>

      {/* Zone / section filter */}
      {zones.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {["ALL", ...zones].map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => setZone(z)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                zone === z
                  ? "border-[#0B1F3A] bg-[#0B1F3A] text-white"
                  : "border-slate-200 bg-white text-slate-600"
              }`}
            >
              {z === "ALL" ? t("waiter.tables.allZones") : z}
            </button>
          ))}
        </div>
      )}

      {/* Status filter */}
      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {STATUS_FILTERS.map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
              statusFilter === st
                ? "border-orange-500 bg-orange-500 text-white"
                : "border-slate-200 bg-white text-slate-600"
            }`}
          >
            {st === "ALL" ? t("waiter.tables.all") : t(`waiter.tables.${st.toLowerCase()}`)}
          </button>
        ))}
      </div>

      {/* Table grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Armchair className="h-8 w-8" />}
          title={tables.length === 0 ? t("waiter.tables.noTablesAtAll") : t("waiter.tables.noTables")}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {filtered.map((tb) => {
            const meta = tableStatusMeta(tb.status);
            const sess = sessionFor(tb);
            const guestCount = tb.guest_count ?? sess?.guest_count ?? null;
            const occupiedSince = tb.occupied_since ?? sess?.opened_at ?? null;
            const readyCount = tb.ready_orders_count ?? 0;
            const isSelected = selectedTableId === tb.id;
            return (
              <button
                key={tb.id}
                type="button"
                onClick={() => handleCardTap(tb)}
                className={`relative rounded-2xl border bg-white p-3 text-left shadow-sm transition active:scale-[0.98] ${
                  isSelected ? "border-orange-500 ring-2 ring-orange-100" : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <span className="text-base font-extrabold text-slate-900">{tb.label}</span>
                  <Pill className={meta.chip}>
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                    {t(`waiter.tables.${meta.label.toLowerCase()}`, { defaultValue: meta.label })}
                  </Pill>
                </div>
                <div className="mt-2 space-y-1 text-[11px] font-semibold text-slate-500">
                  <div className="flex items-center justify-between">
                    <span className="truncate">{tb.area_name || tb.section_name || "—"}</span>
                    {guestCount != null && (
                      <span className="flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {guestCount}
                      </span>
                    )}
                  </div>
                  {occupiedSince && (
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {timeAgo(occupiedSince)}
                      </span>
                      {readyCount > 0 && (
                        <span className="flex items-center gap-0.5 text-emerald-600">
                          <CheckCircle2 className="h-3 w-3" />
                          {readyCount}
                        </span>
                      )}
                    </div>
                  )}
                  {sess?.session_code && (
                    <div className="truncate text-[10px] text-slate-400">
                      {t("waiter.tables.sessionCode")}: {sess.session_code}
                    </div>
                  )}
                </div>
                {meta.label === "Occupied" && sess && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMoveTarget(tb);
                    }}
                    className="absolute bottom-2 right-2 rounded-lg bg-slate-100 p-1.5 text-slate-500 transition hover:bg-slate-200"
                    aria-label={t("waiter.tables.moveTable")}
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                  </button>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Seat guests sheet */}
      <Sheet
        open={!!seatTarget}
        onClose={() => setSeatTarget(null)}
        title={seatTarget ? `${t("waiter.tables.openTable")} · ${seatTarget.label}` : ""}
      >
        <div className="space-y-4">
          <div>
            <div className="mb-2 text-xs font-bold text-slate-500">
              {t("waiter.tables.guestsLabel")}
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-2">
              <button
                type="button"
                onClick={() => setGuestCount((g) => Math.max(1, g - 1))}
                className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0B1F3A] text-white"
                aria-label="Decrease guests"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="text-lg font-extrabold text-slate-900">{guestCount}</span>
              <button
                type="button"
                onClick={() => setGuestCount((g) => Math.min(20, g + 1))}
                className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F47700] text-white"
                aria-label="Increase guests"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
          <button
            type="button"
            disabled={seating}
            onClick={confirmSeat}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 text-sm font-extrabold text-white transition active:bg-emerald-700 disabled:opacity-60"
          >
            {seating ? t("waiter.order.sending") : t("waiter.tables.startOrder")}
          </button>
        </div>
      </Sheet>

      {/* Move table sheet */}
      <Sheet
        open={!!moveTarget}
        onClose={() => setMoveTarget(null)}
        title={moveTarget ? `${t("waiter.tables.moveTable")} · ${moveTarget.label}` : ""}
      >
        {freeTables.length === 0 ? (
          <EmptyState title={t("waiter.tables.selectFreeTable")} />
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {freeTables.map((tb) => (
              <button
                key={tb.id}
                type="button"
                disabled={moving}
                onClick={() => confirmMove(tb)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-extrabold text-slate-800 shadow-sm transition active:scale-95 disabled:opacity-50"
              >
                {tb.label}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          disabled={closing || moving}
          onClick={confirmClose}
          className="mt-4 w-full rounded-xl border border-rose-200 bg-rose-50 py-3 text-xs font-extrabold text-rose-600 transition active:bg-rose-100 disabled:opacity-60"
        >
          {closing
            ? t("waiter.order.sending")
            : `${t("waiter.tables.sessionClosed", { defaultValue: "End session" })} · ${moveTarget?.label || ""}`}
        </button>
      </Sheet>
    </div>
  );
};
