import QRCode from "qrcode";
import { evaluateBrandColor } from "./colorUtils";
import type { LogoShape } from "../utils/logoPrefs";

export type StandeeTemplateKey =
  | "restaurant"
  | "cafe"
  | "tea_shop"
  | "bakery"
  | "hotel_room"
  | "food_court"
  | "casual_dining"
  | "fine_dining"
  | "bar"
  | "cloud_kitchen"
  | "takeaway"
  | "custom";

export type StandeePrintSize = "A6" | "A5" | "4x6";

export interface StandeeTemplateConfig {
  key: StandeeTemplateKey;
  label: string;
  categoryBadge: string;
  defaultInstruction: string;
  defaultInstructionTa: string;
  bgHex: string;
  cardBgHex: string;
  accentHex: string;
  titleHex: string;
  subtitleHex: string;
  pillBgHex: string;
  pillTextHex: string;
  borderHex: string;
  footerBgHex: string;
  footerTextHex: string;
  qrDarkHex: string;
}

export const STANDEE_PRINT_DIMENSIONS: Record<
  StandeePrintSize,
  { label: string; width: number; height: number }
> = {
  A6: { label: "A6 Portrait (105 × 148 mm)", width: 800, height: 1128 },
  A5: { label: "A5 Portrait (148 × 210 mm)", width: 1000, height: 1418 },
  "4x6": { label: "4 × 6 inch Standee", width: 800, height: 1200 },
};

