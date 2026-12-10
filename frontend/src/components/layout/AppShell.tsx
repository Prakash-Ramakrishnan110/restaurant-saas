import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { isNativeApp } from "../../native/bridge";
import { connectBranchLiveSync, triggerLiveSync, useLiveSync } from "../../realtime/liveSync";
import { MobileBottomNav } from "./MobileBottomNav";
import { MobileMoreSheet } from "./MobileMoreSheet";
import {
  LogOut,
  Sun,
  Moon,
  Globe,
  Wifi,
  WifiOff,
  Menu,
  X,
  Search,
  LayoutDashboard,
  Utensils,
  Receipt,
  ChefHat,
  LifeBuoy,
  Megaphone,
  CheckCircle2,
  Clock,
  RefreshCw,
  Volume2,
  VolumeX,
  Users,
  ShieldCheck,
  FileText,
  BarChart2,
  UtensilsCrossed,
  Activity,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { isSoundEnabled, setSoundEnabled, testSoundAlert } from "../../utils/soundAlerts";
import { EngineVisualAlert, soundEngine } from "../../sound/engine";
import { BrandLogo } from "../brand/BrandLogo";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { OfflineBanner } from "../app/OfflineBanner";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { apiClient } from "../../api/client";
import { ordersApi, Order } from "../../api/orders";
import { unwrapList, ListResponse } from "../../api/pagination";
import { getNavigationGroups, NavItem } from "../../app/navigation";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import {
  getOfflineOrderQueue,
  replayOfflineOrders,
  removeOfflineOrder,
  removeConflictItemsAndRetry,
  OfflineOrderQueueEntry,
} from "../../utils/offlineQueue";

declare const __APP_VERSION__: string;
declare const __GIT_HASH__: string;

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    memberships,
    activeTenant,
    activeRole,
    branches = [],
    activeBranchId,
    selectTenant,
    selectBranch,
    logout,
    can,
  } = useAuth();
  const { theme, setTheme } = useTheme();
  const { i18n } = useTranslation();
  const nativeApp = isNativeApp();
  const [moreOpen, setMoreOpen] = useState(false);
  const isTa = i18n.language.startsWith("ta");
  const taLabels: Record<string, string> = {
    "Daily work": "தினசரி பணிகள்",
    Inventory: "சரக்கு",
    "Restaurant setup": "உணவக அமைப்பு",
    Team: "குழு",
    Settings: "அமைப்புகள்",
    "Kitchen Station": "சமையலறை பிரிவு",
    "Floor Service": "தள சேவை",
    "Billing & Register": "பில்லிங் & பதிவேடு",
    "Super Admin": "சூப்பர் அட்மின்",
    Dashboard: "டாஷ்போர்டு",
    "Counter POS": "கவுண்டர் POS",
    "Counter Orders": "கவுண்டர் ஆர்டர்கள்",
    "Tables and Orders": "மேஜைகள் & ஆர்டர்கள்",
    "Live Orders": "நேரலை ஆர்டர்கள்",
    "Ready to Serve": "பரிமாறத் தயார்",
    "Ready for Pickup": "எடுக்கத் தயார்",
    "Kitchen KDS": "சமையலறை திரை",
    "Cashier Billing": "காசாளர் பில்லிங்",
    Bills: "பில்கள்",
    "Shift Close": "ஷிப்ட் முடிவு",
    Menu: "மெனு",
    Translations: "மொழிபெயர்ப்பு",
    "Today's Availability": "இன்றைய இருப்பு",
    Feedback: "கருத்துகள்",
    Onboarding: "தொடக்க அமைப்பு",
    Branches: "கிளைகள்",
    "Venue Layout": "தள அமைப்பு",
    "QR Codes": "QR குறியீடுகள்",
    Staff: "பணியாளர்கள்",
    Branding: "பிராண்டிங்",
    "Venue Settings": "உணவக அமைப்புகள்",
    "Your Plan & Billing": "திட்டம் & கட்டணம்",
    "Help Center": "உதவி மையம்",
    Stock: "சரக்கு",
    "Receive stock": "சரக்கு வரவு",
    Wastage: "வீணாகும் பொருட்கள்",
    Counts: "கணக்கெடுப்பு",
    Recipes: "செய்முறைகள்",
    "Suppliers and Orders": "சப்ளையர்கள் & ஆர்டர்கள்",
    "Inventory reports": "சரக்கு அறிக்கைகள்",
    "Inventory settings": "சரக்கு அமைப்புகள்",
  };
  const trNav = (en: string) => (isTa ? taLabels[en] || en : en);
  const location = useLocation();
  const navigate = useNavigate();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem("smf:sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("smf:sidebar-collapsed", next ? "1" : "0");
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [soundUnlocked, setSoundUnlocked] = useState<boolean>(() => soundEngine.isUnlocked());
  const [showSoundOffBanner, setShowSoundOffBanner] = useState<boolean>(false);
  const [liveFeedState, setLiveFeedState] = useState<"IDLE" | "LIVE" | "RECONNECTING">("IDLE");
  const [latestSoundAlert, setLatestSoundAlert] = useState<EngineVisualAlert | null>(null);
  const latestSeqRef = useRef<number | null>(null);
  const pollFailCountRef = useRef<number>(0);

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) {
      void soundEngine.unlock();
      testSoundAlert();
    }
  };

  useEffect(() => {
    const unsub = soundEngine.subscribe((snap) => {
      setSoundUnlocked(snap.unlocked);
      setSoundOn(snap.preferences.soundEnabled);
      if (snap.unlocked && snap.preferences.soundEnabled) {
        setShowSoundOffBanner(false);
      }
      if (snap.latestAlert) {
        setLatestSoundAlert(snap.latestAlert);
      }
    });
    return unsub;
  }, []);

  const isSoundCriticalRole = ["KITCHEN", "WAITER", "CASHIER"].includes(
    (activeRole || "").toUpperCase()
  );

  useEffect(() => {
    if (!isSoundCriticalRole || (soundUnlocked && soundOn)) {
      setShowSoundOffBanner(false);
      return;
    }
    const timerId = window.setTimeout(() => {
      setShowSoundOffBanner(true);
    }, 60000);
    return () => window.clearTimeout(timerId);
  }, [isSoundCriticalRole, soundUnlocked, soundOn]);

  useEffect(() => {
    const roleUpper = (activeRole || "").toUpperCase();
    const canPollEvents =
      Boolean(user) &&
      !user?.is_platform_admin &&
      !location.pathname.startsWith("/admin") &&
      Boolean(activeTenant?.tenant_id) &&
      ["OWNER", "BRANCH_MANAGER", "CASHIER", "WAITER", "KITCHEN"].includes(roleUpper);

    if (!canPollEvents) {
      setLiveFeedState("IDLE");
      soundEngine.clearAllRepeats();
      setLatestSoundAlert(null);
      return;
    }

    soundEngine.ensureRoleDefaults(roleUpper, {
      businessType: activeTenant?.business_type,
      venueProfile: activeTenant?.venue_profile,
    });

    if (typeof ordersApi.getSoundDefaults === "function") {
      void ordersApi
        .getSoundDefaults()
        .then((res) => {
          const branchLang = res?.data?.voice_language;
          if (branchLang && soundEngine.getPreferences().voiceLanguage === "AUTO") {
            soundEngine.updatePreferences({ voiceLanguage: branchLang });
          }
        })
        .catch(() => {
          // Ignore sound defaults fetch errors
        });
    }

    let cancelled = false;
    let timerId: number | undefined;
    latestSeqRef.current = null;
    pollFailCountRef.current = 0;

    const pollOnce = async () => {
      if (cancelled || typeof ordersApi.getEventFeed !== "function") return;
      try {
        const sinceParam = latestSeqRef.current ?? 0;
        const res = await ordersApi.getEventFeed({ since: sinceParam });
        if (cancelled) return;
        const data = res?.data;
        if (data && typeof data === "object" && Array.isArray(data.events)) {
          const wasReconnecting = pollFailCountRef.current >= 2;
          pollFailCountRef.current = 0;
          setLiveFeedState("LIVE");

          if (latestSeqRef.current === null) {
            // Initial dashboard load: silently sync cursor to latest_seq without replaying old alerts
            latestSeqRef.current = typeof data.latest_seq === "number" ? data.latest_seq : 0;
          } else {
            if (typeof data.latest_seq === "number") {
              latestSeqRef.current = data.latest_seq;
            }
            if (data.events.length > 0) {
              const nowMs = Date.now();
              const freshEvents = data.events.filter((ev) => {
                if (!ev.created_at) return true;
                const ts = Date.parse(ev.created_at);
                return Number.isNaN(ts) || nowMs - ts <= 120000;
              });
              if (freshEvents.length > 0) {
                soundEngine.enqueueBatch(freshEvents, { isReconnect: wasReconnecting });
                triggerLiveSync({ source: "events_feed", count: freshEvents.length });
              }
            }
          }
        }
      } catch {
        if (cancelled) return;
        pollFailCountRef.current += 1;
        if (pollFailCountRef.current === 2) {
          setLiveFeedState("RECONNECTING");
          soundEngine.playDisconnectTone();
        }
      }
    };

    const scheduleNext = () => {
      if (cancelled) return;
      const delay = document.visibilityState === "visible" ? 3000 : 15000;
      timerId = window.setTimeout(async () => {
        await pollOnce();
        scheduleNext();
      }, delay);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && !cancelled) {
        if (timerId !== undefined) window.clearTimeout(timerId);
        void pollOnce().then(scheduleNext);
      }
    };

    void pollOnce().then(scheduleNext);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [user, activeTenant?.tenant_id, activeRole]);

  const [activeOrdersCount, setActiveOrdersCount] = useState<number>(0);
  const [readyOrdersCount, setReadyOrdersCount] = useState<number>(0);
  const [pendingRequestsCount, setPendingRequestsCount] = useState<number>(0);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);
  const [offlineQueue, setOfflineQueue] = useState<OfflineOrderQueueEntry[]>(() =>
    getOfflineOrderQueue()
  );
  const [queueDrawerOpen, setQueueDrawerOpen] = useState<boolean>(false);
  const [isSyncingQueue, setIsSyncingQueue] = useState<boolean>(false);
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  useEffect(() => {
    if (isNativeApp()) return;
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const handleSyncOfflineQueue = useCallback(async () => {
    setIsSyncingQueue(true);
    try {
      await replayOfflineOrders();
      setOfflineQueue(getOfflineOrderQueue());
    } finally {
      setIsSyncingQueue(false);
    }
  }, []);

  useEffect(() => {
    const refreshQueue = () => setOfflineQueue(getOfflineOrderQueue());
    const handleOnline = () => {
      setIsOnline(true);
      if (getOfflineOrderQueue().some((q) => q.status === "QUEUED")) {
        void handleSyncOfflineQueue();
      }
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("smf-offline-queue-updated", refreshQueue);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("smf-offline-queue-updated", refreshQueue);
    };
  }, [handleSyncOfflineQueue]);

  const [venueProfile, setVenueProfile] = useState<string>(
    () => (activeTenant as any)?.venue_profile || ""
  );
  const [businessType, setBusinessType] = useState<string>(
    () => (activeTenant as any)?.business_type || ""
  );
  const [allowsRoomService, setAllowsRoomService] = useState<boolean>(false);
  const [deliveryEnabled, setDeliveryEnabled] = useState<boolean>(false);
  const [usesTables, setUsesTables] = useState<boolean>(() => {
    const tenant: any = activeTenant;
    if (!tenant) return true;
    if (
      tenant.uses_tables === false ||
      tenant.business_type === "TEA_SHOP" ||
      tenant.business_type === "BAKERY" ||
      tenant.business_type === "FOOD_COURT" ||
      tenant.business_type === "FOOD_TRUCK_COURT" ||
      tenant.business_type === "QUICK_SERVICE" ||
      tenant.venue_profile === "QUICK_SERVICE"
    ) {
      return false;
    }
    return true;
  });

  useEffect(() => {
    const tenant: any = activeTenant;
    if (!tenant) return;
    if (tenant.business_type) {
      setBusinessType(tenant.business_type);
      if (
        tenant.business_type === "TEA_SHOP" ||
        tenant.business_type === "BAKERY" ||
        tenant.business_type === "FOOD_COURT" ||
        tenant.business_type === "FOOD_TRUCK_COURT" ||
        tenant.business_type === "QUICK_SERVICE" ||
        tenant.venue_profile === "QUICK_SERVICE" ||
        tenant.uses_tables === false
      ) {
        setUsesTables(false);
      }
    }
    if (tenant.venue_profile) {
      setVenueProfile(tenant.venue_profile);
    }
    if (
      tenant.uses_tables === false ||
      tenant.business_type === "TEA_SHOP" ||
      tenant.business_type === "QUICK_SERVICE" ||
      tenant.venue_profile === "QUICK_SERVICE"
    ) {
      setUsesTables(false);
    }
    const role = (tenant.role || "").toUpperCase();
    if (!user || user.is_platform_admin || (role && !["OWNER", "MANAGER"].includes(role))) {
      return;
    }
    apiClient
      .get<any>("/business/")
      .then((res) => {
        const bType = res.data?.business_type;
        const vProf = res.data?.venue_profile;
        const roomSvc =
          res.data?.allows_room_service ??
          res.data?.business_settings?.allows_room_service ??
          (bType === "HOTEL" || vProf === "HOTEL_RESTAURANT");
        setBusinessType(bType || "");
        setVenueProfile(vProf || "");
        setAllowsRoomService(!!roomSvc);
        setDeliveryEnabled(Boolean(res.data?.delivery_enabled));
        if (
          bType === "TEA_SHOP" ||
          bType === "BAKERY" ||
          bType === "FOOD_COURT" ||
          bType === "FOOD_TRUCK_COURT" ||
          bType === "QUICK_SERVICE" ||
          vProf === "QUICK_SERVICE"
        ) {
          setUsesTables(false);
        } else {
          setUsesTables(true);
        }
      })
      .catch(() => {});
  }, [activeTenant]);

  // Live order counts polling for badges
  useEffect(() => {
    if (!user || user.is_platform_admin) return;

    const pollCounts = async () => {
      try {
        const [res, reqRes] = await Promise.all([
          ordersApi.getOrders(),
          ordersApi
            .getServiceRequests("PENDING", activeBranchId || undefined)
            .catch(() => ({ data: [] })),
        ]);
        const orders = unwrapList<Order>(res.data);
        const reqs = unwrapList<any>(reqRes.data);
        const active = orders.filter((o) => o.status === "NEW" || o.status === "PREPARING").length;
        const ready = orders.filter((o) => o.status === "READY").length;
        const pendingApprovals = orders.filter((o) => o.status === "PENDING_APPROVAL").length;
        setActiveOrdersCount(active);
        setReadyOrdersCount(ready);
        setPendingRequestsCount(reqs.length);
        setPendingApprovalsCount(pendingApprovals);
      } catch {
        // Silently skip if network or endpoint fails
      }
    };

    pollCounts();
    const timer = setInterval(pollCounts, 15000);
    return () => clearInterval(timer);
  }, [user]);

  // Sync sidebar capabilities with the selected branch whenever activeBranchId changes
  useEffect(() => {
    if (!user || user.is_platform_admin || !activeBranchId) return;
    apiClient
      .get<any>(`/branches/${activeBranchId}/capabilities/`)
      .then((res) => {
        if (typeof res.data?.uses_tables === "boolean") {
          setUsesTables(res.data.uses_tables);
        }
        if (typeof res.data?.allows_room_service === "boolean") {
          setAllowsRoomService(res.data.allows_room_service);
        }
      })
      .catch(() => undefined);
  }, [user, activeBranchId]);

  useEffect(() => {
    if (!user || user.is_platform_admin) return;
    let cleanup: (() => void) | undefined;
    const branchId = activeBranchId || activeTenant?.branch_ids?.[0];
    if (branchId) {
      cleanup = connectBranchLiveSync(branchId);
    } else if (can("branch.view")) {
      void apiClient
        .get<any>("/branches/")
        .then((res) => {
          const list = unwrapList<any>(res.data);
          if (list[0]?.id) {
            cleanup = connectBranchLiveSync(list[0].id);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      if (cleanup) cleanup();
    };
  }, [user, activeTenant?.tenant_id, activeBranchId]);

  useLiveSync(() => {
    if (!user || user.is_platform_admin) return;
    void (async () => {
      try {
        const [res, reqRes] = await Promise.all([
          ordersApi.getOrders(),
          ordersApi
            .getServiceRequests("PENDING", activeBranchId || undefined)
            .catch(() => ({ data: [] })),
        ]);
        const list = unwrapList<Order>(res.data);
        const reqs = unwrapList<any>(reqRes.data);
        setActiveOrdersCount(
          list.filter((o) => ["PLACED", "PREPARING", "READY"].includes(o.status)).length
        );
        setReadyOrdersCount(list.filter((o) => o.status === "READY").length);
        setPendingRequestsCount(reqs.length);
        setPendingApprovalsCount(list.filter((o) => o.status === "PENDING_APPROVAL").length);
      } catch {
        // Non-blocking
      }
    })();
  });

  // Platform Announcements for Tenant Dashboards
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [dismissedAnnouncements, setDismissedAnnouncements] = useState<string[]>([]);

  // Support Desk Ticket Dialog for Tenants
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportTab, setSupportTab] = useState<"history" | "new">("history");
  const [tenantTickets, setTenantTickets] = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [supportSubject, setSupportSubject] = useState("");
  const [supportDescription, setSupportDescription] = useState("");
  const [supportPriority, setSupportPriority] = useState("MEDIUM");
  const [supportPhone, setSupportPhone] = useState("");
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const [supportSuccess, setSupportSuccess] = useState<string | null>(null);

  const fetchTenantTickets = useCallback(async () => {
    if (!user || user.is_platform_admin) return;
    setLoadingTickets(true);
    try {
      const res = await apiClient.get<ListResponse<any>>("/support-tickets/");
      const list = unwrapList(res.data);
      setTenantTickets(list);
    } catch {
      // Handled
    } finally {
      setLoadingTickets(false);
    }
  }, [user]);

  useEffect(() => {
    if (supportOpen && user && !user.is_platform_admin) {
      fetchTenantTickets();
    }
  }, [supportOpen, user, fetchTenantTickets]);

  useEffect(() => {
    if (!user || user.is_platform_admin) return;

    apiClient
      .get<ListResponse<any> | any[]>("/announcements/")
      .then((res) => {
        setAnnouncements(unwrapList(res.data));
      })
      .catch(() => {});
  }, [user]);

  const activeAnnouncements = useMemo(() => {
    if (user?.is_platform_admin) return [];
    return announcements.filter((a) => {
      if (!a.is_active || dismissedAnnouncements.includes(a.id)) return false;
      if (!a.target_business_type || a.target_business_type === "ALL") return true;
      return a.target_business_type === businessType;
    });
  }, [announcements, dismissedAnnouncements, businessType, user]);

  const handleCreateSupportTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportSubject.trim() || !supportDescription.trim()) return;

    setSupportSubmitting(true);
    setSupportSuccess(null);
    try {
      await apiClient.post("/support-tickets/", {
        subject: supportSubject.trim(),
        description: supportDescription.trim(),
        priority: supportPriority,
        contact_phone: supportPhone.trim(),
        contact_email: user?.email || "",
      });
      setSupportSuccess("Ticket submitted successfully! Platform support will respond shortly.");
      setSupportSubject("");
      setSupportDescription("");
      fetchTenantTickets();
      setTimeout(() => {
        setSupportSuccess(null);
        setSupportTab("history");
      }, 1500);
    } catch {
      // Handled
    } finally {
      setSupportSubmitting(false);
    }
  };

  // Command palette keyboard shortcut (Ctrl+K or Cmd+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Compute navigation groups using navigation.ts
  const navGroups = useMemo(() => {
    return getNavigationGroups({
      role: activeTenant?.role,
      isPlatformAdmin: user?.is_platform_admin,
      businessType,
      venueProfile,
      usesTables,
      allowsRoomService,
      deliveryEnabled,
      can,
    });
  }, [
    activeTenant,
    user,
    businessType,
    venueProfile,
    usesTables,
    allowsRoomService,
    deliveryEnabled,
    can,
  ]);

  // Flattened items for command palette search
  const flatNavItems = useMemo(() => {
    const items: NavItem[] = [];
    navGroups.forEach((grp) => {
      grp.items.forEach((item) => {
        items.push(item);
      });
    });
    return items;
  }, [navGroups]);

  // Mobile role-adaptive bottom bar items matching docs/product/sidebar-map.md
  const bottomBarItems = useMemo(() => {
    if (user?.is_platform_admin) {
      return [
        { label: "Home", path: "/admin", icon: ShieldCheck },
        { label: "Customers", path: "/admin/tenants", icon: Users },
      ];
    }
    const role = activeTenant?.role || activeRole;
    if (role === "KITCHEN") {
      return [
        { label: "Kitchen", path: "/kds", icon: ChefHat },
        { label: "Availability", path: "/menu/availability", icon: Clock },
      ];
    }
    if (role === "WAITER") {
      return [
        { label: usesTables ? "Tables" : "Counters", path: "/pos", icon: Utensils },
        { label: "Ready", path: "/serve", icon: CheckCircle2 },
        { label: "Orders", path: "/orders", icon: Activity },
      ];
    }
    if (role === "CASHIER") {
      return [
        { label: "Billing", path: "/billing", icon: Receipt },
        { label: "Orders", path: "/orders", icon: Activity },
        { label: "Availability", path: "/menu/availability", icon: Clock },
        { label: "Bills", path: "/billing/bills", icon: FileText },
      ];
    }
    // Owner, Manager, or Default
    return [
      { label: "Home", path: "/dashboard", icon: LayoutDashboard },
      { label: "Orders", path: "/orders", icon: Activity },
      { label: "Menu", path: "/menu", icon: UtensilsCrossed },
      { label: "Reports", path: "/reports/sales", icon: BarChart2 },
    ];
  }, [user?.is_platform_admin, activeTenant?.role, activeRole, usesTables]);

  const filteredPaletteItems = useMemo(() => {
    if (!searchQuery.trim()) return flatNavItems;
    const q = searchQuery.toLowerCase();
    return flatNavItems.filter((it) => it.label.toLowerCase().includes(q));
  }, [flatNavItems, searchQuery]);

  const handleSelectPaletteItem = (path: string) => {
    setPaletteOpen(false);
    setSearchQuery("");
    navigate(path);
  };

  const handlePaletteKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < filteredPaletteItems.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : filteredPaletteItems.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filteredPaletteItems[selectedIndex]) {
        handleSelectPaletteItem(filteredPaletteItems[selectedIndex].path);
      }
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true, state: null });
  };

  const toggleLanguage = () => {
    const next = i18n.language.startsWith("ta") ? "en" : "ta";
    i18n.changeLanguage(next);
  };

  if (nativeApp && (user?.is_platform_admin || activeRole === "INVENTORY_MANAGER")) {
    return (
      <div
        data-testid="native-web-only-screen"
        className="min-h-[100dvh] bg-background flex flex-col items-center justify-center p-6 text-center space-y-5"
      >
        <BrandLogo variant="icon" size={40} theme={theme === "dark" ? "dark" : "auto"} />
        <div className="space-y-2 max-w-xs">
          <h1 className="text-[20px] font-extrabold text-foreground">
            {isTa ? "தயவுசெய்து வலை செயலியைப் பயன்படுத்தவும்" : "Please use the web app"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isTa
              ? "இந்த பங்குக்கான முழு திரை வலை உலாவியில் மட்டுமே உள்ளது."
              : "This role's tools are designed for the desktop web browser."}
          </p>
        </div>
        <Button
          type="button"
          onClick={() => void handleLogout()}
          className="min-h-[56px] px-8 rounded-xl bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-extrabold text-base"
        >
          {isTa ? "வெளியேறு" : "Sign out"}
        </Button>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] max-h-[100dvh] overflow-hidden flex flex-col font-sans bg-background">
      <OfflineBanner />

      {/* Top Application Bar */}
      <header
        className={`sticky top-0 z-30 shrink-0 border-b px-3 sm:px-6 min-h-[56px] flex items-center justify-between gap-2 min-w-0 ${
          nativeApp
            ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
            : "bg-card/95 backdrop-blur border-border"
        }`}
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))", paddingBottom: "0.5rem" }}
      >
        <div className="flex flex-1 items-center gap-2 sm:gap-3 min-w-0 overflow-hidden">
          {!nativeApp && (
            <>
              <button
                type="button"
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="md:hidden p-1.5 rounded-md hover:bg-muted text-foreground min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0"
                aria-label="Toggle navigation menu"
              >
                {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              <button
                type="button"
                data-testid="sidebar-collapse-toggle"
                onClick={toggleSidebarCollapsed}
                className="hidden md:inline-flex p-1.5 rounded-md hover:bg-muted text-foreground min-h-[36px] min-w-[36px] items-center justify-center shrink-0 border border-transparent hover:border-border"
                aria-label={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"}
                title={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"}
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </>
          )}

          <Link
            to={
              user?.is_platform_admin
                ? "/admin"
                : nativeApp && activeRole === "WAITER"
                  ? "/pos"
                  : "/dashboard"
            }
            className="flex items-center shrink-0"
          >
            <span className="sm:hidden flex items-center">
              {activeTenant ? (
                <BrandLogo variant="icon" size={24} theme={theme === "dark" ? "dark" : "auto"} />
              ) : (
                <BrandLogo
                  variant="full"
                  size={20}
                  compact
                  theme={theme === "dark" ? "dark" : "auto"}
                />
              )}
            </span>
            <span className="hidden sm:inline-flex">
              <BrandLogo
                variant="full"
                size={24}
                compact
                theme={theme === "dark" ? "dark" : "auto"}
              />
            </span>
          </Link>

          {activeTenant && (
            <div className="flex sm:hidden flex-col min-w-0 leading-tight">
              <span
                className={`text-sm font-bold truncate ${
                  nativeApp ? "text-white" : "text-foreground"
                }`}
              >
                {activeTenant.tenant_name}
              </span>
              <span className="text-[11px] font-semibold text-[#FF6A00] uppercase leading-none mt-0.5">
                {activeRole || activeTenant.role}
              </span>
            </div>
          )}

          {/* Quick Command Palette Button (Web only) */}
          {!nativeApp && (
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:flex items-center gap-2 px-2.5 py-1 text-xs text-muted-foreground bg-muted/60 hover:bg-muted border border-border rounded-md min-h-[36px] whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">
                {isTa ? "தேடு அல்லது செல்ல..." : "Search or jump to..."}
              </span>
              <kbd className="hidden lg:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono bg-background border border-border rounded text-muted-foreground whitespace-nowrap shrink-0">
                Ctrl K
              </kbd>
            </button>
          )}

          {/* Restaurant Switcher */}
          {memberships.length > 0 && !user?.is_platform_admin && (
            <div className="hidden sm:flex items-center gap-1.5 border-l border-border pl-2.5 shrink-0">
              <span className="hidden 2xl:inline text-[11px] font-semibold text-muted-foreground uppercase shrink-0">
                {isTa ? "உணவகம்:" : "Restaurant:"}
              </span>
              <select
                aria-label="Select active restaurant"
                value={activeTenant?.tenant_id || ""}
                onChange={(e) => selectTenant(e.target.value)}
                className="text-xs font-semibold bg-background border border-input rounded-md px-2 py-1.5 focus:ring-2 focus:ring-[#FF6A00] outline-none min-h-[36px] w-[140px] xl:w-[155px] truncate"
              >
                {memberships.map((m) => (
                  <option key={m.tenant_id} value={m.tenant_id}>
                    {m.tenant_name} ({m.role})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Active Branch Switcher */}
          {branches.length > 0 && !user?.is_platform_admin && (
            <div className="hidden md:flex items-center gap-1.5 border-l border-border pl-2.5 shrink-0">
              <span className="hidden 2xl:inline text-[11px] font-semibold text-muted-foreground uppercase shrink-0">
                {isTa ? "கிளை:" : "Branch:"}
              </span>
              {branches.length > 1 ? (
                <select
                  aria-label="Select active branch"
                  data-testid="branch-switcher"
                  value={activeBranchId || ""}
                  onChange={(e) => selectBranch?.(e.target.value)}
                  className="text-xs font-semibold bg-background border border-input rounded-md px-2 py-1.5 focus:ring-2 focus:ring-[#FF6A00] outline-none min-h-[36px] w-[130px] xl:w-[150px] truncate"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                      {!b.is_active ? " (Inactive)" : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs font-semibold text-foreground px-2 py-1 rounded-md bg-muted/60 max-w-[140px] truncate">
                  {branches[0]?.name}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Status Pills & Controls */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Connection Status & Offline Queue Indicator */}
          {installPrompt && (
            <Button
              type="button"
              size="sm"
              onClick={async () => {
                try {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                } catch {
                  // Ignore prompt dismissal
                }
              }}
              className="hidden sm:inline-flex items-center gap-1.5 bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold text-xs h-8 px-2.5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install App</span>
            </Button>
          )}
          {(!nativeApp || !isOnline || offlineQueue.length > 0) && (
            <button
              type="button"
              data-testid="connection-status-pill"
              aria-label={isOnline ? "Network Online" : "Network Offline"}
              onClick={() => setQueueDrawerOpen(true)}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 min-h-[32px] sm:min-h-[40px] ${
                offlineQueue.some((q) => q.status === "CONFLICT")
                  ? "bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800"
                  : !isOnline || offlineQueue.length > 0 || isSyncingQueue
                    ? "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                    : "bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
              }`}
            >
              {isSyncingQueue ? (
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : isOnline ? (
                <Wifi className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {offlineQueue.some((q) => q.status === "CONFLICT")
                  ? `Conflict (${offlineQueue.filter((q) => q.status === "CONFLICT").length})`
                  : isSyncingQueue
                    ? "Syncing..."
                    : !isOnline
                      ? offlineQueue.length > 0
                        ? `Offline — ${offlineQueue.length} queued`
                        : "Offline"
                      : offlineQueue.length > 0
                        ? isTa
                          ? `இணைப்பில் (${offlineQueue.length})`
                          : `Online (${offlineQueue.length} queued)`
                        : isTa
                          ? "இணைப்பில்"
                          : "Online"}
              </span>
            </button>
          )}

          {/* Language Switcher */}
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleLanguage}
            className="hidden sm:inline-flex text-xs font-semibold min-h-[36px] px-2.5"
            aria-label="Switch language"
          >
            <Globe className="h-3.5 w-3.5 sm:mr-1" />
            <span className="hidden sm:inline ml-0.5">
              {i18n.language.startsWith("ta") ? "தமிழ்" : "EN"}
            </span>
          </Button>

          {/* Sound Alerts Switcher + Live Feed Indicator */}
          {liveFeedState !== "IDLE" && (
            <span
              data-testid="live-events-indicator"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border whitespace-nowrap ${
                nativeApp
                  ? "bg-white/10 text-white border-white/15"
                  : liveFeedState === "LIVE"
                    ? "bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                    : "bg-red-50 text-red-800 border-red-300 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800"
              }`}
              title={
                liveFeedState === "LIVE"
                  ? "Live alerts connected (3s sync)"
                  : "Reconnecting to live alerts"
              }
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  liveFeedState === "LIVE" ? "bg-emerald-400 animate-pulse" : "bg-red-500"
                }`}
              />
              <span className={nativeApp ? "inline" : "hidden sm:inline"}>
                {liveFeedState === "LIVE"
                  ? isTa
                    ? "நேரலை"
                    : "Live"
                  : isTa
                    ? "இணைப்பு துண்டிக்கப்பட்டது"
                    : "Reconnecting"}
              </span>
            </span>
          )}

          <Button
            variant="ghost"
            size="sm"
            onClick={handleToggleSound}
            className={`min-h-[44px] min-w-[44px] p-2 rounded-xl ${
              nativeApp
                ? soundOn
                  ? "text-white hover:bg-white/10"
                  : "text-white/50 hover:bg-white/10"
                : soundOn
                  ? "text-[#C2410C] dark:text-[#FF6A00] bg-orange-50/70 dark:bg-orange-950/30"
                  : "text-muted-foreground"
            }`}
            aria-label={soundOn ? "Mute order sound alerts" : "Enable order sound alerts"}
            title={
              soundOn
                ? "Order sound alerts active (click to mute)"
                : "Order sound alerts muted (click to enable)"
            }
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </Button>

          {/* Theme Switcher */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="hidden sm:inline-flex min-h-[36px] min-w-[36px] p-2"
            aria-label="Toggle theme"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          {/* Tenant Support Desk Button */}
          {!user?.is_platform_admin && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSupportOpen(true);
                setSupportTab(tenantTickets.length > 0 ? "history" : "new");
              }}
              className="hidden sm:inline-flex text-xs font-semibold min-h-[36px] gap-1.5 border-border hover:border-[#FF6A00] relative"
              aria-label="Open support desk"
            >
              <LifeBuoy className="h-3.5 w-3.5 text-[#FF6A00]" />
              <span className="hidden md:inline">{isTa ? "உதவி" : "Support"}</span>
              {tenantTickets.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS")
                .length > 0 && (
                <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FF6A00] text-[#0B1F3B]">
                  {
                    tenantTickets.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS")
                      .length
                  }
                </span>
              )}
            </Button>
          )}

          {/* User & Sign Out */}
          <div
            className={`${
              nativeApp ? "hidden sm:flex" : "flex"
            } items-center gap-1 sm:gap-2 border-l border-border pl-1 sm:pl-3`}
          >
            <span className="hidden lg:inline text-xs font-medium text-foreground">
              {user?.full_name}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              className="text-xs min-h-[32px] min-w-[32px] sm:min-h-[36px] px-1.5 sm:px-3"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5 sm:mr-1" />
              <span className="hidden sm:inline">{isTa ? "வெளியேறு" : "Sign Out"}</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Main Container with Independent Scrolling */}
      <div className="flex-1 flex overflow-hidden">
        {/* Desktop Sidebar with Independent Scrolling (Web only) */}
        {!nativeApp &&
          (() => {
            const isCompactSidebar = sidebarCollapsed && !sidebarOpen;
            return (
              <aside
                data-testid="app-sidebar"
                data-collapsed={isCompactSidebar ? "true" : "false"}
                className={`md:flex flex-col border-r border-border bg-card shrink-0 transition-all duration-200 overflow-hidden ${
                  sidebarOpen
                    ? "fixed inset-y-0 left-0 z-40 flex shadow-2xl mt-[57px] w-64"
                    : `hidden ${isCompactSidebar ? "md:w-[72px]" : "md:w-64"}`
                }`}
              >
                <div
                  className={`flex-1 overflow-y-auto py-4 ${
                    isCompactSidebar ? "px-2 space-y-2" : "px-3 space-y-4"
                  }`}
                >
                  <nav
                    className={isCompactSidebar ? "space-y-2" : "space-y-4"}
                    aria-label="Main Navigation"
                  >
                    {navGroups.map((group, groupIdx) => (
                      <div key={group.label} className="space-y-1">
                        {isCompactSidebar ? (
                          groupIdx > 0 && (
                            <div
                              className="border-t border-border/60 mx-2 my-1"
                              aria-hidden="true"
                            />
                          )
                        ) : (
                          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-3 mb-1 block select-none">
                            {trNav(group.label)}
                          </span>
                        )}
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          const isActive = location.pathname === item.path;
                          const isOrdersNav = item.path === "/orders";
                          const hasPendingApprovals = isOrdersNav && pendingApprovalsCount > 0;
                          const badgeCount = hasPendingApprovals
                            ? pendingApprovalsCount
                            : item.badgeKey === "activeOrders"
                              ? activeOrdersCount
                              : item.badgeKey === "readyOrders"
                                ? readyOrdersCount
                                : 0;

                          return (
                            <Link
                              key={item.path}
                              to={item.path}
                              title={trNav(item.label)}
                              aria-label={trNav(item.label)}
                              onClick={() => setSidebarOpen(false)}
                              className={`flex items-center rounded-lg text-sm font-medium transition-colors min-h-[48px] relative ${
                                isCompactSidebar
                                  ? "justify-center px-2 py-2"
                                  : "justify-between px-3 py-2"
                              } ${
                                isActive
                                  ? "bg-[#FF6A00] text-[#0B1F3B] font-bold shadow-sm"
                                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
                              }`}
                            >
                              <div className="flex items-center gap-3">
                                <Icon className="h-4 w-4 shrink-0" />
                                {!isCompactSidebar && <span>{trNav(item.label)}</span>}
                              </div>
                              {badgeCount > 0 && (
                                <span
                                  className={`rounded-full font-bold flex items-center justify-center ${
                                    isCompactSidebar
                                      ? "absolute top-1 right-1 min-w-[18px] h-[18px] px-1 text-[10px]"
                                      : "px-2 py-0.5 text-xs"
                                  } ${
                                    isActive
                                      ? "bg-[#0B1F3B] text-white"
                                      : item.badgeKey === "readyOrders"
                                        ? "bg-emerald-600 text-white"
                                        : "bg-[#FF6A00] text-[#0B1F3B]"
                                  }`}
                                >
                                  {badgeCount}
                                </span>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    ))}
                  </nav>
                </div>

                {/* Active Tenant Card in Sidebar Footer */}
                {isCompactSidebar ? (
                  <div className="p-2 border-t border-border bg-muted/30 shrink-0 flex justify-center">
                    <button
                      type="button"
                      onClick={toggleSidebarCollapsed}
                      className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground min-h-[36px] min-w-[36px] flex items-center justify-center"
                      aria-label="Expand sidebar"
                      title="Expand sidebar"
                    >
                      <PanelLeftOpen className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="p-3 border-t border-border bg-muted/30 shrink-0">
                    <div className="text-xs font-semibold text-foreground truncate">
                      {user?.is_platform_admin
                        ? "ServeMyFood Platform Console"
                        : activeTenant?.tenant_name || "ServeMyFood"}
                    </div>
                    <div className="text-xs text-muted-foreground flex items-center justify-between mt-0.5">
                      <span>
                        Role:{" "}
                        {user?.is_platform_admin ? "Super Admin" : activeTenant?.role || "Staff"}
                      </span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        Active
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground/80 mt-1 font-mono">
                      ServeMyFood{" "}
                      {typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "v0.8.0"}
                    </div>
                  </div>
                )}
              </aside>
            );
          })()}

        {/* Main Content View with Independent Scrolling & Overscroll Contain */}
        <main
          id="main-scroll"
          className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-24 md:pb-6 w-full"
        >
          {/* Sound-Off 60s Operational Warning */}
          {showSoundOffBanner && (
            <div
              role="alert"
              data-testid="sound-off-warning-bar"
              className="mb-3 rounded-lg border border-red-600 bg-red-600 text-white px-3 py-1.5 flex items-center justify-between gap-2 shadow-sm"
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <VolumeX className="h-4 w-4 shrink-0" />
                <span>
                  {isTa
                    ? "ஒலி நிறுத்தப்பட்டுள்ளது. ஆர்டர்கள் கேட்காது."
                    : "Sound is off. Orders will not be heard."}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  void soundEngine.unlock();
                  setSoundEnabled(true);
                  setShowSoundOffBanner(false);
                }}
                className="h-7 px-3 text-xs bg-white text-[#0B1F3B] hover:bg-slate-100 font-bold shrink-0"
              >
                {isTa ? "ஒலியைத் தொடங்கு" : "Start Sound"}
              </Button>
            </div>
          )}

          {/* Disconnect Warning */}
          {liveFeedState === "RECONNECTING" && (
            <div
              role="alert"
              data-testid="connection-lost-banner"
              className="mb-4 rounded-xl border border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 px-4 py-2.5 text-xs font-bold flex items-center gap-2"
            >
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>
                {isTa
                  ? "இணைப்பு துண்டிக்கப்பட்டது. மீண்டும் இணைக்க முயற்சிக்கிறது..."
                  : "Connection lost. Reconnecting to live alerts..."}
              </span>
            </div>
          )}

          {/* Persistent Visual Sound Alert (only when voice announcements are enabled) */}
          {!location.pathname.startsWith("/admin") &&
            !user?.is_platform_admin &&
            soundEngine.getPreferences().voiceEnabled &&
            latestSoundAlert && (
              <div
                role="status"
                aria-live="polite"
                data-testid="sound-visual-alert"
                className={`mb-4 rounded-xl border px-4 py-2.5 text-xs font-bold flex items-center justify-between gap-3 shadow-xs ${
                  latestSoundAlert.escalated
                    ? "border-red-400 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200"
                    : "border-[#FF6A00]/60 bg-orange-50 text-[#0B1F3B] dark:bg-orange-950/30 dark:text-orange-100"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Volume2 className="h-4 w-4 text-[#FF6A00] shrink-0" />
                  <span className="truncate">{latestSoundAlert.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLatestSoundAlert(null);
                    soundEngine.clearAllRepeats();
                  }}
                  aria-label="Dismiss visual alert"
                  className="p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

          {/* Active Platform Announcements Banner for Tenant Dashboards */}
          {activeAnnouncements.length > 0 && (
            <div className="mb-4 space-y-2">
              {activeAnnouncements.map((a) => {
                const isCritical = a.announcement_type === "CRITICAL";
                const isWarning = a.announcement_type === "WARNING";
                const isMaint = a.announcement_type === "MAINTENANCE";

                const bannerBorderBg = isCritical
                  ? "border-red-300 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/40"
                  : isWarning
                    ? "border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40"
                    : isMaint
                      ? "border-purple-300 dark:border-purple-800 bg-purple-50/70 dark:bg-purple-950/40"
                      : "border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40";

                const iconColor = isCritical
                  ? "text-red-600 dark:text-red-400"
                  : isWarning
                    ? "text-amber-600 dark:text-amber-400"
                    : isMaint
                      ? "text-purple-600 dark:text-purple-400"
                      : "text-blue-600 dark:text-blue-400";

                const typeBadgeColor = isCritical
                  ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 border-red-300"
                  : isWarning
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-300"
                    : isMaint
                      ? "bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 border-purple-300"
                      : "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border-blue-300";

                return (
                  <div
                    key={a.id}
                    className={`p-3.5 rounded-xl border ${bannerBorderBg} text-xs flex items-start justify-between gap-3 shadow-xs animate-in slide-in-from-top-1`}
                  >
                    <div className="flex items-start gap-2.5">
                      <Megaphone className={`h-4 w-4 ${iconColor} mt-0.5 shrink-0`} />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-foreground">{a.title}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase ${typeBadgeColor}`}
                          >
                            {a.announcement_type || "ANNOUNCEMENT"}
                          </span>
                        </div>
                        <p className="text-muted-foreground mt-1 leading-relaxed">{a.message}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setDismissedAnnouncements((prev) => [...prev, a.id])}
                      className="p-1 text-muted-foreground hover:text-foreground rounded-md shrink-0 transition-colors"
                      title="Dismiss announcement"
                      aria-label="Dismiss announcement"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {children}
        </main>
      </div>

      {nativeApp && (
        <>
          <MobileBottomNav
            role={activeRole}
            usesTables={usesTables}
            allowsRoomService={Boolean(activeTenant?.allows_room_service)}
            readyCount={readyOrdersCount}
            liveOrdersCount={activeOrdersCount}
            requestsCount={pendingRequestsCount}
            onOpenMore={() => setMoreOpen(true)}
            moreOpen={moreOpen}
          />
          <MobileMoreSheet
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            navGroups={navGroups.map((g) => ({
              ...g,
              label: trNav(g.label),
              items: g.items.map((it) => ({ ...it, label: trNav(it.label) })),
            }))}
            userName={user?.full_name || user?.email || ""}
            roleLabel={activeRole || activeTenant?.role || "STAFF"}
            isDark={theme === "dark"}
            onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
            soundOn={soundOn}
            onToggleSound={handleToggleSound}
            onToggleLanguage={toggleLanguage}
            onLogout={() => void handleLogout()}
          />
        </>
      )}

      {/* Command Palette Dialog (Ctrl+K) */}
      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent className="sm:max-w-lg p-0 overflow-hidden border-border shadow-2xl">
          <DialogHeader className="sr-only">
            <DialogTitle>Quick Navigation</DialogTitle>
          </DialogHeader>
          <div className="p-3 border-b border-border flex items-center gap-2">
            <Search className="h-4 w-4 text-muted-foreground shrink-0" />
            <input
              type="text"
              autoFocus
              placeholder="Jump to page... (or use arrow keys)"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={handlePaletteKeyDown}
              className="w-full text-xs bg-transparent border-none outline-none text-foreground placeholder:text-muted-foreground min-h-[32px]"
            />
            <kbd className="text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded border border-border text-muted-foreground">
              ESC
            </kbd>
          </div>

          <div className="max-h-64 overflow-y-auto p-2 space-y-1">
            {filteredPaletteItems.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                No matching pages found.
              </div>
            ) : (
              filteredPaletteItems.map((item, index) => {
                const Icon = item.icon;
                const isSel = index === selectedIndex;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => handleSelectPaletteItem(item.path)}
                    onMouseEnter={() => setSelectedIndex(index)}
                    className={`w-full flex items-center justify-between p-2 rounded-md text-xs font-medium transition-colors text-left ${
                      isSel
                        ? "bg-[#FF6A00] text-[#0B1F3B] font-bold"
                        : "text-foreground hover:bg-muted"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </div>
                    <span className="text-[10px] font-mono opacity-70">{item.path}</span>
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Tenant Helpdesk Support Ticket Dialog */}
      <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
        <DialogContent className="sm:max-w-xl font-sans max-h-[85vh] overflow-y-auto">
          <DialogHeader className="pr-8">
            <div className="flex items-center gap-2">
              <LifeBuoy className="h-5 w-5 text-[#FF6A00]" />
              <DialogTitle className="text-base font-bold text-foreground">
                Restaurant Support Helpdesk
              </DialogTitle>
            </div>
          </DialogHeader>

          {/* Tab Bar with Refresh Action */}
          <div className="flex items-center justify-between border-b border-border mt-1">
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setSupportTab("history")}
                className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 ${
                  supportTab === "history"
                    ? "border-[#FF6A00] text-[#FF6A00]"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>My Tickets</span>
                {tenantTickets.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">
                    {tenantTickets.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSupportTab("new")}
                className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-colors ${
                  supportTab === "new"
                    ? "border-[#FF6A00] text-[#FF6A00]"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                + Raise New Ticket
              </button>
            </div>

            {supportTab === "history" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={fetchTenantTickets}
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1.5 pb-2"
                title="Refresh tickets"
              >
                <RefreshCw className={`h-3 w-3 ${loadingTickets ? "animate-spin" : ""}`} />
                <span className="text-[11px] hidden sm:inline">Refresh</span>
              </Button>
            )}
          </div>

          {supportTab === "history" ? (
            <div className="space-y-3 pt-2">
              {loadingTickets && tenantTickets.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  <RefreshCw className="h-5 w-5 animate-spin mx-auto mb-2 text-[#FF6A00]" />
                  Loading your support tickets...
                </div>
              ) : tenantTickets.length === 0 ? (
                <div className="py-8 text-center space-y-3">
                  <LifeBuoy className="h-8 w-8 mx-auto text-muted-foreground/40" />
                  <p className="text-xs text-muted-foreground">
                    You have not raised any support requests yet.
                  </p>
                  <Button
                    size="sm"
                    onClick={() => setSupportTab("new")}
                    className="text-xs bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B]"
                  >
                    Raise Your First Ticket
                  </Button>
                </div>
              ) : (
                <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
                  {tenantTickets.map((t) => {
                    const statusColor =
                      t.status === "RESOLVED"
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                        : t.status === "IN_PROGRESS"
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-800"
                          : t.status === "CLOSED"
                            ? "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 border-gray-300"
                            : "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-300 dark:border-blue-800";

                    const priorityColor =
                      t.priority === "URGENT"
                        ? "text-red-600 dark:text-red-400 font-bold"
                        : t.priority === "HIGH"
                          ? "text-orange-600 dark:text-orange-400 font-semibold"
                          : "text-muted-foreground";

                    return (
                      <div
                        key={t.id}
                        className="p-3.5 rounded-lg border border-border bg-card shadow-xs space-y-2 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-extrabold text-sm text-foreground">{t.subject}</h4>
                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-muted-foreground">
                              <span>
                                Priority: <strong className={priorityColor}>{t.priority}</strong>
                              </span>
                              <span>•</span>
                              <span>{new Date(t.created_at).toLocaleDateString()}</span>
                            </div>
                          </div>
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-bold uppercase ${statusColor}`}
                          >
                            {t.status.replace("_", " ")}
                          </Badge>
                        </div>

                        <p className="text-muted-foreground text-xs leading-relaxed bg-muted/30 p-2 rounded">
                          {t.description}
                        </p>

                        {/* Admin Resolution Notes */}
                        {t.admin_notes && (
                          <div className="p-2.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 space-y-1">
                            <span className="font-bold text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Platform
                              Support Response:
                            </span>
                            <p className="text-xs text-foreground font-medium pl-4">
                              {t.admin_notes}
                            </p>
                          </div>
                        )}

                        {t.resolved_at && (
                          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                            <Clock className="h-3 w-3" /> Resolved on{" "}
                            {new Date(t.resolved_at).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : supportSuccess ? (
            <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2 my-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{supportSuccess}</span>
            </div>
          ) : (
            <form onSubmit={handleCreateSupportTicket} className="space-y-3.5 pt-2">
              <p className="text-xs text-muted-foreground">
                Submit an urgent ticket or inquiry directly to the ServeMyFood platform operations
                team.
              </p>

              <div>
                <label className="text-xs font-bold text-foreground block mb-1">
                  Subject / Issue Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Printer not printing KOT receipts"
                  value={supportSubject}
                  onChange={(e) => setSupportSubject(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-foreground block mb-1">
                    Priority Level
                  </label>
                  <select
                    value={supportPriority}
                    onChange={(e) => setSupportPriority(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                  >
                    <option value="LOW">Low - General Question</option>
                    <option value="MEDIUM">Medium - Normal Issue</option>
                    <option value="HIGH">High - Service Affected</option>
                    <option value="URGENT">Urgent - Billing / Outage</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-foreground block mb-1">
                    Callback Mobile No.
                  </label>
                  <input
                    type="text"
                    placeholder="+91 98765 43210"
                    value={supportPhone}
                    onChange={(e) => setSupportPhone(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-foreground block mb-1">
                  Detailed Description *
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Describe what occurred, table/order numbers, or device details..."
                  value={supportDescription}
                  onChange={(e) => setSupportDescription(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-[#FF6A00]"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSupportOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={supportSubmitting}
                  className="bg-[#FF6A00] hover:bg-[#FF6A00]/90 text-[#0B1F3B] font-bold text-xs"
                >
                  {supportSubmitting ? "Submitting..." : "Submit Support Ticket"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Stage C: Offline Order Queue & Conflict Resolution Drawer */}
      <Dialog open={queueDrawerOpen} onOpenChange={setQueueDrawerOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="pr-7 text-left">
            <DialogTitle className="flex flex-wrap items-center justify-between gap-2 text-sm sm:text-base font-bold text-left">
              <span className="flex items-center gap-2">
                {isOnline ? (
                  <Wifi className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <WifiOff className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                <span>Offline Order Queue & Sync Status</span>
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 border ${
                  isOnline
                    ? "bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                    : "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isOnline ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {isOnline ? "Network Online" : "Network Offline"}
              </span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between gap-3 bg-muted/40 p-2.5 rounded-md border border-border">
              <div>
                <div className="font-semibold text-foreground">
                  {offlineQueue.length} Queued Order{offlineQueue.length === 1 ? "" : "s"}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  FIFO replay with Idempotency-Key protection
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                data-testid="offline-queue-sync-now"
                disabled={isSyncingQueue || offlineQueue.length === 0}
                onClick={() => void handleSyncOfflineQueue()}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold text-xs min-h-[34px] gap-1.5 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 shrink-0 ${isSyncingQueue ? "animate-spin" : ""}`}
                />
                {isSyncingQueue ? "Syncing..." : "Sync Now"}
              </Button>
            </div>

            {offlineQueue.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground border border-dashed border-border rounded-md">
                All orders are synchronized with the kitchen server.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                {offlineQueue.map((entry) => (
                  <div
                    key={entry.client_order_id}
                    data-testid={`offline-queue-item-${entry.client_order_id}`}
                    className={`p-3 rounded-md border ${
                      entry.status === "CONFLICT"
                        ? "border-rose-300 bg-rose-50/60 dark:border-rose-800 dark:bg-rose-950/30"
                        : "border-border bg-card"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground">
                        {entry.table_label || entry.payload.order_workflow || "Floor Order"} •{" "}
                        {entry.payload.items.reduce((acc, i) => acc + i.quantity, 0)} item(s)
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          entry.status === "CONFLICT"
                            ? "bg-rose-200 text-rose-900 dark:bg-rose-900 dark:text-rose-100"
                            : "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100"
                        }`}
                      >
                        {entry.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-muted-foreground mt-0.5">
                      Idempotency-Key: {entry.client_order_id}
                    </div>
                    {entry.status === "CONFLICT" && entry.conflict_reason && (
                      <div className="mt-2 text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                        Conflict: {entry.conflict_reason}
                      </div>
                    )}
                    <div className="mt-2.5 flex items-center justify-end gap-2">
                      {entry.status === "CONFLICT" &&
                        entry.conflict_item_ids &&
                        entry.conflict_item_ids.length > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            data-testid="conflict-retry-btn"
                            onClick={() => void removeConflictItemsAndRetry(entry.client_order_id)}
                            className="bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold text-[11px] h-7"
                          >
                            Remove Unavailable Items & Retry
                          </Button>
                        )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="offline-discard-btn"
                        onClick={() => removeOfflineOrder(entry.client_order_id)}
                        className="text-[11px] h-7"
                      >
                        Discard
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Mobile Bottom Tab Bar (Role-Adaptive per docs/product/sidebar-map.md) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-card border-t border-border flex items-center justify-around py-1.5 px-2 backdrop-blur shadow-lg"
      >
        {bottomBarItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.path === "/dashboard" || item.path === "/admin"
              ? location.pathname === item.path
              : location.pathname.startsWith(item.path);
          return (
            <Link
              key={item.path}
              to={item.path}
              className={`flex flex-col items-center gap-1 p-1.5 rounded-md text-xs font-semibold min-h-[56px] min-w-[56px] justify-center ${
                isActive
                  ? "bg-[#FF6A00]/15 text-[#0B1F3B] dark:text-[#FF6A00] font-bold"
                  : "text-muted-foreground"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{trNav(item.label)}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="flex flex-col items-center gap-1 p-1.5 rounded-md text-xs font-semibold text-muted-foreground min-h-[56px] min-w-[56px] justify-center"
        >
          <Menu className="h-5 w-5" />
          <span>{isTa ? "மேலும்" : "More"}</span>
        </button>
      </nav>
    </div>
  );
};
