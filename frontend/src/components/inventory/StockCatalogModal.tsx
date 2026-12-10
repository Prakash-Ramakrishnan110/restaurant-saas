import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Droplets,
  Flame,
  Leaf,
  Package,
  Plus,
  Search,
  Sparkles,
  Utensils,
  Wheat,
} from "lucide-react";
import { apiClient } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { Input } from "../ui/input";

export interface StockCatalogItem {
  code: string;
  name: string;
  name_ta: string;
  main_category: string;
  subcategory: string;
  product_type: string;
  inventory_category: string;
  inventory_item_type: string;
  base_unit: string;
  display_unit: string;
  businesses: string[];
  track_expiry: boolean;
}

export interface StockCatalogModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingItemNames: string[];
  onAdded: () => Promise<void> | void;
}

const PAGE_SIZE = 24;

function CategoryIcon({ category }: { category: string }) {
  const cls = "w-4 h-4 shrink-0";
  switch (category) {
    case "PRODUCE":
      return <Leaf className={`${cls} text-emerald-600`} />;
    case "DAIRY":
      return <Droplets className={`${cls} text-sky-600`} />;
    case "MEAT_POULTRY":
      return <Utensils className={`${cls} text-rose-600`} />;
    case "SPICES_MASALA":
      return <Flame className={`${cls} text-amber-600`} />;
    case "GRAINS_FLOUR":
      return <Wheat className={`${cls} text-yellow-600`} />;
    case "OIL_GHEE":
      return <Droplets className={`${cls} text-amber-600`} />;
    case "BEVERAGES":
      return <Coffee className={`${cls} text-orange-600`} />;
    case "PACKAGING":
      return <Package className={`${cls} text-indigo-600`} />;
    case "CLEANING":
      return <Sparkles className={`${cls} text-teal-600`} />;
    default:
      return <Boxes className={`${cls} text-slate-600`} />;
  }
}

