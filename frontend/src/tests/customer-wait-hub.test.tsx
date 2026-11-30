import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { axe } from "vitest-axe";
import { CustomerWaitHub } from "../components/public/CustomerWaitHub";
import { publicQrApi } from "../api/publicQr";

vi.mock("../api/publicQr", () => ({
  publicQrApi: {
    getNews: vi.fn(),
  },
}));

describe("CustomerWaitHub (Wait-Time Games & Free News)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("plays Tic-Tac-Toe, switches to Food Match & Food Quiz in EN/TA, and passes axe", async () => {
    const { container, rerender } = render(<CustomerWaitHub lang="en" isOrderReady={false} />);

    // Tic-Tac-Toe is active by default
    expect(screen.getByTestId("game-tictactoe")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cell 1" }));
    expect(screen.getByRole("button", { name: "Cell 1: X" })).toBeInTheDocument();

    // Switch to Food Memory Match
    fireEvent.click(screen.getByRole("button", { name: "Food Match" }));
    expect(screen.getByTestId("game-memory")).toBeInTheDocument();

    // Switch to Food Quiz
    fireEvent.click(screen.getByRole("button", { name: "Food Quiz" }));
    expect(screen.getByTestId("game-trivia")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cardamom" }));
    expect(screen.getByRole("button", { name: /Next Question/i })).toBeInTheDocument();

    // Switch to Tamil
    rerender(<CustomerWaitHub lang="ta" isOrderReady={false} />);
    expect(screen.getByText(/உணவு தயாராகும் வரை/i)).toBeInTheDocument();

    const results = await axe(container);
    expect(
      results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")
    ).toEqual([]);
  });

  it("loads Free News headlines and auto-collapses when order becomes READY", async () => {
    vi.mocked(publicQrApi.getNews).mockResolvedValueOnce({
      data: {
        lang: "en",
        category: "top",
        is_fallback: false,
        items: [
          {
            title: "South Indian Filter Coffee Festival Opens in Chennai",
            source: "The Hindu",
            published_at: "Today",
            url: "https://example.com/news/1",
          },
        ],
      },
    } as any);

    const { rerender } = render(<CustomerWaitHub lang="en" isOrderReady={false} />);
    fireEvent.click(screen.getByRole("tab", { name: /Free News/i }));

    await waitFor(() => {
      expect(
        screen.getByText("South Indian Filter Coffee Festival Opens in Chennai")
      ).toBeInTheDocument();
    });
    expect(screen.getByText("The Hindu")).toBeInTheDocument();

    // When order turns READY, hub auto-collapses so pickup code stays front and center
    rerender(<CustomerWaitHub lang="en" isOrderReady={true} />);
    expect(screen.queryByTestId("wait-hub-news")).not.toBeInTheDocument();
  });
});
