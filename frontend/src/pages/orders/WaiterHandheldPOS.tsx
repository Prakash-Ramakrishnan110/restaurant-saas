import React, { useState, useMemo } from "react";
import {
  LayoutGrid,
  UtensilsCrossed,
  ClipboardList,
  Receipt,
  Clock,
  Search,
  Plus,
  Minus,
  Users,
  CheckCircle2,
  BellRing,
  Flame,
  QrCode,
  Banknote,
  CreditCard,
  Moon,
  Printer,
  Volume2,
  Coffee,
  ArrowLeft,
  Share2,
  Sparkles,
  Check,
  X,
  ChefHat,
  Timer,
} from "lucide-react";

const INITIAL_TABLES = [
  { id: "T-01", name: "T-01", zone: "Indoor Dining", seats: 4, guests: 0, status: "Available", timer: "--", total: 0, note: "" },
  { id: "AC-04", name: "AC-04", zone: "AC Hall", seats: 4, guests: 3, status: "Occupied", timer: "24m", total: 490, note: "3 items • Active" },
  { id: "T-03", name: "T-03", zone: "Indoor Dining", seats: 2, guests: 2, status: "Food Ready", timer: "18m", total: 420, note: "Ready: Irani Chai (2), Samosa (1)" },
  { id: "C-02", name: "C-02", zone: "Tea Counter", seats: 4, guests: 4, status: "Bill Pending", timer: "45m", total: 1280, note: "Bill requested" },
  { id: "T-02", name: "T-02", zone: "Indoor Dining", seats: 4, guests: 2, status: "Occupied", timer: "12m", total: 280, note: "2 items • Preparing" },
  { id: "TC-01", name: "TC-01", zone: "Tea Counter", seats: 0, guests: 0, status: "Available", timer: "--", total: 0, note: "Tea Counter" },
  { id: "AC-01", name: "AC-01", zone: "AC Hall", seats: 6, guests: 5, status: "Occupied", timer: "31m", total: 960, note: "5 items • Active" },
  { id: "AC-02", name: "AC-02", zone: "AC Hall", seats: 4, guests: 0, status: "Available", timer: "--", total: 0, note: "" },
  { id: "G-01", name: "G-01", zone: "Outdoor Garden", seats: 4, guests: 2, status: "Food Ready", timer: "15m", total: 340, note: "Ready: Paneer Tikka (1)" },
  { id: "G-02", name: "G-02", zone: "Outdoor Garden", seats: 6, guests: 0, status: "Available", timer: "--", total: 0, note: "" },
  { id: "T-08", name: "T-08", zone: "Indoor Dining", seats: 2, guests: 2, status: "Occupied", timer: "6m", total: 360, note: "3 items • Queued" },
  { id: "TC-02", name: "TC-02", zone: "Tea Counter", seats: 0, guests: 0, status: "Available", timer: "--", total: 0, note: "Parcel Token" },
];

const MENU_ITEMS = [
  { id: "m1", name: "Masala Dosa", desc: "Crispy dosa with spiced potato masala, sambar & 3 chutneys", price: 95, prep: "8 min", veg: true, category: "South Indian", bestseller: true },
  { id: "m2", name: "Ghee Podi Idli", desc: "Steamed idlis tossed in spiced gunpowder & pure ghee", price: 80, prep: "5 min", veg: true, category: "South Indian", bestseller: true },
  { id: "m3", name: "Irani Dum Chai", desc: "Rich, slow-brewed authentic dum tea", price: 30, prep: "3 min", veg: true, category: "Tea & Snacks", bestseller: true },
  { id: "m4", name: "Filter Coffee", desc: "Traditional South Indian frothy decoction coffee", price: 35, prep: "3 min", veg: true, category: "Tea & Snacks", bestseller: false },
  { id: "m5", name: "Medu Vada (2 Pcs)", desc: "Crispy golden lentil doughnuts with coconut chutney", price: 70, prep: "6 min", veg: true, category: "South Indian", bestseller: false },
  { id: "m6", name: "Poori Masala (3 Pcs)", desc: "Fluffy whole wheat pooris served with potato bhaji", price: 90, prep: "7 min", veg: true, category: "South Indian", bestseller: false },
  { id: "m7", name: "Osmania Biscuit (Plate)", desc: "Melt-in-mouth sweet & salty bakery biscuits (4 pcs)", price: 40, prep: "2 min", veg: true, category: "Tea & Snacks", bestseller: false },
  { id: "m8", name: "Punjabi Samosa (2 Pcs)", desc: "Crisp flaky pastry stuffed with spiced potatoes & peas", price: 50, prep: "4 min", veg: true, category: "Tea & Snacks", bestseller: true },
  { id: "m9", name: "Paneer Tikka", desc: "Char-grilled cottage cheese marinated in spiced yogurt", price: 240, prep: "14 min", veg: true, category: "Starters", bestseller: true },
  { id: "m10", name: "Chicken 65", desc: "Crispy Hyderabadi spiced fried chicken bites with curry leaves", price: 260, prep: "12 min", veg: false, category: "Starters", bestseller: true },
  { id: "m11", name: "Hyderabadi Chicken Biryani", desc: "Aromatic basmati rice slow-cooked on dum with raita & salan", price: 290, prep: "15 min", veg: false, category: "Mains", bestseller: true },
  { id: "m12", name: "Paneer Butter Masala", desc: "Rich creamy tomato gravy with soft paneer cubes & 2 naans", price: 250, prep: "12 min", veg: true, category: "Mains", bestseller: false },
  { id: "m13", name: "Fresh Lime Soda", desc: "Chilled sparkling lime refresher (Sweet / Salted)", price: 60, prep: "3 min", veg: true, category: "Beverages", bestseller: false },
  { id: "m14", name: "Mango Lassi", desc: "Thick churned yogurt smoothie with Alphonso mango pulp", price: 85, prep: "4 min", veg: true, category: "Beverages", bestseller: false },
];

const INITIAL_KOTS = [
  {
    id: "KOT-104",
    tableId: "AC-04",
    title: "#KOT-104 • Table AC-04",
    meta: "Dine-In • 3 Guests • Waiter: Prakash",
    zone: "AC Hall",
    timer: "12m",
    status: "Ready",
    items: [
      { qty: 2, name: "Masala Dosa" },
      { qty: 1, name: "Ghee Podi Idli", note: "Chef Note: Less spicy, extra chutney" },
      { qty: 1, name: "Filter Coffee" },
    ],
  },
  {
    id: "KOT-105",
    tableId: "C-02",
    title: "#KOT-105 • Tea Counter C-02",
    meta: "Counter Token • Quick Order",
    zone: "Tea Counter",
    timer: "4m",
    status: "Preparing",
    items: [
      { qty: 2, name: "Irani Dum Chai (Kadak)" },
      { qty: 1, name: "Osmania Biscuit (Plate of 2)" },
    ],
  },
  {
    id: "KOT-106",
    tableId: "T-08",
    title: "#KOT-106 • Table T-08",
    meta: "Indoor Dining • 2 Guests",
    zone: "Indoor Dining",
    timer: "1m",
    status: "Queued",
    items: [
      { qty: 1, name: "Paneer Tikka" },
      { qty: 2, name: "Butter Naan" },
    ],
  },
];

