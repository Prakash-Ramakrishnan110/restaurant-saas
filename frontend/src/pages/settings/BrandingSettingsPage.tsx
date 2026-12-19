import React, { useState, useEffect, useRef } from "react";
import QRCode from "qrcode";
import {
  Upload,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  QrCode,
  Building2,
  Palette,
  FileText,
  Share2,
} from "lucide-react";
import {
  FacebookBrandIcon,
  GoogleBrandIcon,
  InstagramBrandIcon,
  YouTubeBrandIcon,
} from "../../components/public/BrandSocialIcons";
import { PageHeader } from "../../components/app/PageHeader";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { SaveStatusIndicator } from "../../components/app/SaveStatusIndicator";
import { apiClient } from "../../api/client";
import { evaluateBrandColor, isValidGSTIN, ColorContrastCheck } from "../../lib/colorUtils";
import { useTranslation } from "react-i18next";
import { QRCodesPage } from "../venue/QRCodesPage";
import { SocialLinksBar } from "../../components/public/SocialLinksBar";
import {
  LogoShape,
  loadLogoDisplayPrefs,
  saveLogoDisplayPrefs,
  logoShapeClass,
} from "../../utils/logoPrefs";

interface BusinessSettingsData {
  legal_name?: string;
  gstin?: string;
  registered_address?: string;
  document_language?: "EN" | "EN_TA";
  brand_primary_color?: string;
  receipt_footer_text?: string;
  tax_mode?: "INCLUSIVE" | "EXCLUSIVE";
  food_gst_percent?: string | number;
  hotel_gst_percent?: string | number;
  ac_charge_type?: "FIXED" | "PERCENT";
  ac_charge_value?: string | number;
  happy_hour_enabled?: boolean;
  happy_hour_label?: string;
  happy_hour_discount_percent?: number;
  happy_hour_start_time?: string | null;
  happy_hour_end_time?: string | null;
  happy_hour_days?: string[];
  review_qr_url?: string;
  review_qr_label?: string;
  instagram_url?: string;
  youtube_url?: string;
  facebook_url?: string;
  next_visit_offer_enabled?: boolean;
  next_visit_offer_text?: string;
  next_visit_discount_percent?: number;
  logo_url?: string | null;
  logo_128_url?: string | null;
  display_name?: string;
  tenant_name?: string;
  slug?: string;
  delivery_enabled?: boolean;
  whatsapp_ordering_enabled?: boolean;
  delivery_fee_paise?: number;
}

interface BrandingSettingsPageProps {
  initialTab?: "branding" | "qr";
}

