// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DARK_TOKENS, LIGHT_TOKENS, WaiterThemeTokens } from './waiterTokens';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hex1: string, hex2: string): number {
  const l1 = luminance(hex1);
  const l2 = luminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function assertThemeContrast(tokens: WaiterThemeTokens) {
  // Primary & secondary text on canvas and card
  expect(contrastRatio(tokens.textPrimary, tokens.canvas)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(tokens.textPrimary, tokens.card)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(tokens.textSecondary, tokens.canvas)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(tokens.textSecondary, tokens.card)).toBeGreaterThanOrEqual(4.5);

  // D1: Orange fill uses navy text (>= 4.5:1)
  expect(contrastRatio(tokens.onOrangeText, tokens.brandOrange)).toBeGreaterThanOrEqual(4.5);

  // D1: Orange text on card (>= 4.5:1) and orange graphic on card (>= 3.0:1)
  expect(contrastRatio(tokens.brandOrangeText, tokens.card)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(tokens.brandOrangeGraphic, tokens.card)).toBeGreaterThanOrEqual(3.0);

  // D3: Green Serve button (>= 4.5:1)
  expect(contrastRatio(tokens.serveButtonText, tokens.serveButtonBg)).toBeGreaterThanOrEqual(4.5);

  // Status tokens (text >= 4.5:1, icon >= 3.0:1)
  for (const status of Object.values(tokens.status)) {
    expect(contrastRatio(status.text, status.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(status.icon, status.bg)).toBeGreaterThanOrEqual(3.0);
  }

  // Order status pills (text >= 4.5:1)
  for (const pill of Object.values(tokens.orderPill)) {
    expect(contrastRatio(pill.text, pill.bg)).toBeGreaterThanOrEqual(4.5);
  }
}

describe('waiterTokens WCAG contrast', () => {
  it('passes 4.5:1 text and 3:1 graphics in light theme', () => {
    assertThemeContrast(LIGHT_TOKENS);
  });

  it('passes 4.5:1 text and 3:1 graphics in dark theme', () => {
    assertThemeContrast(DARK_TOKENS);
  });
});