export const StockCatalogModal: React.FC<StockCatalogModalProps> = ({
  open,
  onOpenChange,
  existingItemNames,
  onAdded,
}) => {
  const { activeBranchId } = useAuth();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [business, setBusiness] = useState("");
  const [category, setCategory] = useState("");
  const [itemType, setItemType] = useState("");
  const [offset, setOffset] = useState(0);

  const [items, setItems] = useState<StockCatalogItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [businesses, setBusinesses] = useState<string[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalCatalog, setTotalCatalog] = useState(1495);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [reorderLevels, setReorderLevels] = useState<Record<string, string>>({});
  const [addingCode, setAddingCode] = useState<string | null>(null);
  const [justAddedCodes, setJustAddedCodes] = useState<Record<string, boolean>>({});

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
        total_catalog: number;
        categories: string[];
        businesses: string[];
        results: StockCatalogItem[];
      }>("/inventory/catalog/", {
        params: {
          q: debouncedQuery || undefined,
          business: business || undefined,
          category: category || undefined,
          item_type: itemType || undefined,
          limit: PAGE_SIZE,
          offset,
        },
      });
      setItems(res.data?.results || []);
      setTotalCount(res.data?.count || 0);
      if (typeof res.data?.total_catalog === "number") {
        setTotalCatalog(res.data.total_catalog);
      }
      if (Array.isArray(res.data?.categories) && res.data.categories.length > 0) {
        setCategories(res.data.categories);
      }
      if (Array.isArray(res.data?.businesses) && res.data.businesses.length > 0) {
        setBusinesses(res.data.businesses);
      }
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.error?.message || err?.message || "Could not load Stock Library."
      );
    } finally {
      setLoading(false);
    }
  }, [open, debouncedQuery, business, category, itemType, offset]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const existingSet = new Set(existingItemNames.map((n) => n.trim().toLowerCase()));

  const handleAdd = async (item: StockCatalogItem) => {
    const rawReorder = (reorderLevels[item.code] ?? "").trim();
    const numericReorder = rawReorder === "" ? 0 : Number(rawReorder);
    if (Number.isNaN(numericReorder) || numericReorder < 0) {
      setErrorMsg(`Please enter a valid reorder level for "${item.name}".`);
      return;
    }

    setAddingCode(item.code);
    setErrorMsg("");
    try {
      await apiClient.post(`/inventory/catalog/${encodeURIComponent(item.code)}/add/`, {
        reorder_level: numericReorder,
        ...(activeBranchId ? { branch_id: activeBranchId } : {}),
      });
      setJustAddedCodes((prev) => ({ ...prev, [item.code]: true }));
      await onAdded();
    } catch (err: any) {
      setErrorMsg(
        err?.response?.data?.error?.message || err?.message || `Failed to add ${item.name}.`
      );
    } finally {
      setAddingCode(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl w-[95vw] max-h-[90vh] flex flex-col p-0 overflow-hidden bg-white dark:bg-card">
        <DialogHeader className="px-6 pt-5 pb-3 border-b border-border/60 shrink-0">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#FFF3E0] text-[#FF6A00] flex items-center justify-center">
                <BookOpen className="w-4 h-4" />
              </div>
              <DialogTitle className="text-lg font-bold text-[#0B1F3B] dark:text-foreground">
                Add from Stock Library
              </DialogTitle>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#FFF3E0] text-[#B84C00]">
                {totalCatalog.toLocaleString()} items
              </span>
            </div>
            <span className="text-xs text-muted-foreground pr-6">
              Categories, base units &amp; Tamil names included
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 mt-3">
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Onion, Milk, Paper Cup..."
                className="pl-9 h-9 text-sm"
                data-testid="stock-catalog-search"
              />
            </div>

            <select
              value={business}
              onChange={(e) => {
                setBusiness(e.target.value);
                setOffset(0);
              }}
              aria-label="Filter by business type"
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              data-testid="stock-catalog-business"
            >
              <option value="">All Businesses</option>
              {businesses.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setOffset(0);
              }}
              aria-label="Filter by category"
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              data-testid="stock-catalog-category"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={itemType}
              onChange={(e) => {
                setItemType(e.target.value);
                setOffset(0);
              }}
              aria-label="Filter by item type"
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              data-testid="stock-catalog-type"
            >
              <option value="">All Types</option>
              <option value="INGREDIENT">Ingredient</option>
              <option value="PACKAGING">Packaging</option>
              <option value="SUPPLY">Supply</option>
              <option value="PREPARED">Prepared</option>
              <option value="FINISHED">Finished</option>
            </select>
          </div>
        </DialogHeader>

        {errorMsg && (
          <div className="mx-6 mt-3 px-3 py-2 rounded-lg bg-red-50 text-red-700 text-xs font-medium border border-red-200">
            {errorMsg}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="h-32 rounded-xl bg-muted/60 animate-pulse" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              No matching items in the Stock Library. Try clearing filters or searching another
              keyword.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {items.map((item) => {
                const alreadyAdded =
                  justAddedCodes[item.code] || existingSet.has(item.name.trim().toLowerCase());
                const isAdding = addingCode === item.code;

                return (
                  <div
                    key={item.code}
                    className="rounded-xl border border-border/70 bg-white dark:bg-card p-3 flex flex-col justify-between gap-2.5 hover:border-[#FF6A00]/50 transition-colors"
                    data-testid={`stock-catalog-card-${item.code}`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground truncate">
                          <CategoryIcon category={item.inventory_category} />
                          <span className="truncate">{item.main_category}</span>
                        </span>
                        <span className="shrink-0 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {item.base_unit}
                        </span>
                      </div>

                      <div>
                        <h4 className="font-semibold text-sm text-[#0B1F3B] dark:text-foreground leading-snug line-clamp-2">
                          {item.name}
                        </h4>
                        {item.name_ta && (
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            {item.name_ta}
                          </p>
                        )}
                      </div>

                      {item.subcategory && (
                        <p className="text-[11px] text-muted-foreground truncate">
                          {item.subcategory}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1 border-t border-border/40">
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        placeholder={`Reorder (${item.base_unit})`}
                        value={reorderLevels[item.code] ?? ""}
                        onChange={(e) =>
                          setReorderLevels((prev) => ({
                            ...prev,
                            [item.code]: e.target.value,
                          }))
                        }
                        disabled={alreadyAdded || isAdding}
                        className="h-8 text-xs flex-1"
                      />
                      <Button
                        size="sm"
                        disabled={alreadyAdded || isAdding}
                        onClick={() => void handleAdd(item)}
                        className={
                          alreadyAdded
                            ? "h-8 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-600 text-white shrink-0"
                            : "h-8 px-3 text-xs bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-semibold shrink-0"
                        }
                        data-testid={`stock-catalog-add-${item.code}`}
                      >
                        {alreadyAdded ? (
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

        <div className="px-6 py-3 border-t border-border/60 flex items-center justify-between text-xs text-muted-foreground shrink-0 bg-muted/20">
          <span>
            Showing {totalCount === 0 ? 0 : offset + 1}–{Math.min(offset + PAGE_SIZE, totalCount)}{" "}
            of {totalCount.toLocaleString()} matching items
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
              className="h-7 px-2.5 text-xs"
            >
              <ChevronLeft className="w-3.5 h-3.5 mr-1" />
              Prev
            </Button>
            <span className="font-medium text-foreground">
              Page {currentPage} of {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + PAGE_SIZE >= totalCount || loading}
              onClick={() => setOffset((o) => o + PAGE_SIZE)}
              className="h-7 px-2.5 text-xs"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