const INITIAL_BILL_ITEMS: Record<string, Array<{ id: string; name: string; sub: string; qty: number; price: number }>> = {
  "AC-04": [
    { id: "b1", name: "Masala Dosa", sub: "Medium Spicy", qty: 2, price: 95 },
    { id: "b2", name: "Irani Dum Chai", sub: "Less Sugar, Strong", qty: 2, price: 30 },
    { id: "b3", name: "Paneer Tikka", sub: "", qty: 1, price: 240 },
  ],
  "T-03": [
    { id: "b4", name: "Irani Dum Chai", sub: "Strong / Kadak", qty: 2, price: 30 },
    { id: "b5", name: "Punjabi Samosa (2 Pcs)", sub: "", qty: 2, price: 50 },
    { id: "b6", name: "Chicken 65", sub: "Extra Spicy", qty: 1, price: 260 },
  ],
  "C-02": [
    { id: "b7", name: "Hyderabadi Chicken Biryani", sub: "Medium Spicy", qty: 3, price: 290 },
    { id: "b8", name: "Paneer Butter Masala", sub: "", qty: 1, price: 250 },
    { id: "b9", name: "Mango Lassi", sub: "", qty: 2, price: 85 },
  ],
};

export const WaiterHandheldPOS: React.FC = () => {
  const [activeTab, setActiveTab] = useState("Tables");
  const [darkMode, setDarkMode] = useState(false);

  const [tables, setTables] = useState(INITIAL_TABLES);
  const [activeTableId, setActiveTableId] = useState("AC-04");
  const [orderMode, setOrderMode] = useState("Dine-In");
  const [kots, setKots] = useState(INITIAL_KOTS);
  const [servedCount, setServedCount] = useState(14);
  const [tableBills, setTableBills] = useState(INITIAL_BILL_ITEMS);

  const [tableSearch, setTableSearch] = useState("");
  const [selectedZone, setSelectedZone] = useState("All Zones");
  const [selectedStatus, setSelectedStatus] = useState("All");
  const [seatModalTable, setSeatModalTable] = useState<any>(null);
  const [modalGuests, setModalGuests] = useState(2);
  const [modalOrderType, setModalOrderType] = useState("Dine-In");

  const [menuSearch, setMenuSearch] = useState("");
  const [pureVegOnly, setPureVegOnly] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState("South Indian");
  const [cart, setCart] = useState<Record<string, any>>({
    m1: { item: MENU_ITEMS[0], qty: 1, spice: "Medium", sugar: "Regular", addons: [], note: "" },
    m2: { item: MENU_ITEMS[1], qty: 1, spice: "Medium", sugar: "Regular", addons: [], note: "" },
    m3: { item: MENU_ITEMS[2], qty: 1, spice: "Mild", sugar: "Less Sugar", addons: [], note: "" },
  });
  const [customizingItem, setCustomizingItem] = useState<any>(null);
  const [custSpice, setCustSpice] = useState("Medium");
  const [custSugar, setCustSugar] = useState("Regular");
  const [custAddons, setCustAddons] = useState<Array<{ name: string; price: number }>>([]);
  const [custNote, setCustNote] = useState("");

  const [kotZoneFilter, setKotZoneFilter] = useState("All Zones");

  const [splitMode, setSplitMode] = useState("Full Bill");
  const [splitGuests, setSplitGuests] = useState(2);
  const [selectedSplitIds, setSelectedSplitIds] = useState<string[]>(["b1", "b2"]);
  const [loyaltyDiscount, setLoyaltyDiscount] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("UPI QR");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [teaFastMode, setTeaFastMode] = useState(true);
  const [soundAlerts, setSoundAlerts] = useState(true);
  const [autoPrintKot, setAutoPrintKot] = useState(true);
  const [shiftMetrics, setShiftMetrics] = useState({
    tablesServed: 18,
    totalSales: 14850,
    tipsEarned: 620,
    avgKotTime: "8m",
  });

  const activeTable = useMemo(
    () => tables.find((t) => t.id === activeTableId) || tables[1],
    [tables, activeTableId]
  );

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2600);
  };

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const matchesZone = selectedZone === "All Zones" || t.zone === selectedZone;
      const matchesStatus = selectedStatus === "All" || t.status === selectedStatus;
      const matchesSearch =
        !tableSearch.trim() ||
        t.name.toLowerCase().includes(tableSearch.toLowerCase()) ||
        t.zone.toLowerCase().includes(tableSearch.toLowerCase());
      return matchesZone && matchesStatus && matchesSearch;
    });
  }, [tables, selectedZone, selectedStatus, tableSearch]);

  const statusCounts: Record<string, number> = useMemo(() => {
    return {
      All: tables.length,
      Available: tables.filter((t) => t.status === "Available").length,
      Occupied: tables.filter((t) => t.status === "Occupied").length,
      "Food Ready": tables.filter((t) => t.status === "Food Ready").length,
      "Bill Pending": tables.filter((t) => t.status === "Bill Pending").length,
    };
  }, [tables]);

  const handleTableTap = (table: any) => {
    if (table.status === "Available") {
      setSeatModalTable(table);
      setModalGuests(table.seats > 0 ? Math.min(2, table.seats) : 1);
      setModalOrderType(table.zone === "Tea Counter" ? "Tea Counter Token" : "Dine-In");
    } else {
      setActiveTableId(table.id);
      if (table.status === "Bill Pending") {
        setActiveTab("Bill");
      } else {
        setActiveTab("Order");
      }
    }
  };

  const confirmSeatTable = () => {
    if (!seatModalTable) return;
    setTables((prev) =>
      prev.map((t) =>
        t.id === seatModalTable.id
          ? {
              ...t,
              status: "Occupied",
              guests: modalGuests,
              timer: "1m",
              note: `${modalOrderType} • Active`,
            }
          : t
      )
    );
    setActiveTableId(seatModalTable.id);
    setOrderMode(modalOrderType === "Parcel" ? "Parcel" : "Dine-In");
    setSeatModalTable(null);
    setActiveTab("Order");
  };

  const handleQuickTeaToken = () => {
    const tokenNum = Math.floor(10 + Math.random() * 89);
    const tokenId = `TK-${tokenNum}`;
    const newTokenTable = {
      id: tokenId,
      name: tokenId,
      zone: "Tea Counter",
      seats: 0,
      guests: 1,
      status: "Occupied",
      timer: "1m",
      total: 0,
      note: "Tea / Parcel Token",
    };
    setTables((prev) => [newTokenTable, ...prev]);
    setActiveTableId(tokenId);
    setOrderMode("Parcel");
    setSelectedCategory("Tea & Snacks");
    setActiveTab("Order");
    showToast(`Created Quick Token ${tokenId}`);
  };

  const filteredMenu = useMemo(() => {
    return MENU_ITEMS.filter((item) => {
      const matchesVeg = !pureVegOnly || item.veg;
      const matchesCat = selectedCategory === "All" || item.category === selectedCategory;
      const matchesQuery =
        !menuSearch.trim() ||
        item.name.toLowerCase().includes(menuSearch.toLowerCase()) ||
        item.desc.toLowerCase().includes(menuSearch.toLowerCase());
      return matchesVeg && matchesCat && matchesQuery;
    });
  }, [pureVegOnly, selectedCategory, menuSearch]);

  const addToCart = (item: any) => {
    setCart((prev) => {
      const existing = prev[item.id];
      return {
        ...prev,
        [item.id]: existing
          ? { ...existing, qty: existing.qty + 1 }
          : { item, qty: 1, spice: "Medium", sugar: "Regular", addons: [], note: "" },
      };
    });
  };

  const updateCartQty = (itemId: string, delta: number) => {
    setCart((prev) => {
      const existing = prev[itemId];
      if (!existing) return prev;
      const nextQty = existing.qty + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: { ...existing, qty: nextQty } };
    });
  };

  const openCustomization = (item: any) => {
    const existing = cart[item.id];
    setCustomizingItem(item);
    setCustSpice(existing?.spice || "Medium");
    setCustSugar(existing?.sugar || "Regular");
    setCustAddons(existing?.addons || []);
    setCustNote(existing?.note || "");
  };

  const saveCustomization = () => {
    if (!customizingItem) return;
    const addonExtra = custAddons.reduce((acc, a) => acc + a.price, 0);
    setCart((prev) => {
      const existing = prev[customizingItem.id];
      return {
        ...prev,
        [customizingItem.id]: {
          item: { ...customizingItem, price: customizingItem.price + addonExtra },
          qty: existing ? existing.qty : 1,
          spice: custSpice,
          sugar: custSugar,
          addons: custAddons,
          note: custNote,
        },
      };
    });
    setCustomizingItem(null);
  };

  const cartSummary = useMemo(() => {
    const entries = Object.values(cart);
    const totalQty = entries.reduce((sum: number, e: any) => sum + e.qty, 0);
    const totalAmount = entries.reduce((sum: number, e: any) => sum + e.item.price * e.qty, 0);
    const names = entries.map((e: any) => e.item.name).join(", ");
    return { entries, totalQty, totalAmount, names };
  }, [cart]);

  const handleFireKOT = () => {
    if (cartSummary.totalQty === 0) return;
    const nextKotNum = 107 + kots.length;
    const newKot = {
      id: `KOT-${nextKotNum}`,
      tableId: activeTable.id,
      title: `#KOT-${nextKotNum} • ${activeTable.zone === "Tea Counter" ? "Counter" : "Table"} ${activeTable.name}`,
      meta: `${orderMode} • ${activeTable.guests || 1} Guests • Waiter: Prakash`,
      zone: activeTable.zone,
      timer: "1m",
      status: "Queued",
      items: cartSummary.entries.map((e: any) => ({
        qty: e.qty,
        name: e.item.name,
        note: e.note ? `Chef Note: ${e.note}` : undefined,
      })),
    };

    setKots((prev) => [newKot, ...prev]);
    setTableBills((prev) => {
      const currentList = prev[activeTable.id] || [];
      const added = cartSummary.entries.map((e: any, idx: number) => ({
        id: `${nextKotNum}-${idx}`,
        name: e.item.name,
        sub: [
          e.item.category === "Tea & Snacks" ? e.sugar : `${e.spice} Spicy`,
          ...e.addons.map((a: any) => a.name),
          e.note,
        ]
          .filter(Boolean)
          .join(", "),
        qty: e.qty,
        price: e.item.price,
      }));
      return { ...prev, [activeTable.id]: [...currentList, ...added] };
    });

    setTables((prev) =>
      prev.map((t) =>
        t.id === activeTable.id
          ? {
              ...t,
              status: "Occupied",
              total: t.total + cartSummary.totalAmount,
              note: `${cartSummary.totalQty} items • Fired #KOT-${nextKotNum}`,
            }
          : t
      )
    );

    setCart({});
    setActiveTab("KOTs");
    showToast(`Fired #KOT-${nextKotNum} to Kitchen`);
  };

  const advanceKotStatus = (kotId: string) => {
    const targetKot = kots.find((k) => k.id === kotId);
    if (!targetKot) return;

    if (targetKot.status === "Queued") {
      setKots((prev) => prev.map((k) => (k.id === kotId ? { ...k, status: "Preparing" } : k)));
    } else if (targetKot.status === "Preparing") {
      setKots((prev) => prev.map((k) => (k.id === kotId ? { ...k, status: "Ready" } : k)));
      setTables((prev) =>
        prev.map((t) =>
          t.id === targetKot.tableId
            ? {
                ...t,
                status: "Food Ready",
                note: `Ready: ${targetKot.items.map((i) => `${i.name} (${i.qty})`).join(", ")}`,
              }
            : t
        )
      );
      showToast(`${targetKot.id} is Ready for Pickup!`);
    } else if (targetKot.status === "Ready") {
      setKots((prev) => prev.filter((k) => k.id !== kotId));
      setServedCount((c) => c + 1);
      setTables((prev) =>
        prev.map((t) =>
          t.id === targetKot.tableId ? { ...t, status: "Occupied", note: "Served • Dining" } : t
        )
      );
      showToast(`Confirmed ${targetKot.id} Served`);
    }
  };

  const currentBillItems = tableBills[activeTable.id] || tableBills["AC-04"];
  const billCalculation = useMemo(() => {
    const subtotal = currentBillItems.reduce((sum, i) => sum + i.price * i.qty, 0);
    const gst = Number((subtotal * 0.05).toFixed(2));
    const discount = loyaltyDiscount ? Number((subtotal * 0.1).toFixed(2)) : 0;
    const grandTotal = Number((subtotal + gst - discount).toFixed(2));
    const roundedPayable = Math.round(grandTotal);

    let payableNow = roundedPayable;
    if (splitMode === "Equal Split") {
      payableNow = Math.ceil(grandTotal / Math.max(1, splitGuests));
    } else if (splitMode === "Split by Item") {
      const selectedSub = currentBillItems
        .filter((i) => selectedSplitIds.includes(i.id))
        .reduce((sum, i) => sum + i.price * i.qty, 0);
      payableNow = Math.round(selectedSub * 1.05);
    }

    return { subtotal, gst, discount, grandTotal, roundedPayable, payableNow };
  }, [currentBillItems, loyaltyDiscount, splitMode, splitGuests, selectedSplitIds]);

  const handleSettleTable = () => {
    setTables((prev) =>
      prev.map((t) =>
        t.id === activeTable.id
          ? { ...t, status: "Available", guests: 0, timer: "--", total: 0, note: "" }
          : t
      )
    );
    setShiftMetrics((prev) => ({
      ...prev,
      tablesServed: prev.tablesServed + 1,
      totalSales: prev.totalSales + billCalculation.roundedPayable,
    }));
    showToast(`Settled ₹${billCalculation.roundedPayable} • ${activeTable.name} Freed`);
    setActiveTab("Tables");
  };

  const bgCanvas = darkMode ? "bg-[#071426] text-slate-100" : "bg-[#F8FAFC] text-[#0B1F3B]";
  const cardSurface = darkMode
    ? "bg-[#0B1F3B] border-[#1E3A5F] text-slate-100"
    : "bg-white border-[#E2E8F0] text-[#0B1F3B]";
  const subtleText = darkMode ? "text-slate-400" : "text-slate-500";
  const pillInactive = darkMode
    ? "bg-[#0B1F3B] border-[#1E3A5F] text-slate-300 hover:border-[#FF6A00]"
    : "bg-white border-[#E2E8F0] text-slate-700 hover:border-[#FF6A00]";

  const activeKotCount = kots.filter((k) => k.status === "Ready").length;

  return (
    <div className={`min-h-screen w-full ${bgCanvas} flex flex-col justify-between relative select-none`}>
      {toastMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-[#0B1F3B] text-white border border-[#FF6A00] px-4 py-2.5 rounded-full shadow-xl flex items-center gap-2 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 text-[#0F9D58]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* SCREEN 1: TABLES */}
      {activeTab === "Tables" && (
        <div className="flex-1 flex flex-col overflow-y-auto pb-24">
          <header className="bg-[#0B1F3B] text-white px-4 pt-4 pb-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-extrabold tracking-tight">ServeMyFood</span>
                  <span className="w-2 h-2 rounded-full bg-[#FF6A00]" />
                </div>
                <div className="inline-flex items-center gap-1.5 mt-1 px-2.5 py-0.5 rounded-full bg-[#1E3A5F]/70 text-[11px] text-slate-200">
                  <Users className="w-3 h-3 text-[#FF6A00]" />
                  <span>Prakash • Shift Day</span>
                </div>
              </div>

              <button
                onClick={handleQuickTeaToken}
                className="bg-[#FF6A00] hover:bg-[#e55f00] active:scale-[0.98] text-white text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-md flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Tea / Parcel Token</span>
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Search table, token, or waiter..."
                className="w-full bg-[#071426] border border-[#1E3A5F] rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#FF6A00]"
              />
            </div>
          </header>

          <div className={`px-4 py-3 border-b ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"} flex gap-2 overflow-x-auto no-scrollbar`}>
            {["All Zones", "AC Hall", "Indoor Dining", "Outdoor Garden", "Tea Counter"].map((zone) => {
              const active = selectedZone === zone;
              return (
                <button
                  key={zone}
                  onClick={() => setSelectedZone(zone)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border ${
                    active ? "bg-[#FF6A00] border-[#FF6A00] text-white shadow-sm" : pillInactive
                  }`}
                >
                  {zone}
                </button>
              );
            })}
          </div>

          <div className="px-4 pt-3 pb-2 flex gap-2 overflow-x-auto no-scrollbar">
            {[
              { id: "All", dot: null },
              { id: "Available", dot: "bg-[#0F9D58]" },
              { id: "Occupied", dot: "bg-[#FF6A00]" },
              { id: "Food Ready", dot: "bg-amber-400" },
              { id: "Bill Pending", dot: "bg-rose-500" },
            ].map((st) => {
              const active = selectedStatus === st.id;
              return (
                <button
                  key={st.id}
                  onClick={() => setSelectedStatus(st.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap border flex items-center gap-1.5 ${
                    active ? "bg-[#0B1F3B] border-[#FF6A00] text-white" : pillInactive
                  }`}
                >
                  {st.dot && <span className={`w-2 h-2 rounded-full ${st.dot}`} />}
                  <span>
                    {st.id} ({statusCounts[st.id]})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {filteredTables.map((table) => {
              const isAvailable = table.status === "Available";
              const isOccupied = table.status === "Occupied";
              const isReady = table.status === "Food Ready";
              const isBillPending = table.status === "Bill Pending";

              let badgeClasses = "bg-[#0F9D58]/15 text-[#0F9D58] border-[#0F9D58]/40";
              if (isOccupied) badgeClasses = "bg-[#FF6A00]/15 text-[#FF6A00] border-[#FF6A00]/40";
              else if (isReady) badgeClasses = "bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-400";
              else if (isBillPending) badgeClasses = "bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-400/50";

              return (
                <button
                  key={table.id}
                  onClick={() => handleTableTap(table)}
                  className={`text-left rounded-2xl border p-3.5 hover:border-[#FF6A00] active:scale-[0.98] shadow-sm flex flex-col justify-between ${cardSurface} ${
                    activeTable.id === table.id ? "ring-2 ring-[#FF6A00]/50" : ""
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-base font-extrabold tracking-tight tabular-nums">{table.name}</span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${badgeClasses}`}>
                        {table.status}
                      </span>
                    </div>
                    <div className={`mt-1.5 flex items-center justify-between text-[11px] ${subtleText}`}>
                      <span>{table.seats > 0 ? `${table.seats} Seater` : table.zone}</span>
                      <span className="flex items-center gap-1 tabular-nums">
                        <Users className="w-3 h-3" />
                        {isAvailable && table.seats > 0
                          ? `0/${table.seats}`
                          : `${table.guests} ${table.guests === 1 ? "Guest" : "Guests"}`}
                      </span>
                    </div>
                  </div>
                  <div className={`mt-3 pt-2.5 border-t ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"}`}>
                    <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                      <span className={`flex items-center gap-1 ${subtleText} font-medium`}>
                        <Clock className="w-3 h-3" />
                        {table.timer}
                      </span>
                      <span>₹{table.total.toLocaleString("en-IN")}</span>
                    </div>
                    {table.note && (
                      <div
                        className={`mt-2 text-[10px] font-semibold px-2 py-1 rounded-md truncate ${
                          isReady
                            ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                            : darkMode
                            ? "bg-[#071426] text-slate-400"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {table.note}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* SCREEN 2: ORDER */}
      {activeTab === "Order" && (
        <div className="flex-1 flex flex-col overflow-hidden pb-20">
          <header className="bg-[#0B1F3B] text-white px-4 py-3.5 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-base">ServeMyFood</span>
                <span className="w-1.5 h-1.5 rounded-full bg-[#FF6A00]" />
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#1E3A5F] text-[11px] font-semibold text-slate-200">
                Prakash • Shift A
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1E3A5F]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF6A00]" />
                <span className="text-sm font-bold">
                  Table {activeTable.name} • {activeTable.guests || 2} Guests
                </span>
              </div>
              <button
                onClick={() => setOrderMode(orderMode === "Dine-In" ? "Parcel" : "Dine-In")}
                className="px-3 py-1 rounded-full bg-[#1E3A5F] hover:bg-[#FF6A00] text-xs font-semibold flex items-center gap-1.5"
              >
                <UtensilsCrossed className="w-3 h-3 text-[#FF6A00]" />
                <span>{orderMode}</span>
              </button>
            </div>
          </header>

          <div className="px-4 pt-3 pb-2 flex items-center gap-2.5 shrink-0">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="Search dishes, drinks, tea..."
                className={`w-full border rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-[#FF6A00] ${cardSurface}`}
              />
            </div>
            <button
              onClick={() => setPureVegOnly(!pureVegOnly)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 shrink-0 ${cardSurface}`}
            >
              <span className="w-3.5 h-3.5 border-2 border-[#0F9D58] rounded-sm flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-[#0F9D58]" />
              </span>
              <span>Pure Veg</span>
              <span
                className={`w-8 h-4.5 rounded-full p-0.5 flex items-center ${
                  pureVegOnly ? "bg-[#0F9D58] justify-end" : "bg-slate-400 justify-start"
                }`}
              >
                <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
              </span>
            </button>
          </div>

          <div className={`px-4 py-2 border-b ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"} flex gap-2 overflow-x-auto no-scrollbar shrink-0`}>
            {["All", "Tea & Snacks", "South Indian", "Starters", "Mains", "Beverages"].map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap border ${
                  selectedCategory === cat ? "bg-[#FF6A00] border-[#FF6A00] text-white shadow-sm" : pillInactive
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 pb-28 grid grid-cols-1 md:grid-cols-2 gap-3 content-start">
            {filteredMenu.map((item) => {
              const inCart = cart[item.id];
              return (
                <div key={item.id} className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 shadow-sm ${cardSurface}`}>
                  <div onClick={() => openCustomization(item)} className="flex-1 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <span className={`w-4 h-4 border-2 rounded-sm flex items-center justify-center shrink-0 ${item.veg ? "border-[#0F9D58]" : "border-rose-600"}`}>
                        <span className={`w-2 h-2 rounded-full ${item.veg ? "bg-[#0F9D58]" : "bg-rose-600"}`} />
                      </span>
                      <h3 className="text-sm font-bold leading-snug">{item.name}</h3>
                    </div>
                    <p className={`text-xs mt-1 line-clamp-1 ${subtleText}`}>{item.desc}</p>
                    <div className="mt-2 flex items-center gap-3 text-xs font-bold tabular-nums">
                      <span>₹{item.price}</span>
                      <span className={`flex items-center gap-1 font-medium ${subtleText}`}>
                        <Timer className="w-3 h-3" />
                        {item.prep}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {inCart ? (
                      <div className="flex items-center rounded-xl overflow-hidden border border-[#FF6A00]">
                        <button onClick={() => updateCartQty(item.id, -1)} className="w-8 h-8 bg-[#FF6A00] text-white flex items-center justify-center">
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-xs font-extrabold tabular-nums">{inCart.qty}</span>
                        <button onClick={() => updateCartQty(item.id, 1)} className="w-8 h-8 bg-[#FF6A00] text-white flex items-center justify-center">
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => addToCart(item)}
                        className="px-4 py-2 rounded-xl border border-[#FF6A00] text-[#FF6A00] hover:bg-[#FF6A00] hover:text-white text-xs font-bold flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {cartSummary.totalQty > 0 && (
            <div className={`border-t px-4 py-3 flex items-center justify-between gap-3 ${darkMode ? "bg-[#0B1F3B] border-[#1E3A5F]" : "bg-white border-[#E2E8F0]"}`}>
              <div className="min-w-0">
                <div className="text-sm font-extrabold tabular-nums">
                  {cartSummary.totalQty} {cartSummary.totalQty === 1 ? "Item" : "Items"} • ₹{cartSummary.totalAmount}
                </div>
                <div className={`text-[11px] truncate ${subtleText}`}>{cartSummary.names}</div>
              </div>
              <button
                onClick={handleFireKOT}
                className="bg-[#FF6A00] hover:bg-[#e55f00] text-white text-xs font-extrabold px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 shrink-0"
              >
                <BellRing className="w-4 h-4" />
                <span>Fire KOT to Kitchen</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* SCREEN 3: KOTS */}
      {activeTab === "KOTs" && (
        <div className="flex-1 flex flex-col overflow-y-auto pb-24">
          <header className="bg-[#0B1F3B] text-white px-4 py-4 flex items-center justify-between">
            <div>
              <h1 className="text-lg font-extrabold tracking-tight">Live KOT Tracker</h1>
              <p className="text-xs text-slate-300 mt-0.5">Waiter: Prakash • {kots.length} Active Tickets</p>
            </div>
            <button onClick={() => setActiveTab("Order")} className="px-3 py-1.5 rounded-xl bg-[#FF6A00] text-xs font-bold flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" />
              <span>New KOT</span>
            </button>
          </header>

          <div className="px-4 pt-3 pb-2 grid grid-cols-4 gap-2">
            {[
              { label: "Queued", count: kots.filter((k) => k.status === "Queued").length, pill: "bg-blue-500/15 text-blue-600 dark:text-blue-300" },
              { label: "Preparing", count: kots.filter((k) => k.status === "Preparing").length, pill: "bg-amber-500/20 text-amber-700 dark:text-amber-300" },
              { label: "Ready", count: kots.filter((k) => k.status === "Ready").length, pill: "bg-[#0F9D58] text-white" },
              { label: "Served", count: servedCount, pill: darkMode ? "bg-[#1E3A5F] text-slate-200" : "bg-slate-200 text-slate-800" },
            ].map((stat) => (
              <div key={stat.label} className={`rounded-2xl border p-2.5 text-center ${cardSurface}`}>
                <div className={`text-[11px] font-semibold ${subtleText}`}>{stat.label}</div>
                <div className={`mt-1 inline-block px-3 py-0.5 rounded-full text-sm font-extrabold tabular-nums ${stat.pill}`}>
                  {stat.count}
                </div>
              </div>
            ))}
          </div>

          <div className={`px-4 py-2 border-b ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"} flex gap-4 text-xs font-bold overflow-x-auto`}>
            {["All Zones", "AC Hall", "Tea Counter", "Outdoor Garden", "Indoor Dining"].map((z) => (
              <button
                key={z}
                onClick={() => setKotZoneFilter(z)}
                className={`pb-1.5 whitespace-nowrap border-b-2 ${
                  kotZoneFilter === z ? "border-[#FF6A00] text-[#FF6A00]" : `border-transparent ${subtleText}`
                }`}
              >
                {z}
              </button>
            ))}
          </div>

          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {kots
              .filter((k) => kotZoneFilter === "All Zones" || k.zone === kotZoneFilter)
              .map((kot) => {
                const isReady = kot.status === "Ready";
                const isPreparing = kot.status === "Preparing";
                return (
                  <div key={kot.id} className={`rounded-2xl border p-4 shadow-sm flex flex-col justify-between ${cardSurface}`}>
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-base font-extrabold tracking-tight">{kot.title}</div>
                          <div className={`text-xs mt-0.5 ${subtleText}`}>{kot.meta}</div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-1 tabular-nums shrink-0">
                          <Clock className="w-3.5 h-3.5" />
                          {kot.timer}
                        </span>
                      </div>
                      <div className={`my-3 border-t border-dashed ${darkMode ? "border-[#1E3A5F]" : "border-slate-200"}`} />
                      <ul className="space-y-2 text-sm">
                        {kot.items.map((item, idx) => (
                          <li key={idx}>
                            <div className="font-semibold">• {item.qty} × {item.name}</div>
                            {item.note && (
                              <div className="mt-1 ml-3 inline-block px-2.5 py-0.5 rounded-md bg-amber-500/20 text-amber-800 dark:text-amber-200 text-xs font-semibold">
                                {item.note}
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <button
                      onClick={() => advanceKotStatus(kot.id)}
                      className={`mt-4 w-full py-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 ${
                        isReady
                          ? "bg-[#0F9D58] text-white shadow-md"
                          : isPreparing
                          ? "bg-[#FF6A00] text-white shadow-md"
                          : "bg-[#0B1F3B] text-white border border-[#1E3A5F]"
                      }`}
                    >
                      {isReady ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Confirm Served</span>
                        </>
                      ) : isPreparing ? (
                        <>
                          <ChefHat className="w-4 h-4" />
                          <span>Mark Ready</span>
                        </>
                      ) : (
                        <>
                          <Flame className="w-4 h-4 text-[#FF6A00]" />
                          <span>Start Preparing</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* SCREEN 4: BILL */}
      {activeTab === "Bill" && (
        <div className="flex-1 flex flex-col overflow-y-auto pb-24">
          <header className="bg-[#0B1F3B] text-white px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button onClick={() => setActiveTab("Tables")} className="p-1.5 rounded-lg hover:bg-[#1E3A5F]">
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h1 className="text-base font-extrabold leading-tight">Bill • Table {activeTable.name}</h1>
                <p className="text-[11px] text-slate-300">{orderMode} • {activeTable.guests || 4} Guests • KOT #104</p>
              </div>
            </div>
            <button onClick={() => showToast(`Shared Bill PDF for ${activeTable.name}`)} className="p-2 rounded-xl bg-[#1E3A5F] hover:bg-[#FF6A00]">
              <Share2 className="w-4 h-4" />
            </button>
          </header>

          <div className="px-4 pt-3">
            <div className={`p-1 rounded-xl border grid grid-cols-3 gap-1 ${cardSurface}`}>
              {["Full Bill", "Equal Split", "Split by Item"].map((mode) => (
                <button
                  key={mode}
                  onClick={() => setSplitMode(mode)}
                  className={`py-2 rounded-lg text-xs font-bold ${
                    splitMode === mode ? "bg-[#FF6A00] text-white shadow-sm" : subtleText
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {splitMode === "Equal Split" && (
            <div className="px-4 pt-3">
              <div className={`rounded-2xl border p-3 flex items-center justify-between ${cardSurface}`}>
                <div>
                  <div className="text-xs font-bold">Split Equally Between Guests</div>
                  <div className="text-[11px] text-[#FF6A00] font-bold mt-0.5 tabular-nums">₹{billCalculation.payableNow} per person</div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setSplitGuests(Math.max(2, splitGuests - 1))} className="w-8 h-8 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Minus className="w-3.5 h-3.5" /></button>
                  <span className="w-6 text-center text-sm font-extrabold tabular-nums">{splitGuests}</span>
                  <button onClick={() => setSplitGuests(splitGuests + 1)} className="w-8 h-8 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Plus className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            </div>
          )}

          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className={`rounded-2xl border p-4 shadow-sm ${cardSurface}`}>
              <div className="flex items-center justify-between pb-3 border-b border-dashed border-slate-300 dark:border-[#1E3A5F]">
                <span className="text-sm font-extrabold">Order Summary</span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#0B1F3B] text-white">ServeMyFood</span>
              </div>
              <div className="py-3 space-y-3">
                {currentBillItems.map((item) => {
                  const isChecked = selectedSplitIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (splitMode !== "Split by Item") return;
                        setSelectedSplitIds((prev) =>
                          prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                        );
                      }}
                      className="flex items-start justify-between gap-2"
                    >
                      <div className="flex items-start gap-2">
                        {splitMode === "Split by Item" && (
                          <input type="checkbox" checked={isChecked} onChange={() => {}} className="mt-1 accent-[#FF6A00]" />
                        )}
                        <div>
                          <div className="text-xs font-bold"><span className="tabular-nums">{item.qty}x</span> {item.name}</div>
                          {item.sub && <div className={`text-[11px] ${subtleText}`}>{item.sub}</div>}
                        </div>
                      </div>
                      <div className="text-xs font-bold tabular-nums">₹{(item.price * item.qty).toFixed(2)}</div>
                    </div>
                  );
                })}
              </div>
              <div className={`pt-3 border-t ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"} space-y-2 text-xs`}>
                <div className={`flex justify-between ${subtleText} tabular-nums`}>
                  <span>Subtotal</span>
                  <span>₹{billCalculation.subtotal.toFixed(2)}</span>
                </div>
                <div className={`flex justify-between ${subtleText} tabular-nums`}>
                  <span>CGST (2.5%) + SGST (2.5%)</span>
                  <span>₹{billCalculation.gst.toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <button onClick={() => setLoyaltyDiscount(!loyaltyDiscount)} className="flex items-center gap-1.5 font-semibold text-[#FF6A00] hover:underline">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Discount (10% Loyalty)</span>
                  </button>
                  <span className="font-bold text-[#0F9D58] tabular-nums">-₹{billCalculation.discount.toFixed(2)}</span>
                </div>
                <div className="pt-2.5 border-t border-dashed border-slate-300 dark:border-[#1E3A5F] flex items-center justify-between text-base font-extrabold tabular-nums">
                  <span>Grand Total</span>
                  <span>₹{billCalculation.grandTotal.toFixed(2)}</span>
                </div>
              </div>
            </div>

            <div className={`rounded-2xl border p-4 shadow-sm flex flex-col justify-between ${cardSurface}`}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold tabular-nums">Scan BharatUPI to Pay ₹{billCalculation.payableNow}</span>
                <span className="px-2 py-0.5 rounded-md border border-[#E2E8F0] dark:border-[#1E3A5F] text-[10px] font-bold">BharatUPI 🇮🇳</span>
              </div>
              <div className="my-4 flex flex-col items-center">
                <div className="p-3 bg-white rounded-2xl border-2 border-[#0B1F3B] shadow-inner relative">
                  <QrCode className="w-32 h-32 text-[#0B1F3B]" strokeWidth={1.75} />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="px-1.5 py-0.5 rounded bg-[#FF6A00] text-white text-[9px] font-extrabold shadow">ServeMyFood</div>
                  </div>
                </div>
                <p className={`text-[11px] mt-2 ${subtleText}`}>Scan using BHIM, GPay, PhonePe, Paytm</p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: "UPI QR", icon: QrCode },
                  { id: "Cash", icon: Banknote },
                  { id: "Card", icon: CreditCard },
                ].map((pm) => {
                  const Icon = pm.icon;
                  return (
                    <button
                      key={pm.id}
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`py-2 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                        paymentMethod === pm.id ? "border-[#FF6A00] bg-[#FF6A00]/10 text-[#FF6A00]" : pillInactive
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{pm.id}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="px-4 pb-4">
            <button onClick={handleSettleTable} className="w-full py-3.5 rounded-xl bg-[#0F9D58] text-white text-sm font-extrabold shadow-lg flex items-center justify-center gap-2">
              <CheckCircle2 className="w-5 h-5" />
              <span>Settle & Free Table</span>
            </button>
          </div>
        </div>
      )}

      {/* SCREEN 5: SHIFT */}
      {activeTab === "Shift" && (
        <div className="flex-1 flex flex-col overflow-y-auto pb-24">
          <header className="bg-[#0B1F3B] text-white px-4 py-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-extrabold">
              <UtensilsCrossed className="w-4 h-4 text-[#FF6A00]" />
              <span>ServeMyFood • Waiter POS</span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[#1E3A5F]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#FF6A00] flex items-center justify-center font-extrabold text-sm">PR</div>
                <div>
                  <div className="text-sm font-extrabold">Prakash R.</div>
                  <div className="text-[11px] text-slate-300">Waiter Shift • Counter & Dining</div>
                </div>
              </div>
              <span className="text-xs font-semibold text-slate-300 tabular-nums">Active Shift • 6h 12m</span>
            </div>
          </header>

          <div className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-extrabold">Shift Summary (Today)</h2>
              <span className={`text-xs font-semibold ${subtleText}`}>11 Dec 2026</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className={`rounded-2xl border p-3.5 ${cardSurface}`}>
                <div className={`text-xs font-semibold flex items-center gap-1.5 ${subtleText}`}><LayoutGrid className="w-3.5 h-3.5" /><span>Tables Served</span></div>
                <div className="text-2xl font-extrabold mt-1 tabular-nums">{shiftMetrics.tablesServed}</div>
                <div className={`text-[11px] mt-0.5 ${subtleText}`}>+3 parcel tokens</div>
              </div>
              <div className={`rounded-2xl border p-3.5 ${cardSurface}`}>
                <div className={`text-xs font-semibold flex items-center gap-1.5 ${subtleText}`}><Banknote className="w-3.5 h-3.5" /><span>Total Sales</span></div>
                <div className="text-2xl font-extrabold text-[#FF6A00] mt-1 tabular-nums">₹{shiftMetrics.totalSales.toLocaleString("en-IN")}</div>
                <div className={`text-[11px] mt-0.5 ${subtleText}`}>15 Dine-in • 3 Parcel</div>
              </div>
              <div className={`rounded-2xl border p-3.5 ${cardSurface}`}>
                <div className={`text-xs font-semibold flex items-center gap-1.5 ${subtleText}`}><Sparkles className="w-3.5 h-3.5" /><span>Tips Earned</span></div>
                <div className="text-2xl font-extrabold text-[#0F9D58] mt-1 tabular-nums">₹{shiftMetrics.tipsEarned}</div>
                <div className={`text-[11px] mt-0.5 ${subtleText}`}>Direct customer tips</div>
              </div>
              <div className={`rounded-2xl border p-3.5 ${cardSurface}`}>
                <div className={`text-xs font-semibold flex items-center gap-1.5 ${subtleText}`}><Clock className="w-3.5 h-3.5" /><span>Avg KOT Time</span></div>
                <div className="text-2xl font-extrabold mt-1 tabular-nums">{shiftMetrics.avgKotTime}</div>
                <div className={`text-[11px] mt-0.5 ${subtleText}`}>Target &lt; 12 mins</div>
              </div>
            </div>

            <h2 className="text-sm font-extrabold mt-5 mb-3">Shift Settings & Preferences</h2>
            <div className={`rounded-2xl border divide-y ${darkMode ? "divide-[#1E3A5F]" : "divide-[#E2E8F0]"} ${cardSurface}`}>
              {[
                { icon: Coffee, title: "Tea Counter / Parcel Fast Mode", sub: "One-tap direct order without table allocation", value: teaFastMode, toggle: () => setTeaFastMode(!teaFastMode) },
                { icon: Volume2, title: "Food Ready Sound Alerts", sub: "Chime when kitchen marks order as ready", value: soundAlerts, toggle: () => setSoundAlerts(!soundAlerts) },
                { icon: Moon, title: "Dark Mode", sub: "Switch interface to deep navy (#071426) theme", value: darkMode, toggle: () => setDarkMode(!darkMode) },
                { icon: Printer, title: "Auto-Print KOT on Fire", sub: "Print to kitchen thermal printer automatically", value: autoPrintKot, toggle: () => setAutoPrintKot(!autoPrintKot) },
              ].map((setting) => {
                const Icon = setting.icon;
                return (
                  <div key={setting.title} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#FF6A00]/10 text-[#FF6A00] flex items-center justify-center shrink-0"><Icon className="w-4 h-4" /></div>
                      <div>
                        <div className="text-xs font-bold">{setting.title}</div>
                        <div className={`text-[11px] ${subtleText}`}>{setting.sub}</div>
                      </div>
                    </div>
                    <button onClick={setting.toggle} className={`w-11 h-6 rounded-full p-0.5 flex items-center shrink-0 ${setting.value ? "bg-[#FF6A00] justify-end" : "bg-slate-400 justify-start"}`}>
                      <span className="w-5 h-5 rounded-full bg-white shadow" />
                    </button>
                  </div>
                );
              })}
            </div>

            <h2 className="text-sm font-extrabold mt-5 mb-3">Session & Hardware</h2>
            <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${cardSurface}`}>
              <div>
                <div className="text-xs font-bold">Active Printer: Counter_Thermal_01 (Connected)</div>
                <div className={`text-[11px] mt-0.5 ${subtleText}`}>Shift Started: 09:30 AM</div>
              </div>
              <button onClick={() => showToast("Generated Shift Z-Report PDF")} className="px-3.5 py-2 rounded-xl border border-[#FF6A00] text-[#FF6A00] text-xs font-bold">
                End Shift & Generate Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Persistent Bottom Navigation */}
      <nav className={`fixed bottom-0 inset-x-0 border-t px-2 py-2 grid grid-cols-5 gap-1 z-30 ${darkMode ? "bg-[#0B1F3B] border-[#1E3A5F]" : "bg-white border-[#E2E8F0]"}`}>
        {[
          { id: "Tables", label: "Tables", icon: LayoutGrid },
          { id: "Order", label: "Order", icon: UtensilsCrossed },
          { id: "KOTs", label: "KOTs", icon: ClipboardList, badge: activeKotCount },
          { id: "Bill", label: "Bill", icon: Receipt },
          { id: "Shift", label: "Shift", icon: Clock },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl ${active ? "text-[#FF6A00]" : subtleText}`}>
              <div className="relative">
                <Icon className="w-5 h-5" />
                {(tab.badge ?? 0) > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 px-1.5 py-0.2 rounded-full bg-[#FF6A00] text-white text-[9px] font-extrabold tabular-nums">{tab.badge}</span>
                )}
              </div>
              <span className="text-[11px] font-bold mt-1">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Seat Modal */}
      {seatModalTable && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl border p-5 shadow-2xl ${cardSurface}`}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">Open {seatModalTable.name} ({seatModalTable.zone})</h3>
                <p className={`text-xs ${subtleText}`}>Select guest count & order mode</p>
              </div>
              <button onClick={() => setSeatModalTable(null)} className="p-1.5 rounded-full"><X className="w-4 h-4" /></button>
            </div>
            <div className="mt-4">
              <label className="text-xs font-bold block mb-2">Order Mode</label>
              <div className="grid grid-cols-3 gap-2">
                {["Dine-In", "Parcel", "Tea Counter Token"].map((mode) => (
                  <button key={mode} onClick={() => setModalOrderType(mode)} className={`py-2 px-2 rounded-xl border text-[11px] font-bold ${modalOrderType === mode ? "bg-[#FF6A00] border-[#FF6A00] text-white" : pillInactive}`}>
                    {mode}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4">
              <label className="text-xs font-bold block mb-2">Number of Guests</label>
              <div className="flex items-center justify-between p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E3A5F]">
                <button onClick={() => setModalGuests(Math.max(1, modalGuests - 1))} className="w-9 h-9 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Minus className="w-4 h-4" /></button>
                <span className="text-lg font-extrabold tabular-nums">{modalGuests} Guests</span>
                <button onClick={() => setModalGuests(modalGuests + 1)} className="w-9 h-9 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Plus className="w-4 h-4" /></button>
              </div>
            </div>
            <button onClick={confirmSeatTable} className="mt-5 w-full py-3.5 rounded-xl bg-[#0F9D58] text-white text-xs font-extrabold shadow-lg">
              Start Order for {seatModalTable.name}
            </button>
          </div>
        </div>
      )}

      {/* Customization Modal */}
      {customizingItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl border p-5 shadow-2xl ${cardSurface}`}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-extrabold">{customizingItem.name}</h3>
                <p className={`text-xs ${subtleText}`}>Base Price: ₹{customizingItem.price}</p>
              </div>
              <button onClick={() => setCustomizingItem(null)} className="p-1.5 rounded-full"><X className="w-4 h-4" /></button>
            </div>
            <div className="mt-4">
              <label className="text-xs font-bold block mb-2">{customizingItem.category === "Tea & Snacks" ? "Tea / Coffee Preference" : "Spice Level"}</label>
              <div className="grid grid-cols-3 gap-2">
                {(customizingItem.category === "Tea & Snacks" ? ["Regular", "Less Sugar", "Strong / Kadak"] : ["Mild", "Medium", "Spicy"]).map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => (customizingItem.category === "Tea & Snacks" ? setCustSugar(lvl) : setCustSpice(lvl))}
                    className={`py-2 rounded-xl border text-xs font-bold ${(customizingItem.category === "Tea & Snacks" ? custSugar : custSpice) === lvl ? "bg-[#FF6A00] border-[#FF6A00] text-white" : pillInactive}`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4">
              <label className="text-xs font-bold block mb-1.5">Chef / Kitchen Note</label>
              <input type="text" value={custNote} onChange={(e) => setCustNote(e.target.value)} placeholder="e.g., Less spicy, extra chutney..." className={`w-full border rounded-xl px-3 py-2 text-xs ${cardSurface}`} />
            </div>
            <button onClick={saveCustomization} className="mt-5 w-full py-3 rounded-xl bg-[#FF6A00] text-white text-xs font-extrabold shadow-lg flex items-center justify-center gap-1.5">
              <Check className="w-4 h-4" />
              <span>Apply & Add to Order</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
