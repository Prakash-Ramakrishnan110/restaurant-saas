import React, { useEffect, useState } from "react";
import { apiClient } from "../../api/client";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { CalendarClock, CheckCircle2, Plus, Trash2, Users } from "lucide-react";

interface ReservationItem {
  id: string;
  branch: string;
  table: string | null;
  table_label: string;
  guest_name: string;
  guest_phone: string;
  party_size: number;
  reserved_for: string;
  status: "CONFIRMED" | "SEATED" | "CANCELLED" | "NO_SHOW";
  notes: string;
}

interface ReservationsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tables: Array<{ id: string; label: string; capacity: number; branch?: string }>;
  defaultBranchId?: string;
  onTableStatusChanged: () => void;
}

export const ReservationsModal: React.FC<ReservationsModalProps> = ({
  open,
  onOpenChange,
  tables,
  defaultBranchId,
  onTableStatusChanged,
}) => {
  const [items, setItems] = useState<ReservationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [partySize, setPartySize] = useState("4");
  const [tableId, setTableId] = useState("");
  const [reservedFor, setReservedFor] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  const fetchReservations = async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<any>("/reservations/");
      setItems(res.data?.results || res.data || []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setError("");
      void fetchReservations();
    }
  }, [open]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim()) return;
    setSaving(true);
    setError("");
    try {
      let branchId =
        tables.find((t) => t.id === tableId)?.branch ||
        tables[0]?.branch ||
        defaultBranchId ||
        "";
      if (!branchId) {
        const bRes = await apiClient.get<any>("/branches/");
        const bList = bRes.data?.results || bRes.data || [];
        branchId = bList[0]?.id || "";
      }
      await apiClient.post("/reservations/", {
        branch: branchId,
        table: tableId || null,
        guest_name: guestName.trim(),
        guest_phone: guestPhone.trim(),
        party_size: Math.max(1, Number(partySize) || 2),
        reserved_for: new Date(reservedFor).toISOString(),
        notes: notes.trim(),
      });
      setGuestName("");
      setGuestPhone("");
      setNotes("");
      setTableId("");
      await fetchReservations();
      onTableStatusChanged();
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.detail ||
          "Could not save reservation."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (id: string, action: "seat" | "cancel") => {
    setSaving(true);
    try {
      await apiClient.post(`/reservations/${id}/${action}/`);
      await fetchReservations();
      onTableStatusChanged();
    } finally {
      setSaving(false);
    }
  };

  const upcoming = items.filter((r) => r.status === "CONFIRMED");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#FF6A00]" />
            Table Reservations ({upcoming.length} upcoming)
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleCreate} className="space-y-3 text-xs border-b border-border pb-4">
          {error && (
            <div className="p-2 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive font-semibold">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="font-semibold block mb-1">Guest Name *</label>
              <Input
                required
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="e.g. Karthik"
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Mobile Number</label>
              <Input
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="font-semibold block mb-1">Guests</label>
              <Input
                type="number"
                min={1}
                value={partySize}
                onChange={(e) => setPartySize(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Table (Optional)</label>
              <select
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-card px-2 text-xs"
              >
                <option value="">Any Table</option>
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} ({t.capacity}S)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Date &amp; Time *</label>
              <Input
                type="datetime-local"
                required
                value={reservedFor}
                onChange={(e) => setReservedFor(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Note (e.g. Birthday, Window seat)"
              className="h-9 text-xs flex-1"
            />
            <Button
              type="submit"
              disabled={saving || !guestName.trim()}
              className="h-9 bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold text-xs gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Book Table
            </Button>
          </div>
        </form>

        <div className="space-y-2 py-2 text-xs">
          {loading && items.length === 0 ? (
            <p className="text-center text-muted-foreground py-4">Loading bookings...</p>
          ) : upcoming.length === 0 ? (
            <p className="text-center text-muted-foreground py-4">No upcoming reservations.</p>
          ) : (
            upcoming.map((resv) => (
              <div
                key={resv.id}
                className="rounded-xl border border-border bg-card p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-foreground">{resv.guest_name}</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-muted text-[11px] font-bold">
                      <Users className="w-3 h-3" /> {resv.party_size}
                    </span>
                    {resv.table_label && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FF6A00]/15 text-[#FF6A00] text-[11px] font-bold">
                        {resv.table_label}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {new Date(resv.reserved_for).toLocaleString([], {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                    {resv.guest_phone ? ` • ${resv.guest_phone}` : ""}
                    {resv.notes ? ` • ${resv.notes}` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    disabled={saving}
                    onClick={() => void handleAction(resv.id, "seat")}
                    className="h-8 px-2.5 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Seat
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => void handleAction(resv.id, "cancel")}
                    className="h-8 px-2 text-destructive hover:bg-destructive/10"
                    title="Cancel reservation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
