import React, { useState, useEffect, useMemo } from "react";
import {
  LayoutGrid,
  UtensilsCrossed,
  Flame,
  ReceiptIndianRupee,
  UserCheck,
  Search,
  Plus,
  Minus,
  ChefHat,
  Bell,
  CheckCircle2,
  Clock,
  Users,
  Sun,
  Moon,
  Wifi,
  WifiOff,
  QrCode,
  CreditCard,
  Banknote,
  ChevronRight,
  SlidersHorizontal,
  X,
  Send,
  Split,
  Percent,
  Coffee,
  Award,
  PhoneCall,
  Check,
  ShoppingBag,
  Volume2,
  Zap,
} from "lucide-react";

const INITIAL_TABLES = [
  { id: "T-01", name: "Table 01", zone: "AC Hall", seats: 4, status: "occupied", orderType: "Dine-In", guests: 3, timerMins: 28, waiter: "Arjun K." },
  { id: "T-02", name: "Table 02", zone: "AC Hall", seats: 2, status: "food_ready", orderType: "Dine-In", guests: 2, timerMins: 14, waiter: "Arjun K." },
  { id: "T-03", name: "Table 03", zone: "AC Hall", seats: 6, status: "available", orderType: "Dine-In", guests: 0, timerMins: 0, waiter: "Arjun K." },
  { id: "T-04", name: "Table 04", zone: "AC Hall", seats: 4, status: "bill_requested", orderType: "Dine-In", guests: 4, timerMins: 52, waiter: "Arjun K." },
  { id: "T-05", name: "Table 05", zone: "Indoor Dining", seats: 4, status: "occupied", orderType: "Dine-In", guests: 2, timerMins: 19, waiter: "Arjun K." },
  { id: "T-06", name: "Table 06", zone: "Indoor Dining", seats: 2, status: "available", orderType: "Dine-In", guests: 0, timerMins: 0, waiter: "Arjun K." },
  { id: "T-07", name: "Table 07", zone: "Indoor Dining", seats: 8, status: "occupied", orderType: "Dine-In", guests: 6, timerMins: 41, waiter: "Arjun K." },
  { id: "T-08", name: "Garden 01", zone: "Outdoor / Garden", seats: 4, status: "food_ready", orderType: "Dine-In", guests: 3, timerMins: 22, waiter: "Arjun K." },
  { id: "T-09", name: "Garden 02", zone: "Outdoor / Garden", seats: 2, status: "available", orderType: "Dine-In", guests: 0, timerMins: 0, waiter: "Arjun K." },
  { id: "TC-01", name: "Chai Token #1", zone: "Tea & Parcel Counter", seats: 2, status: "occupied", orderType: "Tea Counter Token", guests: 2, timerMins: 6, waiter: "Arjun K." },
  { id: "TC-02", name: "Chai Token #2", zone: "Tea & Parcel Counter", seats: 2, status: "available", orderType: "Tea Counter Token", guests: 0, timerMins: 0, waiter: "Arjun K." },
  { id: "TC-03", name: "Parcel #108", zone: "Tea & Parcel Counter", seats: 2, status: "bill_requested", orderType: "Parcel", guests: 1, timerMins: 12, waiter: "Arjun K." },
];

const MENU_ITEMS = [
  { id: "m1", name: "Irani Dum Chai", category: "Tea & Snacks", price: 35, veg: true, prepTime: "3m", tag: "Bestseller", isBeveragePrep: true, addOns: ["Extra Ginger (+₹5)", "Cardamom Pod", "Osmania Biscuit Pair (+₹25)"] },
  { id: "m2", name: "Kumbakonam Filter Coffee", category: "Tea & Snacks", price: 45, veg: true, prepTime: "3m", tag: "Signature", isBeveragePrep: true, addOns: ["Strong Decoction", "Jaggery Option", "Extra Foam"] },
  { id: "m3", name: "Osmania Biscuits (4 Pcs)", category: "Tea & Snacks", price: 40, veg: true, prepTime: "2m", tag: "Chai Pair", isBeveragePrep: false, addOns: ["Warm Oven Crisp", "Parcel Box (+₹5)"] },
  { id: "m4", name: "Onion Pakoda & Mint Chutney", category: "Tea & Snacks", price: 95, veg: true, prepTime: "8m", tag: "Crispy", isBeveragePrep: false, addOns: ["Extra Spicy", "Extra Chutney"] },
  { id: "m5", name: "Ghee Roast Masala Dosa", category: "South Indian / Tiffin", price: 135, veg: true, prepTime: "10m", tag: "Bestseller", isBeveragePrep: false, addOns: ["Extra Ghee (+₹20)", "Paper Crisp", "Gunpowder Podi (+₹15)", "No Onion"] },
  { id: "m6", name: "Ghee Podi Idli (3 Pcs)", category: "South Indian / Tiffin", price: 95, veg: true, prepTime: "5m", tag: "Fast", isBeveragePrep: false, addOns: ["Extra Ghee (+₹20)", "Sambar Dip", "Extra Coconut Chutney"] },
  { id: "m7", name: "Medu Vada (2 Pcs) & Sambar", category: "South Indian / Tiffin", price: 75, veg: true, prepTime: "5m", tag: "Hot", isBeveragePrep: false, addOns: ["Dipped in Sambar", "Extra Chutney"] },
  { id: "m8", name: "Paneer Tikka Angara", category: "Starters", price: 245, veg: true, prepTime: "14m", tag: "Tandoor", isBeveragePrep: false, addOns: ["Extra Mint Dip", "Extra Cheese (+₹30)", "No Onion/Garlic"] },
  { id: "m9", name: "Chicken 65 (Boneless)", category: "Starters", price: 265, veg: false, prepTime: "12m", tag: "Spicy Hit", isBeveragePrep: false, addOns: ["Extra Curry Leaves", "Lemon Wedges", "Tossed in Sauce"] },
  { id: "m10", name: "Crispy Baby Corn Chilli", category: "Starters", price: 210, veg: true, prepTime: "11m", tag: "", isBeveragePrep: false, addOns: ["Dry", "Semi-Gravy"] },
  { id: "m11", name: "Hyderabadi Chicken Dum Biryani", category: "Mains", price: 320, veg: false, prepTime: "15m", tag: "Chef Special", isBeveragePrep: false, addOns: ["Double Masala", "Extra Salan & Raita", "Boiled Egg (+₹20)"] },
  { id: "m12", name: "Paneer Butter Masala", category: "Mains", price: 250, veg: true, prepTime: "13m", tag: "Rich", isBeveragePrep: false, addOns: ["Extra Butter (+₹15)", "Extra Cheese (+₹30)", "Less Sweet"] },
  { id: "m13", name: "Chettinad Mutton Curry", category: "Mains", price: 380, veg: false, prepTime: "18m", tag: "Fiery", isBeveragePrep: false, addOns: ["Extra Pepper", "Medium Spice"] },
  { id: "m14", name: "Butter Naan (2 Pcs)", category: "Breads & Rice", price: 90, veg: true, prepTime: "6m", tag: "Tandoor", isBeveragePrep: false, addOns: ["Extra Butter (+₹15)", "Garlic Topping (+₹15)"] },
  { id: "m15", name: "Jeera Basmati Rice", category: "Breads & Rice", price: 140, veg: true, prepTime: "8m", tag: "", isBeveragePrep: false, addOns: ["Extra Ghee (+₹20)"] },
  { id: "m16", name: "Nannari Sarbath with Sabja", category: "Beverages", price: 65, veg: true, prepTime: "3m", tag: "Cooling", isBeveragePrep: true, addOns: ["Less Ice", "Extra Lemon"] },
  { id: "m17", name: "Fresh Mango Lassi", category: "Beverages", price: 110, veg: true, prepTime: "4m", tag: "Thick", isBeveragePrep: true, addOns: ["Dry Fruits Topping (+₹20)"] },
];

