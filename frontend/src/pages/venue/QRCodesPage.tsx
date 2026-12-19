import React, { useState, useEffect, useRef, useMemo, useContext } from "react";
import QRCode from "qrcode";
import {
  Printer,
  RotateCw,
  Trash2,
  Download,
  AlertTriangle,
  Scissors,
  Utensils,
  RefreshCw,
  Bed,
  QrCode,
  Palette,
  FileCode,
  ChevronDown,
  Eye,
  Store,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
} from "lucide-react";
import { PageHeader } from "../../components/app/PageHeader";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "../../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "../../components/ui/dropdown-menu";
import { apiClient } from "../../api/client";
import { AuthContext } from "../../context/AuthContext";
import { evaluateBrandColor } from "../../lib/colorUtils";
import {
  downloadStandeeCardPNG,
  downloadStandeeCardSVG,
  resolveTableIdentity,
  resolveStandeeLogoUrl,
  resolveStandeeTheme,
  getDefaultTemplateForBusiness,
  STANDEE_TEMPLATE_LIST,
  STANDEE_PRINT_DIMENSIONS,
  StandeeCardOptions,
  StandeeTemplateKey,
  StandeePrintSize,
} from "../../lib/qrStandeeGenerator";
import {
  LogoShape,
  loadLogoDisplayPrefs,
  saveLogoDisplayPrefs,
  logoShapeClass,
} from "../../utils/logoPrefs";
import { useTranslation } from "react-i18next";

interface QRCodeItem {
  id: string;
  token?: string;
  public_token: string;
  target_type: "TABLE" | "SERVICE_AREA" | "BRANCH" | "ROOM" | "COUNTER";
  table?: {
    id: string;
    name: string;
    identifier: string;
  } | null;
  table_label?: string;
  section_name?: string;
  service_area?: {
    id: string;
    name: string;
  } | null;
  service_area_name?: string;
  branch: {
    id: string;
    name: string;
  };
  is_active: boolean;
  created_at: string;
}

interface SheetDataItem {
  id: string;
  public_token: string;
  token?: string;
  label: string;
  target_type: string;
  target_id?: string;
  area_name: string;
  section_name?: string;
  branch_name: string;
  public_url: string;
  qr_svg_url?: string;
  qr_png_url?: string;
}

// Client-side QR renderer guaranteeing error correction H, dark color, and logo overlay
const ClientQRCodeCanvas: React.FC<{
  value: string;
  size: number;
  logoUrl?: string | null;
  logoShape?: LogoShape;
  className?: string;
  darkColor?: string;
}> = ({ value, size, logoUrl, logoShape = "original", className, darkColor = "#0B1F3B" }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current || !value) return;
    const canvas = canvasRef.current;

    // Requirement B3: Dark color only (at least 7:1 against white)
    QRCode.toCanvas(canvas, value, {
      width: size,
      margin: 1,
      errorCorrectionLevel: "H",
      color: {
        dark: darkColor,
        light: "#FFFFFF",
      },
    }).then(() => {
      if (logoUrl) {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = logoUrl;
        img.onload = () => {
          // B1: Logo overlay 19% max width
          const logoSize = Math.floor(size * 0.19);
          const center = Math.floor((size - logoSize) / 2);
          const pad = 3;
          ctx.save();
          ctx.fillStyle = "#FFFFFF";
          ctx.beginPath();
          if (logoShape === "circle") {
            ctx.arc(center + logoSize / 2, center + logoSize / 2, logoSize / 2 + pad, 0, Math.PI * 2);
          } else {
            const r = logoShape === "rounded" ? 6 : 3;
            const x = center - pad;
            const y = center - pad;
            const w = logoSize + pad * 2;
            const h = logoSize + pad * 2;
            ctx.moveTo(x + r, y);
            ctx.lineTo(x + w - r, y);
            ctx.quadraticCurveTo(x + w, y, x + w, y + r);
            ctx.lineTo(x + w, y + h - r);
            ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
            ctx.lineTo(x + r, y + h);
            ctx.quadraticCurveTo(x, y + h, x, y + h - r);
            ctx.lineTo(x, y + r);
            ctx.quadraticCurveTo(x, y, x + r, y);
            ctx.closePath();
          }
          ctx.fill();
          ctx.clip();
          const aspect = img.width / Math.max(1, img.height);
          let drawW = logoSize;
          let drawH = logoSize / aspect;
          if (drawH > logoSize) {
            drawH = logoSize;
            drawW = drawH * aspect;
          }
          ctx.drawImage(
            img,
            center + (logoSize - drawW) / 2,
            center + (logoSize - drawH) / 2,
            drawW,
            drawH
          );
          ctx.restore();
        };
      }
    });
  }, [value, size, logoUrl, logoShape, darkColor]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className={className}
      data-testid="client-qr-canvas"
    />
  );
};

interface BusinessProfileResponse {
  name: string;
  display_name?: string;
  brand_primary_color?: string;
  primary_color?: string;
  logo_url?: string | null;
  logo_128_url?: string | null;
  document_language?: "EN" | "EN_TA";
  business_settings?: {
    display_name?: string;
    brand_primary_color?: string;
    primary_color?: string;
    logo_url?: string | null;
    logo_128_url?: string | null;
    document_language?: "EN" | "EN_TA";
  };
}

function getTargetDetails(item: QRCodeItem | SheetDataItem, origin: string) {
  if ("public_url" in item) {
    const sItem = item as SheetDataItem;
    return {
      publicUrl: sItem.public_url,
      label: sItem.label || "Standee",
      area: sItem.section_name || sItem.area_name || "",
      targetType: sItem.target_type || "TABLE",
    };
  }
  const qItem = item as QRCodeItem;
  const isCounter = qItem.target_type === "COUNTER";
  const isRoom = qItem.target_type === "ROOM";
  const label =
    qItem.table_label ||
    qItem.table?.name ||
    (isCounter
      ? qItem.service_area_name || qItem.service_area?.name || "Counter 1"
      : isRoom
        ? "Room"
        : "Table");
  const area =
    qItem.section_name ||
    qItem.service_area_name ||
    qItem.service_area?.name ||
    (isCounter ? "Counter Service" : isRoom ? "Guest Rooms" : "Dining Area");
  const publicUrl = `${origin}/q/${qItem.public_token || qItem.token || ""}`;
  return {
    publicUrl,
    label,
    area,
    targetType: qItem.target_type || "TABLE",
  };
}

interface QRCodesPageProps {
  embedded?: boolean;
}

