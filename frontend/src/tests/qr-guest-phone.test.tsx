import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PublicQRPage } from "../pages/public/PublicQRPage";
import { publicQrApi, PublicQRMenuResponse } from "../api/publicQr";

vi.mock("../api/publicQr", () => ({
  publicQrApi: {
    getMenu: vi.fn(),
    openSession: vi.fn(),
    createOrder: vi.fn(),
    trackOrder: vi.fn(),
    getReceipt: vi.fn(),
  },
}));

const MENU_FIXTURE: PublicQRMenuResponse = {
  display_name: "Spice Garden",
  logo_url: "",
  brand_primary_color: "#FF6A00",
  branch_name: "Main Branch",
  area_name: "Main Hall",
  target_type: "TABLE",
  target_label: "T3",
  ordering_mode: "ORDER_DIRECT",
  payment_timing: "PAY_LATER",
  session_policy: "CUSTOMER_CAN_OPEN",
  active_session_open: true,
  categories: [
    {
      id: "cat-1",
      name: "Breakfast",
      name_ta: "காலை உணவு",
      items: [
        {
          id: "item-1",
          name: "Ghee Pongal",
          name_ta: "நெய் பொங்கல்",
          description: "Hot pongal",
          description_ta: "",
          price_paise: 9000,
          food_type: "VEG",
          is_bestseller: false,
          image_card: "",
          image_thumb: "",
          is_available: true,
          variants: [],
          option_groups: [],
        },
      ],
    },
  ],
};

describe("PublicQRPage Guest Name & WhatsApp Mobile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(publicQrApi.getMenu).mockResolvedValue({ data: MENU_FIXTURE } as any);
    vi.mocked(publicQrApi.openSession).mockResolvedValue({
      data: { session_token: "sess-tok-1" },
    } as any);
    vi.mocked(publicQrApi.createOrder).mockResolvedValue({
      data: {
        order_number: "ORD-202612-0099",
        token_number: null,
        status: "PLACED",
        payment_status: "UNPAID",
        customer_message_key: "PLACED",
        tracking_token: "trk-99",
      },
    } as any);
  });

  it("requires guest name and 10-digit WhatsApp mobile, submits them, and saves to localStorage", async () => {
    render(
      <MemoryRouter initialEntries={["/q/tok-123"]}>
        <Routes>
          <Route path="/q/:token" element={<PublicQRPage />} />
          <Route path="/q/track/:trackingToken" element={<div>Tracker Page</div>} />
        </Routes>
      </MemoryRouter>
    );

    // Wait for menu item to load
    await screen.findByText("Ghee Pongal");

    // Click Add on the item (no variants/options -> adds directly to cart)
    const addBtn = screen.getByRole("button", { name: /^Add$|^சேர்$/i });
    fireEvent.click(addBtn);

    // Open cart sheet
    const viewCartBtn = await screen.findByRole("button", { name: /My cart|View Cart|கூடை/i });
    fireEvent.click(viewCartBtn);

    // Try placing order without name & phone
    const placeOrderBtn = await screen.findByRole("button", { name: /Place Order|ஆர்டர் செய்/i });
    fireEvent.click(placeOrderBtn);

    await screen.findByRole("alert");
    expect(publicQrApi.createOrder).not.toHaveBeenCalled();

    // Enter Name & 10-digit WhatsApp Mobile
    const nameInput = screen.getByLabelText(/Your Name|உங்கள் பெயர்/i);
    const phoneInput = screen.getByLabelText(/WhatsApp Mobile|WhatsApp/i);
    fireEvent.change(nameInput, { target: { value: "Arun" } });
    fireEvent.change(phoneInput, { target: { value: "9876543210" } });

    fireEvent.click(placeOrderBtn);

    await waitFor(() => {
      expect(publicQrApi.createOrder).toHaveBeenCalledTimes(1);
    });

    const callPayload = vi.mocked(publicQrApi.createOrder).mock.calls[0][1];
    expect(callPayload.guest_label).toBe("Arun");
    expect(callPayload.guest_phone).toBe("9876543210");
    expect(localStorage.getItem("smf_qr_guest_name")).toBe("Arun");
    expect(localStorage.getItem("smf_qr_guest_phone")).toBe("9876543210");
  });
});
