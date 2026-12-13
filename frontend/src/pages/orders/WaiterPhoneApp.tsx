import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ClipboardList,
  LayoutGrid,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  UtensilsCrossed,
  Users,
} from 'lucide-react';
import { apiClient, extractApiErrorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useLiveSync } from '../../realtime/liveSync';
import { getWaiterTokens, ThemeMode } from '../../theme/waiterTokens';
import {
  BrandBar,
  ErrorState,
  FilterChip,
  OfflineBanner,
  QuickAction,
  ScreenHeader,
  StatCard,
  TabBar,
  TableStatusKey,
  TableTile,
  Toast,
} from '../../components/mobile/WaiterPrimitives';
import {
  AllOptionsView,
  GuestRequestItem,
  LiveOrderItem,
  LiveOrdersView,
  ReadyToServeView,
  RequestsView,
} from './WaiterPhoneStage2';

export interface WaiterSummary {
  total_tables: number;
  available_tables: number;
  occupied_tables: number;
  reserved_tables: number;
  active_orders: number;
  ready_orders: number;
  pending_guest_requests: number;
}

interface TableItem {
  id: string;
  label: string;
  area_name?: string;
  capacity?: number;
  status: string;
}

export const WaiterPhoneApp: React.FC<{
  isCounterVenue?: boolean;
  initialLang?: 'en' | 'ta';
  initialTheme?: ThemeMode;
}> = ({ isCounterVenue = false, initialLang = 'en', initialTheme = 'light' }) => {
  const { user, activeTenant, activeBranchId, logout } = useAuth();
  const [theme, setTheme] = useState<ThemeMode>(initialTheme);
  const [lang, setLang] = useState<'en' | 'ta'>(initialLang);
  const tokens = useMemo(() => getWaiterTokens(theme), [theme]);

  const [activeTab, setActiveTab] = useState<'tables' | 'ready' | 'requests' | 'more'>('tables');
  const [subView, setSubView] = useState<'dashboard' | 'tables' | 'live'>('dashboard');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [toast, setToast] = useState<string | null>(null);

  const [summary, setSummary] = useState<WaiterSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [tables, setTables] = useState<TableItem[]>([]);
  const [liveOrders, setLiveOrders] = useState<LiveOrderItem[]>([]);
  const [guestRequests, setGuestRequests] = useState<GuestRequestItem[]>([]);
  const [readyOrderTableIds, setReadyOrderTableIds] = useState<Set<string>>(new Set());

  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'occupied' | 'reserved'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [seatTarget, setSeatTarget] = useState<TableItem | null>(null);
  const [seatGuests, setSeatGuests] = useState(2);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const fetchDashboardAndTables = useCallback(async () => {
    const branchParam = activeBranchId ? { branch: activeBranchId, branch_id: activeBranchId } : {};
    try {
      setSummaryError(null);
      const [sumRes, tblRes, ordRes, reqRes] = await Promise.all([
        apiClient.get<WaiterSummary>('/waiter/summary/', {
          params: activeBranchId ? { branch: activeBranchId } : {},
        }),
        apiClient.get<any>('/venues/tables/', { params: branchParam }),
        apiClient.get<any>('/orders/', { params: branchParam }),
        apiClient.get<any>('/orders/service-requests/', { params: { ...branchParam, status: 'PENDING' } }),
      ]);
      setSummary(sumRes.data);
      const tblList: TableItem[] = Array.isArray(tblRes.data) ? tblRes.data : tblRes.data?.results || [];
      setTables(tblList);

      const ordList: any[] = Array.isArray(ordRes.data) ? ordRes.data : ordRes.data?.results || [];
      setLiveOrders(ordList);
      const reqList: any[] = Array.isArray(reqRes.data) ? reqRes.data : reqRes.data?.results || [];
      setGuestRequests(reqList);
      const readySet = new Set<string>();
      ordList
        .filter((o) => o.status === 'READY')
        .forEach((o) => {
          if (o.table_id) readySet.add(o.table_id);
          if (o.table_label) readySet.add(o.table_label);
        });
      setReadyOrderTableIds(readySet);
    } catch (err) {
      setSummaryError(extractApiErrorMessage(err, 'Could not load waiter summary'));
    }
  }, [activeBranchId]);

  useEffect(() => {
    fetchDashboardAndTables();
    const timer = setInterval(fetchDashboardAndTables, 4000);
    return () => clearInterval(timer);
  }, [fetchDashboardAndTables]);

  useLiveSync(() => {
    fetchDashboardAndTables();
  });

  const firstName = user?.full_name?.split(' ')[0] || user?.email?.split('@')[0] || 'Staff';
  const todayFormatted = new Intl.DateTimeFormat(lang === 'ta' ? 'ta-IN' : 'en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date());

  const labels = useMemo(() => {
    if (lang === 'ta') {
      // needs native review
      return {
        hello: `வணக்கம், ${firstName}`,
        total: isCounterVenue ? 'கவுண்டர் ஆர்டர்கள்' : 'மொத்த மேசைகள்',
        available: isCounterVenue ? 'காத்திருக்கும் டோக்கன்கள்' : 'காலி',
        occupied: isCounterVenue ? 'செயலில்' : 'நிரம்பியது',
        activeOrders: 'செயலில் உள்ள ஆர்டர்கள்',
        readyToServe: isCounterVenue ? 'எடுக்கத் தயார்' : 'பரிமாறத் தயார்',
        pendingRequests: 'கோரிக்கைகள்',
        openTables: isCounterVenue ? 'டோக்கன்கள்' : 'மேசைகள்',
        newOrder: 'புதிய ஆர்டர்',
        liveOrders: 'நேரலை ஆர்டர்கள்',
        guestRequests: 'கோரிக்கைகள்',
        menu: 'மெனு',
        tabFirst: isCounterVenue ? 'ஆர்டர்கள்' : 'மேசைகள்',
        tabReady: isCounterVenue ? 'எடுக்கத் தயார்' : 'தயார்',
        tabRequests: 'கோரிக்கைகள்',
        tabMore: 'மேலும்',
        all: 'அனைத்தும்',
        reserved: 'முன்பதிவு',
      };
    }
    return {
      hello: `Hello, ${firstName}`,
      total: isCounterVenue ? 'Counter orders' : 'Total tables',
      available: isCounterVenue ? 'Tokens waiting' : 'Available',
      occupied: 'Occupied',
      activeOrders: 'Active orders',
      readyToServe: isCounterVenue ? 'Ready for pickup' : 'Ready to serve',
      pendingRequests: 'Pending requests',
      openTables: isCounterVenue ? 'Open tokens' : 'Open tables',
      newOrder: 'New order',
      liveOrders: 'Live orders',
      guestRequests: 'Guest requests',
      menu: 'Menu',
      tabFirst: isCounterVenue ? 'Orders' : 'Tables',
      tabReady: isCounterVenue ? 'Ready for pickup' : 'Ready to Serve',
      tabRequests: 'Requests',
      tabMore: 'More',
      all: 'All',
      reserved: 'Reserved',
    };
  }, [lang, firstName, isCounterVenue]);

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const st = (t.status || 'AVAILABLE').toLowerCase();
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'available' && st === 'available') ||
        (statusFilter === 'occupied' && st === 'occupied') ||
        (statusFilter === 'reserved' && st === 'reserved');
      const matchesSearch =
        !searchQuery.trim() || t.label.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesStatus && matchesSearch;
    });
  }, [tables, statusFilter, searchQuery]);

  const handleSeatConfirm = async () => {
    if (!seatTarget) return;
    try {
      await apiClient.post('/table-sessions/open/', {
        table_id: seatTarget.id,
        guest_count: seatGuests,
      });
      setToast(`${seatTarget.label} opened for ${seatGuests} guests`);
      setSeatTarget(null);
      await fetchDashboardAndTables();
    } catch (err) {
      setToast(extractApiErrorMessage(err, 'Could not open session'));
    }
  };

  return (
    <div
      className="flex flex-col h-[100dvh] w-full max-w-[480px] mx-auto overflow-hidden"
      style={{ backgroundColor: tokens.canvas, color: tokens.textPrimary }}
    >
      <BrandBar
        branchName={activeTenant?.tenant_name || 'ServeMyFood'}
        isLive={isOnline}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        tokens={tokens}
      />
      {!isOnline && <OfflineBanner tokens={tokens} />}

      <main className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {subView === 'dashboard' && activeTab === 'tables' && (
          <>
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-bold">{labels.hello}</h1>
                <p className="text-sm" style={{ color: tokens.textSecondary }}>
                  {todayFormatted}
                </p>
              </div>
              <button
                type="button"
                onClick={fetchDashboardAndTables}
                aria-label="Refresh"
                className="min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center"
                style={{ backgroundColor: tokens.card, borderColor: tokens.border }}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {summaryError ? (
              <ErrorState message={summaryError} onRetry={fetchDashboardAndTables} tokens={tokens} />
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <StatCard
                  label={labels.total}
                  value={summary?.total_tables ?? '--'}
                  icon={<LayoutGrid className="w-5 h-5" />}
                  onClick={() => {
                    setStatusFilter('all');
                    setSubView('tables');
                  }}
                  tokens={tokens}
                />
                <StatCard
                  label={labels.available}
                  value={summary?.available_tables ?? '--'}
                  icon={<CheckCircle2 className="w-5 h-5" />}
                  accentColor={tokens.status.available.icon}
                  onClick={() => {
                    setStatusFilter('available');
                    setSubView('tables');
                  }}
                  tokens={tokens}
                />
                <StatCard
                  label={labels.occupied}
                  value={summary?.occupied_tables ?? '--'}
                  icon={<Users className="w-5 h-5" />}
                  accentColor={tokens.status.occupied.icon}
                  onClick={() => {
                    setStatusFilter('occupied');
                    setSubView('tables');
                  }}
                  tokens={tokens}
                />
                <StatCard
                  label={labels.activeOrders}
                  value={summary?.active_orders ?? '--'}
                  icon={<ClipboardList className="w-5 h-5" />}
                  onClick={() => setSubView('tables')}
                  tokens={tokens}
                />
                <StatCard
                  label={labels.readyToServe}
                  value={summary?.ready_orders ?? '--'}
                  icon={<CheckCircle2 className="w-5 h-5" />}
                  accentColor={tokens.status.cleaning.icon}
                  onClick={() => setActiveTab('ready')}
                  tokens={tokens}
                />
                <StatCard
                  label={labels.pendingRequests}
                  value={summary?.pending_guest_requests ?? '--'}
                  icon={<Bell className="w-5 h-5" />}
                  onClick={() => setActiveTab('requests')}
                  tokens={tokens}
                />
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <QuickAction
                label={labels.openTables}
                icon={<LayoutGrid className="w-5 h-5" />}
                onClick={() => setSubView('tables')}
                tokens={tokens}
              />
              <QuickAction
                label={labels.newOrder}
                icon={<Plus className="w-5 h-5" />}
                highlighted
                onClick={() => setSubView('tables')}
                tokens={tokens}
              />
              <QuickAction
                label={labels.liveOrders}
                icon={<ClipboardList className="w-5 h-5" />}
                onClick={() => setSubView('live')}
                tokens={tokens}
              />
              <QuickAction
                label={labels.readyToServe}
                icon={<CheckCircle2 className="w-5 h-5" />}
                onClick={() => setActiveTab('ready')}
                tokens={tokens}
              />
              <QuickAction
                label={labels.guestRequests}
                icon={<Bell className="w-5 h-5" />}
                onClick={() => setActiveTab('requests')}
                tokens={tokens}
              />
              <QuickAction
                label={labels.menu}
                icon={<UtensilsCrossed className="w-5 h-5" />}
                onClick={() => setSubView('tables')}
                tokens={tokens}
              />
            </div>
          </>
        )}

        {subView === 'tables' && activeTab === 'tables' && (
          <>
            <ScreenHeader
              title={labels.tabFirst}
              count={summary?.total_tables}
              onBack={() => setSubView('dashboard')}
              tokens={tokens}
            />
            <div className="relative">
              <Search
                className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                style={{ color: tokens.textSecondary }}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isCounterVenue ? 'Search token...' : 'Search table...'}
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border text-sm"
                style={{
                  backgroundColor: tokens.card,
                  borderColor: tokens.border,
                  color: tokens.textPrimary,
                }}
              />
            </div>
            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              <FilterChip
                label={labels.all}
                count={summary?.total_tables}
                active={statusFilter === 'all'}
                onClick={() => setStatusFilter('all')}
                tokens={tokens}
              />
              <FilterChip
                label={labels.available}
                count={summary?.available_tables}
                active={statusFilter === 'available'}
                onClick={() => setStatusFilter('available')}
                tokens={tokens}
              />
              <FilterChip
                label={labels.occupied}
                count={summary?.occupied_tables}
                active={statusFilter === 'occupied'}
                onClick={() => setStatusFilter('occupied')}
                tokens={tokens}
              />
              <FilterChip
                label={labels.reserved}
                count={summary?.reserved_tables}
                active={statusFilter === 'reserved'}
                onClick={() => setStatusFilter('reserved')}
                tokens={tokens}
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              {filteredTables.map((t) => {
                const raw = (t.status || 'AVAILABLE').toLowerCase();
                const st: TableStatusKey =
                  raw === 'occupied'
                    ? 'occupied'
                    : raw === 'reserved'
                    ? 'reserved'
                    : 'available';
                const statusWord =
                  st === 'occupied'
                    ? labels.occupied
                    : st === 'reserved'
                    ? labels.reserved
                    : labels.available;
                return (
                  <TableTile
                    key={t.id}
                    label={t.label}
                    status={st}
                    statusWord={statusWord}
                    seatsOrGuests={t.capacity ? `${t.capacity} seats` : undefined}
                    foodReady={readyOrderTableIds.has(t.id) || readyOrderTableIds.has(t.label)}
                    onClick={() => {
                      if (st === 'available') {
                        setSeatGuests(2);
                        setSeatTarget(t);
                      } else {
                        setToast(`${t.label} (${statusWord})`);
                      }
                    }}
                    tokens={tokens}
                  />
                );
              })}
            </div>
          </>
        )}

        {subView === 'live' && activeTab === 'tables' && (
          <LiveOrdersView
            orders={liveOrders}
            isCounterVenue={isCounterVenue}
            onBack={() => setSubView('dashboard')}
            onServeOrder={async (orderId) => {
              await apiClient.post(`/orders/${orderId}/serve/`);
              setToast('Order marked served');
              await fetchDashboardAndTables();
            }}
            onCancelOrder={async (orderId) => {
              await apiClient.post(`/orders/${orderId}/cancel/`);
              setToast('Order cancelled');
              await fetchDashboardAndTables();
            }}
            currentUserId={user?.id}
            tokens={tokens}
          />
        )}

        {activeTab === 'ready' && (
          <ReadyToServeView
            readyOrders={liveOrders.filter((o) => o.status === 'READY')}
            isCounterVenue={isCounterVenue}
            onServeOrder={async (orderId) => {
              await apiClient.post(`/orders/${orderId}/serve/`);
              setToast('Order marked served');
              await fetchDashboardAndTables();
            }}
            onServeAllForTable={async (label, ids) => {
              await Promise.all(ids.map((id) => apiClient.post(`/orders/${id}/serve/`)));
              setToast(`Served all ready orders for ${label}`);
              await fetchDashboardAndTables();
            }}
            tokens={tokens}
          />
        )}

        {activeTab === 'requests' && (
          <RequestsView
            requests={guestRequests}
            onGotIt={async (id) => {
              await apiClient.post(`/orders/service-requests/${id}/acknowledge/`);
              setToast('Acknowledged');
              await fetchDashboardAndTables();
            }}
            onDone={async (id) => {
              await apiClient.post(`/orders/service-requests/${id}/complete/`);
              setToast('Request completed');
              await fetchDashboardAndTables();
            }}
            tokens={tokens}
          />
        )}

        {activeTab === 'more' && (
          <AllOptionsView
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((s) => !s)}
            lang={lang}
            onToggleLang={() => setLang((l) => (l === 'en' ? 'ta' : 'en'))}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            onTestSound={() => setToast('Sound & voice test played')}
            onNavigate={(target) => {
              if (target === 'tables') {
                setActiveTab('tables');
                setSubView('tables');
              } else if (target === 'live') {
                setActiveTab('tables');
                setSubView('live');
              } else {
                setActiveTab(target);
              }
            }}
            onSignOut={logout}
            tokens={tokens}
          />
        )}
      </main>

      {seatTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
          <div
            className="w-full max-w-[480px] rounded-t-2xl p-5 space-y-4 border-t"
            style={{ backgroundColor: tokens.card, borderColor: tokens.border }}
          >
            <h2 className="text-lg font-bold">Seat guests · {seatTarget.label}</h2>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Guests</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSeatGuests((g) => Math.max(1, g - 1))}
                  className="min-w-[44px] min-h-[44px] rounded-xl border font-bold"
                  style={{ borderColor: tokens.border }}
                >
                  -
                </button>
                <span className="text-lg font-bold tabular-nums w-8 text-center">{seatGuests}</span>
                <button
                  type="button"
                  onClick={() => setSeatGuests((g) => Math.min(20, g + 1))}
                  className="min-w-[44px] min-h-[44px] rounded-xl border font-bold"
                  style={{ borderColor: tokens.border }}
                >
                  +
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setSeatTarget(null)}
                className="min-h-[48px] rounded-xl border font-semibold text-sm"
                style={{ borderColor: tokens.border }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSeatConfirm}
                className="min-h-[48px] rounded-xl font-bold text-sm"
                style={{ backgroundColor: tokens.brandOrange, color: tokens.onOrangeText }}
              >
                Seat Guests
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}

      <TabBar
        items={[
          { id: 'tables', label: labels.tabFirst, icon: <LayoutGrid className="w-5 h-5" /> },
          {
            id: 'ready',
            label: labels.tabReady,
            icon: <CheckCircle2 className="w-5 h-5" />,
            badge: summary?.ready_orders,
          },
          {
            id: 'requests',
            label: labels.tabRequests,
            icon: <Bell className="w-5 h-5" />,
            badge: summary?.pending_guest_requests,
          },
          { id: 'more', label: labels.tabMore, icon: <MoreHorizontal className="w-5 h-5" /> },
        ]}
        activeId={activeTab}
        onSelect={(id) => {
          setActiveTab(id as any);
          if (id === 'tables') setSubView('dashboard');
        }}
        tokens={tokens}
      />
    </div>
  );
};

export default WaiterPhoneApp;
