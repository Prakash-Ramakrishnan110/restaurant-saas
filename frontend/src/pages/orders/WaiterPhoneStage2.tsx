import React, { useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ClipboardList,
  Globe,
  Info,
  LayoutGrid,
  LogOut,
  Moon,
  Search,
  Sun,
  UtensilsCrossed,
  Volume2,
} from 'lucide-react';
import { WaiterThemeTokens, ThemeMode } from '../../theme/waiterTokens';
import {
  ConfirmSheet,
  EmptyState,
  FilterChip,
  OrderCard,
  OrderStatusKey,
  ScreenHeader,
} from '../../components/mobile/WaiterPrimitives';

export interface LiveOrderItem {
  id: string;
  order_number: string;
  table_label?: string;
  token_number?: string | number;
  status: string;
  items?: Array<{ id?: string; name: string; quantity: number; notes?: string }>;
  created_at?: string;
  elapsed_mins?: number;
  created_by_id?: string;
  guest_label?: string;
}

export interface GuestRequestItem {
  id: string;
  table_label?: string;
  request_type: string;
  status: string;
  created_at?: string;
}

export const LiveOrdersView: React.FC<{
  orders: LiveOrderItem[];
  isCounterVenue: boolean;
  onBack: () => void;
  onServeOrder: (orderId: string) => void;
  onCancelOrder: (orderId: string) => void;
  currentUserId?: string;
  tokens: WaiterThemeTokens;
}> = ({ orders, isCounterVenue, onBack, onServeOrder, onCancelOrder, currentUserId, tokens }) => {
  const [filter, setFilter] = useState<'all' | 'PLACED' | 'PREPARING' | 'READY'>('all');
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<LiveOrderItem | null>(null);

  const filtered = useMemo(() => {
    return orders
      .filter((o) => {
        const matchesStatus = filter === 'all' || o.status === filter;
        const label = (o.table_label || `Token #${o.token_number || ''}`).toLowerCase();
        const matchesSearch =
          !search.trim() ||
          o.order_number.toLowerCase().includes(search.toLowerCase()) ||
          label.includes(search.toLowerCase());
        return matchesStatus && matchesSearch;
      })
      .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  }, [orders, filter, search]);

  const counts = useMemo(
    () => ({
      all: orders.length,
      PLACED: orders.filter((o) => o.status === 'PLACED').length,
      PREPARING: orders.filter((o) => o.status === 'PREPARING').length,
      READY: orders.filter((o) => o.status === 'READY').length,
    }),
    [orders]
  );

  return (
    <div className="space-y-4">
      <ScreenHeader title="Live Orders" count={counts.all} onBack={onBack} tokens={tokens} />
      <div className="relative">
        <Search
          className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2"
          style={{ color: tokens.textSecondary }}
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={isCounterVenue ? 'Search order # or token...' : 'Search order # or table...'}
          className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border text-sm"
          style={{
            backgroundColor: tokens.card,
            borderColor: tokens.border,
            color: tokens.textPrimary,
          }}
        />
      </div>
      <div className="flex items-center gap-3 overflow-x-auto pb-1">
        <FilterChip label="All" count={counts.all} active={filter === 'all'} onClick={() => setFilter('all')} tokens={tokens} />
        <FilterChip label="New" count={counts.PLACED} active={filter === 'PLACED'} onClick={() => setFilter('PLACED')} tokens={tokens} />
        <FilterChip label="Preparing" count={counts.PREPARING} active={filter === 'PREPARING'} onClick={() => setFilter('PREPARING')} tokens={tokens} />
        <FilterChip label="Ready" count={counts.READY} active={filter === 'READY'} onClick={() => setFilter('READY')} tokens={tokens} />
      </div>
      {filtered.length === 0 ? (
        <EmptyState title="No live orders" description="Orders sent to the kitchen will appear here." tokens={tokens} />
      ) : (
        <div className="space-y-3">
          {filtered.map((o) => {
            const st: OrderStatusKey =
              o.status === 'READY' ? 'ready' : o.status === 'PREPARING' ? 'preparing' : 'new';
            const stLabel = st === 'ready' ? 'Ready' : st === 'preparing' ? 'Preparing' : 'New';
            const label = o.table_label || `Token #${o.token_number || '--'}`;
            return (
              <OrderCard
                key={o.id}
                tableOrTokenLabel={label}
                orderNumber={o.order_number}
                itemCount={o.items?.reduce((s, i) => s + (i.quantity || 1), 0) || 0}
                waitingMins={o.elapsed_mins ?? 0}
                status={st}
                statusLabel={stLabel}
                onClick={() => setSelectedOrder(o)}
                tokens={tokens}
              />
            );
          })}
        </div>
      )}

      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
          <div
            className="w-full max-w-[480px] rounded-t-2xl p-5 space-y-4 border-t max-h-[80dvh] overflow-y-auto"
            style={{ backgroundColor: tokens.card, borderColor: tokens.border }}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold">
                  {selectedOrder.table_label || `Token #${selectedOrder.token_number || '--'}`}
                </h2>
                <p className="text-sm" style={{ color: tokens.textSecondary }}>
                  {selectedOrder.order_number}
                  {selectedOrder.guest_label ? ` · ${selectedOrder.guest_label}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="min-w-[44px] min-h-[44px] rounded-xl border text-sm font-semibold"
                style={{ borderColor: tokens.border }}
              >
                Close
              </button>
            </div>
            <div className="space-y-2">
              {(selectedOrder.items || []).map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="p-3 rounded-xl border flex items-start justify-between gap-2"
                  style={{ borderColor: tokens.border }}
                >
                  <div>
                    <div className="text-sm font-semibold">
                      {item.quantity}x {item.name}
                    </div>
                    {item.notes && (
                      <div className="text-xs mt-0.5" style={{ color: tokens.textSecondary }}>
                        {item.notes}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-3 pt-2">
              {selectedOrder.status === 'READY' && (
                <button
                  type="button"
                  onClick={() => {
                    onServeOrder(selectedOrder.id);
                    setSelectedOrder(null);
                  }}
                  className="flex-1 min-h-[56px] rounded-xl font-bold text-sm"
                  style={{ backgroundColor: tokens.serveButtonBg, color: tokens.serveButtonText }}
                >
                  Serve
                </button>
              )}
              {selectedOrder.status === 'PLACED' &&
                selectedOrder.created_by_id === currentUserId &&
                (selectedOrder.elapsed_mins ?? 0) <= 0.5 && (
                  <button
                    type="button"
                    onClick={() => {
                      onCancelOrder(selectedOrder.id);
                      setSelectedOrder(null);
                    }}
                    className="flex-1 min-h-[56px] rounded-xl border font-bold text-sm"
                    style={{
                      borderColor: tokens.status.occupied.border,
                      color: tokens.status.occupied.text,
                    }}
                  >
                    Cancel Order
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const ReadyToServeView: React.FC<{
  readyOrders: LiveOrderItem[];
  isCounterVenue: boolean;
  onServeOrder: (orderId: string) => void;
  onServeAllForTable: (tableLabel: string, orderIds: string[]) => void;
  tokens: WaiterThemeTokens;
}> = ({ readyOrders, isCounterVenue, onServeOrder, onServeAllForTable, tokens }) => {
  const [confirmGroup, setConfirmGroup] = useState<{ label: string; ids: string[] } | null>(null);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">
        {isCounterVenue ? 'Ready for pickup' : 'Ready to Serve'} ({readyOrders.length})
      </h1>
      {readyOrders.length === 0 ? (
        <EmptyState
          title={isCounterVenue ? 'No orders ready for pickup' : 'No orders ready to serve'}
          description="Kitchen-ready tickets will appear here."
          tokens={tokens}
        />
      ) : (
        <div className="space-y-3">
          {readyOrders.map((o) => {
            const label = o.table_label || `Token #${o.token_number || '--'}`;
            const sameTableIds = readyOrders
              .filter((x) => (x.table_label || `Token #${x.token_number || '--'}`) === label)
              .map((x) => x.id);
            return (
              <OrderCard
                key={o.id}
                tableOrTokenLabel={label}
                orderNumber={o.order_number}
                itemCount={o.items?.reduce((s, i) => s + (i.quantity || 1), 0) || 0}
                waitingMins={o.elapsed_mins ?? 0}
                status="ready"
                statusLabel={isCounterVenue ? 'Ready for pickup' : 'Ready'}
                tokens={tokens}
                actionButton={
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onServeOrder(o.id)}
                      className="flex-1 min-h-[56px] rounded-xl font-bold text-sm"
                      style={{ backgroundColor: tokens.serveButtonBg, color: tokens.serveButtonText }}
                    >
                      {isCounterVenue ? 'Collected' : 'Serve'}
                    </button>
                    {sameTableIds.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setConfirmGroup({ label, ids: sameTableIds })}
                        className="px-4 min-h-[56px] rounded-xl border font-semibold text-sm"
                        style={{ borderColor: tokens.border, color: tokens.textPrimary }}
                      >
                        Serve all ({sameTableIds.length})
                      </button>
                    )}
                  </div>
                }
              />
            );
          })}
        </div>
      )}
      <ConfirmSheet
        open={!!confirmGroup}
        title={`Serve all for ${confirmGroup?.label}?`}
        description={`Mark ${confirmGroup?.ids.length || 0} ready orders as served.`}
        confirmLabel="Serve all"
        onConfirm={() => {
          if (confirmGroup) onServeAllForTable(confirmGroup.label, confirmGroup.ids);
          setConfirmGroup(null);
        }}
        onCancel={() => setConfirmGroup(null)}
        tokens={tokens}
      />
    </div>
  );
};

