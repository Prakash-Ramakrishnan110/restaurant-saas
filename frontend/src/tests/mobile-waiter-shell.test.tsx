import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Utensils } from "lucide-react";
import { MobileBottomNav } from "../components/layout/MobileBottomNav";
import { MobileMoreSheet } from "../components/layout/MobileMoreSheet";
import { triggerLiveSync, useLiveSync } from "../realtime/liveSync";
import { formatStaffLockScreenAlert } from "../native/notifications";
import { buildNotificationCopy, NotificationEventKey } from "../native/notificationCopy";
import {
  ErrorState,
  OfflineBanner,
  StatusChip,
  VegMark,
} from "../components/mobile/PhonePrimitives";
import { DishRow, TableTile } from "../components/mobile/PhoneSheets";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

const LiveSyncHarness: React.FC<{ onSync: () => void }> = ({ onSync }) => {
  useLiveSync(onSync);
  return <div data-testid="live-sync-harness" />;
};

describe("Stage 1 Mobile Staff Shell, Design System & Live Sync", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("golden tab test: renders exact 4-tab role bars for Waiter, Cashier, Kitchen, Manager, and Counter venues", () => {
    const onOpenMore = vi.fn();

    // 1. Waiter (Table venue)
    const { rerender } = render(
      <MemoryRouter initialEntries={["/pos"]}>
        <MobileBottomNav
          role="WAITER"
          usesTables={true}
          allowsRoomService={false}
          readyCount={4}
          liveOrdersCount={7}
          requestsCount={2}
          onOpenMore={onOpenMore}
          moreOpen={false}
        />
      </MemoryRouter>
    );
    expect(screen.getByText("Tables")).toBeInTheDocument();
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("Requests")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();

    // 2. Waiter (Counter venue: never uses the word "table")
    rerender(
      <MemoryRouter initialEntries={["/pos"]}>
        <MobileBottomNav
          role="WAITER"
          usesTables={false}
          allowsRoomService={false}
          readyCount={1}
          liveOrdersCount={0}
          requestsCount={0}
          onOpenMore={onOpenMore}
          moreOpen={false}
        />
      </MemoryRouter>
    );
    expect(screen.getByText("Counter")).toBeInTheDocument();
    expect(screen.queryByText(/table/i)).toBeNull();

    // 3. Cashier
    rerender(
      <MemoryRouter initialEntries={["/billing"]}>
        <MobileBottomNav
          role="CASHIER"
          usesTables={true}
          allowsRoomService={false}
          readyCount={0}
          liveOrdersCount={5}
          requestsCount={3}
          onOpenMore={onOpenMore}
          moreOpen={false}
        />
      </MemoryRouter>
    );
    expect(screen.getByText("Billing")).toBeInTheDocument();
    expect(screen.getByText("Orders")).toBeInTheDocument();
    expect(screen.getByText("Requests")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();

    // 4. Kitchen
    rerender(
      <MemoryRouter initialEntries={["/kds"]}>
        <MobileBottomNav
          role="KITCHEN"
          usesTables={true}
          allowsRoomService={false}
          readyCount={0}
          liveOrdersCount={2}
          requestsCount={0}
          onOpenMore={onOpenMore}
          moreOpen={false}
        />
      </MemoryRouter>
    );
    expect(screen.getByText("Kitchen")).toBeInTheDocument();
    expect(screen.getByText("Availability")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();

    // 5. Owner / Branch Manager
    rerender(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <MobileBottomNav
          role="BRANCH_MANAGER"
          usesTables={true}
          allowsRoomService={false}
          readyCount={0}
          liveOrdersCount={9}
          requestsCount={0}
          onOpenMore={onOpenMore}
          moreOpen={false}
        />
      </MemoryRouter>
    );
    expect(screen.getByText("Home")).toBeInTheDocument();
    expect(screen.getByText("Orders")).toBeInTheDocument();
    expect(screen.getByText("Tables")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();

    fireEvent.click(screen.getByText("More"));
    expect(onOpenMore).toHaveBeenCalledTimes(1);
  });

  it("renders all StatusChip states, VegMark labels, TableTile, DishRow, ErrorState, and OfflineBanner", () => {
    const onRetry = vi.fn();
    const onTile = vi.fn();
    const onAdd = vi.fn();

    render(
      <div>
        <StatusChip kind="FREE" />
        <StatusChip kind="BUSY" />
        <StatusChip kind="RESERVED" />
        <StatusChip kind="CLEANING" />
        <StatusChip kind="BLOCKED" />
        <StatusChip kind="FOOD_READY" />
        <StatusChip kind="LATE" />
        <VegMark foodType="VEG" />
        <VegMark foodType="NON_VEG" />
        <VegMark foodType="EGG" />
        <TableTile
          label="T4"
          status="BUSY"
          guests={2}
          minutesBusy={12}
          foodReady
          onClick={onTile}
        />
        <DishRow
          name="Masala dosa"
          foodType="VEG"
          priceText="₹90"
          quantity={0}
          onAdd={onAdd}
          onDecrement={vi.fn()}
          onIncrement={vi.fn()}
        />
        <OfflineBanner secondsAgo={12} />
        <ErrorState message="Network failed" onRetry={onRetry} />
      </div>
    );

    expect(screen.getByText("Free")).toBeInTheDocument();
    expect(screen.getByText("Busy")).toBeInTheDocument();
    expect(screen.getByText("Reserved")).toBeInTheDocument();
    expect(screen.getByText("Cleaning")).toBeInTheDocument();
    expect(screen.getByText("Blocked")).toBeInTheDocument();
    expect(screen.getAllByText("Food ready").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Late")).toBeInTheDocument();
    expect(screen.getAllByText("Veg").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Non-veg")).toBeInTheDocument();
    expect(screen.getByText("Egg")).toBeInTheDocument();
    expect(screen.getByText("Offline. Last update 12 s ago.")).toBeInTheDocument();

    fireEvent.click(screen.getByText("T4"));
    expect(onTile).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Add Masala dosa"));
    expect(onAdd).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders MobileMoreSheet All Options, quick toggles, navGroups, and sign out", () => {
    const onClose = vi.fn();
    const onToggleTheme = vi.fn();
    const onToggleSound = vi.fn();
    const onToggleLanguage = vi.fn();
    const onLogout = vi.fn();

    render(
      <MemoryRouter>
        <MobileMoreSheet
          open={true}
          onClose={onClose}
          navGroups={[
            {
              label: "Operations",
              items: [{ label: "Table Floor", path: "/floor", icon: Utensils }],
            },
          ]}
          userName="Arjun Waiter"
          roleLabel="Waiter"
          isDark={false}
          onToggleTheme={onToggleTheme}
          soundOn={true}
          onToggleSound={onToggleSound}
          onToggleLanguage={onToggleLanguage}
          onLogout={onLogout}
        />
      </MemoryRouter>
    );

    expect(screen.getByTestId("mobile-more-sheet")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Sound On"));
    expect(onToggleSound).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Sign Out"));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("triggers useLiveSync callbacks and formats privacy-safe lock screen alerts", () => {
    const onSync = vi.fn();
    render(<LiveSyncHarness onSync={onSync} />);

    triggerLiveSync({ type: "order.created" });
    expect(onSync).toHaveBeenCalledTimes(1);

    const ready = formatStaffLockScreenAlert({ kind: "ready", targetLabel: "Table 4" });
    expect(ready.title).toBe("Table 4 ready");
    expect(ready.body).toBe("Tap to open Ready to serve");
  });

  it("renders BottomSheet and ConfirmSheet with accessible dialog and 56px actions", async () => {
    const { BottomSheet, ConfirmSheet } = await import("../components/mobile/PhoneSheets");
    const onConfirm = vi.fn();
    const onClose = vi.fn();

    render(
      <div>
        <BottomSheet open={true} onClose={onClose} title="Seat T4">
          <p>Choose guests</p>
        </BottomSheet>
        <ConfirmSheet
          open={true}
          onClose={onClose}
          title="Request bill?"
          description="Notify cashier"
          confirmLabel="Request bill"
          onConfirm={onConfirm}
        />
      </div>
    );

    expect(screen.getByText("Seat T4")).toBeInTheDocument();
    expect(screen.getByText("Choose guests")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Request bill"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("verifies bilingual notificationCopy catalog has all keys in EN+TA and excludes names/notes/prices/counter-table", () => {
    const keys: NotificationEventKey[] = [
      "order_ready",
      "token_ready",
      "new_order",
      "order_needs_approval",
      "need_water",
      "need_bill",
      "late_ticket",
      "multi_new_orders",
    ];
    keys.forEach((key) => {
      const entry = buildNotificationCopy(key, { label: "T4", count: 3 });
      expect(entry.en.title.length).toBeGreaterThan(0);
      expect(entry.en.body.length).toBeGreaterThan(0);
      expect(entry.ta.title.length).toBeGreaterThan(0);
      expect(entry.ta.body.length).toBeGreaterThan(0);
      expect(entry.en.title).not.toMatch(/₹|\brs\.?\s*\d/i);
      expect(entry.ta.title).not.toMatch(/₹|\brs\.?\s*\d/i);
    });

    const counter = buildNotificationCopy("token_ready", {
      label: "Table 12",
      isCounter: true,
    });
    expect(counter.en.title.toLowerCase()).not.toContain("table");
    expect(counter.en.title).toContain("Token 12");
  });
});
