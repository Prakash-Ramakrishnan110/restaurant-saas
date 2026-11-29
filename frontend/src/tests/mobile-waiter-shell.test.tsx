import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Utensils } from "lucide-react";
import { MobileBottomNav } from "../components/layout/MobileBottomNav";
import { MobileMoreSheet } from "../components/layout/MobileMoreSheet";
import { triggerLiveSync, useLiveSync } from "../realtime/liveSync";
import { formatStaffLockScreenAlert } from "../native/notifications";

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

describe("Waiter Mobile App Shell & Live Sync", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Waiter bottom navigation tabs (Tables, Ready, Requests, More) with live badges", () => {
    const onOpenMore = vi.fn();
    render(
      <MemoryRouter initialEntries={["/pos"]}>
        <MobileBottomNav
          role="WAITER"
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

    fireEvent.click(screen.getByText("More"));
    expect(onOpenMore).toHaveBeenCalledTimes(1);
  });

  it("renders MobileMoreSheet All Options, quick toggles, navGroups, and sign out", () => {
    const onClose = vi.fn();
    const onToggleTheme = vi.fn();
    const onToggleSound = vi.fn();
    const onToggleLanguage = vi.fn();
    const onLogout = vi.fn();

    const { rerender } = render(
      <MemoryRouter>
        <MobileMoreSheet
          open={false}
          onClose={onClose}
          navGroups={[]}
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

    expect(screen.queryByTestId("mobile-more-sheet")).toBeNull();

    rerender(
      <MemoryRouter>
        <MobileMoreSheet
          open={true}
          onClose={onClose}
          navGroups={[
            {
              label: "Operations",
              items: [
                {
                  label: "Table Floor",
                  path: "/floor",
                  icon: Utensils,
                },
              ],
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
    expect(screen.getByText("All Options")).toBeInTheDocument();
    expect(screen.getByText("Arjun Waiter · Waiter")).toBeInTheDocument();
    expect(screen.getByText("Table Floor")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Sound On"));
    expect(onToggleSound).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("தமிழ்"));
    expect(onToggleLanguage).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Dark"));
    expect(onToggleTheme).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("Sign Out"));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("triggers useLiveSync callbacks on smf:live-sync and smf:native-resume", () => {
    const onSync = vi.fn();
    render(<LiveSyncHarness onSync={onSync} />);

    triggerLiveSync({ type: "order.created" });
    expect(onSync).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new CustomEvent("smf:native-resume"));
    expect(onSync).toHaveBeenCalledTimes(2);
  });

  it("formats privacy-safe lock screen notifications without names, notes, or prices", () => {
    const ready = formatStaffLockScreenAlert({ kind: "ready", targetLabel: "Table 4" });
    expect(ready.title).toBe("Table 4 ready");
    expect(ready.body).toBe("Tap to open Ready to serve");
    expect(ready.route).toBe("/orders/ready");

    const req = formatStaffLockScreenAlert({
      kind: "request",
      targetLabel: "Table 6",
      requestType: "WATER",
    });
    expect(req.title).toBe("Table 6 needs water");
    expect(req.body).toBe("Tap to open Requests");

    const multi = formatStaffLockScreenAlert({ kind: "new-orders", count: 2 });
    expect(multi.title).toBe("2 new orders");
  });
});