export const QRCodesPage: React.FC<QRCodesPageProps> = ({ embedded = false }) => {
  const { t } = useTranslation();
  const auth = useContext(AuthContext);
  const effectiveRole = (auth?.activeRole || auth?.activeTenant?.role || "").toUpperCase();
  const canToggleQrKillSwitch = effectiveRole === "OWNER" || effectiveRole === "BRANCH_MANAGER";

  const [qrCodes, setQrCodes] = useState<QRCodeItem[]>([]);
  const [sheetData, setSheetData] = useState<SheetDataItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [batchDownloading, setBatchDownloading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [qrOrderingEnabled, setQrOrderingEnabled] = useState<boolean>(true);
  const [qrOrderingMode, setQrOrderingMode] = useState<string>("ORDER_WITH_APPROVAL");
  const [usesTokenNumbers, setUsesTokenNumbers] = useState<boolean>(false);
  const [qrKillSwitchLoading, setQrKillSwitchLoading] = useState<boolean>(false);

  // Business branding for sheet
  const [businessName, setBusinessName] = useState("ServeMyFood Venue");
  const [brandColor, setBrandColor] = useState("#FF6A00");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  // Rotate Dialog
  const [rotateTarget, setRotateTarget] = useState<QRCodeItem | null>(null);

  // Deactivate Dialog
  const [deactivateTarget, setDeactivateTarget] = useState<QRCodeItem | null>(null);

  // Standee Preview & Customizer Dialog
  const [previewTarget, setPreviewTarget] = useState<QRCodeItem | SheetDataItem | null>(null);
  const [previewTableName, setPreviewTableName] = useState("");
  const [previewTableNumber, setPreviewTableNumber] = useState("");
  const [previewTemplate, setPreviewTemplate] = useState<StandeeTemplateKey>("restaurant");
  const [previewPrintSize, setPreviewPrintSize] = useState<StandeePrintSize>("4x6");
  const [previewInstruction, setPreviewInstruction] = useState("");
  const [logoLoadError, setLogoLoadError] = useState(false);
  const initialLogoPrefs = loadLogoDisplayPrefs();
  const [previewLogoShape, setPreviewLogoShape] = useState<LogoShape>(initialLogoPrefs.shape);
  const [previewLogoSizePx, setPreviewLogoSizePx] = useState<number>(initialLogoPrefs.sizePx);
  const [previewWifiName, setPreviewWifiName] = useState("");
  const [previewWifiPassword, setPreviewWifiPassword] = useState("");

  const handlePreviewLogoShapeChange = (next: LogoShape) => {
    setPreviewLogoShape(next);
    saveLogoDisplayPrefs({ shape: next, sizePx: previewLogoSizePx });
  };

  const handlePreviewLogoSizeChange = (next: number) => {
    const clamped = Math.min(140, Math.max(40, Math.round(next)));
    setPreviewLogoSizePx(clamped);
    saveLogoDisplayPrefs({ shape: previewLogoShape, sizePx: clamped });
  };

  // Print Sheet Modal State
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [cardsPerPage, setCardsPerPage] = useState<6 | 12>(6);
  const [sheetLanguage, setSheetLanguage] = useState<"EN" | "EN_TA">("EN");
  const [includeLogo, setIncludeLogo] = useState(true);

  const hasRooms = useMemo(() => qrCodes.some((q) => q.target_type === "ROOM"), [qrCodes]);
  const hasCounterQr = useMemo(() => qrCodes.some((q) => q.target_type === "COUNTER"), [qrCodes]);
  const hasTables = useMemo(
    () => qrCodes.some((q) => q.target_type === "TABLE" || !q.target_type),
    [qrCodes]
  );

  const fetchQrCodes = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const branchFilterId = auth?.activeBranchId || auth?.activeTenant?.branch_ids?.[0] || null;
      const qrParams = branchFilterId ? { branch_id: branchFilterId } : undefined;
      const [qrRes, bizRes, sheetRes] = await Promise.all([
        apiClient.get<{ results: QRCodeItem[] }>("/qr-codes/", { params: qrParams }),
        apiClient.get<BusinessProfileResponse>("/business/"),
        apiClient.get<SheetDataItem[]>("/qr-codes/sheet-data/", { params: qrParams }),
      ]);

      setQrCodes((qrRes.data.results || []).filter((q) => q.is_active !== false));
      const bData = bizRes.data;
      const bSettings = bData.business_settings || {};
      setBusinessName(
        bData.display_name || bSettings.display_name || bData.name || "ServeMyFood Venue"
      );
      setBrandColor(
        bData.brand_primary_color ||
          bData.primary_color ||
          bSettings.brand_primary_color ||
          "#FF6A00"
      );
      setLogoLoadError(false);
      const rawLogo = resolveStandeeLogoUrl(
        bData.logo_url || bSettings.logo_url || bData.logo_128_url || bSettings.logo_128_url
      );
      if (rawLogo && !rawLogo.startsWith("data:") && !rawLogo.startsWith("blob:")) {
        const sep = rawLogo.includes("?") ? "&" : "?";
        setLogoUrl(`${rawLogo}${sep}v=${Date.now()}`);
      } else {
        setLogoUrl(rawLogo);
      }
      setSheetLanguage(bData.document_language || bSettings.document_language || "EN");
      setSheetData(sheetRes.data || []);
    } catch (err: unknown) {
      const apiErr = err as { error?: { message?: string }; message?: string };
      setErrorMessage(apiErr.error?.message || apiErr.message || "Failed to load QR codes.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchQrCodes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.activeTenant?.tenant_id, auth?.activeBranchId]);

  useEffect(() => {
    let cancelled = false;
    const loadCapabilities = async () => {
      try {
        let branchId = auth?.activeBranchId || auth?.activeTenant?.branch_ids?.[0] || null;
        if (!branchId) {
          const branchRes = await apiClient.get<
            { results?: Array<{ id: string }> } | Array<{ id: string }>
          >("/branches/");
          const list = Array.isArray(branchRes.data)
            ? branchRes.data
            : branchRes.data?.results || [];
          branchId = list[0]?.id || null;
        }
        if (!branchId || cancelled) return;
        setActiveBranchId(branchId);
        const capRes = await apiClient.get<{
          allows_qr_ordering?: boolean;
          qr_ordering_mode?: string;
          uses_token_numbers?: boolean;
        }>(`/branches/${branchId}/capabilities/`);
        if (!cancelled) {
          if (typeof capRes.data?.allows_qr_ordering === "boolean") {
            setQrOrderingEnabled(capRes.data.allows_qr_ordering);
          }
          if (capRes.data?.qr_ordering_mode) {
            setQrOrderingMode(capRes.data.qr_ordering_mode);
          }
          if (typeof capRes.data?.uses_token_numbers === "boolean") {
            setUsesTokenNumbers(capRes.data.uses_token_numbers);
          }
        }
      } catch {
        // Non-blocking: falls back to default state if fetch fails
      }
    };
    loadCapabilities();
    return () => {
      cancelled = true;
    };
  }, [auth?.activeTenant?.branch_ids, auth?.activeBranchId]);

  const handleToggleQrKillSwitch = async () => {
    if (!activeBranchId || qrKillSwitchLoading) return;
    const nextValue = !qrOrderingEnabled;
    const storageKey = `smf_prev_qr_mode_${activeBranchId}`;
    let nextMode: string;
    if (!nextValue) {
      if (qrOrderingMode === "ORDER_DIRECT" || qrOrderingMode === "ORDER_WITH_APPROVAL") {
        try {
          localStorage.setItem(storageKey, qrOrderingMode);
        } catch {
          // Ignore storage quota errors
        }
      }
      nextMode = "BROWSE_ONLY";
    } else {
      let savedMode: string | null = null;
      try {
        savedMode = localStorage.getItem(storageKey);
      } catch {
        // Ignore storage errors
      }
      nextMode =
        savedMode === "ORDER_DIRECT" || savedMode === "ORDER_WITH_APPROVAL"
          ? savedMode
          : qrOrderingMode === "ORDER_DIRECT" || qrOrderingMode === "ORDER_WITH_APPROVAL"
            ? qrOrderingMode
            : "ORDER_WITH_APPROVAL";
    }

    setQrKillSwitchLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const res = await apiClient.patch<{
        allows_qr_ordering?: boolean;
        qr_ordering_mode?: string;
      }>(`/branches/${activeBranchId}/capabilities/`, {
        allows_qr_ordering: nextValue,
        qr_ordering_mode: nextMode,
      });
      const updated =
        typeof res.data?.allows_qr_ordering === "boolean" ? res.data.allows_qr_ordering : nextValue;
      setQrOrderingEnabled(updated);
      setQrOrderingMode(res.data?.qr_ordering_mode || nextMode);
      setSuccessMessage(
        updated
          ? "QR ordering resumed for all tables & counters."
          : "All QR ordering is now paused. Guests can still browse the menu; staff ordering continues normally."
      );
    } catch (err: unknown) {
      const apiErr = err as { error?: { message?: string }; message?: string };
      setErrorMessage(
        apiErr.error?.message || apiErr.message || "Failed to update QR ordering status."
      );
    } finally {
      setQrKillSwitchLoading(false);
    }
  };

  const handleCreateCounterQr = async () => {
    if (!activeBranchId || actionLoading) return;
    setActionLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      let serviceAreaId: string | undefined;
      try {
        const areaRes = await apiClient.get<
          | { results?: Array<{ id: string; area_type?: string; is_active?: boolean }> }
          | Array<{ id: string; area_type?: string; is_active?: boolean }>
        >(`/service-areas/?branch_id=${activeBranchId}&is_active=true`);
        const areas = Array.isArray(areaRes.data) ? areaRes.data : areaRes.data?.results || [];
        const preferred = areas.find(
          (a) => a.area_type === "TAKEAWAY" || a.area_type === "COUNTER"
        );
        if (preferred?.id) {
          serviceAreaId = preferred.id;
        } else {
          try {
            const createdArea = await apiClient.post<{ id?: string }>("/service-areas/", {
              branch: activeBranchId,
              name: "Parcel Counter",
              area_type: "TAKEAWAY",
            });
            if (createdArea.data?.id) serviceAreaId = createdArea.data.id;
          } catch {
            // Fall back to branch-level Parcel/Counter QR if user lacks area.manage permission
          }
        }
      } catch {
        // Proceed with branch-level counter QR if service-areas lookup fails
      }

      await apiClient.post("/qr-codes/generate/", {
        branch_id: activeBranchId,
        target_type: "COUNTER",
        ...(serviceAreaId ? { service_area_id: serviceAreaId } : {}),
      });
      await fetchQrCodes();
      setSuccessMessage("Parcel / Counter QR code generated and ready to print!");
    } catch (err: unknown) {
      const apiErr = err as { error?: { message?: string }; message?: string };
      setErrorMessage(
        apiErr.error?.message || apiErr.message || "Failed to generate Counter QR code."
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleRotate = async () => {
    if (!rotateTarget) return;
    setActionLoading(true);
    try {
      await apiClient.post(`/qr-codes/${rotateTarget.id}/rotate/`);
      await fetchQrCodes();
    } catch (err: unknown) {
      const apiErr = err as { error?: { message?: string }; message?: string };
      setErrorMessage(apiErr.error?.message || apiErr.message || "Failed to rotate QR token.");
    } finally {
      setActionLoading(false);
      setRotateTarget(null);
    }
  };

  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    setActionLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await apiClient.delete(`/qr-codes/${deactivateTarget.id}/`);
      await fetchQrCodes();
      setSuccessMessage("QR code deactivated and removed.");
    } catch (err: unknown) {
      const apiErr = err as { error?: { message?: string }; message?: string };
      setErrorMessage(apiErr.error?.message || apiErr.message || "Failed to deactivate QR token.");
    } finally {
      setActionLoading(false);
      setDeactivateTarget(null);
    }
  };

  // Open Preview Modal with auto-populated Table/Counter/Room identity & business-matched template
  const openPreview = (target: QRCodeItem | SheetDataItem) => {
    const details = getTargetDetails(target, window.location.origin);
    const identity = resolveTableIdentity({
      targetLabel: details.label,
      areaName: details.area,
      targetType: details.targetType,
    });
    setPreviewTemplate(
      getDefaultTemplateForBusiness(
        auth?.activeTenant?.business_type,
        auth?.activeTenant?.venue_profile,
        details.targetType
      )
    );
    setPreviewInstruction("");
    const latestPrefs = loadLogoDisplayPrefs();
    setPreviewLogoShape(latestPrefs.shape);
    setPreviewLogoSizePx(latestPrefs.sizePx);
    setPreviewTableName(identity.tableName);
    const numOnly = details.label
      .replace(/^table\s*(?:no\.?|number|#|:)?\s*/i, "")
      .replace(/^(T|Room\s*|Counter\s*)/i, "");
    setPreviewTableNumber(numOnly || details.label);
    setPreviewTarget(target);
  };

  // Download Branded Standee Card (Design PNG / SVG)
  const handleDownloadStandee = async (
    qr: QRCodeItem | SheetDataItem,
    format: "png" | "svg" = "png",
    customOptions?: {
      tableName?: string;
      tableNumber?: string;
      templateKey?: StandeeTemplateKey;
      printSize?: StandeePrintSize;
      customInstruction?: string;
      logoShape?: LogoShape;
      logoSizePx?: number;
      wifiName?: string;
      wifiPassword?: string;
    }
  ) => {
    setActionLoading(true);
    try {
      const details = getTargetDetails(qr, window.location.origin);

      const standeeOpts: StandeeCardOptions = {
        publicUrl: details.publicUrl,
        businessName,
        targetLabel: details.label,
        tableName: customOptions?.tableName || details.area,
        tableNumber: customOptions?.tableNumber,
        areaName: details.area,
        targetType: details.targetType,
        brandColor,
        logoUrl: includeLogo ? logoUrl : null,
        language: sheetLanguage,
        refCode: details.label || qr.id.slice(0, 8),
        templateKey: customOptions?.templateKey || previewTemplate,
        printSize: customOptions?.printSize || previewPrintSize,
        customInstruction: customOptions?.customInstruction ?? previewInstruction,
        logoShape: customOptions?.logoShape || previewLogoShape,
        logoSizePx: customOptions?.logoSizePx || previewLogoSizePx,
        wifiName: customOptions?.wifiName ?? previewWifiName,
        wifiPassword: customOptions?.wifiPassword ?? previewWifiPassword,
      };

      const identity = resolveTableIdentity(standeeOpts);

      if (format === "svg") {
        await downloadStandeeCardSVG(
          standeeOpts,
          `standee-${identity.numberHeading}-${identity.tableName}`
        );
      } else {
        await downloadStandeeCardPNG(
          standeeOpts,
          `standee-${identity.numberHeading}-${identity.tableName}`
        );
      }
      setSuccessMessage(`Downloaded designed standee card for ${identity.numberHeading}!`);
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      console.error(err);
      setErrorMessage("Failed to generate and download standee card.");
    } finally {
      setActionLoading(false);
    }
  };

  // Download Plain QR barcode (PNG / SVG)
  const handlePlainDownload = async (qr: QRCodeItem, format: "svg" | "png") => {
    try {
      const res = await apiClient.get(`/qr-codes/${qr.id}/image/?format=${format}&branded=true`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      const label = qr.table_label || qr.table?.name || "standee";
      link.setAttribute("download", `plain-qr-${label}.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setErrorMessage("Failed to download QR code image.");
    }
  };

  // Batch download all cards in the sheet
  const handleDownloadAllStandees = async () => {
    if (sheetData.length === 0) return;
    setBatchDownloading(true);
    try {
      for (const item of sheetData) {
        await handleDownloadStandee(item, "png");
        await new Promise((r) => setTimeout(r, 220));
      }
      setSuccessMessage(`Downloaded all ${sheetData.length} designed standee cards!`);
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch {
      setErrorMessage("Failed during batch download.");
    } finally {
      setBatchDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Requirement B4: choose navy or white by contrast (never white on #FF6A00)
  const badgeTextColor = evaluateBrandColor(brandColor).recommendedTextHex;

  return (
    <div className="space-y-6">
      {/* Page Header (Hidden on Print) */}
      <div className="no-print">
        {embedded ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-foreground">{t("qr.title")}</h2>
              <p className="text-xs text-muted-foreground">{t("qr.subtitle")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {canToggleQrKillSwitch && activeBranchId && (
                <Button
                  type="button"
                  data-testid="qr-kill-switch-btn"
                  variant={qrOrderingEnabled ? "outline" : "default"}
                  onClick={handleToggleQrKillSwitch}
                  disabled={qrKillSwitchLoading}
                  className={
                    qrOrderingEnabled
                      ? "min-h-[44px] border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40 font-semibold"
                      : "min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  }
                >
                  {qrOrderingEnabled ? (
                    <>
                      <PauseCircle className="w-4 h-4 mr-2" />
                      Pause All QR Ordering
                    </>
                  ) : (
                    <>
                      <PlayCircle className="w-4 h-4 mr-2" />
                      Resume QR Ordering
                    </>
                  )}
                </Button>
              )}
              {activeBranchId && !hasCounterQr && (
                <Button
                  type="button"
                  data-testid="create-counter-qr-btn"
                  variant="outline"
                  onClick={handleCreateCounterQr}
                  disabled={actionLoading}
                  className="min-h-[44px] border-[#0B1F3B] text-[#0B1F3B] dark:border-amber-400 dark:text-amber-300 font-bold"
                >
                  <Store className="w-4 h-4 mr-2" />
                  Create Parcel Service QR
                </Button>
              )}
              <Button
                variant="outline"
                onClick={fetchQrCodes}
                disabled={loading}
                className="min-h-[44px]"
              >
                <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              <Button
                onClick={() => setPrintModalOpen(true)}
                disabled={loading || sheetData.length === 0}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
              >
                <Printer className="w-4 h-4 mr-2" />
                {t("qr.printSheetButton")}
              </Button>
            </div>
          </div>
        ) : (
          <PageHeader
            title={t("qr.title")}
            description={t("qr.subtitle")}
            breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "QR Codes" }]}
            actions={
              <div className="flex flex-wrap items-center gap-3">
                {activeBranchId && !hasCounterQr && (
                  <Button
                    type="button"
                    data-testid="create-counter-qr-btn"
                    variant="outline"
                    onClick={handleCreateCounterQr}
                    disabled={actionLoading}
                    className="min-h-[44px] border-[#0B1F3B] text-[#0B1F3B] dark:border-amber-400 dark:text-amber-300 font-bold"
                  >
                    <Store className="w-4 h-4 mr-2" />
                    Create Parcel Service QR
                  </Button>
                )}
                {canToggleQrKillSwitch && activeBranchId && (
                  <Button
                    type="button"
                    data-testid="qr-kill-switch-btn"
                    variant={qrOrderingEnabled ? "outline" : "default"}
                    onClick={handleToggleQrKillSwitch}
                    disabled={qrKillSwitchLoading}
                    className={
                      qrOrderingEnabled
                        ? "min-h-[44px] border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/40 font-semibold"
                        : "min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                    }
                  >
                    {qrOrderingEnabled ? (
                      <>
                        <PauseCircle className="w-4 h-4 mr-2" />
                        Pause All QR Ordering
                      </>
                    ) : (
                      <>
                        <PlayCircle className="w-4 h-4 mr-2" />
                        Resume QR Ordering
                      </>
                    )}
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={fetchQrCodes}
                  disabled={loading}
                  className="min-h-[44px]"
                >
                  <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
                  Refresh
                </Button>
                <Button
                  onClick={() => setPrintModalOpen(true)}
                  disabled={loading || sheetData.length === 0}
                  className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
                >
                  <Printer className="w-4 h-4 mr-2" />
                  {t("qr.printSheetButton")}
                </Button>
              </div>
            }
          />
        )}
      </div>

      {canToggleQrKillSwitch && !qrOrderingEnabled && (
        <div
          data-testid="qr-kill-switch-paused-alert"
          role="status"
          className="no-print p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100 text-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <PauseCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">All QR Ordering is Paused</div>
              <div className="text-xs opacity-90">
                Table &amp; Counter QR codes are in read-only menu mode. Staff POS &amp; Waiter apps
                continue working normally.
              </div>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={handleToggleQrKillSwitch}
            disabled={qrKillSwitchLoading}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold min-h-[40px] shrink-0"
          >
            <PlayCircle className="w-4 h-4 mr-1.5" />
            Resume QR Ordering
          </Button>
        </div>
      )}

      {errorMessage && (
        <div className="no-print p-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-sm flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="no-print p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* QR Codes Table View (Hidden on Print) */}
      <div className="no-print">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-bold">Active QR Standees</CardTitle>
                <CardDescription className="text-xs">
                  {qrCodes.length} active QR tokens configured across your dining areas.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="py-12 flex flex-col items-center justify-center">
                <div className="w-8 h-8 border-4 border-[#FF6A00] border-t-transparent rounded-full animate-spin mb-3" />
                <span className="text-xs text-muted-foreground font-semibold">
                  Loading QR standees...
                </span>
              </div>
            ) : qrCodes.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground text-sm">
                No active QR codes found. Apply a layout template in Onboarding or generate QR codes
                for tables.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs uppercase font-semibold text-muted-foreground">
                      <th className="py-3 px-4">
                        {hasRooms && !hasTables
                          ? "Room Number"
                          : !hasRooms && hasTables
                            ? "Table Number"
                            : "Table / Room Number"}
                      </th>
                      <th className="py-3 px-4">
                        {hasRooms && !hasTables
                          ? "Room Name / Floor"
                          : !hasRooms && hasTables
                            ? "Table Name / Section"
                            : "Table / Section Name"}
                      </th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y border-border">
                    {qrCodes.map((qr) => {
                      const details = getTargetDetails(qr, window.location.origin);
                      const identity = resolveTableIdentity({
                        targetLabel: details.label,
                        areaName: details.area,
                        targetType: details.targetType,
                      });

                      const TargetIcon =
                        qr.target_type === "ROOM"
                          ? Bed
                          : qr.target_type === "COUNTER"
                            ? Store
                            : Utensils;

                      return (
                        <tr key={qr.id} className="hover:bg-muted/40 transition-colors">
                          <td className="py-3.5 px-4 font-semibold text-foreground">
                            <div className="flex items-center gap-2.5">
                              <TargetIcon className="w-4 h-4 text-primary flex-shrink-0" />
                              <div>
                                <div className="font-bold text-sm text-foreground">
                                  {identity.numberHeading}
                                </div>
                                <div className="text-[11px] text-muted-foreground font-medium">
                                  Ref: {details.label}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-xs text-foreground">
                              {identity.tableName}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {qr.target_type === "ROOM" ? "Guest Rooms" : "Dining Section"}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            {qr.is_active ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                                Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500">
                                Inactive
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {/* Download Standee Card with Design Dropdown */}
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="min-h-[36px] px-2.5 text-xs font-semibold gap-1.5 bg-primary/5 hover:bg-primary/10 border-primary/20 text-primary"
                                    title="Download Standee with Design"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Download</span>
                                    <ChevronDown className="w-3 h-3 opacity-60" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-64 p-1.5 shadow-xl">
                                  <DropdownMenuItem
                                    onClick={() => handleDownloadStandee(qr, "png")}
                                    className="cursor-pointer font-medium p-2 rounded-lg hover:bg-muted"
                                  >
                                    <div className="flex items-center gap-2.5">
                                      <div className="w-7 h-7 rounded bg-[#FF6A00]/10 text-[#FF6A00] flex items-center justify-center flex-shrink-0">
                                        <Palette className="w-4 h-4" />
                                      </div>
                                      <div>
                                        <div className="text-xs font-bold text-foreground">
                                          Standee Card (Design PNG)
                                        </div>
                                        <div className="text-[10px] text-muted-foreground">
                                          Full card with Table Name &amp; Number
                                        </div>
                                      </div>
                                    </div>
                                  </DropdownMenuItem>

                                  <DropdownMenuItem
                                    onClick={() => handleDownloadStandee(qr, "svg")}
                                    className="cursor-pointer font-medium p-2 rounded-lg hover:bg-muted"
                                  >
                                    <div className="flex items-center gap-2.5">
                                      <div className="w-7 h-7 rounded bg-blue-500/10 text-blue-600 flex items-center justify-center flex-shrink-0">
                                        <FileCode className="w-4 h-4" />
                                      </div>
                                      <div>
                                        <div className="text-xs font-bold text-foreground">
                                          Standee Card (Design SVG)
                                        </div>
                                        <div className="text-[10px] text-muted-foreground">
                                          Vector format with full design
                                        </div>
                                      </div>
                                    </div>
                                  </DropdownMenuItem>

                                  <DropdownMenuSeparator className="my-1" />

                                  <DropdownMenuItem
                                    onClick={() => openPreview(qr)}
                                    className="cursor-pointer py-1.5 px-2 text-xs"
                                  >
                                    <Eye className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                                    <span>Preview &amp; Customize Standee</span>
                                  </DropdownMenuItem>

                                  {qr.public_token &&
                                    (usesTokenNumbers || qr.target_type === "COUNTER") && (
                                      <DropdownMenuItem
                                        asChild
                                        className="cursor-pointer py-1.5 px-2 text-xs"
                                      >
                                        <a
                                          href={`/tv/${qr.public_token}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                        >
                                          <span>Open Token TV Screen</span>
                                        </a>
                                      </DropdownMenuItem>
                                    )}

                                  <DropdownMenuItem
                                    onClick={() => handlePlainDownload(qr, "png")}
                                    className="cursor-pointer py-1.5 px-2 text-xs"
                                  >
                                    <QrCode className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                                    <span>Plain QR Code (PNG)</span>
                                  </DropdownMenuItem>

                                  <DropdownMenuItem
                                    onClick={() => handlePlainDownload(qr, "svg")}
                                    className="cursor-pointer py-1.5 px-2 text-xs"
                                  >
                                    <QrCode className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                                    <span>Plain QR Code (SVG)</span>
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>

                              {/* Rotate Token */}
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setRotateTarget(qr)}
                                className="min-h-[36px] px-2.5 text-xs"
                                title="Rotate QR Token"
                              >
                                <RotateCw className="w-3.5 h-3.5 mr-1" />
                                Rotate
                              </Button>

                              {/* Deactivate */}
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setDeactivateTarget(qr)}
                                className="min-h-[36px] px-2.5 text-xs text-destructive hover:bg-destructive/10"
                                title="Deactivate QR Code"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Standee Card Live Preview & Customizer Dialog */}
      <Dialog
        open={Boolean(previewTarget)}
        onOpenChange={(open) => !open && setPreviewTarget(null)}
      >
        <DialogContent className="max-w-md max-h-[95vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Palette className="w-5 h-5 text-primary" />
              <span>Standee Card Preview &amp; Customizer</span>
            </DialogTitle>
          </DialogHeader>

          {previewTarget &&
            (() => {
              const details = getTargetDetails(previewTarget, window.location.origin);
              const identity = resolveTableIdentity({
                targetLabel: details.label,
                tableName: previewTableName,
                tableNumber: previewTableNumber,
                areaName: details.area,
                targetType: details.targetType,
              });
              const pUrl = details.publicUrl;
              const theme = resolveStandeeTheme(previewTemplate, brandColor);
              const activeInstruction = previewInstruction.trim() || theme.defaultInstruction;
              const showImgLogo = Boolean(includeLogo && logoUrl && !logoLoadError);

              return (
                <div className="py-2 flex flex-col items-center">
                  {/* Live 12-Category Standee Card Preview */}
                  <div
                    data-testid="standee-live-preview"
                    className="w-72 rounded-2xl shadow-xl overflow-hidden text-center transition-all duration-200 flex flex-col"
                    style={{
                      backgroundColor: theme.cardBgHex,
                      border: `2px solid ${theme.borderHex}`,
                      borderTop: `10px solid ${theme.accentHex}`,
                    }}
                  >
                    <div className="pt-4 px-4 pb-2.5 flex flex-col items-center">
                      {showImgLogo && logoUrl ? (
                        <div
                          className={`bg-white flex items-center justify-center mb-2 overflow-hidden ${logoShapeClass(
                            previewLogoShape
                          )} ${
                            previewLogoShape === "original"
                              ? ""
                              : "p-1.5 shadow-sm"
                          }`}
                          style={
                            previewLogoShape === "original"
                              ? {
                                  height: `${Math.round(previewLogoSizePx * 0.65)}px`,
                                  maxWidth: "100%",
                                }
                              : {
                                  width: `${Math.round(previewLogoSizePx * 0.65)}px`,
                                  height: `${Math.round(previewLogoSizePx * 0.65)}px`,
                                  border: `2px solid ${theme.accentHex}`,
                                }
                          }
                        >
                          <img
                            src={logoUrl}
                            alt={`${businessName} logo`}
                            onError={() => setLogoLoadError(true)}
                            className="max-w-full max-h-full object-contain"
                          />
                        </div>
                      ) : (
                        <div
                          className="w-14 h-14 rounded-2xl flex items-center justify-center font-black text-base mb-2 shadow-sm"
                          style={{
                            backgroundColor: theme.accentHex,
                            color: badgeTextColor,
                          }}
                        >
                          {businessName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <h4
                        className="font-extrabold text-sm tracking-tight uppercase"
                        style={{ color: theme.titleHex }}
                      >
                        {businessName}
                      </h4>
                      <div
                        className="text-[10px] font-extrabold tracking-widest uppercase mt-0.5"
                        style={{ color: theme.accentHex }}
                      >
                        {theme.categoryBadge}
                      </div>

                      {/* Section / Table Name Pill Badge */}
                      <div
                        className="mt-1.5 inline-block px-3 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase"
                        style={{
                          backgroundColor: theme.pillBgHex,
                          color: theme.pillTextHex,
                        }}
                      >
                        {identity.tableName}
                      </div>

                      {/* Prominent Table / Room / Counter Number Heading */}
                      <div
                        className="mt-1 text-base font-black tracking-tight"
                        style={{ color: theme.titleHex }}
                      >
                        {identity.numberHeading}
                      </div>

                      {sheetLanguage === "EN_TA" && (
                        <p
                          className="text-[10px] font-semibold mt-0.5"
                          style={{ color: theme.subtitleHex }}
                        >
                          {identity.tamilHeading}
                        </p>
                      )}
                    </div>

                    <div className="px-4 pb-3 flex flex-col items-center">
                      <div
                        className="p-2.5 bg-white rounded-xl shadow-md mb-2.5"
                        style={{ border: `2px solid ${theme.accentHex}` }}
                      >
                        <ClientQRCodeCanvas
                          value={pUrl}
                          size={172}
                          logoUrl={showImgLogo ? logoUrl : null}
                          logoShape={previewLogoShape}
                          darkColor={theme.qrDarkHex}
                        />
                      </div>
                      <p
                        className="text-sm font-black tracking-tight"
                        style={{ color: theme.titleHex }}
                      >
                        {activeInstruction}
                      </p>
                      {sheetLanguage === "EN_TA" ? (
                        <p
                          className="text-[10px] font-medium mt-0.5"
                          style={{ color: theme.subtitleHex }}
                        >
                          {theme.defaultInstructionTa}
                        </p>
                      ) : (
                        <p className="text-[10px] mt-0.5" style={{ color: theme.subtitleHex }}>
                          Point your phone camera at the QR code
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center justify-center gap-1">
                        {["1. Scan QR", "2. Order", "3. Enjoy"].map((step) => (
                          <span
                            key={step}
                            className="px-2 py-0.5 rounded-full text-[9px] font-bold"
                            style={{
                              backgroundColor: theme.pillBgHex,
                              color: theme.pillTextHex,
                            }}
                          >
                            {step}
                          </span>
                        ))}
                      </div>
                      {previewWifiName.trim() && (
                        <p
                          className="text-[9.5px] font-bold mt-1.5"
                          style={{ color: theme.subtitleHex }}
                        >
                          Free Wi-Fi: {previewWifiName.trim()}
                          {previewWifiPassword.trim()
                            ? ` • ${previewWifiPassword.trim()}`
                            : ""}
                        </p>
                      )}
                    </div>

                    <div
                      className="px-3 py-2.5 text-center space-y-0.5"
                      style={{
                        backgroundColor: theme.footerBgHex,
                        color: theme.footerTextHex,
                      }}
                    >
                      <div className="text-[10px] font-extrabold">Powered by ServeMyFood</div>
                      <div className="text-[8.5px] opacity-80">
                        A Product of Fusion Engine Technology
                      </div>
                    </div>
                  </div>

                  {/* Category, Print Size & Customizer Controls */}
                  <div className="w-full bg-muted/40 p-3 rounded-xl border border-border grid grid-cols-2 gap-2.5 text-xs mt-3">
                    <div className="col-span-2">
                      <label className="font-bold text-foreground block mb-1">
                        Hospitality Template (12 Categories)
                      </label>
                      <select
                        value={previewTemplate}
                        onChange={(e) => setPreviewTemplate(e.target.value as StandeeTemplateKey)}
                        className="w-full px-2.5 py-2 rounded-md border border-input bg-card text-foreground font-medium min-h-[38px]"
                      >
                        {STANDEE_TEMPLATE_LIST.map((tpl) => (
                          <option key={tpl.key} value={tpl.key}>
                            {tpl.label} — {tpl.defaultInstruction}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="font-bold text-foreground block mb-1">Print Size</label>
                      <select
                        value={previewPrintSize}
                        onChange={(e) => setPreviewPrintSize(e.target.value as StandeePrintSize)}
                        className="w-full px-2.5 py-1.5 rounded-md border border-input bg-card text-foreground font-medium"
                      >
                        {(Object.keys(STANDEE_PRINT_DIMENSIONS) as StandeePrintSize[]).map((sz) => (
                          <option key={sz} value={sz}>
                            {STANDEE_PRINT_DIMENSIONS[sz].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="font-bold text-foreground block mb-1">
                        Custom Instruction
                      </label>
                      <input
                        type="text"
                        value={previewInstruction}
                        onChange={(e) => setPreviewInstruction(e.target.value)}
                        placeholder={theme.defaultInstruction}
                        className="w-full px-2.5 py-1.5 rounded-md border border-input bg-card text-foreground font-medium"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-foreground block mb-1">
                        {details.targetType === "ROOM"
                          ? "Floor / Wing Name"
                          : details.targetType === "COUNTER"
                            ? "Counter / Area Name"
                            : "Table / Section Name"}
                      </label>
                      <input
                        type="text"
                        value={previewTableName}
                        onChange={(e) => setPreviewTableName(e.target.value)}
                        placeholder={
                          details.targetType === "ROOM"
                            ? "e.g. 2nd Floor, Deluxe Wing"
                            : details.targetType === "COUNTER"
                              ? "e.g. Tea Counter, Pickup Desk"
                              : "e.g. Patio Open, Main Dining"
                        }
                        className="w-full px-2.5 py-1.5 rounded-md border border-input bg-card text-foreground font-medium"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-foreground block mb-1">
                        {details.targetType === "ROOM"
                          ? "Room Number"
                          : details.targetType === "COUNTER"
                            ? "Counter Number"
                            : "Table Number"}
                      </label>
                      <input
                        type="text"
                        value={previewTableNumber}
                        onChange={(e) => setPreviewTableNumber(e.target.value)}
                        placeholder={
                          details.targetType === "ROOM"
                            ? "e.g. 101, 204"
                            : details.targetType === "COUNTER"
                              ? "e.g. 1, C1"
                              : "e.g. 12, T12"
                        }
                        className="w-full px-2.5 py-1.5 rounded-md border border-input bg-card text-foreground font-medium"
                      />
                    </div>

                    <div className="col-span-2 pt-2 border-t border-border/60">
                      <label className="font-bold text-foreground block mb-1">Logo Shape</label>
                      <div className="flex flex-wrap gap-1.5">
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
                            onClick={() => handlePreviewLogoShapeChange(opt.id)}
                            className={`px-2.5 py-1 rounded-md font-semibold border transition-colors ${
                              previewLogoShape === opt.id
                                ? "bg-[#FF6A00] text-navy border-[#FF6A00]"
                                : "bg-card text-muted-foreground border-border hover:text-foreground"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="col-span-2">
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-bold text-foreground">Logo Size</label>
                        <span className="font-mono font-bold text-primary">
                          {previewLogoSizePx} px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={40}
                        max={140}
                        step={2}
                        value={previewLogoSizePx}
                        onChange={(e) => handlePreviewLogoSizeChange(Number(e.target.value))}
                        className="w-full accent-[#FF6A00] cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-foreground block mb-1">
                        Wi-Fi Name (Optional)
                      </label>
                      <input
                        type="text"
                        value={previewWifiName}
                        onChange={(e) => setPreviewWifiName(e.target.value)}
                        placeholder="e.g. Guest_WiFi"
                        className="w-full px-2.5 py-1.5 rounded-md border border-input bg-card text-foreground font-medium"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-foreground block mb-1">
                        Wi-Fi Password
                      </label>
                      <input
                        type="text"
                        value={previewWifiPassword}
                        onChange={(e) => setPreviewWifiPassword(e.target.value)}
                        placeholder="Optional"
                        className="w-full px-2.5 py-1.5 rounded-md border border-input bg-card text-foreground font-medium"
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2 w-full">
                    <Button
                      onClick={() =>
                        handleDownloadStandee(previewTarget, "png", {
                          tableName: previewTableName,
                          tableNumber: previewTableNumber,
                          templateKey: previewTemplate,
                          printSize: previewPrintSize,
                          customInstruction: previewInstruction,
                          logoShape: previewLogoShape,
                          logoSizePx: previewLogoSizePx,
                          wifiName: previewWifiName,
                          wifiPassword: previewWifiPassword,
                        })
                      }
                      disabled={actionLoading}
                      className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold flex-1 min-h-[40px]"
                    >
                      <Download className="w-4 h-4 mr-2" />
                      Download PNG ({previewPrintSize})
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() =>
                        handleDownloadStandee(previewTarget, "svg", {
                          tableName: previewTableName,
                          tableNumber: previewTableNumber,
                          templateKey: previewTemplate,
                          printSize: previewPrintSize,
                          customInstruction: previewInstruction,
                          logoShape: previewLogoShape,
                          logoSizePx: previewLogoSizePx,
                          wifiName: previewWifiName,
                          wifiPassword: previewWifiPassword,
                        })
                      }
                      disabled={actionLoading}
                      className="min-h-[40px]"
                    >
                      <FileCode className="w-4 h-4 mr-1.5" />
                      SVG
                    </Button>
                  </div>
                </div>
              );
            })()}
        </DialogContent>
      </Dialog>

      {/* Rotate Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(rotateTarget)}
        onOpenChange={(open) => !open && setRotateTarget(null)}
        title={t("qr.rotateTitle")}
        description={t("qr.rotateWarning")}
        confirmLabel="Rotate Token Now"
        variant="destructive"
        isLoading={actionLoading}
        onConfirm={handleRotate}
      />

      {/* Deactivate Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onOpenChange={(open) => !open && setDeactivateTarget(null)}
        title="Deactivate QR Code?"
        description="This will permanently disable this QR standee. Guests scanning it will see an inactive code message."
        confirmLabel="Deactivate"
        variant="destructive"
        isLoading={actionLoading}
        onConfirm={handleDeactivate}
      />

      {/* Print Sheet Dialog / Modal */}
      <Dialog open={printModalOpen} onOpenChange={setPrintModalOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader className="no-print">
            <DialogTitle className="flex items-center gap-2">
              <Printer className="w-5 h-5 text-primary" />
              <span>A4 QR Standee Print Sheet Preview</span>
            </DialogTitle>
          </DialogHeader>

          {/* Controls Bar (Hidden during Print) */}
          <div className="no-print p-4 rounded-xl bg-muted/40 border border-border grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="font-semibold block mb-1.5">{t("qr.cardsPerPage")}</label>
              <select
                aria-label="Cards per sheet layout"
                value={cardsPerPage}
                onChange={(e) => setCardsPerPage(Number(e.target.value) as 6 | 12)}
                className="w-full rounded-md border border-input bg-card p-2 min-h-[36px]"
              >
                <option value={6}>6 per page (Large Standee)</option>
                <option value={12}>12 per page (Compact Tent)</option>
              </select>
            </div>

            <div>
              <label className="font-semibold block mb-1.5">{t("onboarding.docLanguage")}</label>
              <select
                aria-label="Sheet language"
                value={sheetLanguage}
                onChange={(e) => setSheetLanguage(e.target.value as "EN" | "EN_TA")}
                className="w-full rounded-md border border-input bg-card p-2 min-h-[36px]"
              >
                <option value="EN">English Only</option>
                <option value="EN_TA">Bilingual (English + Tamil)</option>
              </select>
            </div>

            <div className="flex flex-col justify-center">
              <label className="inline-flex items-center gap-2 cursor-pointer mt-3">
                <input
                  type="checkbox"
                  checked={includeLogo}
                  onChange={(e) => setIncludeLogo(e.target.checked)}
                  className="rounded border-border text-[#FF6A00] focus:ring-[#FF6A00]"
                />
                <span className="font-medium">{t("qr.includeLogo")}</span>
              </label>
            </div>
          </div>

          {/* Printable A4 Sheet Container */}
          <div className="qr-sheet-print-container py-4">
            <div className={`grid gap-4 ${cardsPerPage === 6 ? "grid-cols-2" : "grid-cols-3"}`}>
              {sheetData.map((item) => {
                const itemDetails = getTargetDetails(item, window.location.origin);
                const itemIdentity = resolveTableIdentity({
                  targetLabel: itemDetails.label,
                  areaName: itemDetails.area,
                  targetType: itemDetails.targetType,
                });

                return (
                  <div
                    key={item.id}
                    data-testid="print-qr-card"
                    className="break-inside-avoid relative border-2 border-dashed border-slate-300 rounded-xl p-3.5 bg-white text-slate-900 text-center flex flex-col items-center justify-between shadow-sm"
                    style={{
                      minHeight: cardsPerPage === 6 ? "290px" : "200px",
                      // B3: Brand color appears only in top strip and initials badge
                      borderTop: `6px solid ${brandColor}`,
                    }}
                  >
                    {/* Cut icon indicator in corner */}
                    <div className="absolute top-1.5 right-1.5 text-slate-400 no-print flex items-center gap-1">
                      <Scissors className="w-3 h-3" />
                    </div>

                    {/* Header: Logo / Badge & Restaurant Name */}
                    <div className="w-full flex flex-col items-center">
                      {includeLogo && logoUrl ? (
                        <div className="w-8 h-8 rounded mb-1 bg-white p-0.5 flex items-center justify-center">
                          <img
                            src={logoUrl}
                            alt="Logo"
                            className="max-w-full max-h-full object-contain"
                          />
                        </div>
                      ) : (
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs mb-1 shadow-sm"
                          style={{
                            backgroundColor: brandColor,
                            color: badgeTextColor, // B4: Never white on #FF6A00
                          }}
                        >
                          {businessName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <h5 className="font-extrabold text-xs tracking-tight text-slate-900 uppercase truncate max-w-full">
                        {businessName}
                      </h5>

                      {/* Explicit Table Name Pill */}
                      <div className="mt-1 inline-block px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                        Table Name: {itemIdentity.tableName}
                      </div>

                      {/* Explicit Table Number Heading */}
                      <div className="mt-0.5 font-black text-xs text-slate-900">
                        {itemIdentity.numberHeading}
                      </div>

                      {sheetLanguage === "EN_TA" && (
                        <p className="text-[9px] text-slate-500 font-medium">
                          {itemIdentity.tamilHeading}
                        </p>
                      )}
                    </div>

                    {/* B1: Client-Side Rendered QR Code (Dark only, EC Level H, Logo overlay) */}
                    <div className="my-2 p-1.5 bg-white border border-slate-200 rounded-lg shadow-inner">
                      <ClientQRCodeCanvas
                        value={item.public_url}
                        size={cardsPerPage === 6 ? 115 : 80}
                        logoUrl={includeLogo ? logoUrl : null}
                        darkColor="#0B1F3B" // B3: Dark only (>= 7:1)
                      />
                    </div>

                    {/* B6: Scan CTA wording */}
                    <div className="w-full">
                      <p className="text-[10px] font-bold text-slate-900 tracking-tight">
                        {t("qr.scanToOrder")}
                      </p>
                      {sheetLanguage === "EN_TA" && (
                        <p className="text-[8px] text-slate-500">மெனுவை பார்க்க ஸ்கேன் செய்யவும்</p>
                      )}
                      {/* B2: Never print secret token prefix. Use short non-secret card reference */}
                      <p className="text-[8px] text-slate-400 mt-0.5 font-mono">
                        Ref: #{itemIdentity.numberHeading}
                      </p>

                      {/* Quick Download Card Action */}
                      <div className="w-full flex items-center justify-center gap-1.5 mt-2 pt-2 border-t border-slate-100 no-print">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadStandee(item, "png");
                          }}
                          className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[10px] inline-flex items-center gap-1 transition-colors"
                          title="Download this standee card (PNG with Design)"
                        >
                          <Download className="w-3 h-3 text-[#FF6A00]" />
                          <span>Download Card</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPreview(item);
                          }}
                          className="p-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors"
                          title="Preview & Customize Card"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <DialogFooter className="no-print pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                onClick={handleDownloadAllStandees}
                disabled={batchDownloading || sheetData.length === 0}
                className="min-h-[44px]"
              >
                <Download className={`w-4 h-4 mr-2 ${batchDownloading ? "animate-bounce" : ""}`} />
                {batchDownloading ? "Downloading Cards..." : "Download All Cards (PNG)"}
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setPrintModalOpen(false)}>
                Close
              </Button>
              <Button
                onClick={handlePrint}
                className="bg-[#FF6A00] hover:bg-[#E55F00] text-navy font-bold min-h-[44px]"
              >
                <Printer className="w-4 h-4 mr-2" />
                Print to A4 Paper
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default QRCodesPage;
