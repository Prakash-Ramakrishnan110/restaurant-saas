import React, { useEffect } from "react";
import { Minus, Plus, X } from "lucide-react";
import { StatusChip, StatusKind, VegMark } from "./PhonePrimitives";

export const BottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-card text-foreground rounded-t-3xl border-t border-border shadow-2xl max-h-[88dvh] flex flex-col"
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2.5 pb-1 flex justify-center">
          <span className="h-1.5 w-12 rounded-full bg-muted-foreground/30" />
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-border">
          <h2 className="text-[20px] font-extrabold text-foreground">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sheet"
            className="min-h-[56px] min-w-[56px] flex items-center justify-center rounded-xl hover:bg-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto space-y-4">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  busy?: boolean;
}> = ({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancel",
  onConfirm,
  busy = false,
}) => (
  <BottomSheet open={open} onClose={onClose} title={title}>
    <p className="text-base text-muted-foreground">{description}</p>
    <div className="flex items-center gap-3 pt-2">
      <button
        type="button"
        onClick={onClose}
        className="flex-1 min-h-[56px] rounded-xl border border-border bg-card text-foreground font-bold text-base"
      >
        {cancelLabel}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onConfirm}
        className="flex-1 min-h-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base"
      >
        {busy ? "Please wait..." : confirmLabel}
      </button>
    </div>
  </BottomSheet>
);

export const QtyStepper: React.FC<{
  value: number;
  onDecrement: () => void;
  onIncrement: () => void;
  itemName: string;
}> = ({ value, onDecrement, onIncrement, itemName }) => (
  <div className="flex items-center gap-3">
    <button
      type="button"
      aria-label={`Decrease ${itemName}`}
      onClick={onDecrement}
      className="min-h-[56px] min-w-[56px] rounded-xl border border-border bg-background flex items-center justify-center font-bold"
    >
      <Minus className="h-5 w-5" />
    </button>
    <span className="min-w-[24px] text-center text-base font-extrabold tabular-nums">{value}</span>
    <button
      type="button"
      aria-label={`Increase ${itemName}`}
      onClick={onIncrement}
      className="min-h-[56px] min-w-[56px] rounded-xl bg-[#FF6A00] text-[#0B1F3B] flex items-center justify-center font-bold"
    >
      <Plus className="h-5 w-5" />
    </button>
  </div>
);

export const TableTile: React.FC<{
  label: string;
  status: StatusKind;
  guests?: number;
  minutesBusy?: number | null;
  foodReady?: boolean;
  onClick: () => void;
}> = ({ label, status, guests, minutesBusy, foodReady = false, onClick }) => {
  const cardBg = foodReady
    ? "bg-card border-2 border-[#0B1F3B] dark:border-[#FF6A00]"
    : status === "CLEANING"
      ? "bg-amber-50/80 border-amber-200 dark:bg-amber-950/20 dark:border-amber-800"
      : status === "RESERVED"
        ? "bg-purple-50/80 border-purple-200 dark:bg-purple-950/20 dark:border-purple-800"
        : status === "BLOCKED"
          ? "bg-slate-100 border-slate-300 dark:bg-slate-900 dark:border-slate-700"
          : status === "BUSY"
            ? "bg-blue-50/80 border-blue-200 dark:bg-blue-950/20 dark:border-blue-800"
            : "bg-emerald-50/80 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-800";

  const statusText =
    status === "BUSY" && minutesBusy
      ? `Busy · ${minutesBusy} min`
      : status === "BUSY"
        ? "Busy"
        : undefined;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`p-4 rounded-2xl border text-left flex flex-col justify-between gap-2 min-h-[104px] shadow-xs active:scale-[0.98] transition-all ${cardBg}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[22px] font-extrabold text-[#0B1F3B] dark:text-white leading-tight">
          {label}
        </span>
        {typeof guests === "number" && guests > 0 && status === "BUSY" && (
          <span className="text-xs font-bold text-muted-foreground tabular-nums">{guests}p</span>
        )}
      </div>
      {foodReady ? (
        <StatusChip kind="FOOD_READY" label="Food ready" />
      ) : (
        <StatusChip kind={status} label={statusText} />
      )}
    </button>
  );
};

export const DishRow: React.FC<{
  name: string;
  foodType?: string;
  priceText: string;
  soldOut?: boolean;
  quantity: number;
  onAdd: () => void;
  onDecrement: () => void;
  onIncrement: () => void;
}> = ({ name, foodType, priceText, soldOut, quantity, onAdd, onDecrement, onIncrement }) => (
  <div
    className={`px-4 py-3.5 flex items-center justify-between gap-3 ${soldOut ? "opacity-55" : ""}`}
  >
    <div className="min-w-0 space-y-1">
      <p className="text-base font-bold text-foreground break-words">{name}</p>
      <div className="flex flex-wrap items-center gap-2">
        <VegMark foodType={foodType} />
        <span className="text-sm font-semibold text-muted-foreground">
          {soldOut ? "Sold out" : priceText}
        </span>
      </div>
    </div>

    {!soldOut && (
      <div className="shrink-0">
        {quantity > 0 ? (
          <QtyStepper
            value={quantity}
            onDecrement={onDecrement}
            onIncrement={onIncrement}
            itemName={name}
          />
        ) : (
          <button
            type="button"
            aria-label={`Add ${name}`}
            onClick={onAdd}
            className="min-h-[56px] min-w-[56px] rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] flex items-center justify-center font-bold shadow-xs"
          >
            <Plus className="h-5 w-5" />
          </button>
        )}
      </div>
    )}
  </div>
);

export const CartBar: React.FC<{
  itemCount: number;
  totalText: string;
  onReview: () => void;
}> = ({ itemCount, totalText, onReview }) => {
  if (itemCount <= 0) return null;
  return (
    <div
      className="fixed left-3 right-3 z-30 flex items-center justify-between gap-3 rounded-2xl bg-[#0B1F3B] text-white px-4 py-2.5 shadow-xl border border-white/10"
      style={{ bottom: "calc(72px + env(safe-area-inset-bottom))" }}
    >
      <div className="min-w-0">
        <p className="text-base font-extrabold tabular-nums">
          {itemCount} items · {totalText}
        </p>
        <p className="text-xs text-white/80">estimate</p>
      </div>
      <button
        type="button"
        onClick={onReview}
        className="min-h-[56px] px-5 rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base shrink-0"
      >
        Review
      </button>
    </div>
  );
};
