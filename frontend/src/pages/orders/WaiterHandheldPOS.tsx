import React from "react";
import { WaiterApp } from "../../waiter/WaiterApp";

/**
 * Waiter Handheld POS — ServeMyFood Waiter App 2.0.
 *
 * Thin route entry point. All UI lives in `src/waiter/`:
 *  - WaiterApp      container (data fetching, tab state, header, bottom nav)
 *  - Header         compact outlet/staff/connection/sound/sync header
 *  - HomeTab        dashboard summary cards, quick actions, recent activity
 *  - TablesTab      search/filter table grid, seat guests, move table
 *  - OrderTab       ordering (New / Live Orders / Ready to Serve sub-tabs)
 *  - RequestsTab    guest request approve/complete workflow
 *  - MoreTab        sound & voice, language, theme, sync queue, account
 *
 * Business logic, API contracts, offline queue and idempotent order
 * submission are preserved from the previous implementation.
 */
export const WaiterHandheldPOS: React.FC = () => {
  return (
    <div className="h-[100dvh] max-h-[100dvh] w-full overflow-hidden">
      <WaiterApp />
    </div>
  );
};
