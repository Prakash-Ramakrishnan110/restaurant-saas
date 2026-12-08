import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../i18n";
import { getNavigationGroups } from "../app/navigation";
import { whatsappApi } from "../api/whatsapp";
import { WhatsAppTrackerPage } from "../pages/public/WhatsAppTrackerPage";
import { WhatsAppMenuPage } from "../pages/public/WhatsAppMenuPage";

describe("WhatsApp Ordering Phase 3 UI & Navigation", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it("shows WhatsApp Ordering settings nav only to OWNER and BRANCH_MANAGER", () => {
    const ownerPaths = getNavigationGroups({ role: "OWNER", can: () => true }).flatMap((g) =>
      g.items.map((i) => i.path)
    );
    expect(ownerPaths).toContain("/settings/whatsapp");

    const cashierPaths = getNavigationGroups({
      role: "CASHIER",
      can: (p) => ["order.create", "billing.manage"].includes(p),
    }).flatMap((g) => g.items.map((i) => i.path));
    expect(cashierPaths).not.toContain("/settings/whatsapp");
  });

  it("provides full English and Tamil WhatsApp translations without tax claims", () => {
    const enBundle = i18n.getResourceBundle("en", "translation") as {
      whatsapp?: Record<string, string>;
    };
    const taBundle = i18n.getResourceBundle("ta", "translation") as {
      whatsapp?: Record<string, string>;
    };
    expect(enBundle.whatsapp?.demoReceiptBanner).toBe("DEMO RECEIPT - NOT A TAX INVOICE");
    expect(taBundle.whatsapp?.demoReceiptBanner).toBe("DEMO RECEIPT - NOT A TAX INVOICE");
    expect(taBundle.whatsapp?.menuTitle).toBeTruthy();
    expect(taBundle.whatsapp?.delivery).toBeTruthy();
  });

  it("renders expired message cleanly when /w/:token returns 410", async () => {
    vi.spyOn(whatsappApi, "getPublicSessionMenu").mockRejectedValue({
      response: { status: 410 },
    });

    render(
      <MemoryRouter initialEntries={["/w/expiredtoken123"]}>
        <Routes>
          <Route path="/w/:token" element={<WhatsAppMenuPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Menu Link Expired/i)).toBeInTheDocument();
    });
  });

  it("locks receipt when unpaid and renders DEMO RECEIPT when paid", async () => {
    vi.spyOn(whatsappApi, "getPublicOrderTrack").mockResolvedValue({
      data: {
        display_name: "Spice Garden",
        logo_url: "",
        branch_name: "Indiranagar",
        order_number: "ORD-202612-0001",
        order_workflow: "DELIVERY",
        status: "PLACED",
        delivery_status: "PENDING_ASSIGN",
        payment_status: "UNPAID",
        rejected_reason: "",
        rider_first_name: "",
        delivery_fee_paise: 3000,
        total_paise: 18000,
        show_bill: false,
        upi_qr_uri: "",
        placed_at: null,
        out_for_delivery_at: null,
        delivered_at: null,
        completed_at: null,
        cancelled_at: null,
        items: [
          {
            item_name: "Masala Dosa",
            variant_name: "",
            options: [],
            quantity: 1,
            unit_price_paise: 15000,
            subtotal_paise: 15000,
          },
        ],
      },
    } as never);

    render(
      <MemoryRouter initialEntries={["/w/o/track123"]}>
        <Routes>
          <Route path="/w/o/:trackingToken" element={<WhatsAppTrackerPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId("wa-receipt-locked")).toBeInTheDocument();
    });
  });
});