export const STANDEE_TEMPLATES: Record<StandeeTemplateKey, StandeeTemplateConfig> = {
  restaurant: {
    key: "restaurant",
    label: "Restaurant Table",
    categoryBadge: "RESTAURANT",
    defaultInstruction: "Scan. Explore. Order.",
    defaultInstructionTa: "ஸ்கேன் செய்து ஆர்டர் செய்யுங்கள்",
    bgHex: "#FFFFFF",
    cardBgHex: "#FFFFFF",
    accentHex: "#FF6A00",
    titleHex: "#0B1F3B",
    subtitleHex: "#475569",
    pillBgHex: "#FFF3E8",
    pillTextHex: "#0B1F3B",
    borderHex: "#E2E8F0",
    footerBgHex: "#0B1F3B",
    footerTextHex: "#FFFFFF",
    qrDarkHex: "#0B1F3B",
  },
  cafe: {
    key: "cafe",
    label: "Café",
    categoryBadge: "CAFÉ",
    defaultInstruction: "Scan to View Our Menu.",
    defaultInstructionTa: "எங்கள் மெனுவை பார்க்க ஸ்கேன் செய்யுங்கள்",
    bgHex: "#FFFDF8",
    cardBgHex: "#FFFDF8",
    accentHex: "#FF6A00",
    titleHex: "#2C1810",
    subtitleHex: "#6B4F4B",
    pillBgHex: "#F5EAE0",
    pillTextHex: "#3E2723",
    borderHex: "#E6D5C3",
    footerBgHex: "#2C1810",
    footerTextHex: "#FFF8F0",
    qrDarkHex: "#2C1810",
  },
  tea_shop: {
    key: "tea_shop",
    label: "Tea Shop",
    categoryBadge: "TEA & SNACKS",
    defaultInstruction: "Scan to Order Your Tea & Snacks.",
    defaultInstructionTa: "டீ & சிற்றுண்டி ஆர்டர் செய்ய ஸ்கேன் செய்யுங்கள்",
    bgHex: "#FFF9F0",
    cardBgHex: "#FFF9F0",
    accentHex: "#E85D04",
    titleHex: "#4A2511",
    subtitleHex: "#7C4D32",
    pillBgHex: "#FFE8CC",
    pillTextHex: "#4A2511",
    borderHex: "#F0D5B8",
    footerBgHex: "#4A2511",
    footerTextHex: "#FFF9F0",
    qrDarkHex: "#4A2511",
  },
  bakery: {
    key: "bakery",
    label: "Bakery",
    categoryBadge: "FRESH BAKERY",
    defaultInstruction: "Scan to Explore Our Fresh Menu.",
    defaultInstructionTa: "புதிய பேக்கரி மெனுவை பார்க்க ஸ்கேன் செய்யுங்கள்",
    bgHex: "#FFFBF5",
    cardBgHex: "#FFFBF5",
    accentHex: "#D97706",
    titleHex: "#451A03",
    subtitleHex: "#78350F",
    pillBgHex: "#FEF3C7",
    pillTextHex: "#78350F",
    borderHex: "#FDE68A",
    footerBgHex: "#451A03",
    footerTextHex: "#FFFBEB",
    qrDarkHex: "#451A03",
  },
  hotel_room: {
    key: "hotel_room",
    label: "Hotel Room Service",
    categoryBadge: "IN-ROOM DINING",
    defaultInstruction: "Scan for Room Service.",
    defaultInstructionTa: "அறை சேவைக்கு ஸ்கேன் செய்யுங்கள்",
    bgHex: "#0B1F3B",
    cardBgHex: "#0B1F3B",
    accentHex: "#D4AF37",
    titleHex: "#FFFFFF",
    subtitleHex: "#CBD5E1",
    pillBgHex: "#173259",
    pillTextHex: "#FDE68A",
    borderHex: "#D4AF37",
    footerBgHex: "#071428",
    footerTextHex: "#FDE68A",
    qrDarkHex: "#0B1F3B",
  },
  food_court: {
    key: "food_court",
    label: "Food Court",
    categoryBadge: "FOOD COURT",
    defaultInstruction: "Scan to Browse & Order.",
    defaultInstructionTa: "மெனுவை பார்த்து ஆர்டர் செய்ய ஸ்கேன் செய்யுங்கள்",
    bgHex: "#FFFFFF",
    cardBgHex: "#FFFFFF",
    accentHex: "#FF6A00",
    titleHex: "#0B1F3B",
    subtitleHex: "#334155",
    pillBgHex: "#0B1F3B",
    pillTextHex: "#FFFFFF",
    borderHex: "#FF6A00",
    footerBgHex: "#FF6A00",
    footerTextHex: "#0B1F3B",
    qrDarkHex: "#0B1F3B",
  },
  casual_dining: {
    key: "casual_dining",
    label: "Casual Dining",
    categoryBadge: "CASUAL DINING",
    defaultInstruction: "Scan. Explore. Order.",
    defaultInstructionTa: "ஸ்கேன் செய்து ஆர்டர் செய்யுங்கள்",
    bgHex: "#FAFAFA",
    cardBgHex: "#FFFFFF",
    accentHex: "#F97316",
    titleHex: "#0F172A",
    subtitleHex: "#475569",
    pillBgHex: "#F1F5F9",
    pillTextHex: "#0F172A",
    borderHex: "#CBD5E1",
    footerBgHex: "#0B1F3B",
    footerTextHex: "#FFFFFF",
    qrDarkHex: "#0F172A",
  },
  fine_dining: {
    key: "fine_dining",
    label: "Fine Dining",
    categoryBadge: "FINE DINING",
    defaultInstruction: "Scan to Explore Our Menu.",
    defaultInstructionTa: "எங்கள் சிறப்பு மெனுவை பார்க்க ஸ்கேன் செய்யுங்கள்",
    bgHex: "#111827",
    cardBgHex: "#111827",
    accentHex: "#D4AF37",
    titleHex: "#F9FAFB",
    subtitleHex: "#D1D5DB",
    pillBgHex: "#1F2937",
    pillTextHex: "#FDE68A",
    borderHex: "#D4AF37",
    footerBgHex: "#030712",
    footerTextHex: "#E5E7EB",
    qrDarkHex: "#111827",
  },
  bar: {
    key: "bar",
    label: "Bar & Lounge",
    categoryBadge: "BAR & LOUNGE",
    defaultInstruction: "Scan to View Drinks Menu.",
    defaultInstructionTa: "பானங்கள் மெனுவை பார்க்க ஸ்கேன் செய்யுங்கள்",
    bgHex: "#1A1025",
    cardBgHex: "#1A1025",
    accentHex: "#F59E0B",
    titleHex: "#FFFBEB",
    subtitleHex: "#DDD6FE",
    pillBgHex: "#2E1A47",
    pillTextHex: "#FDE68A",
    borderHex: "#F59E0B",
    footerBgHex: "#11091A",
    footerTextHex: "#FDE68A",
    qrDarkHex: "#1A1025",
  },
  cloud_kitchen: {
    key: "cloud_kitchen",
    label: "Cloud Kitchen",
    categoryBadge: "CLOUD KITCHEN",
    defaultInstruction: "Scan to Order Online.",
    defaultInstructionTa: "ஆன்லைனில் ஆர்டர் செய்ய ஸ்கேன் செய்யுங்கள்",
    bgHex: "#FFFFFF",
    cardBgHex: "#FFFFFF",
    accentHex: "#FF6A00",
    titleHex: "#0B1F3B",
    subtitleHex: "#475569",
    pillBgHex: "#FFF7ED",
    pillTextHex: "#C2410C",
    borderHex: "#FED7AA",
    footerBgHex: "#0B1F3B",
    footerTextHex: "#FFFFFF",
    qrDarkHex: "#0B1F3B",
  },
  takeaway: {
    key: "takeaway",
    label: "Takeaway / Parcel",
    categoryBadge: "TAKEAWAY & PARCEL",
    defaultInstruction: "Scan to Place Your Pickup Order.",
    defaultInstructionTa: "பார்சல் ஆர்டர் செய்ய ஸ்கேன் செய்யுங்கள்",
    bgHex: "#FFFFFF",
    cardBgHex: "#FFFFFF",
    accentHex: "#FF6A00",
    titleHex: "#0B1F3B",
    subtitleHex: "#475569",
    pillBgHex: "#FEF3C7",
    pillTextHex: "#0B1F3B",
    borderHex: "#CBD5E1",
    footerBgHex: "#0B1F3B",
    footerTextHex: "#FFFFFF",
    qrDarkHex: "#0B1F3B",
  },
  custom: {
    key: "custom",
    label: "Custom Hospitality",
    categoryBadge: "DIGITAL MENU",
    defaultInstruction: "Scan to View Our Menu.",
    defaultInstructionTa: "மெனுவை பார்க்க ஸ்கேன் செய்யுங்கள்",
    bgHex: "#FFFFFF",
    cardBgHex: "#FFFFFF",
    accentHex: "#FF6A00",
    titleHex: "#0B1F3B",
    subtitleHex: "#475569",
    pillBgHex: "#F1F5F9",
    pillTextHex: "#0B1F3B",
    borderHex: "#E2E8F0",
    footerBgHex: "#0B1F3B",
    footerTextHex: "#FFFFFF",
    qrDarkHex: "#0B1F3B",
  },
};