const INITIAL_KOTS = [
  {
    id: "KOT-101",
    tableId: "T-02",
    tableName: "Table 02",
    zone: "AC Hall",
    waiter: "Arjun K.",
    timeAgo: "1m ago",
    elapsedMins: 2,
    status: "ready",
    items: [
      { name: "Ghee Roast Masala Dosa", qty: 2, spice: "Medium", notes: "Paper crisp, sambar separate" },
      { name: "Kumbakonam Filter Coffee", qty: 2, spice: "Less Sugar", notes: "Strong decoction" },
    ],
  },
  {
    id: "KOT-102",
    tableId: "T-08",
    tableName: "Garden 01",
    zone: "Outdoor / Garden",
    waiter: "Arjun K.",
    timeAgo: "2m ago",
    elapsedMins: 4,
    status: "ready",
    items: [
      { name: "Chicken 65 (Boneless)", qty: 1, spice: "Spicy", notes: "Extra curry leaves" },
      { name: "Nannari Sarbath with Sabja", qty: 3, spice: "Normal", notes: "Less ice" },
    ],
  },
  {
    id: "KOT-103",
    tableId: "T-01",
    tableName: "Table 01",
    zone: "AC Hall",
    waiter: "Arjun K.",
    timeAgo: "8m ago",
    elapsedMins: 8,
    status: "preparing",
    items: [
      { name: "Hyderabadi Chicken Dum Biryani", qty: 2, spice: "Spicy", notes: "Extra raita" },
      { name: "Paneer Tikka Angara", qty: 1, spice: "Medium", notes: "" },
    ],
  },
  {
    id: "KOT-104",
    tableId: "TC-01",
    tableName: "Chai Token #1",
    zone: "Tea & Parcel Counter",
    waiter: "Arjun K.",
    timeAgo: "Just now",
    elapsedMins: 1,
    status: "queued",
    items: [
      { name: "Irani Dum Chai", qty: 2, spice: "Strong / Kadak", notes: "Extra ginger" },
      { name: "Osmania Biscuits (4 Pcs)", qty: 1, spice: "Normal", notes: "Warm oven crisp" },
    ],
  },
];

const INITIAL_ACTIVE_BILLS: Record<string, any[]> = {
  "T-01": [
    { uid: "b1", itemId: "m11", name: "Hyderabadi Chicken Dum Biryani", price: 320, qty: 2, spice: "Spicy", addOns: ["Extra Salan & Raita"], notes: "Extra raita" },
    { uid: "b2", itemId: "m8", name: "Paneer Tikka Angara", price: 245, qty: 1, spice: "Medium", addOns: [], notes: "" },
  ],
  "T-02": [
    { uid: "b3", itemId: "m5", name: "Ghee Roast Masala Dosa", price: 135, qty: 2, spice: "Medium", addOns: ["Paper Crisp"], notes: "Paper crisp" },
    { uid: "b4", itemId: "m2", name: "Kumbakonam Filter Coffee", price: 45, qty: 2, spice: "Less Sugar", addOns: ["Strong Decoction"], notes: "" },
  ],
  "T-04": [
    { uid: "b5", itemId: "m12", name: "Paneer Butter Masala", price: 250, qty: 2, spice: "Mild", addOns: ["Extra Butter (+₹15)"], notes: "" },
    { uid: "b6", itemId: "m14", name: "Butter Naan (2 Pcs)", price: 90, qty: 2, spice: "Normal", addOns: [], notes: "" },
    { uid: "b7", itemId: "m13", name: "Chettinad Mutton Curry", price: 380, qty: 1, spice: "Spicy", addOns: [], notes: "" },
  ],
  "T-05": [
    { uid: "b8", itemId: "m6", name: "Ghee Podi Idli (3 Pcs)", price: 95, qty: 2, spice: "Medium", addOns: ["Sambar Dip"], notes: "" },
  ],
  "T-07": [
    { uid: "b9", itemId: "m11", name: "Hyderabadi Chicken Dum Biryani", price: 320, qty: 4, spice: "Medium", addOns: [], notes: "" },
    { uid: "b10", itemId: "m9", name: "Chicken 65 (Boneless)", price: 265, qty: 2, spice: "Spicy", addOns: [], notes: "" },
  ],
  "T-08": [
    { uid: "b11", itemId: "m9", name: "Chicken 65 (Boneless)", price: 265, qty: 1, spice: "Spicy", addOns: ["Extra Curry Leaves"], notes: "" },
    { uid: "b12", itemId: "m16", name: "Nannari Sarbath with Sabja", price: 65, qty: 3, spice: "Normal", addOns: ["Less Ice"], notes: "" },
  ],
  "TC-01": [
    { uid: "b13", itemId: "m1", name: "Irani Dum Chai", price: 35, qty: 2, spice: "Strong / Kadak", addOns: ["Extra Ginger (+₹5)"], notes: "" },
    { uid: "b14", itemId: "m3", name: "Osmania Biscuits (4 Pcs)", price: 40, qty: 1, spice: "Normal", addOns: [], notes: "" },
  ],
  "TC-03": [
    { uid: "b15", itemId: "m2", name: "Kumbakonam Filter Coffee", price: 45, qty: 3, spice: "Normal", addOns: ["Strong Decoction"], notes: "" },
    { uid: "b16", itemId: "m7", name: "Medu Vada (2 Pcs) & Sambar", price: 75, qty: 2, spice: "Normal", addOns: [], notes: "" },
  ],
};

