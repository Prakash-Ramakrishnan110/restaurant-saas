import React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChefHat,
  Clock,
  RefreshCw,
  Search,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { WaiterThemeTokens } from '../../theme/waiterTokens';

export interface BrandBarProps {
  appName?: string;
  branchName: string;
  isLive: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  tokens: WaiterThemeTokens;
}

export const BrandBar: React.FC<BrandBarProps> = ({
  appName = 'ServeMyFood',
  branchName,
  isLive,
  soundEnabled,
  onToggleSound,
  tokens,
}) => (
  <header
    className="flex items-center justify-between px-4 py-3 text-white shrink-0"
    style={{ background: tokens.brandBarGradient }}
  >
    <div className="flex items-center gap-3 min-w-0">
      <div
        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
        style={{ backgroundColor: tokens.brandOrange, color: tokens.onOrangeText }}
        aria-hidden="true"
      >
        <ChefHat className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <div className="text-base font-bold leading-tight truncate">{appName}</div>
        <div className="text-xs text-slate-300 truncate">{branchName}</div>
      </div>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold"
        style={{
          backgroundColor: isLive ? '#ECFDF5' : '#F1F5F9',
          color: isLive ? '#047857' : '#475569',
        }}
      >
        <span
          className="w-2 h-2 rounded-full"
          style={{ backgroundColor: isLive ? '#047857' : '#475569' }}
        />
        {isLive ? 'Live' : 'Offline'}
      </span>
      <button
        type="button"
        onClick={onToggleSound}
        aria-label={soundEnabled ? 'Mute sound alerts' : 'Enable sound alerts'}
        className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center bg-white/10 hover:bg-white/20 transition-colors"
      >
        {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
      </button>
    </div>
  </header>
);

export interface ScreenHeaderProps {
  title: string;
  count?: number;
  onBack?: () => void;
  onSearch?: () => void;
  tokens: WaiterThemeTokens;
}

export const ScreenHeader: React.FC<ScreenHeaderProps> = ({
  title,
  count,
  onBack,
  onSearch,
  tokens,
}) => (
  <div
    className="flex items-center justify-between px-4 py-3 border-b shrink-0"
    style={{ backgroundColor: tokens.card, borderColor: tokens.border, color: tokens.textPrimary }}
  >
    <div className="flex items-center gap-2 min-w-0">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="min-w-[44px] min-h-[44px] -ml-2 rounded-xl flex items-center justify-center"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      )}
      <h1 className="text-lg font-bold truncate">
        {title}
        {typeof count === 'number' ? ` (${count})` : ''}
      </h1>
    </div>
    {onSearch && (
      <button
        type="button"
        onClick={onSearch}
        aria-label="Search"
        className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center"
      >
        <Search className="w-5 h-5" />
      </button>
    )}
  </div>
);

export interface StatCardProps {
  label: string;
  value: number | string;
  icon: React.ReactNode;
  accentColor?: string;
  onClick?: () => void;
  tokens: WaiterThemeTokens;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  icon,
  accentColor,
  onClick,
  tokens,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full text-left p-4 rounded-2xl border shadow-sm transition-transform active:scale-[0.98] min-h-[88px] flex flex-col justify-between"
    style={{
      backgroundColor: tokens.card,
      borderColor: tokens.border,
      color: tokens.textPrimary,
    }}
  >
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-medium truncate" style={{ color: tokens.textSecondary }}>
        {label}
      </span>
      <span style={{ color: accentColor || tokens.brandOrangeGraphic }}>{icon}</span>
    </div>
    <div className="text-2xl font-bold tabular-nums mt-2">{value}</div>
  </button>
);

export interface QuickActionProps {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  highlighted?: boolean;
  tokens: WaiterThemeTokens;
}

