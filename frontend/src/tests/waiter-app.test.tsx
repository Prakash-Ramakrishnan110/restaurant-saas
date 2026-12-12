import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BottomNav } from "../waiter/BottomNav";
import { VegMark, QtyStepper, EmptyState, StatCard } from "../waiter/bits";
import { tableStatusMeta, orderStatusMeta, timeAgo, orderAgeMinutes } from "../waiter/utils";
import type { WaiterTab } from "../waiter/types";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

describe("Waiter App 2.0 — shared components & utils", () => {
  it("BottomNav renders 5 tabs and reports selection", () => {
    const onChange = vi.fn();
    render(
      <BottomNav
        active="home"
        onChange={onChange}
        requestsBadge={3}
        readyBadge={2}
        ordersBadge={5}
      />
    );
    expect(screen.getByText("waiter.tabs.home")).toBeInTheDocument();
    expect(screen.getByText("waiter.tabs.tables")).toBeInTheDocument();
    expect(screen.getByText("waiter.tabs.orders")).toBeInTheDocument();
    expect(screen.getByText("waiter.tabs.requests")).toBeInTheDocument();
    expect(screen.getByText("waiter.tabs.more")).toBeInTheDocument();
    // badges: requests=3, orders=ready(2)+active(5)=7
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    fireEvent.click(screen.getByText("waiter.tabs.tables"));
    expect(onChange).toHaveBeenCalledWith("tables" satisfies WaiterTab);
  });

  it("VegMark distinguishes veg / non-veg / egg", () => {
    const { rerender } = render(<VegMark foodType="VEG" />);
    expect(screen.getByTestId("veg-mark")).toBeInTheDocument();
    rerender(<VegMark foodType="NON_VEG" />);
    expect(screen.getByTestId("nonveg-mark")).toBeInTheDocument();
    rerender(<VegMark foodType="EGG" />);
    expect(screen.getByTestId("veg-mark")).toBeInTheDocument();
  });

  it("QtyStepper increments and decrements", () => {
    const inc = vi.fn();
    const dec = vi.fn();
    render(<QtyStepper qty={2} onIncrement={inc} onDecrement={dec} />);
    fireEvent.click(screen.getByLabelText("Increase quantity"));
    fireEvent.click(screen.getByLabelText("Decrease quantity"));
    expect(inc).toHaveBeenCalledTimes(1);
    expect(dec).toHaveBeenCalledTimes(1);
  });

  it("EmptyState and StatCard render labels", () => {
    render(
      <div>
        <EmptyState title="Nothing here" description="Try later" />
        <StatCard label="Tables" value={12} />
      </div>
    );
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByText("Try later")).toBeInTheDocument();
    expect(screen.getByText("Tables")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
  });

  it("tableStatusMeta maps statuses to spec colours", () => {
    expect(tableStatusMeta("AVAILABLE").label).toBe("Available");
    expect(tableStatusMeta("OCCUPIED").dot).toContain("orange");
    expect(tableStatusMeta("RESERVED").dot).toContain("blue");
    expect(tableStatusMeta("BLOCKED").dot).toContain("rose");
    expect(tableStatusMeta("CLEANING").label).toBe("Cleaning");
  });

  it("orderStatusMeta covers the order lifecycle", () => {
    expect(orderStatusMeta("PLACED").label).toBe("New");
    expect(orderStatusMeta("PREPARING").label).toBe("Preparing");
    expect(orderStatusMeta("READY").label).toBe("Ready");
    expect(orderStatusMeta("SERVED").label).toBe("Served");
    expect(orderStatusMeta("COMPLETED").label).toBe("Done");
  });

  it("timeAgo and orderAgeMinutes parse ISO timestamps safely", () => {
    expect(timeAgo(null)).toBe("");
    expect(timeAgo("not-a-date")).toBe("");
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    expect(timeAgo(tenMinAgo)).toBe("10m");
    expect(orderAgeMinutes({ placed_at: tenMinAgo })).toBeGreaterThanOrEqual(9);
    expect(orderAgeMinutes({ placed_at: "bad" })).toBe(0);
  });
});
