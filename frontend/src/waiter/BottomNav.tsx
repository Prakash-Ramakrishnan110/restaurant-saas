import React from "react";
import { useTranslation } from "react-i18next";
import { Home, LayoutGrid, ClipboardList, BellRing, Menu } from "lucide-react";
import type { WaiterTab } from "./types";

interface BottomNavProps {
  active: WaiterTab;
  onChange: (tab: WaiterTab) => void;
  requestsBadge: number;
  readyBadge: number;
  ordersBadge: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  active,
  onChange,
  requestsBadge,
  readyBadge,
  ordersBadge,
}) => {
  const { t } = useTranslation();
  const badgeFor = (tab: WaiterTab): number =>
    tab === "requests" ? requestsBadge : tab === "orders" ? readyBadge + ordersBadge : 0;

  const tabs: Array<{ key: WaiterTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { key: "home", label: t("waiter.tabs.home"), icon: Home },
    { key: "tables", label: t("waiter.tabs.tables"), icon: LayoutGrid },
    { key: "orders", label: t("waiter.tabs.orders"), icon: ClipboardList },
    { key: "requests", label: t("waiter.tabs.requests"), icon: BellRing },
    { key: "more", label: t("waiter.tabs.more"), icon: Menu },
  ];

  return (
    <nav
      aria-label="Waiter navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="flex h-[64px] items-stretch justify-around px-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = active === tab.key;
          const badge = badgeFor(tab.key);
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onChange(tab.key)}
              className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 transition-colors ${
                isActive ? "text-[#0B1F3A]" : "text-slate-400"
              }`}
            >
              {isActive && (
                <span className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-[#F47700]" />
              )}
              <span className="relative">
                <Icon className={`h-5 w-5 ${isActive ? "text-[#F47700]" : ""}`} />
                {badge > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F47700] px-1 text-[9px] font-black text-white">
                    {badge > 99 ? "99+" : badge}
                  </span>
                )}
              </span>
              <span className={`text-[10px] leading-tight ${isActive ? "font-extrabold" : "font-semibold"}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