export const QuickAction: React.FC<QuickActionProps> = ({
  label,
  icon,
  onClick,
  highlighted = false,
  tokens,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full p-3.5 rounded-2xl border shadow-sm flex flex-col items-center justify-center gap-2 min-h-[80px] text-center transition-transform active:scale-[0.98]"
    style={{
      backgroundColor: highlighted ? tokens.brandOrange : tokens.card,
      borderColor: highlighted ? tokens.brandOrange : tokens.border,
      color: highlighted ? tokens.onOrangeText : tokens.textPrimary,
    }}
  >
    <span style={{ color: highlighted ? tokens.onOrangeText : tokens.brandOrangeGraphic }}>
      {icon}
    </span>
    <span className="text-sm font-semibold leading-tight">{label}</span>
  </button>
);

export type TableStatusKey = 'available' | 'occupied' | 'reserved' | 'cleaning' | 'blocked';

export interface TableTileProps {
  label: string;
  status: TableStatusKey;
  statusWord: string;
  seatsOrGuests?: string;
  foodReady?: boolean;
  onClick: () => void;
  tokens: WaiterThemeTokens;
}

export const TableTile: React.FC<TableTileProps> = ({
  label,
  status,
  statusWord,
  seatsOrGuests,
  foodReady,
  onClick,
  tokens,
}) => {
  const st = tokens.status[status];
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full p-3 rounded-2xl border-2 flex flex-col items-start justify-between min-h-[96px] text-left transition-transform active:scale-[0.98]"
      style={{
        backgroundColor: st.bg,
        borderColor: st.border,
        color: st.text,
      }}
    >
      <div className="flex items-center justify-between w-full gap-1">
        <span className="text-[22px] font-bold leading-none tabular-nums">{label}</span>
        <Users className="w-4 h-4 shrink-0" style={{ color: st.icon }} />
      </div>
      <div className="w-full mt-2 space-y-1">
        <div className="text-xs font-bold uppercase tracking-wide">{statusWord}</div>
        {seatsOrGuests && <div className="text-xs font-medium opacity-90">{seatsOrGuests}</div>}
        {foodReady && (
          <div
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold mt-1"
            style={{
              backgroundColor: tokens.status.cleaning.bg,
              color: tokens.status.cleaning.text,
              border: `1px solid ${tokens.status.cleaning.border}`,
            }}
          >
            <CheckCircle2 className="w-3 h-3" />
            Food Ready
          </div>
        )}
      </div>
    </button>
  );
};

export interface FilterChipProps {
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
  tokens: WaiterThemeTokens;
}

export const FilterChip: React.FC<FilterChipProps> = ({
  label,
  count,
  active,
  onClick,
  tokens,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-full border text-sm font-semibold whitespace-nowrap transition-colors"
    style={{
      backgroundColor: active ? tokens.brandOrange : tokens.card,
      borderColor: active ? tokens.brandOrange : tokens.border,
      color: active ? tokens.onOrangeText : tokens.textPrimary,
    }}
  >
    <span>{label}</span>
    {typeof count === 'number' && <span className="tabular-nums">({count})</span>}
  </button>
);

export type OrderStatusKey = 'new' | 'preparing' | 'ready';

export const StatusPill: React.FC<{
  status: OrderStatusKey;
  label: string;
  tokens: WaiterThemeTokens;
}> = ({ status, label, tokens }) => {
  const pill = tokens.orderPill[status];
  return (
    <span
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold"
      style={{ backgroundColor: pill.bg, color: pill.text }}
    >
      {label}
    </span>
  );
};

export interface OrderCardProps {
  tableOrTokenLabel: string;
  orderNumber: string;
  itemCount: number;
  waitingMins: number;
  status: OrderStatusKey;
  statusLabel: string;
  lateThresholdAmber?: number;
  lateThresholdRed?: number;
  onClick?: () => void;
  actionButton?: React.ReactNode;
  tokens: WaiterThemeTokens;
}

export const OrderCard: React.FC<OrderCardProps> = ({
  tableOrTokenLabel,
  orderNumber,
  itemCount,
  waitingMins,
  status,
  statusLabel,
  lateThresholdAmber = 3,
  lateThresholdRed = 6,
  onClick,
  actionButton,
  tokens,
}) => {
  const isRedLate = waitingMins >= lateThresholdRed;
  const isAmberLate = !isRedLate && waitingMins >= lateThresholdAmber;

  return (
    <div
      className="p-4 rounded-2xl border shadow-sm space-y-3"
      style={{
        backgroundColor: tokens.card,
        borderColor: tokens.border,
        color: tokens.textPrimary,
      }}
    >
      <div
        onClick={onClick}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        className="flex items-start justify-between gap-3 cursor-pointer"
      >
        <div>
          <div className="text-xl font-bold leading-tight">{tableOrTokenLabel}</div>
          <div className="text-sm mt-0.5 tabular-nums" style={{ color: tokens.textSecondary }}>
            {orderNumber} · {itemCount} {itemCount === 1 ? 'item' : 'items'}
          </div>
        </div>
        <StatusPill status={status} label={statusLabel} tokens={tokens} />
      </div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="inline-flex items-center gap-1.5 tabular-nums" style={{ color: tokens.textSecondary }}>
          <Clock className="w-4 h-4" />
          {waitingMins}m
          {(isRedLate || isAmberLate) && (
            <span
              className="px-2 py-0.5 rounded-full text-xs font-bold"
              style={{
                backgroundColor: isRedLate ? tokens.status.occupied.bg : tokens.status.cleaning.bg,
                color: isRedLate ? tokens.status.occupied.text : tokens.status.cleaning.text,
              }}
            >
              Late
            </span>
          )}
        </span>
      </div>
      {actionButton}
    </div>
  );
};

export interface TabBarItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}

