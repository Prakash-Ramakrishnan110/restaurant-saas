import React, { useCallback, useEffect, useState } from "react";
import { BookOpen, Check, ChevronLeft, ChevronRight, Plus, Search, Sparkles } from "lucide-react";
import { apiClient } from "../../api/client";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";
import { FoodType, FoodTypeBadge } from "./FoodTypeBadge";

interface CatalogItem {
  id: string;
  item_code: string;
  name: string;
  name_ta: string;
  main_category: string;
  subcategory: string;
  food_type: FoodType;
  description: string;
  default_price_paise: number | null;
  image_card: string;
  image_thumb: string;
}

export interface FoodCatalogModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId?: string | null;
  existingItemNames: string[];
  onAdded: () => Promise<void> | void;
}

const PAGE_SIZE = 24;

export const FoodCatalogModal: React.FC<FoodCatalogModalProps> = ({
  open,
  onOpenChange,
  branchId,
  existingItemNames,
  onAdded,
}) => {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState("");
  const [foodType, setFoodType] = useState("");
  const [offset, setOffset] = useState(0);

  const [items, setItems] = useState<CatalogItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [prices, setPrices] = useState<Record<string, string>>({});
  const [addingId, setAddingId] = useState<string | null>(null);
  const [justAddedIds, setJustAddedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setOffset(0);
    }, 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const loadCatalog = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await apiClient.get<{
        count: number;
        categories: string[];
        results: CatalogItem[];
      }>("/menu/catalog/", {
        params: {
          q: debouncedQuery || undefined,
          category: category || undefined,
          food_type: foodType || undefined,
          limit: PAGE_SIZE,
          offset,
        },
      });
      const results = res.data?.results || [];
      setItems(results);
      setTotalCount(res.data?.count || 0);
      if (Array.isArray(res.data?.categories) && res.data.categories.length > 0) {
        setCategories(res.data.categories);
      }
      setPrices((prev) => {
        const next = { ...prev };
        for (const it of results) {
          if (next[it.id] === undefined) {
            next[it.id] =
              it.default_price_paise && it.default_price_paise > 0
                ? String(Math.round(it.default_price_paise / 100))
                : "";
          }
        }
        return next;
      });
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.error?.message || err?.message || "Could not load Food Library."
      );
    } finally {
      setLoading(false);
    }
  }, [open, debouncedQuery, category, foodType, offset]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const existingSet = new Set(existingItemNames.map((n) => n.trim().toLowerCase()));

  const handleAdd = async (item: CatalogItem) => {
    const rawPrice = (prices[item.id] ?? "").trim();
    const numericPrice = rawPrice === "" ? 0 : Number(rawPrice);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      setErrorMsg(`Please enter a valid ₹ price for "${item.name}".`);
      return;
    }

    setAddingId(item.id);
    setErrorMsg("");
    try {
      await apiClient.post(`/menu/catalog/${item.id}/add-to-menu/`, {
        base_price_paise: Math.round(numericPrice * 100),
        ...(branchId ? { branch_id: branchId } : {}),
      });
      setJustAddedIds((prev) => ({ ...prev, [item.id]: true }));
      await onAdded();
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.error?.message ||
          err?.response?.data?.detail ||
          `Could not add "${item.name}".`
      );
    } finally {
      setAddingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[88vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border">
          <DialogTitle className="flex items-center justify-between gap-3 flex-wrap pr-6">
            <span className="flex items-center gap-2 text-lg font-bold">
              <BookOpen className="w-5 h-5 text-[#FF6A00]" />
              Add from Food Library
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#FFF3E0] text-[#B84A00]">
                {totalCount > 0 ? `${totalCount.toLocaleString()} dishes` : "2,860 dishes"}
              </span>
            </span>
            <span className="text-xs font-normal text-muted-foreground flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-[#FF6A00]" />
              Photos, Tamil names &amp; Veg marks included
            </span>
          </DialogTitle>
        </DialogHeader>

        {/* Search & Filters */}
        <div className="px-5 py-3 bg-muted/30 border-b border-border flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Idli, Masala Dosa, Filter Coffee, Biryani, Mojito..."
              className="pl-9 h-9 text-xs bg-background"
            />
          </div>
          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setOffset(0);
            }}
            className="h-9 rounded-md border border-input bg-background px-2.5 text-xs font-medium min-w-[170px]"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by food type"
            value={foodType}
            onChange={(e) => {
              setFoodType(e.target.value);
              setOffset(0);
            }}
            className="h-9 rounded-md border border-input bg-background px-2.5 text-xs font-medium"
          >
            <option value="">All Types</option>
            <option value="VEG">Veg</option>
            <option value="NON_VEG">Non-Veg</option>
            <option value="EGG">Egg</option>
          </select>
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs font-medium">
            {errorMsg}
          </div>
        )}

        {/* Dish Cards */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {[...Array(8)].map((_, i) => (
                <div
                  key={i}
                  className="h-44 rounded-xl border border-border bg-muted/40 animate-pulse"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No dishes matched your search. Try another keyword or clear filters.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {items.map((item) => {
                const alreadyInMenu =
                  justAddedIds[item.id] || existingSet.has(item.name.trim().toLowerCase());
                const isAdding = addingId === item.id;
                const imgSrc = item.image_card || item.image_thumb;

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-border bg-card overflow-hidden flex flex-col justify-between shadow-sm hover:border-[#FF6A00]/50 transition-colors"
                  >
                    <div>
                      <div className="relative h-24 bg-muted overflow-hidden">
                        {imgSrc ? (
                          <img
                            src={imgSrc}
                            alt={item.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs text-muted-foreground">
                            No photo
                          </div>
                        )}
                        <div className="absolute top-2 left-2">
                          <FoodTypeBadge type={item.food_type} />
                        </div>
                        <span className="absolute bottom-2 right-2 text-[10px] font-semibold px-2 py-0.5 rounded bg-black/65 text-white backdrop-blur-sm">
                          {item.main_category}
                        </span>
                      </div>

                      <div className="p-2 space-y-0.5">
                        <p className="text-xs font-bold text-foreground line-clamp-1">
                          {item.name}
                        </p>
                        {item.name_ta && (
                          <p className="text-[11px] text-muted-foreground line-clamp-1">
                            {item.name_ta}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-2 pb-2 pt-0.5 flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                          ₹
                        </span>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          disabled={alreadyInMenu || isAdding}
                          value={prices[item.id] ?? ""}
                          onChange={(e) =>
                            setPrices((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !alreadyInMenu && !isAdding) {
                              e.preventDefault();
                              void handleAdd(item);
                            }
                          }}
                          placeholder="Price"
                          aria-label={`Price for ${item.name}`}
                          className="h-8 pl-6 pr-2 text-xs font-semibold"
                        />
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        disabled={alreadyInMenu || isAdding}
                        onClick={() => void handleAdd(item)}
                        className={
                          alreadyInMenu
                            ? "h-8 px-3 text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-600"
                            : "h-8 px-3 text-xs font-bold bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B]"
                        }
                      >
                        {alreadyInMenu ? (
                          <>
                            <Check className="w-3.5 h-3.5 mr-1" />
                            Added
                          </>
                        ) : isAdding ? (
                          "Adding..."
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5 mr-1" />
                            Add
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Pagination Footer */}
        <div className="px-5 py-3 border-t border-border bg-muted/20 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Page {currentPage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
              className="h-8 px-2.5 text-xs"
            >
              <ChevronLeft className="w-4 h-4 mr-0.5" />
              Prev
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={offset + PAGE_SIZE >= totalCount || loading}
              onClick={() => setOffset((o) => o + PAGE_SIZE)}
              className="h-8 px-2.5 text-xs"
            >
              Next
              <ChevronRight className="w-4 h-4 ml-0.5" />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