export const WaiterHandheldPOS: React.FC = () => {
  const [darkMode, setDarkMode] = useState(true);
  const [activeTab, setActiveTab] = useState("tables");
  const [isOnline, setIsOnline] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: string; id: number } | null>(null);

  const [tables, setTables] = useState(INITIAL_TABLES);
  const [selectedTableId, setSelectedTableId] = useState("T-01");
  const [zoneFilter, setZoneFilter] = useState("All Zones");
  const [statusFilter, setStatusFilter] = useState("all");
  const [tableSearch, setTableSearch] = useState("");

  const [seatingModalTable, setSeatingModalTable] = useState<any>(null);
  const [seatingConfig, setSeatingConfig] = useState({ guests: 2, orderType: "Dine-In" });

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [vegOnly, setVegOnly] = useState(false);
  const [cart, setCart] = useState<any[]>([]);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [customizingItem, setCustomizingItem] = useState<any>(null);
  const [customConfig, setCustomConfig] = useState<{
    spice: string;
    addOns: string[];
    notes: string;
    qty: number;
  }>({ spice: "Medium", addOns: [], notes: "", qty: 1 });

  const [kots, setKots] = useState(INITIAL_KOTS);
  const [kotFilter, setKotFilter] = useState("all");
  const [activeBills, setActiveBills] = useState<Record<string, any[]>>(INITIAL_ACTIVE_BILLS);

  const [applyDiscount, setApplyDiscount] = useState(false);
  const [splitMode, setSplitMode] = useState("none");
  const [splitWays, setSplitWays] = useState(2);
  const [selectedSplitUids, setSelectedSplitUids] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState("upi");
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [paymentSuccessModal, setPaymentSuccessModal] = useState<{
    tableName: string;
    amount: number;
    method: string;
  } | null>(null);

  const [fastTeaMode, setFastTeaMode] = useState(false);
  const [soundAlerts, setSoundAlerts] = useState(true);
  const [shiftStats, setShiftStats] = useState({
    tablesServed: 18,
    totalSales: 14850,
    tipsEarned: 920,
    kotsFired: 42,
    avgTurnaround: "9m 20s",
  });

  const showToast = (message: string, type = "success") => {
    setToast({ message, type, id: Date.now() });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const interval = setInterval(() => {
      setTables((prev) =>
        prev.map((t) => (t.status !== "available" ? { ...t, timerMins: t.timerMins + 1 } : t))
      );
      setKots((prev) =>
        prev.map((k) => (k.status !== "served" ? { ...k, elapsedMins: (k.elapsedMins || 1) + 1 } : k))
      );
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const currentTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) || tables[0],
    [tables, selectedTableId]
  );

  const readyKotsCount = useMemo(() => kots.filter((k) => k.status === "ready").length, [kots]);
  const activeTablesCount = useMemo(
    () => tables.filter((t) => t.status !== "available").length,
    [tables]
  );

  const handleSelectTable = (table: any, targetScreen = "menu") => {
    if (table.status === "available" && targetScreen === "menu") {
      if (fastTeaMode) {
        setSelectedTableId(table.id);
        setTables((prev) =>
          prev.map((t) =>
            t.id === table.id
              ? { ...t, status: "occupied", guests: 1, orderType: "Tea Counter Token", timerMins: 1 }
              : t
          )
        );
        setActiveTab("menu");
        showToast(`Fast Token opened on ${table.name}`, "info");
        return;
      }
      setSeatingModalTable(table);
      setSeatingConfig({
        guests: Math.min(2, table.seats),
        orderType: table.zone === "Tea & Parcel Counter" ? "Tea Counter Token" : "Dine-In",
      });
      return;
    }
    setSelectedTableId(table.id);
    setActiveTab(targetScreen);
  };

  const confirmSeatingTable = () => {
    if (!seatingModalTable) return;
    setSelectedTableId(seatingModalTable.id);
    setTables((prev) =>
      prev.map((t) =>
        t.id === seatingModalTable.id
          ? {
              ...t,
              status: "occupied",
              guests: seatingConfig.guests,
              orderType: seatingConfig.orderType,
              timerMins: 1,
            }
          : t
      )
    );
    showToast(`${seatingModalTable.name} (${seatingConfig.orderType}) opened`, "info");
    setSeatingModalTable(null);
    setActiveTab("menu");
  };

  const handleQuickCounterToken = () => {
    const freeCounter =
      tables.find((t) => t.zone === "Tea & Parcel Counter" && t.status === "available") ||
      tables.find((t) => t.status === "available");

    if (freeCounter) {
      setSelectedTableId(freeCounter.id);
      setTables((prev) =>
        prev.map((t) =>
          t.id === freeCounter.id
            ? { ...t, status: "occupied", guests: 1, orderType: "Tea Counter Token", timerMins: 1 }
            : t
        )
      );
      setActiveTab("menu");
      showToast(`Quick Counter Order started on ${freeCounter.name}`, "info");
    } else {
      const tokenNum = 109 + tables.length;
      const newId = `PK-${tokenNum}`;
      const newTokenTable = {
        id: newId,
        name: `Parcel #${tokenNum}`,
        zone: "Tea & Parcel Counter",
        seats: 2,
        status: "occupied",
        orderType: "Parcel",
        guests: 1,
        timerMins: 1,
        waiter: "Arjun K.",
      };
      setTables((prev) => [newTokenTable, ...prev]);
      setSelectedTableId(newId);
      setActiveTab("menu");
      showToast(`Created ${newTokenTable.name}`, "info");
    }
  };

  const toggleTableOrderMode = () => {
    const modes = ["Dine-In", "Parcel", "Tea Counter Token"];
    setTables((prev) =>
      prev.map((t) => {
        if (t.id !== selectedTableId) return t;
        const nextIdx = (modes.indexOf(t.orderType || "Dine-In") + 1) % modes.length;
        return { ...t, orderType: modes[nextIdx] };
      })
    );
  };

  const quickAddToCart = (item: any) => {
    const defaultPref = item.isBeveragePrep ? "Normal" : "Medium";
    setCart((prev) => {
      const existingIdx = prev.findIndex(
        (c) => c.itemId === item.id && c.spice === defaultPref && c.addOns.length === 0 && !c.notes
      );
      if (existingIdx > -1) {
        const updated = [...prev];
        updated[existingIdx].qty += 1;
        return updated;
      }
      return [
        ...prev,
        {
          uid: `${item.id}-${Date.now()}`,
          itemId: item.id,
          name: item.name,
          price: item.price,
          qty: 1,
          spice: defaultPref,
          addOns: [],
          notes: "",
        },
      ];
    });
    showToast(`Added ${item.name} to pending KOT`, "success");
  };

  const openCustomizeModal = (item: any) => {
    setCustomizingItem(item);
    setCustomConfig({
      spice: item.isBeveragePrep ? "Normal" : "Medium",
      addOns: [],
      notes: "",
      qty: 1,
    });
  };

  const confirmCustomItem = () => {
    if (!customizingItem) return;
    let extraPrice = 0;
    customConfig.addOns.forEach((addon) => {
      const match = addon.match(/\+₹(\d+)/);
      if (match) extraPrice += parseInt(match[1], 10);
    });

    setCart((prev) => [
      ...prev,
      {
        uid: `${customizingItem.id}-${Date.now()}`,
        itemId: customizingItem.id,
        name: customizingItem.name,
        price: customizingItem.price + extraPrice,
        qty: customConfig.qty,
        spice: customConfig.spice,
        addOns: customConfig.addOns,
        notes: customConfig.notes.trim(),
      },
    ]);
    showToast(`Added customized ${customizingItem.name}`, "success");
    setCustomizingItem(null);
  };

  const updateCartQty = (uid: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => (item.uid === uid ? { ...item, qty: item.qty + delta } : item))
        .filter((item) => item.qty > 0)
    );
  };

  const fireKOT = () => {
    if (cart.length === 0) return;
    const newKotId = `KOT-${105 + kots.length}`;
    const newKot = {
      id: newKotId,
      tableId: currentTable.id,
      tableName: currentTable.name,
      zone: currentTable.zone,
      waiter: "Arjun K.",
      timeAgo: "Just now",
      elapsedMins: 0,
      status: "queued",
      items: cart.map((c) => ({
        name: c.name,
        qty: c.qty,
        spice: c.spice,
        notes: [c.addOns.join(", "), c.notes].filter(Boolean).join(" • "),
      })),
    };

    setKots((prev) => [newKot, ...prev]);
    setActiveBills((prev) => {
      const existing = prev[currentTable.id] || [];
      return { ...prev, [currentTable.id]: [...existing, ...cart] };
    });
    setTables((prev) =>
      prev.map((t) =>
        t.id === currentTable.id
          ? { ...t, status: "occupied", guests: t.guests || 2, timerMins: t.timerMins || 1 }
          : t
      )
    );
    setShiftStats((prev) => ({ ...prev, kotsFired: prev.kotsFired + 1 }));
    setCart([]);
    setCartDrawerOpen(false);
    showToast(`${newKotId} fired to Kitchen for ${currentTable.name}!`, "success");
    setActiveTab("kot");
  };

  const advanceKotStatus = (kotId: string, nextStatus: string) => {
    const targetKot = kots.find((k) => k.id === kotId);
    setKots((prev) => prev.map((k) => (k.id === kotId ? { ...k, status: nextStatus } : k)));

    if (targetKot) {
      if (nextStatus === "ready") {
        setTables((prev) =>
          prev.map((t) => (t.id === targetKot.tableId ? { ...t, status: "food_ready" } : t))
        );
        showToast(`Order ready for pickup: ${targetKot.tableName}!`, "warning");
      } else if (nextStatus === "served") {
        const otherReady = kots.some(
          (k) => k.id !== kotId && k.tableId === targetKot.tableId && k.status === "ready"
        );
        if (!otherReady) {
          setTables((prev) =>
            prev.map((t) =>
              t.id === targetKot.tableId && t.status === "food_ready"
                ? { ...t, status: "occupied" }
                : t
            )
          );
        }
        showToast(`${targetKot.id} confirmed served to ${targetKot.tableName}`, "success");
      }
    }
  };

  const tableBillItems = activeBills[selectedTableId] || [];

  const billSummary = useMemo(() => {
    const subtotal = tableBillItems.reduce((sum, item) => sum + item.price * item.qty, 0);
    const discount = applyDiscount ? Math.round(subtotal * 0.1) : 0;
    const taxable = Math.max(0, subtotal - discount);
    const cgst = Math.round(taxable * 0.025);
    const sgst = Math.round(taxable * 0.025);
    const rawTotal = taxable + cgst + sgst;
    const grandTotal = Math.round(rawTotal);

    let splitAmount = grandTotal;
    if (splitMode === "equal") {
      splitAmount = Math.ceil(grandTotal / Math.max(2, splitWays));
    } else if (splitMode === "item") {
      const selectedSub = tableBillItems
        .filter((i) => selectedSplitUids.includes(i.uid))
        .reduce((s, i) => s + i.price * i.qty, 0);
      const ratio = subtotal > 0 ? selectedSub / subtotal : 0;
      splitAmount = Math.round(grandTotal * ratio);
    }

    return { subtotal, discount, cgst, sgst, grandTotal, splitAmount };
  }, [tableBillItems, applyDiscount, splitMode, splitWays, selectedSplitUids]);

  const handleRequestBillStatus = () => {
    setTables((prev) =>
      prev.map((t) => (t.id === selectedTableId ? { ...t, status: "bill_requested" } : t))
    );
    showToast(`${currentTable.name} marked Bill Pending`, "info");
  };

  const handleSettleAndFreeTable = () => {
    if (billSummary.grandTotal === 0) return;
    const settledTable = currentTable;
    const paidAmount = billSummary.grandTotal;

    setActiveBills((prev) => {
      const copy = { ...prev };
      delete copy[selectedTableId];
      return copy;
    });
    setTables((prev) =>
      prev.map((t) =>
        t.id === selectedTableId
          ? { ...t, status: "available", guests: 0, timerMins: 0, orderType: "Dine-In" }
          : t
      )
    );
    setShiftStats((prev) => ({
      ...prev,
      tablesServed: prev.tablesServed + 1,
      totalSales: prev.totalSales + paidAmount,
      tipsEarned: prev.tipsEarned + Math.round(paidAmount * 0.05),
    }));
    setApplyDiscount(false);
    setSplitMode("none");
    setSelectedSplitUids([]);
    setQrModalOpen(false);
    setPaymentSuccessModal({
      tableName: settledTable.name,
      amount: paidAmount,
      method: paymentMethod.toUpperCase(),
    });
  };

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const matchZone = zoneFilter === "All Zones" || t.zone === zoneFilter;
      const matchStatus = statusFilter === "all" || t.status === statusFilter;
      const matchSearch =
        t.name.toLowerCase().includes(tableSearch.toLowerCase()) ||
        t.id.toLowerCase().includes(tableSearch.toLowerCase()) ||
        t.zone.toLowerCase().includes(tableSearch.toLowerCase());
      return matchZone && matchStatus && matchSearch;
    });
  }, [tables, zoneFilter, statusFilter, tableSearch]);

  const filteredMenu = useMemo(() => {
    return MENU_ITEMS.filter((item) => {
      const matchCat = selectedCategory === "All" || item.category === selectedCategory;
      const matchVeg = !vegOnly || item.veg;
      const matchSearch =
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.category.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCat && matchVeg && matchSearch;
    });
  }, [selectedCategory, vegOnly, searchQuery]);

  const filteredKots = useMemo(() => {
    if (kotFilter === "all") return kots.filter((k) => k.status !== "served");
    return kots.filter((k) => k.status === kotFilter);
  }, [kots, kotFilter]);

  const cartTotalCount = cart.reduce((sum, i) => sum + i.qty, 0);
  const cartTotalAmount = cart.reduce((sum, i) => sum + i.price * i.qty, 0);

  const getTableStatusStyle = (status: string) => {
    switch (status) {
      case "available":
        return {
          label: "Available",
          badge: "bg-[#0F9D58]/15 text-[#0F9D58] border-[#0F9D58]/40",
          cardBorder: darkMode
            ? "border-[#1E3A5F] hover:border-[#0F9D58]"
            : "border-[#E2E8F0] hover:border-[#0F9D58]",
          dot: "bg-[#0F9D58]",
        };
      case "occupied":
        return {
          label: "Occupied",
          badge: "bg-[#FF6A00]/15 text-[#FF6A00] border-[#FF6A00]/40",
          cardBorder: "border-[#FF6A00]/60",
          dot: "bg-[#FF6A00]",
        };
      case "food_ready":
        return {
          label: "Food Ready!",
          badge: "bg-amber-500/20 text-amber-400 border-amber-500/50 animate-pulse",
          cardBorder: "border-amber-500 shadow-md shadow-amber-500/10",
          dot: "bg-amber-500",
        };
      case "bill_requested":
        return {
          label: "Bill Pending",
          badge: "bg-rose-500/15 text-rose-500 border-rose-500/40",
          cardBorder: "border-rose-500/60",
          dot: "bg-rose-500",
        };
      default:
        return { label: status, badge: "", cardBorder: "", dot: "bg-slate-400" };
    }
  };

  const appSurfaceClass = darkMode ? "bg-[#071426] text-slate-100" : "bg-[#F8FAFC] text-[#0B1F3B]";
  const cardSurfaceClass = darkMode
    ? "bg-[#0B1F3B] border-[#1E3A5F] text-slate-100"
    : "bg-[#FFFFFF] border-[#E2E8F0] text-[#0B1F3B] shadow-xs";

  return (
    <div className={`min-h-screen w-full flex flex-col overflow-hidden select-none tabular-nums ${appSurfaceClass}`}>
      {/* Top Hardware Status Bar */}
      <div className="px-4 py-1.5 flex items-center justify-between text-[11px] font-semibold bg-[#071426] text-slate-300 border-b border-[#1E3A5F] shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-extrabold text-[#FF6A00]">ServeMyFood</span>
          <span>•</span>
          <span className="truncate">Arjun K. (Shift #A2)</span>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => {
              setIsOnline(!isOnline);
              showToast(!isOnline ? "ServeMyFood Cloud Synced" : "Offline Queue Mode Active", "info");
            }}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold ${
              isOnline ? "bg-[#0F9D58]/20 text-[#0F9D58]" : "bg-[#FF6A00]/20 text-[#FF6A00]"
            }`}
          >
            {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            <span>{isOnline ? "LIVE SYNC" : "OFFLINE"}</span>
          </button>
          <button
            onClick={() => setDarkMode(!darkMode)}
            className="p-1 rounded-lg bg-[#0B1F3B] border border-[#1E3A5F] text-[#FF6A00]"
            aria-label="Toggle Light/Dark Theme"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* ServeMyFood Primary App Header (#0B1F3B) */}
      <header className="px-4 py-2.5 flex items-center justify-between bg-[#0B1F3B] text-white border-b border-[#1E3A5F] shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setActiveTab("tables")}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#071426] border border-[#1E3A5F] hover:border-[#FF6A00] text-left transition-all"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-sm text-white">{currentTable.name}</span>
                <span className={`w-2 h-2 rounded-full ${getTableStatusStyle(currentTable.status).dot}`} />
              </div>
              <div className="text-[10px] text-slate-300">
                {currentTable.orderType} • {currentTable.guests || 0} Guests
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#FF6A00]" />
          </button>

          <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E3A5F]/60 text-[11px] font-bold text-slate-200">
            Open: <span className="text-[#FF6A00]">{activeTablesCount}</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          {readyKotsCount > 0 && (
            <button
              onClick={() => setActiveTab("kot")}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500 text-[#0B1F3B] text-xs font-extrabold shadow-md animate-pulse"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{readyKotsCount} Ready</span>
            </button>
          )}
          <button
            onClick={() => setActiveTab("billing")}
            className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-[#0F9D58] text-white hover:bg-[#0F9D58]/90 transition-all shadow-sm"
          >
            ₹{billSummary.grandTotal}
          </button>
        </div>
      </header>

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden relative">
        <main className="flex-1 overflow-y-auto p-3.5 sm:p-4 pb-24">
          {activeTab === "tables" && (
            <div className="space-y-3.5">
              <div className="flex items-center gap-2">
                <div className={`flex-1 flex items-center gap-2 px-3 py-2.5 rounded-xl border ${cardSurfaceClass}`}>
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder="Search table, zone, token..."
                    className="w-full bg-transparent text-xs font-semibold outline-none"
                  />
                </div>
                <button
                  onClick={handleQuickCounterToken}
                  className="px-3.5 py-2.5 rounded-xl bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-[#FF6A00]/20 shrink-0 active:scale-95"
                >
                  <Coffee className="w-4 h-4" />
                  <span>+ Tea / Parcel Token</span>
                </button>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {[
                  { key: "all", label: "All", count: tables.length, color: darkMode ? "text-white" : "text-[#0B1F3B]" },
                  { key: "available", label: "Available", count: tables.filter((t) => t.status === "available").length, color: "text-[#0F9D58]" },
                  { key: "occupied", label: "Occupied", count: tables.filter((t) => t.status === "occupied").length, color: "text-[#FF6A00]" },
                  { key: "food_ready", label: "Food Ready", count: tables.filter((t) => t.status === "food_ready").length, color: "text-amber-500" },
                  { key: "bill_requested", label: "Bill Pending", count: tables.filter((t) => t.status === "bill_requested").length, color: "text-rose-500" },
                ].map((stat) => (
                  <button
                    key={stat.key}
                    onClick={() => setStatusFilter(stat.key)}
                    className={`p-2 rounded-xl border text-center transition-all active:scale-95 ${
                      statusFilter === stat.key ? "border-[#FF6A00] bg-[#FF6A00]/15" : cardSurfaceClass
                    }`}
                  >
                    <div className={`text-sm sm:text-base font-black ${stat.color}`}>{stat.count}</div>
                    <div className={`text-[10px] font-bold truncate ${darkMode ? "text-slate-300" : "text-slate-600"}`}>
                      {stat.label}
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {["All Zones", "AC Hall", "Indoor Dining", "Outdoor / Garden", "Tea & Parcel Counter"].map((zone) => (
                  <button
                    key={zone}
                    onClick={() => setZoneFilter(zone)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all ${
                      zoneFilter === zone
                        ? "bg-[#FF6A00] text-white shadow-md shadow-[#FF6A00]/20"
                        : cardSurfaceClass
                    }`}
                  >
                    {zone}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {filteredTables.map((table) => {
                  const st = getTableStatusStyle(table.status);
                  const isSelected = table.id === selectedTableId;
                  const tableTotal = (activeBills[table.id] || []).reduce((s, i) => s + i.price * i.qty, 0);

                  return (
                    <div
                      key={table.id}
                      onClick={() => handleSelectTable(table, "menu")}
                      className={`relative p-3.5 rounded-2xl border-2 cursor-pointer transition-all active:scale-[0.98] flex flex-col justify-between min-h-[142px] ${
                        st.cardBorder
                      } ${isSelected ? "ring-2 ring-[#FF6A00]" : ""} ${cardSurfaceClass}`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div>
                          <span className="font-black text-sm block">{table.name}</span>
                          <span className={`text-[10px] font-semibold ${darkMode ? "text-slate-400" : "text-slate-500"}`}>
                            {table.zone}
                          </span>
                        </div>
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${st.badge}`}>
                          {st.label}
                        </span>
                      </div>

                      <div className="my-2.5 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-1 font-bold">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          <span>{table.guests}/{table.seats}</span>
                        </div>
                        {table.status !== "available" ? (
                          <div className="flex items-center gap-1 text-[11px] text-[#FF6A00] font-extrabold">
                            <Clock className="w-3 h-3" />
                            <span>{table.timerMins}m</span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#0F9D58] font-extrabold">Tap to Seat</span>
                        )}
                      </div>

                      <div className={`pt-2 border-t flex items-center justify-between ${darkMode ? "border-[#1E3A5F]" : "border-[#E2E8F0]"}`}>
                        <span className="font-black text-xs">{tableTotal > 0 ? `₹${tableTotal}` : "₹0"}</span>
                        <div className="flex items-center gap-1.5">
                          {tableTotal > 0 && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectTable(table, "billing");
                              }}
                              className="px-2 py-1 rounded-lg bg-[#0F9D58]/15 text-[#0F9D58] hover:bg-[#0F9D58]/25 text-[10px] font-extrabold"
                            >
                              Bill
                            </button>
                          )}
                          <span className="px-2 py-1 rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] text-[10px] font-extrabold">
                            + Order
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "menu" && (
            <div className="space-y-3">
              <div className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 ${cardSurfaceClass}`}>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-[#0B1F3B] text-white text-xs font-extrabold border border-[#1E3A5F]">
                    {currentTable.name}
                  </span>
                  <button
                    onClick={toggleTableOrderMode}
                    className="px-2.5 py-1 rounded-lg bg-[#FF6A00]/15 text-[#FF6A00] border border-[#FF6A00]/30 text-xs font-extrabold flex items-center gap-1"
                  >
                    <ShoppingBag className="w-3 h-3" />
                    <span>{currentTable.orderType || "Dine-In"}</span>
                  </button>
                </div>
                <button
                  onClick={() => setActiveTab("billing")}
                  className="text-xs font-extrabold text-[#0F9D58] hover:underline"
                >
                  Running Bill: ₹{billSummary.grandTotal} →
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div className={`flex-1 flex items-center gap-2 px-3 py-2.5 rounded-xl border ${cardSurfaceClass}`}>
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search chai, dosa, biryani, naan..."
                    className="w-full bg-transparent text-xs font-semibold outline-none"
                  />
                  {searchQuery && (
                    <button onClick={() => setSearchQuery("")}>
                      <X className="w-3.5 h-3.5 text-slate-400" />
                    </button>
                  )}
                </div>

                <button
                  onClick={() => setVegOnly(!vegOnly)}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 transition-all ${
                    vegOnly ? "bg-[#0F9D58] border-[#0F9D58] text-white shadow-sm" : cardSurfaceClass
                  }`}
                >
                  <span className={`w-3 h-3 rounded-xs border flex items-center justify-center ${vegOnly ? "border-white bg-white" : "border-[#0F9D58]"}`}>
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0F9D58]" />
                  </span>
                  <span>Pure Veg</span>
                </button>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {["All", "Tea & Snacks", "South Indian / Tiffin", "Starters", "Mains", "Breads & Rice", "Beverages"].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all ${
                      selectedCategory === cat ? "bg-[#FF6A00] text-white shadow" : cardSurfaceClass
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {filteredMenu.map((item) => {
                  const inCartQty = cart.filter((c) => c.itemId === item.id).reduce((s, c) => s + c.qty, 0);
                  return (
                    <div key={item.id} className={`p-3 rounded-2xl border flex items-center justify-between gap-3 transition-all ${cardSurfaceClass}`}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className={`w-3.5 h-3.5 rounded-xs border flex items-center justify-center shrink-0 ${item.veg ? "border-[#0F9D58]" : "border-rose-500"}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${item.veg ? "bg-[#0F9D58]" : "bg-rose-500"}`} />
                          </span>
                          {item.tag && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-[#FF6A00]/15 text-[#FF6A00]">
                              {item.tag}
                            </span>
                          )}
                          <span className="text-[10px] font-semibold text-slate-400">• {item.prepTime}</span>
                        </div>
                        <h4 className="font-extrabold text-xs sm:text-sm truncate">{item.name}</h4>
                        <div className="flex items-center gap-2.5 mt-1">
                          <span className="font-black text-sm text-[#FF6A00]">₹{item.price}</span>
                          <button
                            onClick={() => openCustomizeModal(item)}
                            className={`text-[11px] font-bold underline flex items-center gap-0.5 ${darkMode ? "text-slate-300" : "text-slate-600"}`}
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>Customize</span>
                          </button>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {inCartQty > 0 ? (
                          <div className="flex items-center gap-1.5 bg-[#FF6A00] text-white rounded-xl p-1 shadow-md">
                            <button
                              onClick={() => {
                                const lastMatch = [...cart].reverse().find((c) => c.itemId === item.id);
                                if (lastMatch) updateCartQty(lastMatch.uid, -1);
                              }}
                              className="w-7 h-7 rounded-lg bg-black/20 flex items-center justify-center"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-black text-xs w-5 text-center">{inCartQty}</span>
                            <button onClick={() => quickAddToCart(item)} className="w-7 h-7 rounded-lg bg-black/20 flex items-center justify-center">
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => quickAddToCart(item)}
                            className="px-3.5 py-2.5 rounded-xl bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-white font-extrabold text-xs flex items-center gap-1 shadow-sm"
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

              {(cartTotalCount > 0 || tableBillItems.length > 0) && (
                <div className="fixed bottom-16 left-1/2 -translate-x-1/2 w-[92%] max-w-[380px] z-30">
                  <button
                    onClick={() => setCartDrawerOpen(true)}
                    className="w-full p-3.5 rounded-2xl bg-[#FF6A00] text-white shadow-xl shadow-[#FF6A00]/30 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="px-2.5 py-1 rounded-lg bg-[#0B1F3B] font-black text-xs">
                        {cartTotalCount} NEW
                      </span>
                      <div className="text-left">
                        <div className="font-black text-xs">₹{cartTotalAmount} Pending</div>
                        <div className="text-[10px] text-orange-100">
                          {tableBillItems.length} already fired • Tap to review
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 font-extrabold text-xs">
                      <span>Fire KOT</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === "kot" && (
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-2">
                {[
                  { id: "queued", label: "Queued", count: kots.filter((k) => k.status === "queued").length, color: "text-slate-400" },
                  { id: "preparing", label: "Preparing", count: kots.filter((k) => k.status === "preparing").length, color: "text-[#FF6A00]" },
                  { id: "ready", label: "Ready Pickup", count: kots.filter((k) => k.status === "ready").length, color: "text-amber-500" },
                  { id: "served", label: "Served", count: kots.filter((k) => k.status === "served").length, color: "text-[#0F9D58]" },
                ].map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setKotFilter(kotFilter === s.id ? "all" : s.id)}
                    className={`p-2.5 rounded-xl border text-center transition-all ${
                      kotFilter === s.id ? "border-[#FF6A00] bg-[#FF6A00]/15" : cardSurfaceClass
                    }`}
                  >
                    <div className={`text-base font-black ${s.color}`}>{s.count}</div>
                    <div className="text-[10px] font-bold truncate text-slate-400">{s.label}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredKots.map((kot) => (
                  <div key={kot.id} className={`p-3.5 rounded-2xl border-2 flex flex-col justify-between ${cardSurfaceClass}`}>
                    <div>
                      <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-[#1E3A5F]/40">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-sm">{kot.tableName}</span>
                            <span className="text-[11px] font-extrabold text-[#FF6A00]">#{kot.id}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {kot.waiter} • {kot.elapsedMins}m elapsed
                          </div>
                        </div>
                        <span className="px-2 py-1 rounded-lg text-[10px] font-extrabold bg-[#FF6A00]/15 text-[#FF6A00]">
                          {kot.status.toUpperCase()}
                        </span>
                      </div>
                      <ul className="space-y-2 mb-3">
                        {kot.items.map((item, idx) => (
                          <li key={idx} className="text-xs">
                            <span className="font-bold">
                              <span className="text-[#FF6A00] font-black mr-1.5">{item.qty}×</span>
                              {item.name}
                            </span>
                            {item.notes && <p className="text-[11px] text-amber-500 pl-5">Chef Note: {item.notes}</p>}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="pt-2 border-t border-[#1E3A5F]/40 flex items-center gap-2">
                      {kot.status === "queued" && (
                        <button onClick={() => advanceKotStatus(kot.id, "preparing")} className="flex-1 py-2.5 rounded-xl bg-[#FF6A00]/20 text-[#FF6A00] font-extrabold text-xs">
                          Start Preparing
                        </button>
                      )}
                      {kot.status === "preparing" && (
                        <button onClick={() => advanceKotStatus(kot.id, "ready")} className="flex-1 py-2.5 rounded-xl bg-amber-500 text-[#0B1F3B] font-extrabold text-xs">
                          Mark Ready
                        </button>
                      )}
                      {kot.status === "ready" && (
                        <button onClick={() => advanceKotStatus(kot.id, "served")} className="flex-1 py-3 rounded-xl bg-[#0F9D58] text-white font-extrabold text-xs flex items-center justify-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Mark Served</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "billing" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className={`p-4 rounded-2xl border flex flex-col justify-between ${cardSurfaceClass}`}>
                <div>
                  <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#1E3A5F]/40">
                    <div>
                      <h3 className="font-black text-base">{currentTable.name} Folio</h3>
                      <p className="text-[11px] text-slate-400">{currentTable.orderType} • {tableBillItems.length} line items</p>
                    </div>
                    <button onClick={() => setActiveTab("menu")} className="px-2.5 py-1.5 rounded-xl bg-[#FF6A00]/15 text-[#FF6A00] font-extrabold text-xs">
                      + Add Items
                    </button>
                  </div>
                  <div className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
                    {tableBillItems.map((item) => {
                      const isCheckedForSplit = selectedSplitUids.includes(item.uid);
                      return (
                        <div
                          key={item.uid}
                          onClick={() => {
                            if (splitMode !== "item") return;
                            setSelectedSplitUids((prev) =>
                              prev.includes(item.uid) ? prev.filter((id) => id !== item.uid) : [...prev, item.uid]
                            );
                          }}
                          className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${
                            isCheckedForSplit && splitMode === "item" ? "border-[#FF6A00] bg-[#FF6A00]/15" : cardSurfaceClass
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {splitMode === "item" && (
                              <div className={`w-4 h-4 rounded flex items-center justify-center border ${isCheckedForSplit ? "bg-[#FF6A00] border-[#FF6A00] text-white" : "border-slate-500"}`}>
                                {isCheckedForSplit && <Check className="w-3 h-3" />}
                              </div>
                            )}
                            <span className="font-extrabold truncate">{item.qty}× {item.name}</span>
                          </div>
                          <span className="font-black ml-2">₹{item.price * item.qty}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                {tableBillItems.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-[#1E3A5F]/40 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <button
                        onClick={() => setApplyDiscount(!applyDiscount)}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-extrabold border ${
                          applyDiscount ? "bg-[#0F9D58] border-[#0F9D58] text-white" : cardSurfaceClass
                        }`}
                      >
                        <Percent className="w-3.5 h-3.5" />
                        <span>{applyDiscount ? "10% Promo Applied" : "Apply 10% Discount"}</span>
                      </button>
                      <button onClick={handleRequestBillStatus} className="text-rose-500 font-extrabold hover:underline">
                        Mark Bill Pending
                      </button>
                    </div>
                    <div className="flex justify-between text-base font-black pt-2 border-t border-[#1E3A5F]/40">
                      <span>Grand Total</span>
                      <span className="text-[#FF6A00]">₹{billSummary.grandTotal}</span>
                    </div>
                  </div>
                )}
              </div>

              {tableBillItems.length > 0 && (
                <div className={`p-4 rounded-2xl border flex flex-col justify-between space-y-4 ${cardSurfaceClass}`}>
                  <div>
                    <div className="flex items-center gap-1.5 font-extrabold text-xs uppercase text-slate-400 mb-2">
                      <Split className="w-3.5 h-3.5 text-[#FF6A00]" />
                      <span>Split Bill Modes</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 mb-3">
                      {[
                        { id: "none", label: "Full Bill" },
                        { id: "equal", label: "Equal Split" },
                        { id: "item", label: "Split by Item" },
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          onClick={() => setSplitMode(mode.id)}
                          className={`py-2 rounded-xl text-xs font-extrabold border ${
                            splitMode === mode.id ? "bg-[#FF6A00] text-white border-[#FF6A00]" : cardSurfaceClass
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                    {splitMode === "equal" && (
                      <div className="p-3 rounded-xl border border-[#1E3A5F]/40 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold">Guests:</span>
                          <button onClick={() => setSplitWays(Math.max(2, splitWays - 1))} className="w-7 h-7 rounded-lg bg-[#0B1F3B] text-white flex items-center justify-center">
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-black text-sm">{splitWays}</span>
                          <button onClick={() => setSplitWays(Math.min(10, splitWays + 1))} className="w-7 h-7 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center">
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <span className="font-black text-sm text-[#0F9D58]">₹{billSummary.splitAmount}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="grid grid-cols-3 gap-2 mb-3">
                      {[
                        { id: "upi", label: "UPI QR", icon: QrCode },
                        { id: "cash", label: "Cash", icon: Banknote },
                        { id: "card", label: "Card", icon: CreditCard },
                      ].map((pm) => {
                        const Icon = pm.icon;
                        return (
                          <button
                            key={pm.id}
                            onClick={() => setPaymentMethod(pm.id)}
                            className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 text-xs font-extrabold ${
                              paymentMethod === pm.id ? "bg-[#0F9D58]/15 border-[#0F9D58] text-[#0F9D58]" : cardSurfaceClass
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                            <span>{pm.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    {paymentMethod === "upi" && (
                      <button
                        onClick={() => setQrModalOpen(true)}
                        className="w-full p-3 rounded-xl border border-[#1E3A5F]/40 flex items-center justify-between mb-3"
                      >
                        <span className="font-extrabold text-xs">Show ServeMyFood UPI QR</span>
                        <span className="text-[11px] font-extrabold text-[#FF6A00]">Expand QR →</span>
                      </button>
                    )}
                    <button
                      onClick={handleSettleAndFreeTable}
                      className="w-full py-3.5 rounded-2xl bg-[#0F9D58] text-white font-extrabold text-xs flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Settle & Free Table (₹{billSummary.grandTotal})</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "shift" && (
            <div className="space-y-4">
              <div className={`p-4 rounded-2xl border flex items-center justify-between ${cardSurfaceClass}`}>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-[#FF6A00] text-white font-black text-base flex items-center justify-center">
                    AK
                  </div>
                  <div>
                    <h3 className="font-black text-sm">Arjun Karthikeyan</h3>
                    <p className="text-xs text-slate-400">Senior Captain • ServeMyFood Floor #1</p>
                  </div>
                </div>
                <Award className="w-6 h-6 text-[#FF6A00]" />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {[
                  { label: "Tables Served", value: shiftStats.tablesServed, accent: "text-[#FF6A00]" },
                  { label: "Open Tables", value: activeTablesCount, accent: "text-amber-500" },
                  { label: "Total Sales", value: `₹${shiftStats.totalSales.toLocaleString()}`, accent: "text-[#0F9D58]" },
                  { label: "Tips Collected", value: `₹${shiftStats.tipsEarned}`, accent: "text-[#0F9D58]" },
                  { label: "Avg Turnaround", value: shiftStats.avgTurnaround, accent: darkMode ? "text-white" : "text-[#0B1F3B]" },
                ].map((kpi, idx) => (
                  <div key={idx} className={`p-3 rounded-2xl border ${cardSurfaceClass}`}>
                    <div className="text-[11px] font-bold text-slate-400">{kpi.label}</div>
                    <div className={`text-base font-black mt-0.5 ${kpi.accent}`}>{kpi.value}</div>
                  </div>
                ))}
              </div>

              <div className={`p-4 rounded-2xl border space-y-3 ${cardSurfaceClass}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Zap className="w-4 h-4 text-[#FF6A00]" />
                    <span className="font-extrabold text-xs">Tea Counter / Parcel Fast Mode</span>
                  </div>
                  <button onClick={() => setFastTeaMode(!fastTeaMode)} className={`w-11 h-6 rounded-full p-0.5 ${fastTeaMode ? "bg-[#0F9D58]" : "bg-slate-600"}`}>
                    <div className={`w-5 h-5 rounded-full bg-white transition-transform ${fastTeaMode ? "translate-x-5" : "translate-x-0"}`} />
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Volume2 className="w-4 h-4 text-[#FF6A00]" />
                    <span className="font-extrabold text-xs">Food Ready Sound & Haptic Alerts</span>
                  </div>
                  <button onClick={() => setSoundAlerts(!soundAlerts)} className={`w-11 h-6 rounded-full p-0.5 ${soundAlerts ? "bg-[#0F9D58]" : "bg-slate-600"}`}>
                    <div className={`w-5 h-5 rounded-full bg-white transition-transform ${soundAlerts ? "translate-x-5" : "translate-x-0"}`} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button onClick={() => showToast("Priority Buzzer sent to Kitchen!", "warning")} className={`p-3.5 rounded-2xl border text-left ${cardSurfaceClass}`}>
                  <ChefHat className="w-5 h-5 text-[#FF6A00] mb-1.5" />
                  <div className="font-extrabold text-xs">Expedite Kitchen</div>
                </button>
                <button onClick={() => showToast("Manager paged to " + currentTable.name, "info")} className={`p-3.5 rounded-2xl border text-left ${cardSurfaceClass}`}>
                  <PhoneCall className="w-5 h-5 text-[#0F9D58] mb-1.5" />
                  <div className="font-extrabold text-xs">Call Floor Manager</div>
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Bottom Thumb Nav */}
      <nav className="fixed bottom-0 inset-x-0 px-2 py-2 bg-[#0B1F3B] border-t border-[#1E3A5F] flex items-center justify-around z-20">
        {[
          { id: "tables", label: "Tables", icon: LayoutGrid },
          { id: "menu", label: "Order", icon: UtensilsCrossed, badge: cartTotalCount || null },
          { id: "kot", label: "KOTs", icon: Flame, badge: readyKotsCount || null, alert: readyKotsCount > 0 },
          { id: "billing", label: "Bill", icon: ReceiptIndianRupee },
          { id: "shift", label: "Shift", icon: UserCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-center justify-center px-3 py-1 rounded-xl ${active ? "text-[#FF6A00]" : "text-slate-300"}`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {tab.badge !== null && (
                  <span className={`absolute -top-1.5 -right-2.5 px-1.5 min-w-[16px] h-4 rounded-full text-[9px] font-black flex items-center justify-center ${tab.alert ? "bg-amber-500 text-[#0B1F3B]" : "bg-[#FF6A00] text-white"}`}>
                    {tab.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-extrabold mt-0.5">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {seatingModalTable && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-3">
          <div className={`w-full max-w-sm rounded-3xl border p-4 space-y-4 ${cardSurfaceClass}`}>
            <div className="flex items-start justify-between">
              <h3 className="font-black text-base">{seatingModalTable.name}</h3>
              <button onClick={() => setSeatingModalTable(null)} className="p-1.5 rounded-xl bg-[#071426] text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {["Dine-In", "Parcel", "Tea Counter Token"].map((mode) => (
                <button
                  key={mode}
                  onClick={() => setSeatingConfig((prev) => ({ ...prev, orderType: mode }))}
                  className={`py-2 px-1.5 rounded-xl text-[11px] font-extrabold border ${seatingConfig.orderType === mode ? "bg-[#FF6A00] text-white border-[#FF6A00]" : cardSurfaceClass}`}
                >
                  {mode === "Tea Counter Token" ? "Tea Token" : mode}
                </button>
              ))}
            </div>
            <button onClick={confirmSeatingTable} className="w-full py-3.5 rounded-xl bg-[#0F9D58] text-white font-extrabold text-xs">
              Seat Guests & Open Menu →
            </button>
          </div>
        </div>
      )}

      {customizingItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-3">
          <div className={`w-full max-w-md rounded-3xl border p-4 space-y-4 ${cardSurfaceClass}`}>
            <div className="flex items-start justify-between">
              <h3 className="font-black text-base">{customizingItem.name}</h3>
              <button onClick={() => setCustomizingItem(null)} className="p-1.5 rounded-xl bg-[#071426] text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(customizingItem.isBeveragePrep ? ["Less Sugar", "No Sugar", "Strong / Kadak"] : ["Mild", "Medium", "Spicy"]).map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setCustomConfig((prev) => ({ ...prev, spice: lvl }))}
                  className={`py-2 rounded-xl text-xs font-extrabold border ${customConfig.spice === lvl ? "bg-[#FF6A00] text-white border-[#FF6A00]" : cardSurfaceClass}`}
                >
                  {lvl}
                </button>
              ))}
            </div>
            <button onClick={confirmCustomItem} className="w-full py-3 rounded-xl bg-[#FF6A00] text-white font-extrabold text-xs">
              Add to KOT Cart
            </button>
          </div>
        </div>
      )}

      {cartDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end">
          <div className={`w-full rounded-t-3xl border-t p-4 max-h-[84%] flex flex-col ${cardSurfaceClass}`}>
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-[#1E3A5F]/40">
              <h3 className="font-black text-base">Order Cart • {currentTable.name}</h3>
              <button onClick={() => setCartDrawerOpen(false)} className="p-2 rounded-xl bg-[#071426] text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {cart.map((c) => (
                <div key={c.uid} className="p-3 rounded-2xl border border-[#1E3A5F]/40 flex items-center justify-between">
                  <div>
                    <div className="font-extrabold text-xs">{c.name}</div>
                    <div className="font-black text-xs text-[#FF6A00]">₹{c.price * c.qty}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => updateCartQty(c.uid, -1)} className="w-7 h-7 rounded-lg bg-[#0B1F3B] text-white flex items-center justify-center"><Minus className="w-3.5 h-3.5" /></button>
                    <span className="font-black text-xs">{c.qty}</span>
                    <button onClick={() => updateCartQty(c.uid, 1)} className="w-7 h-7 rounded-lg bg-[#FF6A00] text-white flex items-center justify-center"><Plus className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
            <button disabled={cart.length === 0} onClick={fireKOT} className="mt-3 w-full py-3.5 rounded-2xl bg-[#FF6A00] text-white font-extrabold text-xs flex items-center justify-center gap-2">
              <Send className="w-4 h-4" />
              <span>Fire KOT to Kitchen</span>
            </button>
          </div>
        </div>
      )}

      {qrModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className={`w-full max-w-xs rounded-3xl border p-5 text-center space-y-4 ${cardSurfaceClass}`}>
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase text-[#FF6A00]">ServeMyFood UPI</span>
              <button onClick={() => setQrModalOpen(false)} className="p-1.5 rounded-xl bg-[#071426] text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="text-2xl font-black text-[#0F9D58]">₹{billSummary.splitAmount}</div>
            <button onClick={handleSettleAndFreeTable} className="w-full py-3 rounded-xl bg-[#0F9D58] text-white font-extrabold text-xs">
              Confirm Paid & Free Table
            </button>
          </div>
        </div>
      )}

      {paymentSuccessModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className={`w-full max-w-sm rounded-3xl border p-6 text-center space-y-4 ${cardSurfaceClass}`}>
            <CheckCircle2 className="w-12 h-12 text-[#0F9D58] mx-auto" />
            <h3 className="font-black text-lg">Payment Settled!</h3>
            <button onClick={() => { setPaymentSuccessModal(null); setActiveTab("tables"); }} className="w-full py-3 rounded-xl bg-[#0F9D58] text-white font-extrabold text-xs">
              Back to Floor Map
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-[340px] pointer-events-none">
          <div className="px-3.5 py-2.5 rounded-2xl shadow-xl border text-xs font-extrabold flex items-center gap-2 bg-[#0F9D58] border-emerald-300 text-white">
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
};
