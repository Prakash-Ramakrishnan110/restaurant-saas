import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { FloorPOSPage } from "../pages/orders/FloorPOSPage";
import { BillingPage } from "../pages/billing/BillingPage";
import { VenueLayoutHubPage } from "../pages/venue/VenueLayoutHubPage";
import { ThemeProvider } from "../context/ThemeContext";
import * as AuthContextModule from "../context/AuthContext";
import { apiClient } from "../api/client";
import { ordersApi } from "../api/orders";
import {
  holdBillingSession,
  listHeldBillingSessions,
  listHeldPosCarts,
  removeHeldPosCart,
  resumeBillingSession,
  saveHeldPosCart,
} from "../utils/heldBills";

vi.mock("../api/client", () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
  setAccessToken: vi.fn(),
  getAccessToken: vi.fn(),
  refreshAccessToken: vi.fn().mockResolvedValue(null),
  setActiveTenantId: vi.fn(),
}));

describe("Sidebar Minimize, FloorPOS Food Images & Hold Bills", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  const setupAuthMock = (opts?: { isPlatformAdmin?: boolean; role?: string }) => {
    const role = opts?.role || "OWNER";
    const isAdmin = Boolean(opts?.isPlatformAdmin);
    const tenantObj = {
      tenant_id: "t-hold-1",
      tenant_name: "Spice Garden",
      tenant_slug: "spice-garden",
      role,
      is_active: true,
      venue_profile: "CASUAL_DINING",
      business_type: "RESTAURANT",
      uses_tables: true,
      branch_ids: ["b-1"],
    };

    vi.spyOn(AuthContextModule, "useAuth").mockReturnValue({
      user: {
        id: "u-1",
        email: "owner@spicegarden.com",
        full_name: "Rajesh Kumar",
        is_platform_admin: isAdmin,
      },
      memberships: [tenantObj],
      activeTenant: tenantObj,
      activeRole: role,
      permissions: ["*"],
      mustChangePassword: false,
      isLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
      selectTenant: vi.fn(),
      changePassword: vi.fn(),
      can: () => true,
    });
  };

  it("persists held POS carts and held billing sessions per tenant", () => {
    saveHeldPosCart("tenant-a", {
      id: "h-1",
      label: "Table T1",
      note: "Raja",
      tableId: "tbl-1",
      tableLabel: "T1",
      items: [
        {
          menu_item_id: "m-1",
          name: "Masala Dosa",
          unit_price_paise: 12000,
          quantity: 2,
          course: "MAIN",
        },
      ],
      totalPaise: 24000,
      heldAt: "2026-12-08T10:00:00Z",
    });

    expect(listHeldPosCarts("tenant-a")).toHaveLength(1);
    expect(listHeldPosCarts("tenant-b")).toHaveLength(0);

    removeHeldPosCart("tenant-a", "h-1");
    expect(listHeldPosCarts("tenant-a")).toHaveLength(0);

    holdBillingSession("tenant-a", {
      sessionId: "sess-1",
      label: "Table T2",
      reason: "Guest at ATM",
      totalPaise: 45000,
      heldAt: "2026-12-08T10:05:00Z",
    });
    expect(listHeldBillingSessions("tenant-a")).toHaveLength(1);

    resumeBillingSession("tenant-a", "sess-1");
    expect(listHeldBillingSessions("tenant-a")).toHaveLength(0);
  });

  it("minimizes and expands sidebar across both restaurant and platform admin dashboards", async () => {
    setupAuthMock({ isPlatformAdmin: false, role: "OWNER" });
    vi.mocked(apiClient.get).mockResolvedValue({ data: [] } as never);

    const { unmount } = render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/dashboard"]}>
          <AppShell>
            <div>Owner Dashboard</div>
          </AppShell>
        </MemoryRouter>
      </ThemeProvider>
    );

    const toggleBtn = screen.getByTestId("sidebar-collapse-toggle");
    const sidebar = screen.getByTestId("app-sidebar");
    expect(sidebar.getAttribute("data-collapsed")).toBe("false");

    fireEvent.click(toggleBtn);
    expect(sidebar.getAttribute("data-collapsed")).toBe("true");
    expect(window.localStorage.getItem("smf:sidebar-collapsed")).toBe("1");
    unmount();

    // Platform Admin dashboard respects persisted collapsed state and can expand back
    setupAuthMock({ isPlatformAdmin: true, role: "OWNER" });
    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/admin"]}>
          <AppShell>
            <div>Super Admin Dashboard</div>
          </AppShell>
        </MemoryRouter>
      </ThemeProvider>
    );

    const adminSidebar = screen.getByTestId("app-sidebar");
    expect(adminSidebar.getAttribute("data-collapsed")).toBe("true");
    fireEvent.click(screen.getByTestId("sidebar-collapse-toggle"));
    expect(adminSidebar.getAttribute("data-collapsed")).toBe("false");
    expect(window.localStorage.getItem("smf:sidebar-collapsed")).toBe("0");
  });

  it("renders food thumbnails in FloorPOSPage and lets staff hold and resume a cart", async () => {
    setupAuthMock({ role: "OWNER" });

    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === "/tables/") {
        return Promise.resolve({
          data: [{ id: "tbl-1", label: "T1", capacity: 4, status: "AVAILABLE" }],
        });
      }
      if (url === "/menu/categories/") {
        return Promise.resolve({
          data: [
            { id: "cat-1", name: "Tiffin" },
            { id: "cat-2", name: "Biryani" },
          ],
        });
      }
      if (url === "/menu/items/") {
        return Promise.resolve({
          data: [
            {
              id: "item-dosa",
              name: "Ghee Roast Dosa",
              category: "cat-1",
              category_name: "Tiffin",
              base_price_paise: 14000,
              food_type: "VEG",
              is_active: true,
              image_card: "/media/catalog/dosa_card.webp",
              image_thumb: "/media/catalog/dosa_thumb.webp",
            },
            {
              id: "item-biryani",
              name: "Chicken Biryani",
              category: "cat-2",
              category_name: "Biryani",
              base_price_paise: 26000,
              food_type: "NON_VEG",
              is_active: true,
              image_thumb: "/media/catalog/biryani_thumb.webp",
            },
          ],
        });
      }
      if (url === "/menu/availability/") return Promise.resolve({ data: [] });
      if (url === "/table-sessions/") return Promise.resolve({ data: [] });
      if (url === "/orders/") return Promise.resolve({ data: [] });
      if (url === "/orders/service-requests/?status=PENDING") {
        return Promise.resolve({ data: [] });
      }
      return Promise.resolve({ data: [] });
    }) as typeof apiClient.get);

    vi.spyOn(ordersApi, "getTopMenuItems").mockResolvedValue({ data: { items: [] } } as never);

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/pos"]}>
          <FloorPOSPage />
        </MemoryRouter>
      </ThemeProvider>
    );

    const img = await screen.findByAltText("Ghee Roast Dosa");
    expect(img).toHaveAttribute("src", "/media/catalog/dosa_card.webp");
    expect(screen.getByAltText("Chicken Biryani")).toBeInTheDocument();
    expect(screen.getByTestId("desktop-table-filter-free")).toHaveTextContent("Free (1)");
    expect(screen.getByTestId("desktop-table-filter-busy")).toHaveTextContent("Busy (0)");
    expect(screen.getByText("T1")).toBeInTheDocument();

    // Category filter (API returns category UUID string)
    fireEvent.click(screen.getByRole("button", { name: "Biryani" }));
    expect(screen.getByText("Chicken Biryani")).toBeInTheDocument();
    expect(screen.queryByText("Ghee Roast Dosa")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "All Items" }));
    expect(screen.getByText("Ghee Roast Dosa")).toBeInTheDocument();

    // Diet filter
    const dietSelect = screen.getByLabelText("Filter menu by diet type");
    fireEvent.change(dietSelect, { target: { value: "VEG" } });
    expect(screen.getByText("Ghee Roast Dosa")).toBeInTheDocument();
    expect(screen.queryByText("Chicken Biryani")).toBeNull();
    fireEvent.change(dietSelect, { target: { value: "ALL" } });
    expect(screen.getByText("Chicken Biryani")).toBeInTheDocument();

    // Add to cart and put on hold
    fireEvent.click(screen.getByLabelText("Add Ghee Roast Dosa to order"));
    expect(await screen.findByText(/1 item\(s\) in cart/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("pos-hold-bill-btn"));
    const noteInput = await screen.findByTestId("pos-hold-note-input");
    fireEvent.change(noteInput, { target: { value: "Karthik takeaway" } });
    fireEvent.click(screen.getByTestId("pos-confirm-hold-btn"));

    await waitFor(() => {
      expect(screen.getByText(/Cart is empty\./i)).toBeInTheDocument();
    });
    expect(listHeldPosCarts("t-hold-1")).toHaveLength(1);

    // Open Held Bills dialog and resume
    fireEvent.click(screen.getByTestId("pos-held-bills-btn"));
    expect(await screen.findByText("Karthik takeaway")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Resume/i }));

    await waitFor(() => {
      expect(screen.getByText(/1 item\(s\) in cart/i)).toBeInTheDocument();
    });
    expect(listHeldPosCarts("t-hold-1")).toHaveLength(0);
  });

  it("lets Cashier hold, filter, and resume an open bill on BillingPage", async () => {
    setupAuthMock({ role: "CASHIER" });

    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === "/table-sessions/") {
        return Promise.resolve({
          data: [
            {
              id: "sess-1",
              table_label: "T3",
              session_code: "S-103",
              party_size: 2,
              orders_count: 1,
              status: "OPEN",
            },
          ],
        });
      }
      if (url === "/business/") {
        return Promise.resolve({ data: { business_type: "RESTAURANT", ac_charge_paise: 0 } });
      }
      return Promise.resolve({ data: [] });
    }) as typeof apiClient.get);

    vi.spyOn(ordersApi, "getOrders").mockResolvedValue({ data: [] } as never);
    vi.spyOn(ordersApi, "getServiceRequests").mockResolvedValue({ data: [] } as never);
    vi.spyOn(ordersApi, "getSessionBill").mockResolvedValue({
      data: {
        session_id: "sess-1",
        table_label: "T3",
        items: [
          { item_name: "Filter Coffee", quantity: 2, unit_price_paise: 4000, subtotal_paise: 8000 },
        ],
        subtotal_paise: 8000,
        total_paise: 8000,
        tax_lines: [],
        tax_note: "",
      },
    } as never);

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/billing"]}>
          <BillingPage />
        </MemoryRouter>
      </ThemeProvider>
    );

    const holdBtn = await screen.findByTestId("billing-hold-bill-btn");
    fireEvent.click(holdBtn);

    const reasonInput = await screen.findByTestId("billing-hold-reason-input");
    fireEvent.change(reasonInput, { target: { value: "UPI retry" } });
    fireEvent.click(screen.getByTestId("billing-confirm-hold-btn"));

    expect(await screen.findByText("ON HOLD")).toBeInTheDocument();
    expect(screen.getByText(/On Hold \(1\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("billing-filter-held"));
    expect(screen.getByText("ON HOLD")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("billing-hold-bill-btn"));
    await waitFor(() => {
      expect(screen.queryByText("ON HOLD")).toBeNull();
    });
  });

  it("exposes both Tables and Counters & Tokens tabs in VenueLayoutHubPage for Bakery/Tea Shop venues", async () => {
    vi.spyOn(AuthContextModule, "useAuth").mockReturnValue({
      user: {
        id: "u-1",
        email: "owner@bakery.com",
        full_name: "Bakery Owner",
        is_platform_admin: false,
      },
      memberships: [],
      activeTenant: {
        tenant_id: "t-bakery-1",
        tenant_name: "PP",
        tenant_slug: "pp",
        role: "OWNER",
        is_active: true,
        business_type: "BAKERY",
        venue_profile: "QUICK_SERVICE",
        branch_ids: ["b-1"],
      },
      activeRole: "OWNER",
      permissions: ["*"],
      mustChangePassword: false,
      isLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
      selectTenant: vi.fn(),
      changePassword: vi.fn(),
      can: () => true,
    });

    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === "/business/") {
        return Promise.resolve({ data: { business_type: "BAKERY" } });
      }
      return Promise.resolve({ data: [] });
    }) as typeof apiClient.get);

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/venue"]}>
          <VenueLayoutHubPage />
        </MemoryRouter>
      </ThemeProvider>
    );

    expect(await screen.findByRole("button", { name: /Switch to Tables/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Switch to Counters & Tokens/i })
    ).toBeInTheDocument();
  });

  it("loads tables in FloorPOSPage even when tenant business_type is BAKERY", async () => {
    vi.spyOn(AuthContextModule, "useAuth").mockReturnValue({
      user: {
        id: "u-1",
        email: "owner@bakery.com",
        full_name: "Bakery Owner",
        is_platform_admin: false,
      },
      memberships: [],
      activeTenant: {
        tenant_id: "t-bakery-1",
        tenant_name: "PP",
        tenant_slug: "pp",
        role: "OWNER",
        is_active: true,
        business_type: "BAKERY",
        venue_profile: "QUICK_SERVICE",
        branch_ids: ["b-1"],
      },
      activeRole: "OWNER",
      permissions: ["*"],
      mustChangePassword: false,
      isLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
      selectTenant: vi.fn(),
      changePassword: vi.fn(),
      can: () => true,
    });

    vi.mocked(apiClient.get).mockImplementation(((url: string) => {
      if (url === "/tables/") {
        return Promise.resolve({
          data: [{ id: "tbl-b1", label: "Tabel 1", capacity: 4, status: "AVAILABLE" }],
        });
      }
      if (url === "/menu/categories/") {
        return Promise.resolve({ data: [{ id: "cat-1", name: "Snacks" }] });
      }
      if (url === "/menu/items/") {
        return Promise.resolve({
          data: [
            {
              id: "item-1",
              name: "Veg Puff",
              category: "cat-1",
              base_price_paise: 3000,
              food_type: "VEG",
              is_active: true,
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    }) as typeof apiClient.get);

    vi.spyOn(ordersApi, "getTopMenuItems").mockResolvedValue({ data: { items: [] } } as never);

    render(
      <ThemeProvider>
        <MemoryRouter initialEntries={["/pos"]}>
          <FloorPOSPage />
        </MemoryRouter>
      </ThemeProvider>
    );

    expect(await screen.findByText("Tabel 1")).toBeInTheDocument();
    expect(screen.getByText("Veg Puff")).toBeInTheDocument();
  });
});
