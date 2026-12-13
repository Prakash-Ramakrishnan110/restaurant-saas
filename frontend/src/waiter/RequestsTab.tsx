import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Bell, Check, CheckCheck, Clock } from "lucide-react";
import { extractApiErrorMessage } from "../api/client";
import { ordersApi, ServiceRequest } from "../api/orders";
import { EmptyState, Pill, Sheet } from "./bits";
import { clockTime, timeAgo } from "./utils";
import type { RequestSubTab } from "./types";

interface RequestsTabProps {
  pending: ServiceRequest[];
  acknowledged: ServiceRequest[];
  resolved: ServiceRequest[];
  activeSubTab: RequestSubTab;
  onSubTabChange: (tab: RequestSubTab) => void;
  onChanged: () => void;
  showToast: (msg: string) => void;
  onPushScreen?: (screen: Omit<import("./types").Screen, "id">) => void;
}

const REQUEST_ICONS: Record<string, string> = {
  WATER: "💧",
  NAPKINS: "🧻",
  CALL_WAITER: "🔔",
  BILL: "🧾",
  CUTLERY: "🍴",
};

export const RequestsTab: React.FC<RequestsTabProps> = ({
  pending,
  acknowledged,
  resolved,
  activeSubTab,
  onSubTabChange,
  onChanged,
  showToast,
  onPushScreen: _onPushScreen,
}) => {
  const { t } = useTranslation();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ServiceRequest | null>(null);

  const lists: Record<RequestSubTab, ServiceRequest[]> = {
    PENDING: pending,
    ACKNOWLEDGED: acknowledged,
    RESOLVED: resolved,
  };

  const act = async (req: ServiceRequest, action: "acknowledge" | "resolve") => {
    setBusyId(req.id);
    try {
      if (action === "acknowledge") {
        await ordersApi.acknowledgeServiceRequest(req.id);
      } else {
        await ordersApi.resolveServiceRequest(req.id);
      }
      setDetail(null);
      onChanged();
      showToast(
        action === "acknowledge"
          ? `${req.table_label} · ${t("waiter.requests.accept")}`
          : `${req.table_label} · ${t("waiter.requests.complete")}`
      );
    } catch (err) {
      showToast(extractApiErrorMessage(err, t("waiter.common.error")));
    } finally {
      setBusyId(null);
    }
  };

  const tabs: Array<{ key: RequestSubTab; label: string; count: number }> = [
    { key: "PENDING", label: t("waiter.requests.pending"), count: pending.length },
    { key: "ACKNOWLEDGED", label: t("waiter.requests.acknowledged"), count: acknowledged.length },
    { key: "RESOLVED", label: t("waiter.requests.resolved"), count: resolved.length },
  ];

  return (
    <div className="space-y-3 p-4 pb-24">
      <div className="flex gap-1.5">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => onSubTabChange(tab.key)}
            className={`flex-1 rounded-xl border px-2 py-2.5 text-xs font-extrabold transition ${
              activeSubTab === tab.key
                ? "border-[#0B1F3A] bg-[#0B1F3A] text-white"
                : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            {tab.label}
            {tab.count > 0 && (
              <span
                className={`ml-1.5 rounded-full px-1.5 py-px text-[10px] ${
                  activeSubTab === tab.key ? "bg-orange-400 text-[#0B1F3A]" : "bg-orange-100 text-orange-700"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {lists[activeSubTab].length === 0 ? (
        <EmptyState
          icon={<Bell className="h-9 w-9" />}
          title={t("waiter.requests.empty")}
        />
      ) : (
        <div className="space-y-2.5">
          {lists[activeSubTab].map((req) => {
            const isPending = req.status === "PENDING";
            const isAcked = req.status === "ACKNOWLEDGED";
            return (
              <div
                key={req.id}
                className={`rounded-2xl border bg-white p-3.5 shadow-sm ${
                  isPending ? "border-amber-300" : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-xl">
                      {REQUEST_ICONS[req.request_type] || "🔔"}
                    </span>
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">{req.table_label}</div>
                      <div className="text-[11px] font-bold text-amber-600">
                        {t(`waiter.requests.${req.request_type}`, { defaultValue: req.request_type })}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] font-bold text-slate-400">
                      {clockTime(req.created_at)}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-400">
                      {timeAgo(req.created_at)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex gap-2">
                  {isPending && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => act(req, "acknowledge")}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-500 py-2.5 text-xs font-extrabold text-white transition active:bg-orange-600 disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t("waiter.requests.accept")}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => act(req, "resolve")}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white transition active:bg-emerald-700 disabled:opacity-60"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        {t("waiter.requests.complete")}
                      </button>
                    </>
                  )}
                  {isAcked && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => act(req, "resolve")}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white transition active:bg-emerald-700 disabled:opacity-60"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      {t("waiter.requests.complete")}
                    </button>
                  )}
                  {!isPending && !isAcked && (
                    <Pill className="bg-slate-100 text-slate-500 border-slate-200">
                      <Clock className="h-3 w-3" />
                      {t("waiter.requests.resolved")}
                    </Pill>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetail(req)}
                    className="rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-500"
                  >
                    {t("waiter.live.viewOrder")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail sheet */}
      <Sheet
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.table_label || ""}
      >
        {detail && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
              <span className="text-xs font-bold text-slate-500">{t("waiter.requests.requestedAt")}</span>
              <span className="text-xs font-extrabold text-slate-800">
                {clockTime(detail.created_at)} · {timeAgo(detail.created_at)}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="text-xs font-bold uppercase text-slate-400">
                {t(`waiter.requests.${detail.request_type}`, { defaultValue: detail.request_type })}
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-800">
                {t(`waiter.requests.${detail.request_type}Desc`, {
                  defaultValue: t("waiter.requests.billRequest"),
                })}
              </div>
            </div>
            {detail.status === "PENDING" && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => act(detail, "acknowledge")}
                  className="flex-1 rounded-xl bg-orange-500 py-3 text-xs font-extrabold text-white"
                >
                  {t("waiter.requests.accept")}
                </button>
                <button
                  type="button"
                  onClick={() => act(detail, "resolve")}
                  className="flex-1 rounded-xl bg-emerald-600 py-3 text-xs font-extrabold text-white"
                >
                  {t("waiter.requests.complete")}
                </button>
              </div>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
};