export const TabBar: React.FC<{
  items: TabBarItem[];
  activeId: string;
  onSelect: (id: string) => void;
  tokens: WaiterThemeTokens;
}> = ({ items, activeId, onSelect, tokens }) => (
  <nav
    aria-label="Waiter bottom navigation"
    className="grid grid-cols-4 border-t shrink-0 pb-[env(safe-area-inset-bottom)]"
    style={{ backgroundColor: tokens.card, borderColor: tokens.border }}
  >
    {items.map((item) => {
      const active = item.id === activeId;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect(item.id)}
          className="relative flex flex-col items-center justify-center gap-1 min-h-[56px] px-1 text-xs font-semibold transition-colors"
          style={{ color: active ? tokens.textPrimary : tokens.textSecondary }}
        >
          {active && (
            <span
              className="absolute top-0 left-3 right-3 h-1 rounded-b-full"
              style={{ backgroundColor: tokens.brandOrange }}
            />
          )}
          <span className="relative">
            {item.icon}
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span
                className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full text-xs font-bold flex items-center justify-center tabular-nums"
                style={{ backgroundColor: tokens.brandOrange, color: tokens.onOrangeText }}
              >
                {item.badge}
              </span>
            )}
          </span>
          <span className="truncate max-w-full">{item.label}</span>
        </button>
      );
    })}
  </nav>
);

export const Toast: React.FC<{ message: string; onDismiss?: () => void }> = ({
  message,
  onDismiss,
}) => (
  <div
    role="status"
    className="fixed bottom-20 left-4 right-4 z-50 px-4 py-3 rounded-xl bg-[#0B1F3B] text-white shadow-lg flex items-center justify-between gap-3 text-sm font-medium"
  >
    <span>{message}</span>
    {onDismiss && (
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="p-1">
        <X className="w-4 h-4" />
      </button>
    )}
  </div>
);

export const ConfirmSheet: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  tokens: WaiterThemeTokens;
}> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  tokens,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
      <div
        className="w-full max-w-md rounded-t-2xl p-5 space-y-4 border-t"
        style={{ backgroundColor: tokens.card, borderColor: tokens.border, color: tokens.textPrimary }}
      >
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="text-sm" style={{ color: tokens.textSecondary }}>
          {description}
        </p>
        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[48px] rounded-xl border font-semibold text-sm"
            style={{ borderColor: tokens.border, color: tokens.textPrimary }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[48px] rounded-xl font-bold text-sm"
            style={{ backgroundColor: tokens.brandOrange, color: tokens.onOrangeText }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  tokens: WaiterThemeTokens;
}> = ({ title, description, tokens }) => (
  <div
    className="p-6 rounded-2xl border text-center space-y-2"
    style={{ backgroundColor: tokens.card, borderColor: tokens.border, color: tokens.textPrimary }}
  >
    <div className="text-base font-bold">{title}</div>
    <p className="text-sm" style={{ color: tokens.textSecondary }}>
      {description}
    </p>
  </div>
);

export const ErrorState: React.FC<{
  message: string;
  onRetry: () => void;
  tokens: WaiterThemeTokens;
}> = ({ message, onRetry, tokens }) => (
  <div
    className="p-6 rounded-2xl border text-center space-y-3"
    style={{
      backgroundColor: tokens.status.occupied.bg,
      borderColor: tokens.status.occupied.border,
      color: tokens.status.occupied.text,
    }}
  >
    <AlertCircle className="w-6 h-6 mx-auto" />
    <div className="text-sm font-semibold">{message}</div>
    <button
      type="button"
      onClick={onRetry}
      className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl font-bold text-sm"
      style={{ backgroundColor: tokens.card, color: tokens.textPrimary }}
    >
      <RefreshCw className="w-4 h-4" />
      Retry
    </button>
  </div>
);

export const OfflineBanner: React.FC<{
  queuedCount?: number;
  tokens: WaiterThemeTokens;
}> = ({ queuedCount = 0, tokens }) => (
  <div
    className="px-4 py-2 flex items-center justify-between text-xs font-semibold border-b"
    style={{
      backgroundColor: tokens.status.cleaning.bg,
      borderColor: tokens.status.cleaning.border,
      color: tokens.status.cleaning.text,
    }}
  >
    <span className="inline-flex items-center gap-1.5">
      <WifiOff className="w-4 h-4" />
      Offline mode
    </span>
    {queuedCount > 0 && <span className="tabular-nums">{queuedCount} queued</span>}
  </div>
);