export const STANDEE_TEMPLATE_LIST: StandeeTemplateConfig[] = Object.values(STANDEE_TEMPLATES);

/**
 * Picks the best matching Hospitality QR Standee template automatically for a business type / target.
 */
export function getDefaultTemplateForBusiness(
  businessType?: string | null,
  venueProfile?: string | null,
  targetType?: string | null
): StandeeTemplateKey {
  const tType = (targetType || "").toUpperCase();
  if (tType === "ROOM") return "hotel_room";

  const biz = (businessType || "").toUpperCase();
  const profile = (venueProfile || "").toUpperCase();

  if (biz === "TEA_SHOP") return "tea_shop";
  if (biz === "BAKERY") return "bakery";
  if (biz === "CAFE" || profile === "CAFE") return "cafe";
  if (biz === "FOOD_COURT" || biz === "FOOD_TRUCK_COURT" || profile === "FOOD_COURT") {
    return "food_court";
  }
  if (biz === "HOTEL" || biz === "HOTEL_RESTAURANT" || profile === "HOTEL_RESTAURANT") {
    return "hotel_room";
  }
  if (biz === "FINE_DINING" || profile === "FINE_DINING") return "fine_dining";
  if (biz === "BAR" || biz === "PUB_LOUNGE") return "bar";
  if (biz === "CLOUD_KITCHEN") return "cloud_kitchen";
  if (biz === "TAKEAWAY" || (tType === "COUNTER" && profile === "QUICK_SERVICE")) {
    return "takeaway";
  }
  if (biz === "CASUAL_DINING" || profile === "CASUAL_DINING") return "casual_dining";
  return "restaurant";
}

export interface StandeeCardOptions {
  publicUrl: string;
  businessName: string;
  targetLabel: string;
  tableName?: string;
  tableNumber?: string;
  areaName?: string;
  targetType?: string;
  brandColor?: string;
  logoUrl?: string | null;
  language?: "EN" | "EN_TA";
  refCode?: string;
  templateKey?: StandeeTemplateKey;
  customInstruction?: string;
  printSize?: StandeePrintSize;
  cardWidth?: number;
  cardHeight?: number;
  logoShape?: LogoShape;
  logoSizePx?: number;
  wifiName?: string;
  wifiPassword?: string;
}

/**
 * Normalizes a logo URL so relative paths (e.g. "media/logos/x.png") resolve cleanly in both
 * browser previews and Canvas/SVG exports.
 */
export function resolveStandeeLogoUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

/**
 * Resolves explicit Table/Room/Counter Name and Number for display on standees.
 */
