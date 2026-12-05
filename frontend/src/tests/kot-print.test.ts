import { describe, expect, it, vi } from "vitest";
import { printKotTicket } from "../lib/kotPrint";

describe("printKotTicket", () => {
  it("opens a thermal KOT print window with order and item details", () => {
    const write = vi.fn();
    const close = vi.fn();
    const mockPopup = {
      document: { write, close },
    } as unknown as Window;

    const openSpy = vi.spyOn(window, "open").mockReturnValue(mockPopup);

    printKotTicket({
      order_number: "ORD-104",
      table_label: "T4",
      notes: "No onion",
      items: [
        { item_name: "Masala Dosa", quantity: 2, variant_name: "Ghee", notes: "Extra crispy" },
        { item_name: "Filter Coffee", quantity: 1 },
      ],
    });

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
    const html = write.mock.calls[0][0] as string;
    expect(html).toContain("KITCHEN ORDER TICKET");
    expect(html).toContain("ORD-104");
    expect(html).toContain("TABLE: T4");
    expect(html).toContain("Masala Dosa (Ghee)");
    expect(html).toContain("Extra crispy");
    expect(html).toContain("Filter Coffee");
    expect(html).toContain("NOTE: No onion");
    expect(html).toContain("window.print()");
    expect(close).toHaveBeenCalledTimes(1);

    openSpy.mockRestore();
  });

  it("handles blocked popups without throwing", () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    expect(() =>
      printKotTicket({
        order_number: "ORD-105",
        token_number: 12,
        items: [{ item_name: "Idli", quantity: 2 }],
      })
    ).not.toThrow();
    openSpy.mockRestore();
  });
});
