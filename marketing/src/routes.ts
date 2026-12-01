export type Lang = "en" | "ta";

export type PageId = "home" | "privacy" | "terms" | "404";

export interface RouteMeta {
  page: PageId;
  enPath: string;
  taPath: string;
  titleEn: string;
  titleTa: string;
  descEn: string;
  descTa: string;
}

export const ROUTES: RouteMeta[] = [
  {
    page: "home",
    enPath: "/",
    taPath: "/ta/",
    titleEn: "ServeMyFood — Take orders. Run the kitchen. Get paid. See today's sales.",
    titleTa: "ServeMyFood — ஆர்டர் எடுங்கள். சமையலறையை இயக்குங்கள். பணம் பெறுங்கள்.",
    descEn:
      "One simple system for tea shops, cafes, restaurants and hotels. Works on a phone, tablet, laptop or TV. In Tamil and English.",
    descTa:
      "தேநீர்க் கடை, கஃபே, உணவகம், ஹோட்டல் அனைத்திற்கும் ஒரே எளிய அமைப்பு. தமிழ் மற்றும் ஆங்கிலத்தில்.",
  },
  {
    page: "privacy",
    enPath: "/privacy/",
    taPath: "/ta/privacy/",
    titleEn: "Privacy Policy — ServeMyFood",
    titleTa: "தனியுரிமைக் கொள்கை — ServeMyFood",
    descEn: "How Fusion Engine Technology collects and handles demo request details.",
    descTa: "டெமோ கோரிக்கை விவரங்களை Fusion Engine Technology எவ்வாறு கையாள்கிறது.",
  },
  {
    page: "terms",
    enPath: "/terms/",
    taPath: "/ta/terms/",
    titleEn: "Terms of Use — ServeMyFood",
    titleTa: "பயன்பாட்டு விதிமுறைகள் — ServeMyFood",
    descEn: "Plain-language terms for using the ServeMyFood website and booking a demo.",
    descTa: "ServeMyFood இணையதளத்தை பயன்படுத்துவதற்கான எளிய விதிமுறைகள்.",
  },
];

export function parseRoute(pathname: string): { lang: Lang; page: PageId } {
  const clean = pathname.endsWith("/") ? pathname : `${pathname}/`;
  const isTa = clean === "/ta/" || clean.startsWith("/ta/");
  const lang: Lang = isTa ? "ta" : "en";
  const matched = ROUTES.find((r) => (isTa ? r.taPath === clean : r.enPath === clean));
  return { lang, page: matched ? matched.page : "404" };
}

export function getPagePath(page: PageId, lang: Lang): string {
  const route = ROUTES.find((r) => r.page === page);
  if (!route) return lang === "ta" ? "/ta/" : "/";
  return lang === "ta" ? route.taPath : route.enPath;
}

export function getRouteMeta(page: PageId): RouteMeta {
  return ROUTES.find((r) => r.page === page) ?? ROUTES[0];
}
