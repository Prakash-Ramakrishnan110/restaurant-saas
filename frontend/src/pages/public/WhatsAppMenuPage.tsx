import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import "../../i18n";
import { Globe, MapPin, Minus, Plus, ShoppingBag, Store, Truck } from "lucide-react";
import { PublicWhatsAppSessionMenu, WhatsAppMenuItem, whatsappApi } from "../../api/whatsapp";
import { formatRupees } from "../../utils/currency";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";

interface CartEntry {
  item: WhatsAppMenuItem;
  variantId: string | null;
  variantName: string;
  unitPricePaise: number;
  quantity: number;
}

export const WhatsAppMenuPage: React.FC = () => {
  const { token = "" } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();

  const [menu, setMenu] = useState<PublicWhatsAppSessionMenu | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  const [workflow, setWorkflow] = useState<"DELIVERY" | "TAKEAWAY">("DELIVERY");
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "UPI">("CASH");
  const [guestLabel, setGuestLabel] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryArea, setDeliveryArea] = useState("");
  const [deliveryLandmark, setDeliveryLandmark] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, CartEntry>>({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setExpired(false);

    whatsappApi
      .getPublicSessionMenu(token)
      .then((res) => {
        if (!active) return;
        const data = res.data;
        setMenu(data);
        if (!data.delivery_enabled && data.takeaway_enabled) {
          setWorkflow("TAKEAWAY");
        }
        if (!data.allow_cod) {
          setPaymentMethod("UPI");
        }
        if (data.allowed_delivery_areas.length > 0) {
          setDeliveryArea(data.allowed_delivery_areas[0]);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        const maybe = err as {
          response?: { status?: number; data?: { error?: { message?: string } } };
        };
        if (maybe?.response?.status === 410) {
          setExpired(true);
        } else {
          setErrorMsg(maybe?.response?.data?.error?.message || "Menu link unavailable.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const lang = (i18n.language || "en").startsWith("ta") ? "ta" : "en";

  const addToCart = (item: WhatsAppMenuItem) => {
    const defVar = item.variants.find((v) => v.is_default) || item.variants[0] || null;
    const key = defVar ? `${item.id}:${defVar.id}` : item.id;
    const unit = defVar ? defVar.price_paise : item.effective_price_paise;
    setCart((prev) => {
      const existing = prev[key];
      return {
        ...prev,
        [key]: {
          item,
          variantId: defVar ? defVar.id : null,
          variantName: defVar ? defVar.name : "",
          unitPricePaise: unit,
          quantity: existing ? existing.quantity + 1 : 1,
        },
      };
    });
  };

  const adjustQty = (key: string, delta: number) => {
    setCart((prev) => {
      const existing = prev[key];
      if (!existing) return prev;
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: { ...existing, quantity: nextQty } };
    });
  };

  const cartEntries = useMemo(() => Object.entries(cart), [cart]);
  const itemsSubtotal = useMemo(
    () => cartEntries.reduce((sum, [, e]) => sum + e.unitPricePaise * e.quantity, 0),
    [cartEntries]
  );
  const feePaise = menu && workflow === "DELIVERY" ? menu.delivery_fee_paise : 0;
  const grandTotal = itemsSubtotal + feePaise;

  const handleSubmit = async () => {
    if (!menu || cartEntries.length === 0) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await whatsappApi.submitPublicOrder(token, {
        branch_id: menu.branch_id,
        order_workflow: workflow,
        payment_method: paymentMethod,
        guest_label: guestLabel.trim(),
        notes: notes.trim(),
        delivery_address: workflow === "DELIVERY" ? deliveryAddress.trim() : "",
        delivery_area: workflow === "DELIVERY" ? deliveryArea.trim() : "",
        delivery_landmark: workflow === "DELIVERY" ? deliveryLandmark.trim() : "",
        items: cartEntries.map(([, e]) => ({
          menu_item_id: e.item.id,
          variant_id: e.variantId,
          option_ids: [],
          quantity: e.quantity,
        })),
      });
      navigate(`/w/o/${res.data.tracking_token}`);
    } catch (err: unknown) {
      const maybe = err as {
        response?: { data?: { error?: { message?: string }; detail?: string } };
      };
      setSubmitError(
        maybe?.response?.data?.error?.message ||
          maybe?.response?.data?.detail ||
          "Could not place order. Please review details."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (expired) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <div className="max-w-md w-full rounded-2xl border bg-card p-6 text-center space-y-2">
          <h1 className="text-lg font-bold">{t("whatsapp.expiredTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("whatsapp.expiredDesc")}</p>
        </div>
      </div>
    );
  }

  if (errorMsg || !menu) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-background">
        <div className="max-w-md w-full rounded-2xl border bg-card p-6 text-center">
          <p className="text-sm text-destructive">{errorMsg || "Unavailable"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-28">
      <header className="sticky top-0 z-20 bg-[#0B1F3B] text-white px-4 py-3 flex items-center justify-between shadow-sm">
        <div className="min-w-0">
          <h1 className="font-bold text-base truncate">{menu.display_name}</h1>
          <p className="text-xs text-slate-300 truncate">
            {menu.branch_name} • {t("whatsapp.menuTitle")}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void i18n.changeLanguage(lang === "en" ? "ta" : "en")}
          className="text-xs bg-white/10 border-white/20 text-white hover:bg-white/20 shrink-0"
        >
          <Globe className="w-3.5 h-3.5 mr-1" />
          {lang === "en" ? "தமிழ்" : "English"}
        </Button>
      </header>

      <main className="max-w-2xl mx-auto p-4 space-y-5">
        <section className="rounded-xl border bg-card p-4 space-y-3">
          <p className="text-xs font-bold uppercase text-muted-foreground">
            {t("whatsapp.orderTypeLabel")}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {menu.delivery_enabled && (
              <Button
                type="button"
                variant={workflow === "DELIVERY" ? "default" : "outline"}
                onClick={() => setWorkflow("DELIVERY")}
                className={
                  workflow === "DELIVERY"
                    ? "bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-bold"
                    : ""
                }
              >
                <Truck className="w-4 h-4 mr-1.5" />
                {t("whatsapp.delivery")}
              </Button>
            )}
            {menu.takeaway_enabled && (
              <Button
                type="button"
                variant={workflow === "TAKEAWAY" ? "default" : "outline"}
                onClick={() => setWorkflow("TAKEAWAY")}
                className={
                  workflow === "TAKEAWAY"
                    ? "bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-bold"
                    : ""
                }
              >
                <Store className="w-4 h-4 mr-1.5" />
                {t("whatsapp.takeaway")}
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Input
              placeholder={t("whatsapp.guestNameLabel")}
              value={guestLabel}
              onChange={(e) => setGuestLabel(e.target.value)}
              maxLength={20}
            />
            <div className="flex gap-2">
              {menu.allow_cod && (
                <Button
                  type="button"
                  size="sm"
                  variant={paymentMethod === "CASH" ? "default" : "outline"}
                  onClick={() => setPaymentMethod("CASH")}
                  className={`flex-1 ${
                    paymentMethod === "CASH"
                      ? "bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-bold"
                      : ""
                  }`}
                >
                  {t("whatsapp.cash")}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant={paymentMethod === "UPI" ? "default" : "outline"}
                onClick={() => setPaymentMethod("UPI")}
                className={`flex-1 ${
                  paymentMethod === "UPI"
                    ? "bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-bold"
                    : ""
                }`}
              >
                {t("whatsapp.upi")}
              </Button>
            </div>
          </div>

          {workflow === "DELIVERY" && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <MapPin className="w-3.5 h-3.5" />
                <span>{t("whatsapp.addressLabel")}</span>
              </div>
              <Input
                placeholder={t("whatsapp.addressLabel")}
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                data-testid="wa-delivery-address"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {menu.allowed_delivery_areas.length > 0 ? (
                  <select
                    value={deliveryArea}
                    onChange={(e) => setDeliveryArea(e.target.value)}
                    data-testid="wa-delivery-area"
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    {menu.allowed_delivery_areas.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    placeholder={t("whatsapp.areaLabel")}
                    value={deliveryArea}
                    onChange={(e) => setDeliveryArea(e.target.value)}
                    data-testid="wa-delivery-area"
                  />
                )}
                <Input
                  placeholder={t("whatsapp.landmarkLabel")}
                  value={deliveryLandmark}
                  onChange={(e) => setDeliveryLandmark(e.target.value)}
                />
              </div>
            </div>
          )}

          <Input
            placeholder={t("whatsapp.notesLabel")}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </section>

        {menu.categories.map((cat) => (
          <section key={cat.id} className="space-y-2.5">
            <h2 className="font-bold text-sm uppercase tracking-wide text-muted-foreground">
              {lang === "ta" && cat.name_ta ? cat.name_ta : cat.name}
            </h2>
            <div className="space-y-2">
              {cat.items.map((item) => {
                const defVar = item.variants.find((v) => v.is_default) || item.variants[0] || null;
                const key = defVar ? `${item.id}:${defVar.id}` : item.id;
                const inCart = cart[key];
                const price = defVar ? defVar.price_paise : item.effective_price_paise;

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border bg-card p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm">
                        {lang === "ta" && item.name_ta ? item.name_ta : item.name}
                      </p>
                      {(item.description || item.description_ta) && (
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {lang === "ta" && item.description_ta
                            ? item.description_ta
                            : item.description}
                        </p>
                      )}
                      <p className="text-xs font-bold mt-1">{formatRupees(price)}</p>
                    </div>
                    {inCart ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => adjustQty(key, -1)}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </Button>
                        <span className="w-6 text-center text-sm font-bold">{inCart.quantity}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => adjustQty(key, 1)}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        data-testid={`wa-add-${item.id}`}
                        onClick={() => addToCart(item)}
                        className="bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-bold shrink-0"
                      >
                        {t("whatsapp.addItem")}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        {submitError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
            {submitError}
          </div>
        )}
      </main>

      {cartEntries.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 bg-card border-t p-3 shadow-lg z-30">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <ShoppingBag className="w-3.5 h-3.5" />
                {feePaise > 0
                  ? `${t("whatsapp.deliveryFee")}: ${formatRupees(feePaise)}`
                  : workflow}
              </p>
              <p className="text-base font-bold">{formatRupees(grandTotal)}</p>
            </div>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              data-testid="wa-place-order-btn"
              className="bg-[#FF6A00] hover:bg-[#e55f00] text-[#0B1F3B] font-bold min-h-[44px] px-6"
            >
              {submitting ? t("whatsapp.placingOrder") : t("whatsapp.placeOrder")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
export default WhatsAppMenuPage;