export const RequestsView: React.FC<{
  requests: GuestRequestItem[];
  onGotIt: (id: string) => void;
  onDone: (id: string) => void;
  tokens: WaiterThemeTokens;
}> = ({ requests, onGotIt, onDone, tokens }) => {
  const [segment, setSegment] = useState<'requests' | 'approvals'>('requests');
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Requests ({requests.length})</h1>
      <div className="flex gap-3">
        <FilterChip label="Guest Requests" count={requests.length} active={segment === 'requests'} onClick={() => setSegment('requests')} tokens={tokens} />
        <FilterChip label="Approvals" active={segment === 'approvals'} onClick={() => setSegment('approvals')} tokens={tokens} />
      </div>
      {requests.length === 0 ? (
        <EmptyState title="No pending requests" description="Guest calls for waiter, water, bill, or cutlery appear here." tokens={tokens} />
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div
              key={r.id}
              className="p-4 rounded-2xl border space-y-3"
              style={{ backgroundColor: tokens.card, borderColor: tokens.border }}
            >
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold">{r.table_label || 'Table'}</span>
                <span className="text-sm font-semibold" style={{ color: tokens.brandOrangeText }}>
                  {r.request_type}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => onGotIt(r.id)}
                  className="min-h-[44px] rounded-xl border font-semibold text-sm"
                  style={{ borderColor: tokens.border }}
                >
                  Got it
                </button>
                <button
                  type="button"
                  onClick={() => onDone(r.id)}
                  className="min-h-[44px] rounded-xl font-bold text-sm"
                  style={{ backgroundColor: tokens.serveButtonBg, color: tokens.serveButtonText }}
                >
                  Done
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AllOptionsView: React.FC<{
  soundEnabled: boolean;
  onToggleSound: () => void;
  lang: 'en' | 'ta';
  onToggleLang: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onTestSound: () => void;
  onNavigate: (target: 'tables' | 'live' | 'ready' | 'requests') => void;
  onSignOut: () => void;
  tokens: WaiterThemeTokens;
}> = ({
  soundEnabled,
  onToggleSound,
  lang,
  onToggleLang,
  theme,
  onToggleTheme,
  onTestSound,
  onNavigate,
  onSignOut,
  tokens,
}) => {
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold">All Options</h1>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onToggleSound}
          className="p-4 rounded-2xl border text-left space-y-1 min-h-[76px]"
          style={{
            backgroundColor: soundEnabled ? tokens.brandOrange : tokens.card,
            borderColor: soundEnabled ? tokens.brandOrange : tokens.border,
            color: soundEnabled ? tokens.onOrangeText : tokens.textPrimary,
          }}
        >
          <Volume2 className="w-5 h-5" />
          <div className="text-sm font-bold">Sound: {soundEnabled ? 'On' : 'Off'}</div>
        </button>

        <button
          type="button"
          onClick={onToggleLang}
          className="p-4 rounded-2xl border text-left space-y-1 min-h-[76px]"
          style={{ backgroundColor: tokens.card, borderColor: tokens.border }}
        >
          <Globe className="w-5 h-5" style={{ color: tokens.brandOrangeGraphic }} />
          <div className="text-sm font-bold">{lang === 'ta' ? 'தமிழ்' : 'English'}</div>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="p-4 rounded-2xl border text-left space-y-1 min-h-[76px]"
          style={{ backgroundColor: tokens.card, borderColor: tokens.border }}
        >
          {theme === 'dark' ? (
            <Moon className="w-5 h-5" style={{ color: tokens.brandOrangeGraphic }} />
          ) : (
            <Sun className="w-5 h-5" style={{ color: tokens.brandOrangeGraphic }} />
          )}
          <div className="text-sm font-bold">{theme === 'dark' ? 'Dark' : 'Light'}</div>
        </button>

        <button
          type="button"
          onClick={onTestSound}
          className="p-4 rounded-2xl border text-left space-y-1 min-h-[76px]"
          style={{ backgroundColor: tokens.card, borderColor: tokens.border }}
        >
          <Bell className="w-5 h-5" style={{ color: tokens.brandOrangeGraphic }} />
          <div className="text-sm font-bold">Test sound & voice</div>
        </button>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider" style={{ color: tokens.textSecondary }}>
          FLOOR SERVICE
        </div>
        <div className="rounded-2xl border divide-y" style={{ backgroundColor: tokens.card, borderColor: tokens.border }}>
          {[
            { label: 'Tables and Sections', icon: <LayoutGrid className="w-4 h-4" />, target: 'tables' as const },
            { label: 'Live Orders', icon: <ClipboardList className="w-4 h-4" />, target: 'live' as const },
            { label: 'Ready to Serve', icon: <CheckCircle2 className="w-4 h-4" />, target: 'ready' as const },
            { label: 'Guest Requests', icon: <UtensilsCrossed className="w-4 h-4" />, target: 'requests' as const },
          ].map((row) => (
            <button
              key={row.label}
              type="button"
              onClick={() => onNavigate(row.target)}
              className="w-full px-4 min-h-[52px] flex items-center gap-3 text-sm font-semibold text-left"
            >
              <span style={{ color: tokens.brandOrangeGraphic }}>{row.icon}</span>
              <span>{row.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div
        className="p-4 rounded-2xl border flex items-center justify-between text-sm"
        style={{ backgroundColor: tokens.card, borderColor: tokens.border, color: tokens.textSecondary }}
      >
        <span className="inline-flex items-center gap-2">
          <Info className="w-4 h-4" />
          ServeMyFood Waiter
        </span>
        <span className="tabular-nums">v2.0</span>
      </div>

      <button
        type="button"
        onClick={() => setConfirmSignOut(true)}
        className="w-full min-h-[56px] rounded-2xl border-2 font-bold text-sm flex items-center justify-center gap-2"
        style={{
          borderColor: tokens.status.occupied.border,
          color: tokens.status.occupied.text,
        }}
      >
        <LogOut className="w-4 h-4" />
        Sign out
      </button>

      <ConfirmSheet
        open={confirmSignOut}
        title="Sign out?"
        description="You will be returned to the staff login screen."
        confirmLabel="Sign out"
        onConfirm={() => {
          setConfirmSignOut(false);
          onSignOut();
        }}
        onCancel={() => setConfirmSignOut(false)}
        tokens={tokens}
      />
    </div>
  );
};