export const BrandingSettingsPage: React.FC<BrandingSettingsPageProps> = ({
  initialTab = "branding",
}) => {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<"branding" | "bills" | "links" | "qr">(initialTab);
  const [qrRefreshKey, setQrRefreshKey] = useState(0);
  const [qrNotice, setQrNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const [loading, setLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [businessSlug, setBusinessSlug] = useState("");
  const [deliveryEnabled, setDeliveryEnabled] = useState(false);
  const [whatsappOrderingEnabled, setWhatsappOrderingEnabled] = useState(false);
  const [deliveryFeeRupees, setDeliveryFeeRupees] = useState("0");

  // Form states
  const [displayName, setDisplayName] = useState("");
  const [brandColor, setBrandColor] = useState("#FF6A00");
  const [docLanguage, setDocLanguage] = useState<"EN" | "EN_TA">("EN");
  const [receiptFooter, setReceiptFooter] = useState("");
  const [legalName, setLegalName] = useState("");
  const [gstin, setGstin] = useState("");
  const [registeredAddress, setRegisteredAddress] = useState("");
  const [taxMode, setTaxMode] = useState<"INCLUSIVE" | "EXCLUSIVE">("INCLUSIVE");
  const [foodGstPercent, setFoodGstPercent] = useState("5.00");
  const [hotelGstPercent, setHotelGstPercent] = useState("12.00");
  const [acChargeType, setAcChargeType] = useState<"FIXED" | "PERCENT">("FIXED");
  const [acChargeValue, setAcChargeValue] = useState("0.00");
  const [happyHourEnabled, setHappyHourEnabled] = useState(false);
  const [happyHourLabel, setHappyHourLabel] = useState("Happy Hour Offer");
  const [happyHourDiscountPercent, setHappyHourDiscountPercent] = useState("10");
  const [happyHourStartTime, setHappyHourStartTime] = useState("15:00");
  const [happyHourEndTime, setHappyHourEndTime] = useState("18:00");
  const [happyHourDays, setHappyHourDays] = useState<string[]>([]);
  const [reviewQrUrl, setReviewQrUrl] = useState("");
  const [reviewQrLabel, setReviewQrLabel] = useState("Scan to leave us a review");
  const [instagramUrl, setInstagramUrl] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [facebookUrl, setFacebookUrl] = useState("");
  const [nextVisitOfferEnabled, setNextVisitOfferEnabled] = useState(true);
  const [nextVisitOfferText, setNextVisitOfferText] = useState("");
  const [nextVisitDiscountPercent, setNextVisitDiscountPercent] = useState("10");
  const [reviewQrPreview, setReviewQrPreview] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logo128Url, setLogo128Url] = useState<string | null>(null);
  const [logoLoadError, setLogoLoadError] = useState(false);
  const [tenantName, setTenantName] = useState("ServeMyFood Venue");
  const initialLogoPrefs = loadLogoDisplayPrefs();
  const [logoShape, setLogoShape] = useState<LogoShape>(initialLogoPrefs.shape);
  const [logoSizePx, setLogoSizePx] = useState<number>(initialLogoPrefs.sizePx);

  const handleLogoShapeChange = (next: LogoShape) => {
    setLogoShape(next);
    saveLogoDisplayPrefs({ shape: next, sizePx: logoSizePx });
  };

  const handleLogoSizeChange = (next: number) => {
    const clamped = Math.min(140, Math.max(40, Math.round(next)));
    setLogoSizePx(clamped);
    saveLogoDisplayPrefs({ shape: logoShape, sizePx: clamped });
  };

  const resolveLogoUrl = (url: string | null | undefined): string | null => {
    if (!url) return null;
    if (
      url.startsWith("http://") ||
      url.startsWith("https://") ||
      url.startsWith("blob:") ||
      url.startsWith("data:")
    ) {
      return url;
    }
    return url.startsWith("/") ? url : `/${url}`;
  };

  // Logo upload state
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  // Live contrast evaluation
  const contrastCheck: ColorContrastCheck = evaluateBrandColor(brandColor);
  const gstinValid = isValidGSTIN(gstin);

  useEffect(() => {
    let isMounted = true;
    apiClient
      .get<{ business_settings: BusinessSettingsData; name: string }>("/business/")
      .then((res) => {
        if (!isMounted) return;
        const b = res.data.business_settings || {};
        setTenantName(res.data.name || "Restaurant");
        setDisplayName(b.display_name || res.data.name || "");
        setBrandColor(b.brand_primary_color || "#FF6A00");
        setDocLanguage(b.document_language || "EN");
        setReceiptFooter(b.receipt_footer_text || "");
        setLegalName(b.legal_name || "");
        setGstin(b.gstin || "");
        setRegisteredAddress(b.registered_address || "");
        setTaxMode(b.tax_mode || "INCLUSIVE");
        setFoodGstPercent(String(b.food_gst_percent ?? "5.00"));
        setHotelGstPercent(String(b.hotel_gst_percent ?? "12.00"));
        setAcChargeType((b.ac_charge_type as "FIXED" | "PERCENT") || "FIXED");
        setAcChargeValue(String(b.ac_charge_value ?? "0.00"));
        setHappyHourEnabled(Boolean(b.happy_hour_enabled));
        setHappyHourLabel(b.happy_hour_label || "Happy Hour Offer");
        setHappyHourDiscountPercent(String(b.happy_hour_discount_percent ?? 10));
        setHappyHourStartTime(
          b.happy_hour_start_time ? String(b.happy_hour_start_time).slice(0, 5) : "15:00"
        );
        setHappyHourEndTime(
          b.happy_hour_end_time ? String(b.happy_hour_end_time).slice(0, 5) : "18:00"
        );
        setHappyHourDays(Array.isArray(b.happy_hour_days) ? b.happy_hour_days : []);
        setReviewQrUrl(b.review_qr_url || "");
        setReviewQrLabel(b.review_qr_label || "Scan to leave us a review");
        setInstagramUrl(b.instagram_url || "");
        setYoutubeUrl(b.youtube_url || "");
        setFacebookUrl(b.facebook_url || "");
        setNextVisitOfferEnabled(b.next_visit_offer_enabled !== false);
        setNextVisitOfferText(b.next_visit_offer_text || "");
        setNextVisitDiscountPercent(String(b.next_visit_discount_percent ?? 10));
        setBusinessSlug(b.slug || "");
        setDeliveryEnabled(Boolean(b.delivery_enabled));
        setWhatsappOrderingEnabled(Boolean(b.whatsapp_ordering_enabled));
        setDeliveryFeeRupees(String(Math.round((b.delivery_fee_paise ?? 0) / 100)));
        setLogoUrl(b.logo_url || null);
        setLogo128Url(b.logo_128_url || null);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        setErrorMessage(err.message || "Failed to load business settings.");
        setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const trimmed = reviewQrUrl.trim();
    if (!trimmed) {
      setReviewQrPreview(null);
      return;
    }
    QRCode.toDataURL(trimmed, { width: 120, margin: 1 })
      .then((url) => setReviewQrPreview(url))
      .catch(() => setReviewQrPreview(null));
  }, [reviewQrUrl]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Strict client-side SVG rejection
    if (file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg")) {
      setLogoError(
        "SVG files are not allowed for security reasons. Please upload a PNG, JPEG, or WebP image."
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setLogoError("Logo file size exceeds the 2 MB limit.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setLogoError(null);
    setLogoLoadError(false);
    const localBlob = URL.createObjectURL(file);
    setLogoUrl(localBlob);
    setLogo128Url(localBlob);
    setUploadingLogo(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await apiClient.post<{ logo_url: string; logo_128_url: string }>(
        "/business/logo/",
        formData,
        {
          headers: { "Content-Type": "multipart/form-data" },
        }
      );
      const cacheBust = `?v=${Date.now()}`;
      setLogoUrl(res.data.logo_url ? `${res.data.logo_url}${cacheBust}` : null);
      setLogo128Url(res.data.logo_128_url ? `${res.data.logo_128_url}${cacheBust}` : null);
      setQrRefreshKey((k) => k + 1);
    } catch (err: any) {
      setLogoError(err.error?.message || err.message || "Failed to upload logo.");
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleLogoDelete = async () => {
    setUploadingLogo(true);
    setLogoError(null);
    setLogoLoadError(false);
    try {
      await apiClient.delete("/business/logo/");
      setLogoUrl(null);
      setLogo128Url(null);
      setQrRefreshKey((k) => k + 1);
    } catch (err: any) {
      setLogoError(err.error?.message || err.message || "Failed to delete logo.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!contrastCheck.passesThreshold) {
      setErrorMessage(
        "Brand primary color must reach at least 4.5:1 contrast against white or navy."
      );
      return;
    }
    if (!gstinValid) {
      setErrorMessage(
        "Registration number must match standard 15-character format (e.g. 33AAAAA0000A1Z5)."
      );
      return;
    }

    setSaveStatus("saving");
    setErrorMessage(null);

    try {
      const res = await apiClient.patch<{ qr_codes_generated?: number }>("/business/", {
        display_name: displayName,
        brand_primary_color: brandColor.toUpperCase(),
        document_language: docLanguage,
        receipt_footer_text: receiptFooter,
        legal_name: legalName,
        gstin: gstin.trim().toUpperCase(),
        registered_address: registeredAddress,
        tax_mode: taxMode,
        food_gst_percent: Number(foodGstPercent || 0).toFixed(2),
        hotel_gst_percent: Number(hotelGstPercent || 0).toFixed(2),
        ac_charge_type: acChargeType,
        ac_charge_value: Math.max(0, Number(acChargeValue) || 0).toFixed(2),
        happy_hour_enabled: happyHourEnabled,
        happy_hour_label: happyHourLabel.trim() || "Happy Hour Offer",
        happy_hour_discount_percent: Math.max(
          0,
          Math.min(50, Number(happyHourDiscountPercent) || 0)
        ),
        happy_hour_start_time: happyHourStartTime || null,
        happy_hour_end_time: happyHourEndTime || null,
        happy_hour_days: happyHourDays,
        review_qr_url: reviewQrUrl.trim(),
        review_qr_label: reviewQrLabel.trim() || "Scan to leave us a review",
        instagram_url: instagramUrl.trim(),
        youtube_url: youtubeUrl.trim(),
        facebook_url: facebookUrl.trim(),
        next_visit_offer_enabled: nextVisitOfferEnabled,
        next_visit_offer_text: nextVisitOfferText.trim(),
        next_visit_discount_percent: Math.max(
          0,
          Math.min(50, Number(nextVisitDiscountPercent) || 10)
        ),
        delivery_enabled: deliveryEnabled,
        whatsapp_ordering_enabled: whatsappOrderingEnabled,
        delivery_fee_paise: Math.max(0, Math.round((Number(deliveryFeeRupees) || 0) * 100)),
      });
      const generatedCount = res.data?.qr_codes_generated ?? 0;
      setSaveStatus("saved");
      setQrRefreshKey((k) => k + 1);
      setQrNotice(
        generatedCount > 0
          ? `Branding saved! Automatically generated ${generatedCount} QR ${generatedCount === 1 ? "code" : "codes"} for your tables.`
          : "Branding saved! All your table QR codes are up to date."
      );
      setActiveTab("qr");
      setTimeout(() => setSaveStatus("idle"), 3000);
    } catch (err: any) {
      setSaveStatus("error");
      setErrorMessage(err.error?.message || err.message || "Failed to update business branding.");
    }
  };

  if (loading) {
    return (
      <div className="p-8 flex flex-col items-center justify-center">
        <div className="w-8 h-8 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin mb-3" />
        <span className="text-xs text-muted-foreground font-semibold">
          Loading branding preferences...
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("branding.title")}
        description={t("branding.subtitle")}
        breadcrumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Settings", href: "/settings/venue" },
          { label: "Branding & QR Codes" },
        ]}
        actions={
          activeTab !== "qr" ? (
            <div className="flex items-center gap-3">
              <SaveStatusIndicator status={saveStatus} />
              <Button
                type="button"
                onClick={() => handleSave()}
                disabled={saveStatus === "saving" || !contrastCheck.passesThreshold || !gstinValid}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px] px-6"
              >
                {activeTab === "links"
                  ? "Save Links"
                  : activeTab === "bills"
                    ? "Save Settings"
                    : "Save & Generate QR Codes"}
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* Clean 4-Tab Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-muted/60 border border-border w-fit">
        {[
          { id: "branding" as const, label: "Logo & Color", icon: Palette },
          { id: "links" as const, label: "Social & Review", icon: Share2 },
          { id: "bills" as const, label: "Bills & Offers", icon: FileText },
          { id: "qr" as const, label: "QR Codes", icon: QrCode },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                active
                  ? "bg-background text-foreground shadow-sm border border-border/80"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? "text-[#FF6A00]" : ""}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {qrNotice && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-emerald-600" />
            <span className="font-medium">{qrNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setQrNotice(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {activeTab === "qr" ? (
        <QRCodesPage key={qrRefreshKey} embedded />
      ) : activeTab === "links" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-base font-bold">
                  Social Media &amp; Google Review Links
                </CardTitle>
                <CardDescription className="text-xs">
                  Only fill in the links you have. Anything left blank stays hidden on your
                  WhatsApp eBill and customer order tracker.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                  <div className="sm:col-span-2 space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-2">
                      <GoogleBrandIcon className="w-5 h-5 shrink-0" />
                      Google Review Link
                    </label>
                    <Input
                      type="url"
                      value={reviewQrUrl}
                      onChange={(e) => setReviewQrUrl(e.target.value)}
                      placeholder="https://g.page/r/your-restaurant/review"
                      className="min-h-[42px]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      Receipt QR Caption
                    </label>
                    <Input
                      type="text"
                      value={reviewQrLabel}
                      onChange={(e) => setReviewQrLabel(e.target.value.slice(0, 80))}
                      placeholder="Scan to review"
                      className="min-h-[42px]"
                    />
                  </div>
                </div>

                <div className="border-t border-border/60 pt-4 space-y-3.5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-2">
                      <InstagramBrandIcon className="w-5 h-5 shrink-0" />
                      Instagram Link
                    </label>
                    <Input
                      type="url"
                      value={instagramUrl}
                      onChange={(e) => setInstagramUrl(e.target.value)}
                      placeholder="https://instagram.com/your-restaurant"
                      className="min-h-[42px]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-2">
                      <YouTubeBrandIcon className="w-5 h-5 shrink-0" />
                      YouTube Link
                    </label>
                    <Input
                      type="url"
                      value={youtubeUrl}
                      onChange={(e) => setYoutubeUrl(e.target.value)}
                      placeholder="https://youtube.com/@your-restaurant"
                      className="min-h-[42px]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-2">
                      <FacebookBrandIcon className="w-5 h-5 shrink-0" />
                      Facebook Link
                    </label>
                    <Input
                      type="url"
                      value={facebookUrl}
                      onChange={(e) => setFacebookUrl(e.target.value)}
                      placeholder="https://facebook.com/your-restaurant"
                      className="min-h-[42px]"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <Card className="sticky top-20">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold">Live Customer Preview</CardTitle>
                <CardDescription className="text-xs">
                  Exactly what guests see on their WhatsApp eBill &amp; order tracker.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <SocialLinksBar
                  instagramUrl={instagramUrl}
                  youtubeUrl={youtubeUrl}
                  facebookUrl={facebookUrl}
                  googleReviewUrl={reviewQrUrl}
                  showGoogleReview
                  title="Follow us for updates & specials"
                />
                {!instagramUrl.trim() &&
                  !youtubeUrl.trim() &&
                  !facebookUrl.trim() &&
                  !reviewQrUrl.trim() && (
                    <div className="p-4 rounded-xl border border-dashed border-border text-center text-xs text-muted-foreground">
                      Add any link on the left to preview customer buttons here.
                    </div>
                  )}
                {reviewQrPreview && (
                  <div className="flex flex-col items-center p-3 rounded-xl border bg-white text-black mx-auto w-fit">
                    <img
                      src={reviewQrPreview}
                      alt="Review QR preview"
                      className="w-24 h-24 object-contain"
                    />
                    <span className="text-[11px] font-semibold mt-1 text-center max-w-[140px] truncate">
                      {reviewQrLabel || "Scan to leave us a review"}
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Form Column */}
          <div className="lg:col-span-7 space-y-6">
            {/* Logo Section (Logo & Color tab only) */}
            <div className={activeTab === "branding" ? "space-y-6" : "hidden"}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Palette className="w-5 h-5 text-primary" />
                  <CardTitle className="text-base font-bold">{t("branding.logoSection")}</CardTitle>
                </div>
                <CardDescription className="text-xs">{t("branding.logoHelp")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-6">
                  {/* 128px Preview */}
                  <div className="w-24 h-24 rounded-2xl border-2 border-dashed border-border bg-muted/40 flex items-center justify-center overflow-hidden p-2 relative shadow-sm">
                    {logoUrl && !logoLoadError ? (
                      <img
                        src={resolveLogoUrl(logo128Url || logoUrl) || ""}
                        alt="Restaurant Logo"
                        className="max-w-full max-h-full object-contain"
                        onError={() => setLogoLoadError(true)}
                      />
                    ) : (
                      <span className="text-xs font-semibold text-muted-foreground text-center">
                        No Logo Uploaded
                      </span>
                    )}
                  </div>

                  <div className="flex-1 space-y-3 text-center sm:text-left">
                    <input
                      type="file"
                      ref={fileInputRef}
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={handleLogoUpload}
                    />

                    <div className="flex flex-wrap items-center gap-2 justify-center sm:justify-start">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={uploadingLogo}
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[44px]"
                      >
                        <Upload className="w-4 h-4 mr-2" />
                        {uploadingLogo ? t("common.loading") : t("common.upload")}
                      </Button>

                      {logoUrl && (
                        <Button
                          type="button"
                          variant="destructive"
                          disabled={uploadingLogo}
                          onClick={handleLogoDelete}
                          className="min-h-[44px]"
                        >
                          <Trash2 className="w-4 h-4 mr-2" />
                          {t("common.delete")}
                        </Button>
                      )}
                    </div>

                    {logoError && (
                      <p className="text-xs text-destructive font-medium">{logoError}</p>
                    )}
                  </div>
                </div>

                {/* Logo Shape & Live Size Controls */}
                <div className="pt-4 border-t border-border/70 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-foreground block">
                      Logo Shape (QR &amp; Standee)
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: "original" as const, label: "Original / Fit" },
                          { id: "rounded" as const, label: "Rounded Box" },
                          { id: "circle" as const, label: "Circle" },
                        ]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleLogoShapeChange(opt.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            logoShape === opt.id
                              ? "bg-[#FF6A00] text-navy border-[#FF6A00]"
                              : "bg-background text-muted-foreground border-border hover:text-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-foreground">
                        Logo Size (Live Preview)
                      </label>
                      <span className="text-xs font-mono font-bold text-primary">
                        {logoSizePx} px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={40}
                      max={140}
                      step={2}
                      value={logoSizePx}
                      onChange={(e) => handleLogoSizeChange(Number(e.target.value))}
                      className="w-full accent-[#FF6A00] cursor-pointer"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground">
                      <span>Small (40px)</span>
                      <span>Default (88px)</span>
                      <span>Large (140px)</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Color & Visual Identity Section */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Palette className="w-5 h-5 text-primary" />
                  <CardTitle className="text-base font-bold">
                    {t("branding.brandColorSection")}
                  </CardTitle>
                </div>
                <CardDescription className="text-xs">{t("branding.colorHelp")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground">Hex Code</label>
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      value={contrastCheck.isValidHex ? brandColor : "#FF6A00"}
                      onChange={(e) => setBrandColor(e.target.value.toUpperCase())}
                      className="w-12 h-12 rounded-lg border border-border cursor-pointer p-1 bg-card"
                    />
                    <Input
                      type="text"
                      value={brandColor}
                      onChange={(e) => setBrandColor(e.target.value)}
                      maxLength={7}
                      className="font-mono uppercase max-w-[140px] min-h-[44px]"
                      placeholder="#FF6A00"
                    />
                    <div className="flex-1">
                      {contrastCheck.passesThreshold ? (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{t("branding.contrastPass")}</span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-destructive/10 text-destructive border border-destructive/20">
                          <AlertTriangle className="w-4 h-4" />
                          <span>{t("branding.contrastFail")}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Contrast Ratios Breakdown */}
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="p-2.5 rounded-lg bg-muted/40 border border-border text-xs flex justify-between items-center">
                      <span className="text-muted-foreground">{t("branding.contrastWhite")}:</span>
                      <span className="font-mono font-bold text-foreground">
                        {contrastCheck.contrastAgainstWhite}:1
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/40 border border-border text-xs flex justify-between items-center">
                      <span className="text-muted-foreground">{t("branding.contrastNavy")}:</span>
                      <span className="font-mono font-bold text-foreground">
                        {contrastCheck.contrastAgainstNavy}:1
                      </span>
                    </div>
                  </div>
                </div>

                {/* Display Name */}
                <div className="space-y-1.5 pt-2">
                  <label className="text-xs font-semibold text-foreground">
                    {t("branding.displayName")}
                  </label>
                  <Input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Madurai Tasty Kitchen"
                    className="min-h-[44px]"
                  />
                </div>

                {/* Document Language */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">
                    {t("onboarding.docLanguage")}
                  </label>
                  <select
                    aria-label="Document language"
                    value={docLanguage}
                    onChange={(e) => setDocLanguage(e.target.value as "EN" | "EN_TA")}
                    className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground shadow-sm focus:ring-2 focus:ring-[#FF6A00] min-h-[44px]"
                  >
                    <option value="EN">English Only (EN)</option>
                    <option value="EN_TA">Bilingual English + Tamil (EN / TA)</option>
                  </select>
                </div>

                {/* Receipt Footer */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      {t("branding.receiptFooter")}
                    </label>
                    <span className="text-xs text-muted-foreground">
                      {receiptFooter.length} / 200
                    </span>
                  </div>
                  <textarea
                    value={receiptFooter}
                    onChange={(e) => setReceiptFooter(e.target.value.slice(0, 200))}
                    placeholder="e.g. Thank you for dining with us! Follow us on Instagram @ourvenue"
                    className="w-full rounded-md border border-input bg-card p-3 text-sm text-foreground shadow-sm focus:ring-2 focus:ring-[#FF6A00] min-h-[80px]"
                  />
                </div>
              </CardContent>
            </Card>

            </div>

            {/* Business Legal Details (Bills & Offers tab only) */}
            <div className={activeTab === "bills" ? "space-y-6" : "hidden"}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-primary" />
                  <CardTitle className="text-base font-bold">
                    {t("branding.legalSection")}
                  </CardTitle>
                </div>
                <CardDescription className="text-xs">
                  {t("branding.accountantNotice")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">
                    {t("branding.legalName")}
                  </label>
                  <Input
                    type="text"
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    placeholder="e.g. Tasty Foods Private Limited"
                    className="min-h-[44px]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">
                    {t("branding.gstin")}
                  </label>
                  <Input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    maxLength={15}
                    placeholder="e.g. 33AAAAA0000A1Z5"
                    className={`font-mono uppercase min-h-[44px] ${
                      !gstinValid ? "border-destructive focus:ring-destructive" : ""
                    }`}
                  />
                  {!gstinValid ? (
                    <p className="text-xs text-destructive font-medium">
                      Invalid registration format. Must be 15 characters when provided.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">{t("branding.gstinHelp")}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">
                    {t("branding.registeredAddress")}
                  </label>
                  <textarea
                    value={registeredAddress}
                    onChange={(e) => setRegisteredAddress(e.target.value)}
                    placeholder="Registered commercial address for business receipts..."
                    className="w-full rounded-md border border-input bg-card p-3 text-sm text-foreground shadow-sm focus:ring-2 focus:ring-[#FF6A00] min-h-[80px]"
                  />
                </div>

                {/* Tax & GST Billing Configuration */}
                <div className="pt-3 border-t border-border/60 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-bold text-foreground">
                        GST Billing (CGST + SGST)
                      </h4>
                      <p className="text-[11px] text-muted-foreground">
                        Turn ON to print Tax Invoices with GSTIN, CGST &amp; SGST. Turn OFF to hide
                        GSTIN and tax lines from all bills.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Number(foodGstPercent) > 0}
                      data-testid="branding-gst-toggle"
                      onClick={() => {
                        if (Number(foodGstPercent) > 0) {
                          setFoodGstPercent("0.00");
                          setHotelGstPercent("0.00");
                        } else {
                          setFoodGstPercent("5.00");
                          setHotelGstPercent("12.00");
                        }
                      }}
                      className={`min-h-[36px] px-3.5 rounded-full text-xs font-bold border transition-colors shrink-0 ${
                        Number(foodGstPercent) > 0
                          ? "bg-emerald-600 border-emerald-600 text-white"
                          : "bg-muted border-border text-muted-foreground"
                      }`}
                    >
                      {Number(foodGstPercent) > 0 ? "GST: ON" : "GST: OFF"}
                    </button>
                  </div>
                  {Number(foodGstPercent) > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="branding-tax-mode"
                          className="text-xs font-semibold text-foreground"
                        >
                          Tax Calculation
                        </label>
                        <select
                          id="branding-tax-mode"
                          value={taxMode}
                          onChange={(e) => setTaxMode(e.target.value as "INCLUSIVE" | "EXCLUSIVE")}
                          className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground shadow-sm focus:ring-2 focus:ring-[#FF6A00] min-h-[44px]"
                        >
                          <option value="INCLUSIVE">Inclusive (Prices include GST)</option>
                          <option value="EXCLUSIVE">Exclusive (Add GST on top)</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="branding-food-gst"
                          className="text-xs font-semibold text-foreground"
                        >
                          Food GST (%)
                        </label>
                        <Input
                          id="branding-food-gst"
                          type="number"
                          min={0}
                          max={28}
                          step="0.5"
                          value={foodGstPercent}
                          onChange={(e) => setFoodGstPercent(e.target.value)}
                          placeholder="e.g. 5.00"
                          className="min-h-[44px] font-mono"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="branding-hotel-gst"
                          className="text-xs font-semibold text-foreground"
                        >
                          Room GST (%)
                        </label>
                        <Input
                          id="branding-hotel-gst"
                          type="number"
                          min={0}
                          max={28}
                          step="0.5"
                          value={hotelGstPercent}
                          onChange={(e) => setHotelGstPercent(e.target.value)}
                          placeholder="e.g. 12.00"
                          className="min-h-[44px] font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Default AC Charge Settings */}
                <div className="pt-2 border-t border-border/60 space-y-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-foreground block">
                      Default AC Charge (Optional)
                    </label>
                    <p className="text-[11px] text-muted-foreground">
                      Set your default AC charge (₹ or %). Cashiers can turn{" "}
                      <strong>+ Add AC Charge</strong> ON or OFF on each bill. Set to 0 to disable.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="branding-ac-charge-type"
                        className="text-xs font-semibold text-foreground"
                      >
                        Charge Type
                      </label>
                      <select
                        id="branding-ac-charge-type"
                        value={acChargeType}
                        onChange={(e) => setAcChargeType(e.target.value as "FIXED" | "PERCENT")}
                        className="w-full rounded-md border border-input bg-card p-2 text-xs min-h-[44px]"
                      >
                        <option value="FIXED">Fixed Amount (₹)</option>
                        <option value="PERCENT">Percentage (% of Food Total)</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="branding-ac-charge-value"
                        className="text-xs font-semibold text-foreground"
                      >
                        {acChargeType === "PERCENT" ? "AC Charge (%)" : "AC Charge (₹)"}
                      </label>
                      <Input
                        id="branding-ac-charge-value"
                        type="number"
                        min={0}
                        max={acChargeType === "PERCENT" ? 100 : 10000}
                        step="1"
                        value={acChargeValue}
                        onChange={(e) => setAcChargeValue(e.target.value)}
                        placeholder={acChargeType === "PERCENT" ? "e.g. 10" : "e.g. 50"}
                        className="min-h-[44px] font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Festival / Happy Hour Auto-Discount */}
                <div className="pt-2 border-t border-border/60 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <label className="text-xs font-semibold text-foreground block">
                        Festival / Happy Hour Auto-Discount
                      </label>
                      <p className="text-[11px] text-muted-foreground">
                        Automatically applies a % discount during selected hours &amp; days and
                        shows a banner on the QR menu.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={happyHourEnabled ? "default" : "outline"}
                      onClick={() => setHappyHourEnabled(!happyHourEnabled)}
                      className={
                        happyHourEnabled
                          ? "bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] font-bold"
                          : ""
                      }
                    >
                      {happyHourEnabled ? "Active: ON" : "OFF"}
                    </Button>
                  </div>

                  {happyHourEnabled && (
                    <div className="space-y-3 p-3 rounded-xl border border-[#FF6A00]/30 bg-[#FF6A00]/5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-foreground">
                            Offer Name
                          </label>
                          <Input
                            value={happyHourLabel}
                            onChange={(e) => setHappyHourLabel(e.target.value)}
                            placeholder="e.g. Happy Hour / Festival Special"
                            className="h-10 text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-foreground">
                            Discount (%)
                          </label>
                          <Input
                            type="number"
                            min={1}
                            max={50}
                            value={happyHourDiscountPercent}
                            onChange={(e) => setHappyHourDiscountPercent(e.target.value)}
                            className="h-10 text-xs font-mono"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-foreground">
                            Start Time
                          </label>
                          <Input
                            type="time"
                            value={happyHourStartTime}
                            onChange={(e) => setHappyHourStartTime(e.target.value)}
                            className="h-10 text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-foreground">End Time</label>
                          <Input
                            type="time"
                            value={happyHourEndTime}
                            onChange={(e) => setHappyHourEndTime(e.target.value)}
                            className="h-10 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setHappyHourDays([])}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                            happyHourDays.length === 0
                              ? "bg-[#FF6A00] text-[#0B1F3B] border-[#FF6A00]"
                              : "border-border bg-card text-muted-foreground"
                          }`}
                        >
                          All Days
                        </button>
                        {["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map((d) => {
                          const on = happyHourDays.includes(d);
                          return (
                            <button
                              key={d}
                              type="button"
                              onClick={() =>
                                setHappyHourDays((prev) =>
                                  prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                                on
                                  ? "bg-[#0B1F3B] text-white border-[#0B1F3B]"
                                  : "border-border bg-card text-muted-foreground"
                              }`}
                            >
                              {d}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Next-Visit Customer Offer Settings */}
                <div className="pt-3 border-t border-border/60 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold text-foreground">
                        Next-Visit Customer Offer (Post-Order Reward)
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Show a 14-day return coupon after ordering to capture guest mobile &amp;
                        birthday.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNextVisitOfferEnabled((v) => !v)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                        nextVisitOfferEnabled
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-muted text-muted-foreground border-border"
                      }`}
                    >
                      {nextVisitOfferEnabled ? "Offer: ON" : "Offer: OFF"}
                    </button>
                  </div>
                  {nextVisitOfferEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-xs font-semibold text-foreground">
                          Custom Offer Text (leave blank for auto default)
                        </label>
                        <Input
                          type="text"
                          value={nextVisitOfferText}
                          onChange={(e) => setNextVisitOfferText(e.target.value.slice(0, 120))}
                          placeholder="e.g. 10% Off on your next visit / Free Dessert"
                          className="min-h-[44px]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-foreground">
                          Discount % on Next Bill
                        </label>
                        <Input
                          type="number"
                          min={0}
                          max={50}
                          value={nextVisitDiscountPercent}
                          onChange={(e) => setNextVisitDiscountPercent(e.target.value)}
                          className="min-h-[44px] font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Delivery & WhatsApp Ordering (Optional per business) */}
                <div className="p-4 rounded-xl border border-border/80 bg-muted/20 space-y-3">
                  <div>
                    <h4 className="text-sm font-bold text-foreground">
                      Home Delivery &amp; WhatsApp Ordering
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Turn on only if this outlet uses Delivery Boys or WhatsApp Ordering.
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deliveryEnabled}
                      onChange={(e) => setDeliveryEnabled(e.target.checked)}
                    />
                    Enable Home Delivery &amp; Delivery Boy App
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={whatsappOrderingEnabled}
                      onChange={(e) => setWhatsappOrderingEnabled(e.target.checked)}
                    />
                    Enable WhatsApp Ordering (via ServeMyFood WhatsApp)
                  </label>
                  {deliveryEnabled && (
                    <div>
                      <label className="text-xs font-semibold block mb-1">
                        Default Delivery Fee (₹)
                      </label>
                      <Input
                        type="number"
                        min={0}
                        value={deliveryFeeRupees}
                        onChange={(e) => setDeliveryFeeRupees(e.target.value)}
                        className="min-h-[40px] w-40 font-mono"
                      />
                    </div>
                  )}
                  {whatsappOrderingEnabled && businessSlug && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 text-xs">
                      <span className="font-bold text-emerald-800 dark:text-emerald-200 block mb-0.5">
                        Your WhatsApp Order Link:
                      </span>
                      <code className="text-[11px] break-all select-all">
                        https://wa.me/916369884331?text=ORDER%20{businessSlug}
                      </code>
                    </div>
                  )}
                </div>

                {/* Accountant Advisory Note */}
                <div className="p-3.5 rounded-xl bg-muted/60 border border-border/80 flex items-start gap-2.5">
                  <FileText className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t("branding.accountantNotice")}
                  </p>
                </div>
              </CardContent>
            </Card>
            </div>
          </div>

          {/* Right Live Preview Column */}
          <div className="lg:col-span-5 space-y-6">
            <Card className="sticky top-20">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-primary" />
                  <CardTitle className="text-base font-bold">
                    {t("branding.qrPreviewTitle")}
                  </CardTitle>
                </div>
                <CardDescription className="text-xs">
                  Preview of your printed A4 table standee card.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {/* Standee Card Frame */}
                <div className="p-4 bg-muted/20 rounded-2xl border border-dashed border-border flex justify-center">
                  <div
                    className="w-64 bg-white rounded-xl shadow-lg border border-slate-200 overflow-hidden text-center transition-all duration-200"
                    style={{
                      borderTop: `6px solid ${contrastCheck.isValidHex ? brandColor : "#FF6A00"}`,
                    }}
                  >
                    <div className="p-4 border-b border-slate-100 flex flex-col items-center">
                      {logoUrl && !logoLoadError ? (
                        <div
                          className={`bg-white flex items-center justify-center overflow-hidden mb-2 ${logoShapeClass(
                            logoShape
                          )} ${
                            logoShape === "original"
                              ? ""
                              : "p-1 border border-slate-200 shadow-sm"
                          }`}
                          style={
                            logoShape === "original"
                              ? {
                                  height: `${Math.round(logoSizePx * 0.65)}px`,
                                  maxWidth: "100%",
                                }
                              : {
                                  width: `${Math.round(logoSizePx * 0.65)}px`,
                                  height: `${Math.round(logoSizePx * 0.65)}px`,
                                }
                          }
                        >
                          <img
                            src={resolveLogoUrl(logo128Url || logoUrl) || ""}
                            alt="Logo Preview"
                            className="max-w-full max-h-full object-contain"
                            onError={() => setLogoLoadError(true)}
                          />
                        </div>
                      ) : (
                        <div
                          className="w-10 h-10 rounded-lg flex items-center justify-center font-bold text-sm mb-2 shadow"
                          style={{
                            backgroundColor: contrastCheck.isValidHex ? brandColor : "#FF6A00",
                            color: contrastCheck.recommendedTextHex, // Requirement B4: contrast >= 4.5:1, navy on #FF6A00
                          }}
                        >
                          {(displayName || tenantName).slice(0, 2).toUpperCase()}
                        </div>
                      )}

                      <h4 className="font-extrabold text-slate-900 text-sm tracking-tight truncate max-w-full">
                        {displayName || tenantName}
                      </h4>
                      <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mt-0.5">
                        Main Dining • Table 04
                      </p>
                      {docLanguage === "EN_TA" && (
                        <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                          முதன்மை மண்டபம் • மேஜை 04
                        </p>
                      )}
                    </div>

                    {/* QR Box - Requirement B3: dark QR only (>= 7:1) labelled Sample */}
                    <div className="p-5 flex flex-col items-center">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-700 uppercase tracking-wider mb-2">
                        Sample
                      </span>
                      <div className="w-32 h-32 bg-slate-50 border-2 border-slate-200 rounded-lg flex items-center justify-center relative p-2 shadow-inner">
                        <QrCode className="w-24 h-24 text-[#0B1F3B]" />
                      </div>

                      <p className="mt-3 text-[11px] font-bold text-slate-800">
                        {t("qr.scanToOrder")}
                      </p>
                      {docLanguage === "EN_TA" && (
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          மெனுவை பார்க்க ஸ்கேன் செய்யவும்
                        </p>
                      )}
                    </div>

                    <div className="bg-slate-50 px-3 py-2 border-t border-slate-100 text-[9px] text-slate-400">
                      ServeMyFood Standee • Ref #SMF-T04
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
};
