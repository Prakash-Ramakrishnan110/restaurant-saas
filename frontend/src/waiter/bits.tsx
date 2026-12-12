import React from "react";
import { CheckCircle2 } from "lucide-react";
import { resolveMediaUrl } from "../native/bridge";

/** Veg / non-veg indicator dot used across menu cards and order lines. */
export const VegMark: React.FC<{ foodType?: string; size?: "sm" | "md" }> = ({
  foodType,
  size = "sm",
}) => {
  const isVeg = String(foodType || "").toUpperCase() !== "NON_VEG";
  const dim = size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";
  const inner = size === "md" ? "h-2 w-2" : "h-1.5 w-1.5";
  return (
    <span
      data-testid={isVeg ? "veg-mark" : "nonveg-mark"}
      className={`inline-flex ${dim} items-center justify-center rounded-[4px] border-2 shrink-0 ${
        isVeg ? "border-emerald-600" : "border-rose-600"
      }`}
      aria-label={isVeg ? "Vegetarian" : "Non-vegetarian"}
    >
      <span className={`rounded-full ${inner} ${isVeg ? "bg-emerald-600" : "bg-rose-600"}`} />
    </span>
  );
};

/** Small rounded status pill. */
export const Pill: React.FC<{ className?: string; children: React.ReactNode }> = ({
  className = "",
  children,
}) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${className}`}
  >
    {children}
  </span>
);

/** Professional empty state — icon, title, optional description and action. */
export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-10 text-center">
    {icon && <div className="mb-3 text-slate-400">{icon}</div>}
    <p className="text-sm font-bold text-slate-700">{title}</p>
    {description && <p className="mt-1 text-xs text-slate-500">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

/** Section heading used across tabs. */
export const SectionTitle: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({
  children,
  right,
}) => (
  <div className="mb-2.5 flex items-center justify-between">
    <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
      {children}
    </h2>
    {right}
  </div>
);

/** Compact stat card for the home dashboard. */
export const StatCard: React.FC<{
  label: string;
  value: React.ReactNode;
  sub?: string;
  accent?: string;
  icon?: React.ReactNode;
  onClick?: () => void;
}> = ({ label, value, sub, accent = "text-slate-900", icon, onClick }) => {
  const inner = (
    <>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-slate-500">{label}</span>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <div className={`mt-1.5 text-2xl font-extrabold tabular-nums ${accent}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[10px] font-semibold text-slate-400">{sub}</div>}
    </>
  );
  const cls =
    "rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-sm transition active:scale-[0.98]";
  return onClick ? (
    <button type="button" onClick={onClick} className={`${cls} w-full`}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
};

/** Circular quantity stepper. */
export const QtyStepper: React.FC<{
  qty: number;
  onDecrement: () => void;
  onIncrement: () => void;
  small?: boolean;
}> = ({ qty, onDecrement, onIncrement, small }) => {
  const btn = small ? "h-7 w-7" : "h-8 w-8";
  return (
    <div className="flex items-center overflow-hidden rounded-xl border border-orange-500 bg-white">
      <button
        type="button"
        onClick={onDecrement}
        aria-label="Decrease quantity"
        className={`${btn} flex items-center justify-center bg-orange-500 text-white transition active:bg-orange-600`}
      >
        −
      </button>
      <span className={`${small ? "w-7" : "w-8"} text-center text-xs font-extrabold tabular-nums`}>
        {qty}
      </span>
      <button
        type="button"
        onClick={onIncrement}
        aria-label="Increase quantity"
        className={`${btn} flex items-center justify-center bg-orange-500 text-white transition active:bg-orange-600`}
      >
        +
      </button>
    </div>
  );
};

/** Bottom-sheet style modal wrapper with safe-area padding. */
export const Sheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, children }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl"
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-extrabold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

/** Dish thumbnail with graceful fallback. */
export const DishThumb: React.FC<{
  src?: string;
  name: string;
  className?: string;
}> = ({ src, name, className = "h-14 w-14" }) => {
  const url = resolveMediaUrl(src || "");
  const [failed, setFailed] = React.useState(false);
  if (!url || failed) {
    return (
      <div
        className={`flex ${className} shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-100 to-amber-50 text-lg font-extrabold text-orange-500`}
        aria-hidden
      >
        {name?.trim()?.charAt(0)?.toUpperCase() || "🍽"}
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`${className} shrink-0 rounded-xl object-cover`}
    />
  );
};

/** Toast notification. */
export const Toast: React.FC<{ message: string | null }> = ({ message }) => {
  if (!message) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-4">
      <div className="flex max-w-sm items-center gap-2 rounded-full border border-emerald-300 bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white shadow-xl">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        <span className="truncate">{message}</span>
      </div>
    </div>
  );
};