export function resolveTableIdentity(options: {
  targetLabel: string;
  tableName?: string;
  tableNumber?: string;
  areaName?: string;
  targetType?: string;
}) {
  const type = (options.targetType || "TABLE").toUpperCase();
  const rawLabel = (options.targetLabel || "").trim();

  let numberStr = (options.tableNumber || "").trim();
  let numberHeading = "";
  let tamilHeading = "";

  if (type === "ROOM") {
    const match = rawLabel.match(/^Room\s*([0-9A-Za-z_-]+)$/i) || rawLabel.match(/^([0-9]+)$/);
    const rNum = numberStr || (match ? match[1] : rawLabel);
    numberHeading = rNum.toUpperCase().startsWith("ROOM")
      ? rNum.toUpperCase()
      : `ROOM NO. ${rNum.toUpperCase()}`;
    tamilHeading = `அறை எண்: ${rNum}`;
  } else if (type === "COUNTER") {
    const match = rawLabel.match(/^Counter\s*([0-9A-Za-z_-]+)$/i) || rawLabel.match(/^([0-9]+)$/);
    const cNum = numberStr || (match ? match[1] : rawLabel);
    const upper = cNum.toUpperCase();
    if (!upper || upper === "COUNTER") {
      numberHeading = "PARCEL COUNTER";
    } else if (
      upper.includes("PARCEL") ||
      upper.includes("TAKEAWAY") ||
      upper.startsWith("COUNTER")
    ) {
      numberHeading = upper;
    } else {
      numberHeading = `COUNTER NO. ${upper}`;
    }
    tamilHeading = `கவுண்டர் எண்: ${cNum}`;
  } else {
    const cleanedRaw = rawLabel
      .replace(/^table\s*(?:no\.?|number|#|:)?\s*/i, "")
      .trim();
    const cleanedNum = numberStr
      .replace(/^table\s*(?:no\.?|number|#|:)?\s*/i, "")
      .trim();
    const matchT = (cleanedRaw || rawLabel).match(/^T([0-9]+)$/i);
    const matchDigits = (cleanedRaw || rawLabel).match(/^([0-9]+)$/);

    const tNum =
      cleanedNum || (matchT ? matchT[1] : matchDigits ? matchDigits[1] : "");

    if (tNum && /^[0-9]+[A-Za-z]?$/.test(tNum)) {
      numberHeading = `TABLE NO. ${tNum.toUpperCase()}`;
      tamilHeading = `மேஜை எண்: ${tNum}`;
    } else {
      const displayLabel = (cleanedNum || cleanedRaw || rawLabel || "1").toUpperCase();
      numberHeading = `TABLE ${displayLabel}`;
      tamilHeading = `மேஜை: ${cleanedNum || cleanedRaw || rawLabel}`;
    }
  }

  let nameStr = (options.tableName || options.areaName || "").trim();
  if (!nameStr) {
    nameStr =
      type === "ROOM" ? "Guest Rooms" : type === "COUNTER" ? "Counter Service" : "Main Dining";
  }

  return {
    numberHeading,
    tableName: nameStr,
    tamilHeading,
    type,
  };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image from ${url}`));
    img.src = url;
  });
}

async function imageToDataUrl(url: string): Promise<string | null> {
  try {
    const img = await loadImage(url);
    const c = document.createElement("canvas");
    c.width = img.naturalWidth || img.width || 128;
    c.height = img.naturalHeight || img.height || 128;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return c.toDataURL("image/png");
  } catch {
    return null;
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number | { tl: number; tr: number; br: number; bl: number }
) {
  const r =
    typeof radius === "number" ? { tl: radius, tr: radius, br: radius, bl: radius } : radius;
  ctx.beginPath();
  ctx.moveTo(x + r.tl, y);
  ctx.lineTo(x + w - r.tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r.tr);
  ctx.lineTo(x + w, y + h - r.br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r.br, y + h);
  ctx.lineTo(x + r.bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r.bl);
  ctx.lineTo(x, y + r.tl);
  ctx.quadraticCurveTo(x, y, x + r.tl, y);
  ctx.closePath();
}

export function resolveStandeeTheme(
  templateKey?: StandeeTemplateKey,
  brandColor?: string
): StandeeTemplateConfig {
  const base = STANDEE_TEMPLATES[templateKey || "restaurant"] || STANDEE_TEMPLATES.restaurant;
  if (base.key === "custom" && brandColor) {
    return { ...base, accentHex: brandColor };
  }
  return base;
}

/**
 * Generates an HTML5 Canvas containing the high-resolution, print-ready branded Standee Card
 * using the selected 12-category hospitality template, dynamic QR code, and ServeMyFood footer.
 */
export async function renderStandeeCardCanvas(
  options: StandeeCardOptions
): Promise<HTMLCanvasElement> {
  const dims = STANDEE_PRINT_DIMENSIONS[options.printSize || "4x6"];
  const width = options.cardWidth || dims.width;
  const height = options.cardHeight || dims.height;
  const theme = resolveStandeeTheme(options.templateKey, options.brandColor);
  const businessName = options.businessName || "ServeMyFood Venue";
  const isBilingual = options.language === "EN_TA";
  const instruction = (options.customInstruction || "").trim() || theme.defaultInstruction;
  const resolvedLogo = resolveStandeeLogoUrl(options.logoUrl);

  const identity = resolveTableIdentity(options);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not acquire 2D canvas context");

  const scaleX = width / 800;
  const scaleY = height / 1200;
  ctx.scale(scaleX, scaleY);

  const W = 800;
  const H = 1200;

  // 1. Background
  ctx.fillStyle = theme.bgHex;
  ctx.fillRect(0, 0, W, H);

  // 2. Outer Card Frame with Rounded Corners
  ctx.save();
  roundRect(ctx, 16, 16, W - 32, H - 32, 30);
  ctx.fillStyle = theme.cardBgHex;
  ctx.fill();
  ctx.strokeStyle = theme.borderHex;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.clip();

  // 3. Top Accent Bar
  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(16, 16, W - 32, 26);
  ctx.restore();

  // 4. Header: Logo or Monogram Badge
  const logoShape: LogoShape = options.logoShape || "original";
  const rawLogoPx = Number(options.logoSizePx);
  const clampedLogoPx = Number.isFinite(rawLogoPx)
    ? Math.min(140, Math.max(40, Math.round(rawLogoPx)))
    : 88;
  // Map UI slider (40..140) to crisp canvas height/box (64..148)
  const logoBoxSize = Math.round(clampedLogoPx * 1.05);

  let logoImg: HTMLImageElement | null = null;
  if (resolvedLogo) {
    try {
      logoImg = await loadImage(resolvedLogo);
    } catch {
      logoImg = null;
    }
  }

  const badgeY = 58;
  let headerBottomY = badgeY + logoBoxSize;
  if (logoImg) {
    const aspect = logoImg.width / Math.max(1, logoImg.height);
    if (logoShape === "original") {
      // Natural uncropped logo — fit cleanly inside box with generous width for wide logos
      const maxH = logoBoxSize;
      const maxW = Math.min(W - 140, Math.round(logoBoxSize * 2.6));
      let drawH = maxH;
      let drawW = drawH * aspect;
      if (drawW > maxW) {
        drawW = maxW;
        drawH = drawW / aspect;
      }
      ctx.save();
      ctx.drawImage(logoImg, (W - drawW) / 2, badgeY + (maxH - drawH) / 2, drawW, drawH);
      ctx.restore();
      headerBottomY = badgeY + maxH;
    } else {
      ctx.save();
      if (logoShape === "circle") {
        ctx.beginPath();
        ctx.arc(W / 2, badgeY + logoBoxSize / 2, logoBoxSize / 2, 0, Math.PI * 2);
      } else {
        roundRect(ctx, (W - logoBoxSize) / 2, badgeY, logoBoxSize, logoBoxSize, Math.round(logoBoxSize * 0.2));
      }
      ctx.fillStyle = "#FFFFFF";
      ctx.shadowColor = "rgba(0,0,0,0.08)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.fill();
      ctx.strokeStyle = theme.accentHex;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.clip();

      const pad = Math.round(logoBoxSize * 0.14);
      const inner = Math.max(16, logoBoxSize - pad);
      let drawW = inner;
      let drawH = inner / aspect;
      if (drawH > inner) {
        drawH = inner;
        drawW = drawH * aspect;
      }
      ctx.drawImage(logoImg, (W - drawW) / 2, badgeY + (logoBoxSize - drawH) / 2, drawW, drawH);
      ctx.restore();
      headerBottomY = badgeY + logoBoxSize;
    }
  } else {
    const badgeSize = Math.min(104, Math.max(68, Math.round(logoBoxSize * 0.88)));
    const badgeX = (W - badgeSize) / 2;
    ctx.save();
    roundRect(
      ctx,
      badgeX,
      badgeY,
      badgeSize,
      badgeSize,
      logoShape === "circle" ? badgeSize / 2 : 20
    );
    ctx.fillStyle = theme.accentHex;
    ctx.fill();
    const initials =
      businessName
        .split(" ")
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "SM";
    const contrastInfo = evaluateBrandColor(theme.accentHex);
    ctx.fillStyle = contrastInfo.recommendedTextHex;
    ctx.font = `900 ${Math.round(badgeSize * 0.38)}px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials, W / 2, badgeY + badgeSize / 2 + 1);
    ctx.restore();
    headerBottomY = badgeY + badgeSize;
  }

  // 5. Business Name + Category Subtitle
  const nameY = headerBottomY + 32;
  ctx.save();
  ctx.fillStyle = theme.titleHex;
  ctx.font = "900 36px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(businessName.toUpperCase(), W / 2, nameY);

  ctx.fillStyle = theme.accentHex;
  ctx.font = "800 17px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(theme.categoryBadge, W / 2, nameY + 32);

  // 6. Section / Table Name Pill Badge
  const tableNameText = `${identity.tableName.toUpperCase()}`;
  ctx.font = "bold 19px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  const nameWidth = ctx.measureText(tableNameText).width;
  const pillWidth = Math.min(W - 100, Math.max(196, nameWidth + 52));
  const pillHeight = 38;
  const pillX = (W - pillWidth) / 2;
  const pillY = nameY + 52;

  roundRect(ctx, pillX, pillY, pillWidth, pillHeight, 19);
  ctx.fillStyle = theme.pillBgHex;
  ctx.fill();
  ctx.fillStyle = theme.pillTextHex;
  ctx.fillText(tableNameText, W / 2, pillY + pillHeight / 2);

  // 7. Prominent Table / Room / Counter Number Heading
  const headingY = pillY + pillHeight + 34;
  ctx.fillStyle = theme.titleHex;
  ctx.font = "900 40px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText(identity.numberHeading, W / 2, headingY);

  if (isBilingual) {
    ctx.fillStyle = theme.subtitleHex;
    ctx.font = "bold 19px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(identity.tamilHeading, W / 2, headingY + 32);
  }
  ctx.restore();

  // 8. Pure White QR Code Frame Container (balanced around larger text)
  const wifiName = (options.wifiName || "").trim();
  const wifiPassword = (options.wifiPassword || "").trim();
  const hasWifi = Boolean(wifiName);
  const footerTopY = H - 108;
  const qrFrameY = headingY + (isBilingual ? 54 : 36);
  const bottomContentNeeded = hasWifi ? 240 : 200;
  const availableForQr = footerTopY - qrFrameY - bottomContentNeeded;
  const qrFrameSize = Math.min(500, Math.max(360, availableForQr));
  const qrFrameX = (W - qrFrameSize) / 2;

  ctx.save();
  roundRect(ctx, qrFrameX, qrFrameY, qrFrameSize, qrFrameSize, 26);
  ctx.fillStyle = "#FFFFFF";
  ctx.shadowColor = "rgba(15, 23, 42, 0.10)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fill();
  ctx.strokeStyle = theme.accentHex;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.restore();

  // 9. Dynamic QR Code (quiet-zone margin = 2, error correction H for center logo)
  const qrSize = qrFrameSize - 44;
  const qrOffscreen = document.createElement("canvas");
  await QRCode.toCanvas(qrOffscreen, options.publicUrl, {
    width: qrSize,
    margin: 2,
    errorCorrectionLevel: "H",
    color: {
      dark: theme.qrDarkHex,
      light: "#FFFFFF",
    },
  });

  const qrDrawX = (W - qrSize) / 2;
  const qrDrawY = qrFrameY + (qrFrameSize - qrSize) / 2;
  ctx.drawImage(qrOffscreen, qrDrawX, qrDrawY, qrSize, qrSize);

  // Center restaurant logo inside QR — clean borderless white cutout (no circle/orange ring)
  if (logoImg) {
    const centerSize = Math.floor(qrSize * 0.2);
    const cx = W / 2;
    const cy = qrDrawY + qrSize / 2;
    const pad = 6;
    const aspect = logoImg.width / Math.max(1, logoImg.height);
    let dW = centerSize;
    let dH = centerSize / aspect;
    if (dH > centerSize) {
      dH = centerSize;
      dW = dH * aspect;
    }
    ctx.save();
    ctx.fillStyle = "#FFFFFF";
    roundRect(
      ctx,
      cx - dW / 2 - pad,
      cy - dH / 2 - pad,
      dW + pad * 2,
      dH + pad * 2,
      10
    );
    ctx.fill();
    ctx.drawImage(logoImg, cx - dW / 2, cy - dH / 2, dW, dH);
    ctx.restore();
  }

  // 10. Category-Specific Scanning Instruction + 3-Step Pill Strip + Optional Wi-Fi
  const remainingTop = qrFrameY + qrFrameSize;
  const remainingMid = remainingTop + (footerTopY - remainingTop) / 2;
  const ctaBaseY = hasWifi ? remainingMid - 54 : remainingMid - 36;
  ctx.save();
  ctx.fillStyle = theme.titleHex;
  ctx.font = "900 38px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(instruction, W / 2, ctaBaseY);

  if (isBilingual) {
    ctx.fillStyle = theme.subtitleHex;
    ctx.font = "bold 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(theme.defaultInstructionTa, W / 2, ctaBaseY + 42);
  } else {
    ctx.fillStyle = theme.subtitleHex;
    ctx.font = "600 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText("Point your phone camera at the QR code", W / 2, ctaBaseY + 42);
  }

  // 3-step visual strip
  const steps = ["1. Scan QR", "2. Browse & Order", "3. Enjoy Fresh Food"];
  const stripY = ctaBaseY + 76;
  const stripW = 228;
  const stripGap = 12;
  const totalStripW = steps.length * stripW + (steps.length - 1) * stripGap;
  const startStripX = (W - totalStripW) / 2;
  ctx.font = "700 20px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  steps.forEach((stepLabel, idx) => {
    const sx = startStripX + idx * (stripW + stripGap);
    roundRect(ctx, sx, stripY, stripW, 44, 22);
    ctx.fillStyle = theme.pillBgHex;
    ctx.fill();
    ctx.fillStyle = theme.pillTextHex;
    ctx.fillText(stepLabel, sx + stripW / 2, stripY + 22);
  });

  if (hasWifi) {
    const wifiText = wifiPassword
      ? `Free Wi-Fi: ${wifiName}  •  Password: ${wifiPassword}`
      : `Free Wi-Fi: ${wifiName}`;
    ctx.fillStyle = theme.subtitleHex;
    ctx.font = "700 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(wifiText, W / 2, stripY + 70);
  }
  ctx.restore();

  // 11. Official Branded Footer ("Powered by ServeMyFood" + "A Product of Fusion Engine Technology")
  ctx.save();
  roundRect(ctx, 16, H - 108, W - 32, 92, { tl: 0, tr: 0, br: 30, bl: 30 });
  ctx.fillStyle = theme.footerBgHex;
  ctx.fill();

  ctx.fillStyle = theme.footerTextHex;
  ctx.font = "800 20px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Powered by ServeMyFood", W / 2, H - 72);

  ctx.globalAlpha = 0.85;
  ctx.font = "600 15px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  ctx.fillText("A Product of Fusion Engine Technology", W / 2, H - 42);
  ctx.restore();

  return canvas;
}

