export type ThemeMode = 'light' | 'dark';

export interface StatusToken {
  bg: string;
  border: string;
  text: string;
  icon: string;
}

export interface WaiterThemeTokens {
  mode: ThemeMode;
  canvas: string;
  card: string;
  border: string;
  brandNavy: string;
  brandBarGradient: string;
  brandOrange: string;
  brandOrangeText: string;
  brandOrangeGraphic: string;
  textPrimary: string;
  textSecondary: string;
  onOrangeText: string;
  serveButtonBg: string;
  serveButtonText: string;
  status: {
    available: StatusToken;
    occupied: StatusToken;
    reserved: StatusToken;
    cleaning: StatusToken;
    blocked: StatusToken;
  };
  orderPill: {
    new: { bg: string; text: string };
    preparing: { bg: string; text: string };
    ready: { bg: string; text: string };
  };
}

export const LIGHT_TOKENS: WaiterThemeTokens = {
  mode: 'light',
  canvas: '#F6F7FA',
  card: '#FFFFFF',
  border: '#E4E8EF',
  brandNavy: '#0B1F3B',
  brandBarGradient: 'linear-gradient(135deg, #0B1F3B 0%, #132D54 100%)',
  brandOrange: '#FF6A00',
  brandOrangeText: '#C2410C',
  brandOrangeGraphic: '#E85D04',
  textPrimary: '#0B1F3B',
  textSecondary: '#5A6B82',
  onOrangeText: '#0B1F3B',
  serveButtonBg: '#047857',
  serveButtonText: '#FFFFFF',
  status: {
    available: { bg: '#ECFDF5', border: '#A7F3D0', text: '#047857', icon: '#047857' },
    occupied: { bg: '#FFF1F2', border: '#FECDD3', text: '#BE123C', icon: '#BE123C' },
    reserved: { bg: '#F5F3FF', border: '#DDD6FE', text: '#6D28D9', icon: '#6D28D9' },
    cleaning: { bg: '#FFFBEB', border: '#FDE68A', text: '#B45309', icon: '#B45309' },
    blocked: { bg: '#F1F5F9', border: '#CBD5E1', text: '#475569', icon: '#475569' },
  },
  orderPill: {
    new: { bg: '#EFF6FF', text: '#1D4ED8' },
    preparing: { bg: '#FFFBEB', text: '#B45309' },
    ready: { bg: '#ECFDF5', text: '#047857' },
  },
};

export const DARK_TOKENS: WaiterThemeTokens = {
  mode: 'dark',
  canvas: '#071426',
  card: '#0B1F3B',
  border: '#1E3A5F',
  brandNavy: '#0B1F3B',
  brandBarGradient: 'linear-gradient(135deg, #071426 0%, #0B1F3B 100%)',
  brandOrange: '#FF6A00',
  brandOrangeText: '#FB923C',
  brandOrangeGraphic: '#FB923C',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  onOrangeText: '#0B1F3B',
  serveButtonBg: '#10B981',
  serveButtonText: '#0B1F3B',
  status: {
    available: { bg: '#064E3B', border: '#047857', text: '#A7F3D0', icon: '#A7F3D0' },
    occupied: { bg: '#4C0519', border: '#9F1239', text: '#FECDD3', icon: '#FECDD3' },
    reserved: { bg: '#2E1065', border: '#5B21B6', text: '#DDD6FE', icon: '#DDD6FE' },
    cleaning: { bg: '#451A03', border: '#92400E', text: '#FDE68A', icon: '#FDE68A' },
    blocked: { bg: '#1E293B', border: '#475569', text: '#E2E8F0', icon: '#E2E8F0' },
  },
  orderPill: {
    new: { bg: '#1E3A8A', text: '#DBEAFE' },
    preparing: { bg: '#451A03', text: '#FDE68A' },
    ready: { bg: '#064E3B', text: '#A7F3D0' },
  },
};

export function getWaiterTokens(mode: ThemeMode): WaiterThemeTokens {
  return mode === 'dark' ? DARK_TOKENS : LIGHT_TOKENS;
}
