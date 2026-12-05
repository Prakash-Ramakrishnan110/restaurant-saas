import React, { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { apiClient } from "../../api/client";
import { formatPaise } from "../../lib/money";
import { ComboImageCollage } from "./ComboImageCollage";
import { Minus, Plus, Search, Sparkles, UtensilsCrossed } from "lucide-react";

interface ComboOfferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingCombo?: any | null;
  menuItems: any[];
  categories: any[];
  onSaved: (message: string) => void;
}

export const ComboOfferModal: React.FC<ComboOfferModalProps> = ({
  open,
  onOpenChange,
  editingCombo,
  menuItems,
  categories,
  onSaved,
}) => {
  const [name, setName] = useState("");
  const [comboPriceRupees, setComboPriceRupees] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [foodType, setFoodType] = useState<"VEG" | "NON_VEG" | "EGG">("VEG");
  const [search, setSearch] = useState("");
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});
  const [validDays, setValidDays] = useState<string[]>([]);
  const [validUntil, setValidUntil] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const availableDishes = useMemo(
    () => menuItems.filter((it) => !it.is_combo && it.id !== editingCombo?.id),
    [menuItems, editingCombo]
  );

  useEffect(() => {
    if (!open) return;
    setError("");
    setSearch("");
    if (editingCombo) {
      setName(editingCombo.name || "");
      setComboPriceRupees(
        editingCombo.base_price_paise
          ? String(Math.round(editingCombo.base_price_paise / 100))
          : ""
      );
      setCategoryId(editingCombo.category || "");
      setFoodType(editingCombo.food_type || "VEG");
      const map: Record<string, number> = {};
      for (const ci of editingCombo.combo_items || []) {
        map[ci.item_id] = ci.quantity || 1;
      }
      setSelectedQty(map);
      setValidDays(Array.isArray(editingCombo.combo_valid_days) ? editingCombo.combo_valid_days : []);
      setValidUntil(editingCombo.combo_valid_until || "");
    } else {
      setName("");
      setComboPriceRupees("");
      const comboCat = categories.find(
        (c) => String(c.name || "").toLowerCase().includes("combo")
      );
      setCategoryId(comboCat?.id || "");
      setFoodType("VEG");
      setSelectedQty({});
      setValidDays([]);
      setValidUntil("");
    }
  }, [open, editingCombo, categories]);

  const selectedEntries = useMemo(() => {
    const out: Array<{ item: any; quantity: number }> = [];
    for (const [id, qty] of Object.entries(selectedQty)) {
      if (qty > 0) {
        const found = availableDishes.find((d) => d.id === id);
        if (found) out.push({ item: found, quantity: qty });
      }
    }
    return out;
  }, [selectedQty, availableDishes]);

  const normalTotalPaise = useMemo(
    () =>
      selectedEntries.reduce(
        (sum, e) => sum + Number(e.item.base_price_paise || 0) * e.quantity,
        0
      ),
    [selectedEntries]
  );

  const comboPricePaise = Math.max(0, Math.round((Number(comboPriceRupees) || 0) * 100));
  const savingsPaise = Math.max(0, normalTotalPaise - comboPricePaise);

  useEffect(() => {
    if (selectedEntries.length === 0) return;
    const hasNonVeg = selectedEntries.some((e) => e.item.food_type === "NON_VEG");
    const hasEgg = selectedEntries.some((e) => e.item.food_type === "EGG");
    setFoodType(hasNonVeg ? "NON_VEG" : hasEgg ? "EGG" : "VEG");
  }, [selectedEntries]);

  const filteredDishes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return availableDishes;
    return availableDishes.filter((d) => String(d.name || "").toLowerCase().includes(q));
  }, [availableDishes, search]);

  const setDishQty = (id: string, nextQty: number) => {
    setSelectedQty((prev) => {
      const next = { ...prev };
      if (nextQty <= 0) {
        delete next[id];
      } else {
        next[id] = nextQty;
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please enter a combo name.");
      return;
    }
    if (selectedEntries.length < 2) {
      setError("Please pick at least 2 items for the combo offer.");
      return;
    }
    if (comboPricePaise <= 0) {
      setError("Please enter a combo price.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      let targetCatId = categoryId;
      if (!targetCatId) {
        const existingComboCat = categories.find(
          (c) => String(c.name || "").toLowerCase() === "combo offers"
        );
        if (existingComboCat?.id) {
          targetCatId = existingComboCat.id;
        } else {
          const catRes = await apiClient.post<any>("/menu/categories/", {
            name: "Combo Offers",
            name_ta: "",
            sort_order: 0,
            is_active: true,
          });
          targetCatId = catRes.data.id;
        }
      }

      const payload = {
        name: name.trim(),
        category: targetCatId,
        base_price_paise: comboPricePaise,
        food_type: foodType,
        is_combo: true,
        combo_compare_price_paise: normalTotalPaise,
        combo_valid_days: validDays,
        combo_valid_until: validUntil || null,
        is_active: true,
        combo_components: selectedEntries.map((e) => ({
          item_id: e.item.id,
          quantity: e.quantity,
        })),
      };

      if (editingCombo?.id) {
        await apiClient.patch(`/menu/items/${editingCombo.id}/`, payload);
        onSaved(`Updated combo "${name.trim()}".`);
      } else {
        await apiClient.post("/menu/items/", payload);
        onSaved(`Combo offer "${name.trim()}" added to your menu!`);
      }
      onOpenChange(false);
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.detail ||
          err?.message ||
          "Failed to save combo offer."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FF6A00]" />
              {editingCombo ? "Edit Combo Offer" : "Create Combo Offer"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-4 text-xs">
            {error && (
              <div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive font-semibold">
                {error}
              </div>
            )}

            {/* Live Combined Photo Preview */}
            <div className="rounded-xl border border-border bg-muted/20 p-3 flex items-center gap-3">
              <div className="w-24 h-20 rounded-xl overflow-hidden border border-border shrink-0 bg-muted">
                <ComboImageCollage
                  customImage={editingCombo?.image_card || editingCombo?.image_thumb}
                  comboItems={selectedEntries.map((e) => ({
                    item_name: e.item.name,
                    image_card: e.item.image_card,
                    image_thumb: e.item.image_thumb,
                  }))}
                  alt={name || "Combo preview"}
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FF6A00]/15 text-[#FF6A00] text-[10px] font-extrabold">
                  AUTO-COMBINED PHOTO ({selectedEntries.length} items)
                </span>
                <p className="text-xs font-bold text-foreground truncate">
                  {name.trim() || "Your Combo Offer"}
                </p>
                <p className="text-[11px] text-muted-foreground line-clamp-2">
                  {selectedEntries.length > 0
                    ? selectedEntries
                        .map((e) => (e.quantity > 1 ? `${e.quantity}x ${e.item.name}` : e.item.name))
                        .join(" + ")
                    : "Pick 2, 3, or more dishes below — their photos combine automatically."}
                </p>
              </div>
            </div>

            <div>
              <label className="font-semibold block mb-1 text-foreground">Combo Name *</label>
              <Input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Breakfast Trio Combo, Family Meal"
                className="min-h-[42px]"
              />
            </div>

            {/* Pick 2, 3, or more dishes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-foreground">
                  Pick Dishes to Combine (min 2) *
                </label>
                <span className="text-[11px] font-bold text-[#FF6A00]">
                  {selectedEntries.length} selected
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-3" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search menu items..."
                  className="pl-8 h-9 text-xs"
                />
              </div>

              <div className="max-h-48 overflow-y-auto border border-border rounded-xl divide-y divide-border/60 bg-card">
                {filteredDishes.length === 0 ? (
                  <p className="p-4 text-center text-muted-foreground">No dishes found.</p>
                ) : (
                  filteredDishes.map((dish) => {
                    const qty = selectedQty[dish.id] || 0;
                    const thumb = dish.image_thumb || dish.image_card;
                    return (
                      <div
                        key={dish.id}
                        className={`p-2.5 flex items-center justify-between gap-2.5 transition ${
                          qty > 0 ? "bg-[#FF6A00]/5" : "hover:bg-muted/30"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={dish.name}
                              className="w-9 h-9 rounded-lg object-cover border border-border shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
                              <UtensilsCrossed className="w-4 h-4 text-muted-foreground/50" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground truncate">{dish.name}</p>
                            <p className="text-[11px] text-muted-foreground font-mono">
                              {formatPaise(dish.base_price_paise)}
                            </p>
                          </div>
                        </div>

                        {qty === 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setDishQty(dish.id, 1)}
                            className="h-8 px-2.5 text-xs font-bold shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5 mr-1" />
                            Add
                          </Button>
                        ) : (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Remove ${dish.name}`}
                              onClick={() => setDishQty(dish.id, qty - 1)}
                              className="h-7 w-7 rounded-md border border-border bg-card flex items-center justify-center font-bold"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-5 text-center font-extrabold">{qty}</span>
                            <button
                              type="button"
                              aria-label={`Add another ${dish.name}`}
                              onClick={() => setDishQty(dish.id, qty + 1)}
                              className="h-7 w-7 rounded-md bg-[#FF6A00] text-[#0B1F3B] flex items-center justify-center font-bold"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Pricing & Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  Combo Price (₹) *
                </label>
                <Input
                  type="number"
                  required
                  min="1"
                  step="1"
                  value={comboPriceRupees}
                  onChange={(e) => setComboPriceRupees(e.target.value)}
                  placeholder={
                    normalTotalPaise > 0
                      ? `e.g. ${Math.max(1, Math.round((normalTotalPaise * 0.85) / 100))}`
                      : "e.g. 149"
                  }
                  className="min-h-[42px] font-mono font-bold"
                />
                {normalTotalPaise > 0 && (
                  <p className="text-[11px] mt-1 text-muted-foreground">
                    Normal total: <span className="font-mono">{formatPaise(normalTotalPaise)}</span>
                    {savingsPaise > 0 && (
                      <span className="ml-1.5 font-bold text-emerald-600">
                        • Save {formatPaise(savingsPaise)}!
                      </span>
                    )}
                  </p>
                )}
              </div>

              <div>
                <label className="font-semibold block mb-1 text-foreground">
                  Menu Section
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full rounded-md border border-input bg-card p-2.5 min-h-[42px]"
                >
                  <option value="">Combo Offers (Top of Menu)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Active Days & Validity (Optional) */}
            <div className="pt-2 border-t border-border/60 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-foreground">
                  Active Days on Customer Menu
                </label>
                <span className="text-[11px] text-muted-foreground">
                  {validDays.length === 0 ? "All Days" : `${validDays.length} day(s)`}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setValidDays([])}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                    validDays.length === 0
                      ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                      : "border-border bg-card text-muted-foreground hover:bg-muted"
                  }`}
                >
                  All Days
                </button>
                {[
                  { code: "MON", label: "Mon" },
                  { code: "TUE", label: "Tue" },
                  { code: "WED", label: "Wed" },
                  { code: "THU", label: "Thu" },
                  { code: "FRI", label: "Fri" },
                  { code: "SAT", label: "Sat" },
                  { code: "SUN", label: "Sun" },
                ].map((d) => {
                  const active = validDays.includes(d.code);
                  return (
                    <button
                      key={d.code}
                      type="button"
                      onClick={() =>
                        setValidDays((prev) =>
                          prev.includes(d.code)
                            ? prev.filter((x) => x !== d.code)
                            : [...prev, d.code]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                        active
                          ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                          : "border-border bg-card text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <div>
                <label className="font-semibold block mb-1 text-muted-foreground">
                  Valid Until Date (Optional)
                </label>
                <Input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="h-9 text-xs w-48"
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || selectedEntries.length < 2}
              className="bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold min-h-[42px]"
            >
              {saving
                ? "Saving..."
                : editingCombo
                  ? "Save Combo"
                  : "Create Combo Offer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