/**
 * Downloads the branded standee card as a high-resolution PNG file.
 */
export async function downloadStandeeCardPNG(
  options: StandeeCardOptions,
  filename?: string
): Promise<void> {
  const canvas = await renderStandeeCardCanvas(options);
  const identity = resolveTableIdentity(options);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeName = (filename || `standee-${identity.numberHeading}-${identity.tableName}`)
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .toLowerCase();
      link.href = url;
      link.download = `${safeName}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      resolve();
    }, "image/png");
  });
}

/**
 * Downloads a standalone branded Standee Card in SVG format (with embedded logo & theme).
 */
export async function downloadStandeeCardSVG(
  options: StandeeCardOptions,
  filename?: string
): Promise<void> {
  const dims = STANDEE_PRINT_DIMENSIONS[options.printSize || "4x6"];
  const width = options.cardWidth || dims.width;
  const height = options.cardHeight || dims.height;
  const theme = resolveStandeeTheme(options.templateKey, options.brandColor);
  const businessName = options.businessName || "ServeMyFood Venue";
  const isBilingual = options.language === "EN_TA";
  const instruction = (options.customInstruction || "").trim() || theme.defaultInstruction;
  const resolvedLogo = resolveStandeeLogoUrl(options.logoUrl);
  const logoDataUrl = resolvedLogo ? await imageToDataUrl(resolvedLogo) : null;

  const identity = resolveTableIdentity(options);

  const qrDataUrl = await QRCode.toDataURL(options.publicUrl, {
    width: 432,
    margin: 2,
    errorCorrectionLevel: "H",
    color: {
      dark: theme.qrDarkHex,
      light: "#FFFFFF",
    },
  });

  const qrFrameY = isBilingual ? 344 : 330;
  const ctaBaseY = qrFrameY + 488 + 44;

  const logoShape: LogoShape = options.logoShape || "original";
  const logoSvgBlock = logoDataUrl
    ? logoShape === "circle"
      ? `<circle cx="400" cy="109" r="45" fill="#FFFFFF" stroke="${theme.accentHex}" stroke-width="3" />
         <image x="364" y="73" width="72" height="72" href="${logoDataUrl}" preserveAspectRatio="xMidYMid meet" />`
      : logoShape === "rounded"
        ? `<rect x="355" y="64" width="90" height="90" rx="18" fill="#FFFFFF" stroke="${theme.accentHex}" stroke-width="3" />
           <image x="364" y="73" width="72" height="72" href="${logoDataUrl}" preserveAspectRatio="xMidYMid meet" />`
        : `<image x="310" y="60" width="180" height="96" href="${logoDataUrl}" preserveAspectRatio="xMidYMid meet" />`
    : `<rect x="360" y="64" width="80" height="80" rx="${logoShape === "circle" ? 40 : 20}" fill="${theme.accentHex}" />
       <text x="400" y="114" font-family="sans-serif" font-weight="900" font-size="32" fill="#FFFFFF" text-anchor="middle">${escapeXml(businessName.slice(0, 2).toUpperCase())}</text>`;

  const svgContent = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 800 1200">
  <rect x="0" y="0" width="800" height="1200" fill="${theme.bgHex}" />
  <rect x="16" y="16" width="768" height="1168" rx="30" fill="${theme.cardBgHex}" stroke="${theme.borderHex}" stroke-width="3" />
  <rect x="16" y="16" width="768" height="26" fill="${theme.accentHex}" />

  ${logoSvgBlock}

  <text x="400" y="184" font-family="sans-serif" font-weight="900" font-size="28" fill="${theme.titleHex}" text-anchor="middle">${escapeXml(businessName.toUpperCase())}</text>
  <text x="400" y="212" font-family="sans-serif" font-weight="800" font-size="13" fill="${theme.accentHex}" text-anchor="middle">${escapeXml(theme.categoryBadge)}</text>

  <rect x="260" y="232" width="280" height="28" rx="14" fill="${theme.pillBgHex}" />
  <text x="400" y="250" font-family="sans-serif" font-weight="700" font-size="13" fill="${theme.pillTextHex}" text-anchor="middle">${escapeXml(identity.tableName.toUpperCase())}</text>

  <text x="400" y="294" font-family="sans-serif" font-weight="900" font-size="34" fill="${theme.titleHex}" text-anchor="middle">${escapeXml(identity.numberHeading)}</text>
  ${isBilingual ? `<text x="400" y="322" font-family="sans-serif" font-weight="700" font-size="15" fill="${theme.subtitleHex}" text-anchor="middle">${escapeXml(identity.tamilHeading)}</text>` : ""}

  <rect x="156" y="${qrFrameY}" width="488" height="488" rx="24" fill="#FFFFFF" stroke="${theme.accentHex}" stroke-width="3" />
  <image x="184" y="${qrFrameY + 28}" width="432" height="432" href="${qrDataUrl}" />

  <text x="400" y="${ctaBaseY}" font-family="sans-serif" font-weight="900" font-size="26" fill="${theme.titleHex}" text-anchor="middle">${escapeXml(instruction)}</text>
  ${
    isBilingual
      ? `<text x="400" y="${ctaBaseY + 34}" font-family="sans-serif" font-weight="700" font-size="17" fill="${theme.subtitleHex}" text-anchor="middle">${escapeXml(theme.defaultInstructionTa)}</text>`
      : `<text x="400" y="${ctaBaseY + 34}" font-family="sans-serif" font-weight="500" font-size="15" fill="${theme.subtitleHex}" text-anchor="middle">Point your phone camera at the QR code</text>`
  }

  <rect x="16" y="1096" width="768" height="88" rx="0" fill="${theme.footerBgHex}" />
  <text x="400" y="1130" font-family="sans-serif" font-weight="800" font-size="16" fill="${theme.footerTextHex}" text-anchor="middle">Powered by ServeMyFood</text>
  <text x="400" y="1156" font-family="sans-serif" font-weight="600" font-size="12" fill="${theme.footerTextHex}" fill-opacity="0.82" text-anchor="middle">A Product of Fusion Engine Technology</text>
</svg>`;

  const blob = new Blob([svgContent], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeName = (filename || `standee-${identity.numberHeading}-${identity.tableName}`)
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .toLowerCase();
  link.href = url;
  link.download = `${safeName}.svg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function escapeXml(unsafe: string): string {
  return unsafe.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case "'":
        return "&apos;";
      case '"':
        return "&quot;";
      default:
        return c;
    }
  });
}
