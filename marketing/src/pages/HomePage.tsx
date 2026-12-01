import React, { useEffect, useRef, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  ChevronDown,
  Coffee,
  IndianRupee,
  Laptop,
  MessageCircle,
  Pause,
  Play,
  Printer,
  QrCode,
  Smartphone,
  Tv,
  UtensilsCrossed,
} from "lucide-react";
import { SITE_CONFIG, getWhatsAppHref, hasTodoValue } from "../../content/site";
import { DemoForm } from "../components/DemoForm";
import type { Lang } from "../routes";

interface HomePageProps {
  lang?: Lang;
}

const FLOW_STEPS = {
  en: [
    {
      num: "1",
      title: "Take orders",
      desc: "Customers scan a table or counter QR, or waiters tap dishes on any phone.",
      Icon: QrCode,
    },
    {
      num: "2",
      title: "Kitchen alert",
      desc: "Orders reach the kitchen screen instantly with a clear bell chime.",
      Icon: BellRing,
    },
    {
      num: "3",
      title: "Token TV & serve",
      desc: "Tap Ready to call out the token on your wall TV or notify waiters.",
      Icon: Tv,
    },
    {
      num: "4",
      title: "Bill & daily sales",
      desc: "Print GST or Bill of Supply, accept Cash/UPI, and track today's total.",
      Icon: IndianRupee,
    },
  ],
  ta: [
    {
      num: "1",
      title: "ஆர்டர் எடுங்கள்",
      desc: "வாடிக்கையாளர் QR ஸ்கேன் செய்யலாம் அல்லது பணியாளர் போனில் ஆர்டர் எடுக்கலாம்.",
      Icon: QrCode,
    },
    {
      num: "2",
      title: "சமையலறை ஒலி",
      desc: "புதிய ஆர்டர்கள் ஒலி அறிவிப்புடன் உடனே சமையலறை திரைக்குச் செல்லும்.",
      Icon: BellRing,
    },
    {
      num: "3",
      title: "டோக்கன் டிவி",
      desc: "உணவு தயாரானதும் டிவியில் டோக்கன் எண் ஒளிர்ந்து குரலில் அழைக்கும்.",
      Icon: Tv,
    },
    {
      num: "4",
      title: "பில் & விற்பனை",
      desc: "ரொக்கம் / UPI பில் முடித்து இன்றைய மொத்த விற்பனையை உடனே பாருங்கள்.",
      Icon: IndianRupee,
    },
  ],
} as const;

const VIDEO_SHOWCASE = {
  en: [
    {
      id: "teashop",
      label: "Tea Shop & Counter",
      badge: "Fast Counter + Tokens",
      title: "Speed through morning & evening rush without shouting",
      desc: "Take counter orders in 2 taps, issue a token number, and let the Token TV call customers when tea and snacks are ready.",
      points: [
        "1-tap counter billing with automatic token numbers",
        "Wall Token TV calls out Ready numbers in Tamil & English",
        "Track daily Cash & UPI totals from your phone",
      ],
      mp4: "/video/teashop-demo.mp4",
      webm: "/video/teashop-demo.webm",
      poster: "/video/teashop-poster.webp",
      Icon: Coffee,
    },
    {
      id: "restaurant",
      label: "Cafe & Restaurant",
      badge: "Table QR + Kitchen Sync",
      title: "Table QR menus, waiter phones, and live kitchen screen",
      desc: "Guests scan the table QR to browse photos and order, or waiters take orders on their phones—synced live to the kitchen.",
      points: [
        "Branded table QR standees with your restaurant logo",
        "Instant kitchen display with 1-tap Sold Out control",
        "Clean 80mm bills with optional GST or Bill of Supply",
      ],
      mp4: "/video/restaurant-demo.mp4",
      webm: "/video/restaurant-demo.webm",
      poster: "/video/restaurant-poster.webp",
      Icon: UtensilsCrossed,
    },
    {
      id: "tokentv",
      label: "Live Token TV",
      badge: "Zero-Crowding Pickup",
      title: "Turn any wall TV into a smart Token & Menu board",
      desc: "Open one link on any Smart TV or Fire Stick. Show Ready & Preparing tokens, scrolling food specials, and a Scan-to-Order QR.",
      points: [
        "Works on any Smart TV, Fire Stick, or HDMI display",
        "Auto-scrolling menu showcase boosts snack add-ons",
        "Built-in Scan Me QR lets waiting customers skip the line",
      ],
      mp4: "/video/token-tv-clip-h.mp4",
      webm: "/video/token-tv-clip-h.webm",
      poster: "/video/token-tv-poster.webp",
      Icon: Tv,
    },
  ],
  ta: [
    {
      id: "teashop",
      label: "தேநீர்க் கடை & கவுண்டர்",
      badge: "விரைவான டோக்கன் பில்லிங்",
      title: "கூட்ட நெரிசலிலும் எளிதாக கவுண்டர் ஆர்டர் & டோக்கன் அழைப்பு",
      desc: "கவுண்டரில் விரைவாக ஆர்டர் எடுத்து டோக்கன் வழங்கி, உணவு தயாரானதும் டோக்கன் டிவி மூலம் வாடிக்கையாளரை அழையுங்கள்.",
      points: [
        "தானியங்கி டோக்கன் எண்ணுடன் விரைவான கவுண்டர் பில்லிங்",
        "தமிழ் & ஆங்கிலத்தில் டிவி டோக்கன் ஒலி அழைப்பு",
        "இன்றைய ரொக்கம் மற்றும் UPI விற்பனை உடனடி கணக்கு",
      ],
      mp4: "/video/teashop-demo.mp4",
      webm: "/video/teashop-demo.webm",
      poster: "/video/teashop-poster.webp",
      Icon: Coffee,
    },
    {
      id: "restaurant",
      label: "கஃபே & உணவகம்",
      badge: "டேபிள் QR + சமையலறை திரை",
      title: "டேபிள் QR மெனு, பணியாளர் போன் ஆர்டர் மற்றும் சமையலறை திரை",
      desc: "வாடிக்கையாளர்கள் மேசையில் உள்ள QR-ஐ ஸ்கேன் செய்து ஆர்டர் செய்யலாம்; உடனே சமையலறை திரையில் ஒலி அறிவிப்புடன் தோன்றும்.",
      points: [
        "உங்கள் லோகோவுடன் கூடிய அழகான டேபிள் QR ஸ்டாண்டீ",
        "ஒரே தட்டில் தீர்ந்துவிட்ட உணவுகளை மறைக்கும் வசதி",
        "GST அல்லது எளிய ரசீது (Bill of Supply) பிரிண்ட் வசதி",
      ],
      mp4: "/video/restaurant-demo.mp4",
      webm: "/video/restaurant-demo.webm",
      poster: "/video/restaurant-poster.webp",
      Icon: UtensilsCrossed,
    },
    {
      id: "tokentv",
      label: "லைவ் டோக்கன் டிவி",
      badge: "டிவி டோக்கன் & மெனு திரை",
      title: "எந்த டிவியையும் ஸ்மார்ட் டோக்கன் & மெனு திரையாக மாற்றுங்கள்",
      desc: "Smart TV அல்லது Fire Stick-இல் ஒரே லிங்கைத் திறந்தால் போதும்—தயாரான டோக்கன்கள், இன்றைய உணவுகள் மற்றும் Scan QR தோன்றும்.",
      points: [
        "Smart TV, Fire Stick அல்லது HDMI டிவியில் எளிதாக இயங்கும்",
        "கீழே ஓடும் உணவுப் படங்கள் கூடுதல் ஆர்டர்களை அதிகரிக்கும்",
        "வரிசையில் நிற்காமல் QR ஸ்கேன் செய்து ஆர்டர் செய்யலாம்",
      ],
      mp4: "/video/token-tv-clip-h.mp4",
      webm: "/video/token-tv-clip-h.webm",
      poster: "/video/token-tv-poster.webp",
      Icon: Tv,
    },
  ],
} as const;

const DEVICES = {
  en: [
    { label: "Any Android Phone", sub: "For waiters & owners", Icon: Smartphone },
    { label: "Tablet or Laptop", sub: "For cashier & kitchen", Icon: Laptop },
    { label: "Any Wall TV", sub: "Smart TV or Fire Stick", Icon: Tv },
    { label: "80mm Thermal Printer", sub: "Bluetooth or USB", Icon: Printer },
  ],
  ta: [
    { label: "எந்த Android போனும்", sub: "பணியாளர் & உரிமையாளருக்கு", Icon: Smartphone },
    { label: "டேப்லெட் / லேப்டாப்", sub: "கேஷியர் & சமையலறைக்கு", Icon: Laptop },
    { label: "எந்த சுவர் டிவியும்", sub: "Smart TV / Fire Stick", Icon: Tv },
    { label: "80mm தெர்மல் பிரிண்டர்", sub: "Bluetooth / USB", Icon: Printer },
  ],
} as const;

const FAQ_ITEMS = {
  en: [
    {
      q: "Do I need to buy special billing machines?",
      a: "No. ServeMyFood runs in a web browser on any Android phone, tablet, laptop, or Smart TV you already own.",
    },
    {
      q: "Does it work on normal 4G mobile data?",
      a: "Yes. It is lightweight and works smoothly on shop Wi-Fi or regular 4G mobile data.",
    },
    {
      q: "Can my staff and customers use it in Tamil?",
      a: "Yes. Every screen, menu item, and Token TV voice announcement works in both Tamil and English.",
    },
    {
      q: "Does it support both GST and non-GST shops?",
      a: "Yes. Turn GST ON in Settings to print Tax Invoices with GSTIN, CGST & SGST, or leave it OFF for a clean Bill of Supply.",
    },
  ],
  ta: [
    {
      q: "தனி பில்லிங் மெஷின் வாங்க வேண்டுமா?",
      a: "தேவையில்லை. உங்களிடம் உள்ள Android போன், டேப்லெட், லேப்டாப் அல்லது Smart TV-யிலேயே இயங்கும்.",
    },
    {
      q: "சாதாரண 4G இணைப்பில் இயங்குமா?",
      a: "ஆம். கடை Wi-Fi அல்லது சாதாரண 4G மொபைல் டேட்டாவில் வேகமாக இயங்கும்.",
    },
    {
      q: "பணியாளர்கள் தமிழில் பயன்படுத்தலாமா?",
      a: "ஆம். அனைத்து திரைகளும் உணவுப் பெயர்களும் தமிழ் மற்றும் ஆங்கிலத்தில் இயங்கும்.",
    },
    {
      q: "GST இல்லாத கடைகளும் பயன்படுத்தலாமா?",
      a: "ஆம். GST தேவைப்பட்டால் Settings-இல் ON செய்யலாம்; இல்லையென்றால் எளிய Bill of Supply ரசீது கிடைக்கும்.",
    },
  ],
} as const;

export const HomePage: React.FC<HomePageProps> = ({ lang = "en" }) => {
  const isTa = lang === "ta";
  const flowSteps = FLOW_STEPS[lang];
  const videos = VIDEO_SHOWCASE[lang];
  const devices = DEVICES[lang];
  const faqItems = FAQ_ITEMS[lang];

  const [activeVideoIdx, setActiveVideoIdx] = useState(0);
  const [showcasePlaying, setShowcasePlaying] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [mounted, setMounted] = useState(false);

  const heroVideoRef = useRef<HTMLVideoElement | null>(null);
  const heroWrapRef = useRef<HTMLDivElement | null>(null);
  const showcaseVideoRef = useRef<HTMLVideoElement | null>(null);

  const activeVideo = videos[activeVideoIdx];

  useEffect(() => {
    setMounted(true);
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const v = heroVideoRef.current;
    if (!v || !mounted || reducedMotion) return;
    if (heroPaused) {
      v.pause();
    } else {
      v.play().catch(() => {});
    }
  }, [heroPaused, mounted, reducedMotion]);

  useEffect(() => {
    const el = heroWrapRef.current;
    const v = heroVideoRef.current;
    if (!el || !v || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) {
          v.pause();
        } else if (!heroPaused && !reducedMotion) {
          v.play().catch(() => {});
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [heroPaused, reducedMotion]);

  useEffect(() => {
    const v = showcaseVideoRef.current;
    if (!v || !showcasePlaying) return;
    v.load();
    v.play().catch(() => {});
  }, [activeVideoIdx, showcasePlaying]);

  const handleSelectVideo = (idx: number) => {
    setActiveVideoIdx(idx);
    setShowcasePlaying(true);
  };

  const whatsappHref = getWhatsAppHref(
    "Hi ServeMyFood team, I would like a quick demo for my restaurant."
  );

  return (
    <div>
      {/* 1. HERO SECTION (with Video 1: Overview) */}
      <section
        className="relative bg-[#0B1F3B] py-10 sm:py-14 lg:py-16 overflow-x-hidden"
        style={{
          backgroundImage:
            "radial-gradient(circle at 75% 45%, rgba(255, 106, 0, 0.14), transparent 55%), radial-gradient(rgba(255, 255, 255, 0.06) 1px, transparent 1px)",
          backgroundSize: "100% 100%, 24px 24px",
        }}
      >
        <div className="relative z-10 mx-auto w-full max-w-[1200px] px-4 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          <div className="lg:col-span-5 space-y-5 text-left">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-[#FFB37A]">
              {isTa
                ? "தேநீர்க் கடை · கஃபே · உணவகம் · ஹோட்டல்"
                : "Tea Shops · Cafes · Restaurants · Hotels"}
            </span>

            {isTa ? (
              <h1 className="font-display font-bold text-[clamp(26px,3.2vw,42px)] leading-[1.24] text-white">
                ஆர்டர் எடுங்கள். சமையலறையை இயக்குங்கள். பணம் பெறுங்கள். இன்றைய விற்பனையைப்
                பாருங்கள்.
              </h1>
            ) : (
              <h1 className="font-display font-bold text-[clamp(30px,3.6vw,48px)] leading-[1.1] text-white">
                <span className="block">Take orders.</span>
                <span className="block">Run the kitchen.</span>
                <span className="block text-[#FF8A33]">Get paid faster.</span>
              </h1>
            )}

            <p className="text-[16px] sm:text-[18px] leading-[1.6] text-white/85 max-w-[40ch]">
              {isTa
                ? "QR ஆர்டர், சமையலறை திரை, டோக்கன் டிவி மற்றும் பில்லிங்—அனைத்தும் ஒரே எளிய ஆப்பில். போன், டேப்லெட் அல்லது டிவியில் இயங்கும்."
                : "QR ordering, kitchen display, Token TV, and billing in one simple system. Works on any phone, tablet, laptop, or TV."}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="#book-demo"
                className="inline-flex items-center justify-center min-h-[50px] px-6 rounded-[12px] bg-[#FF6A00] text-[15px] font-bold text-[#0B1F3B] hover:bg-[#e86000] transition-colors shadow-lg shadow-orange-500/20"
              >
                {isTa ? "இலவச டெமோ பதிவு" : "Book a free demo"}
              </a>
              <a
                href="#videos"
                className="inline-flex items-center justify-center gap-2 min-h-[50px] px-5 rounded-[12px] border border-white/35 bg-white/5 text-[15px] font-semibold text-white hover:bg-white/15 transition-colors"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>{isTa ? "அனைத்து வீடியோக்களும்" : "Watch all videos"}</span>
              </a>
            </div>
          </div>

          <div ref={heroWrapRef} className="lg:col-span-7 space-y-2.5">
            <div className="relative overflow-hidden rounded-[20px] border border-white/15 bg-[#0B1F3B] shadow-[0_24px_60px_-15px_rgba(0,0,0,0.6)] aspect-video">
              <img
                src="/video/hero-demo.webp"
                alt="ServeMyFood complete workflow overview"
                width={1280}
                height={720}
                className="absolute inset-0 h-full w-full object-cover"
              />
              {!reducedMotion && (
                <video
                  ref={heroVideoRef}
                  muted
                  playsInline
                  loop
                  preload="metadata"
                  poster="/video/hero-demo.webp"
                  className="relative h-full w-full object-cover"
                >
                  {mounted && (
                    <>
                      <source src="/video/hero-demo.webm" type="video/webm" />
                      <source src="/video/hero-demo.mp4" type="video/mp4" />
                    </>
                  )}
                </video>
              )}

              {!reducedMotion && (
                <button
                  type="button"
                  onClick={() => setHeroPaused((p) => !p)}
                  aria-label={heroPaused ? "Play overview video" : "Pause overview video"}
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#0B1F3B]/85 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur border border-white/20 hover:bg-[#0B1F3B]"
                >
                  {heroPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  <span>{heroPaused ? (isTa ? "இயக்கு" : "Play") : isTa ? "நிறுத்து" : "Pause"}</span>
                </button>
              )}
            </div>
            <p className="text-center text-xs font-medium text-white/65">
              {isTa
                ? "15 வினாடி அறிமுகம்: ஆர்டர் → சமையலறை → டோக்கன் டிவி → விற்பனை கணக்கு"
                : "15-second overview: Order → Kitchen → Token TV → Daily Sales"}
            </p>
          </div>
        </div>
      </section>

      {/* 2. HOW IT WORKS IN 4 SIMPLE STEPS */}
      <section id="how-it-works" className="py-14 sm:py-16 bg-white">
        <div className="mx-auto max-w-[1160px] px-4 sm:px-8 space-y-9">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3B]">
              {isTa ? "4 எளிய படிகளில் முழு உணவகமும்" : "How it works in 4 simple steps"}
            </h2>
            <p className="text-[15px] sm:text-[16px] text-slate-600">
              {isTa
                ? "எந்தப் பயிற்சியும் தேவையில்லை. உங்கள் பணியாளர்கள் 5 நிமிடத்தில் கற்றுக்கொள்வார்கள்."
                : "No complex training. Your staff can learn it in 5 minutes."}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {flowSteps.map(({ num, title, desc, Icon }) => (
              <div
                key={num}
                className="rounded-2xl border border-[#E6E1D8] bg-[#FFFBF7] p-5 space-y-3 hover:border-[#FF6A00]/50 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#FF6A00]/15 text-[#FF6A00]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#0B1F3B] text-xs font-bold text-white">
                    {num}
                  </span>
                </div>
                <h3 className="font-display text-lg font-bold text-[#0B1F3B]">{title}</h3>
                <p className="text-sm leading-relaxed text-slate-600">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. ALL 3 FEATURE VIDEOS IN ONE EASY THEATER */}
      <section id="videos" className="py-14 sm:py-18 bg-[#F8F6F2] border-y border-[#E6E1D8]">
        <div className="mx-auto max-w-[1160px] px-4 sm:px-8 space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="inline-block rounded-full bg-[#FF6A00]/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#C24E00]">
              {isTa ? "நேரடி விளக்க வீடியோக்கள்" : "Watch in Action"}
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3B]">
              {isTa ? "உங்கள் கடைக்கு ஏற்ற வீடியோவைப் பாருங்கள்" : "See how it works for your shop"}
            </h2>
            <p className="text-[15px] text-slate-600">
              {isTa
                ? "கீழே உள்ள ஒவ்வொரு பிரிவையும் தட்டி 15 வினாடி விளக்க வீடியோவைப் பாருங்கள்."
                : "Tap any tab below to watch a quick 15-second walkthrough."}
            </p>
          </div>

          {/* Interactive 3-Video Tabs */}
          <div
            role="tablist"
            aria-label="Product walkthrough videos"
            className="flex flex-wrap justify-center gap-2.5"
          >
            {videos.map((v, idx) => {
              const active = idx === activeVideoIdx;
              const TabIcon = v.Icon;
              return (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectVideo(idx)}
                  className={`inline-flex items-center gap-2 min-h-[48px] px-5 py-2.5 rounded-xl text-sm font-bold transition-all ${
                    active
                      ? "bg-[#0B1F3B] text-white shadow-md"
                      : "bg-white text-[#0B1F3B] border border-[#E6E1D8] hover:border-[#FF6A00]"
                  }`}
                >
                  <TabIcon className={`h-4 w-4 ${active ? "text-[#FF8A33]" : "text-[#FF6A00]"}`} />
                  <span>{v.label}</span>
                </button>
              );
            })}
          </div>

          {/* Main Video Theater + Plain-Language Highlights */}
          <div className="rounded-3xl border border-[#E6E1D8] bg-white p-4 sm:p-6 lg:p-7 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
            <div className="lg:col-span-7">
              <div className="relative overflow-hidden rounded-2xl border border-[#0B1F3B]/10 bg-[#0B1F3B] aspect-video shadow-md">
                <video
                  key={activeVideo.id}
                  ref={showcaseVideoRef}
                  className="h-full w-full object-cover"
                  poster={activeVideo.poster}
                  preload="none"
                  muted
                  loop
                  playsInline
                  controls={showcasePlaying}
                >
                  {showcasePlaying && (
                    <>
                      <source src={activeVideo.webm} type="video/webm" />
                      <source src={activeVideo.mp4} type="video/mp4" />
                    </>
                  )}
                </video>

                {!showcasePlaying && (
                  <button
                    type="button"
                    onClick={() => setShowcasePlaying(true)}
                    aria-label={`Play ${activeVideo.label} video`}
                    className="group absolute inset-0 flex flex-col items-center justify-center bg-[#0B1F3B]/35 hover:bg-[#0B1F3B]/25 transition-colors"
                  >
                    <span className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#FF6A00] text-[#0B1F3B] shadow-xl group-hover:scale-105 transition-transform">
                      <Play className="h-7 w-7 fill-current ml-0.5" />
                    </span>
                    <span className="mt-3 rounded-full bg-[#0B1F3B]/85 px-4 py-1.5 text-xs font-bold text-white backdrop-blur">
                      {isTa ? "15 வினாடி வீடியோவை இயக்கு" : "Play 15-sec video"}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-4">
              <span className="inline-block rounded-lg bg-[#FFF3E0] px-3 py-1 text-xs font-bold text-[#B84A00]">
                {activeVideo.badge}
              </span>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-[#0B1F3B] leading-snug">
                {activeVideo.title}
              </h3>
              <p className="text-[15px] leading-relaxed text-slate-600">{activeVideo.desc}</p>
              <ul className="space-y-2.5 pt-1">
                {activeVideo.points.map((pt, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-sm font-medium text-[#0B1F3B]">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* All 3 Video Preview Cards (Quick 1-Click Switcher) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {videos.map((v, idx) => {
              const active = idx === activeVideoIdx;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleSelectVideo(idx)}
                  className={`group text-left rounded-2xl overflow-hidden border transition-all bg-white ${
                    active
                      ? "border-[#FF6A00] ring-2 ring-[#FF6A00]/25 shadow-sm"
                      : "border-[#E6E1D8] hover:border-[#0B1F3B]/35"
                  }`}
                >
                  <div className="relative aspect-video bg-[#0B1F3B] overflow-hidden">
                    <img
                      src={v.poster}
                      alt={v.label}
                      width={640}
                      height={360}
                      loading="lazy"
                      className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1F3B]/70 via-transparent to-transparent flex items-end justify-between p-3">
                      <span className="text-xs font-bold text-white">{v.label}</span>
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FF6A00] text-[#0B1F3B]">
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. WORKS ON DEVICES YOU ALREADY OWN */}
      <section className="py-12 bg-white">
        <div className="mx-auto max-w-[1160px] px-4 sm:px-8 space-y-6">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-center text-[#0B1F3B]">
            {isTa
              ? "உங்களிடம் உள்ள சாதனங்களிலேயே இயங்கும் — புதிய மெஷின் தேவையில்லை"
              : "Works on devices you already own — no special machine needed"}
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {devices.map(({ label, sub, Icon }) => (
              <div
                key={label}
                className="flex items-center gap-3.5 rounded-2xl border border-[#E6E1D8] bg-[#FFFBF7] p-4"
              >
                <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B1F3B] text-white">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0B1F3B] truncate">{label}</p>
                  <p className="text-xs text-slate-600 truncate">{sub}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. SIMPLE FAQ */}
      <section id="faq" className="py-14 bg-[#F8F6F2] border-t border-[#E6E1D8]">
        <div className="mx-auto max-w-[820px] px-4 sm:px-8 space-y-6">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-center text-[#0B1F3B]">
            {isTa ? "அடிக்கடி கேட்கப்படும் கேள்விகள்" : "Common questions"}
          </h2>

          <div className="space-y-3">
            {faqItems.map((item, i) => {
              const isOpen = openFaq === i;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl border border-[#E6E1D8] bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : i)}
                    className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left text-[15px] sm:text-[16px] font-bold text-[#0B1F3B]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-[#FF6A00] transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-sm sm:text-[15px] leading-relaxed text-slate-600">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. BOOK A FREE DEMO */}
      <section id="book-demo" className="py-10 sm:py-12 bg-[#0B1F3B] text-white">
        <div className="mx-auto max-w-[1040px] px-4 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          <div className="lg:col-span-5 space-y-3.5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
              {isTa
                ? "உங்கள் கடைக்கு 10 நிமிட இலவச நேரடி டெமோ"
                : "Get a free 10-minute live demo for your shop"}
            </h2>
            <p className="text-[15px] leading-relaxed text-white/80">
              {isTa
                ? "உங்கள் மெனு, QR ஸ்டாண்டீ, சமையலறை திரை மற்றும் டோக்கன் டிவி எப்படி இயங்கும் என்பதை நேரடியாகக் காட்டுவோம்."
                : "We will show you QR ordering, kitchen alerts, Token TV, and billing live on your own phone."}
            </p>
            {!hasTodoValue(SITE_CONFIG.whatsappNumber) && (
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-emerald-500 text-sm font-bold text-[#0B1F3B] hover:bg-emerald-400 transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>{isTa ? "WhatsApp-இல் பேசுங்கள்" : "Chat on WhatsApp"}</span>
                </a>
                {SITE_CONFIG.contactPhone && (
                  <a
                    href={`tel:${SITE_CONFIG.contactPhone.replace(/\s+/g, "")}`}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-white/25 bg-white/10 text-sm font-semibold text-white hover:bg-white/15 transition-colors"
                  >
                    <span>{SITE_CONFIG.contactPhone}</span>
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 text-[#0B1F3B]">
            <DemoForm lang={lang} hideQuickLinks />
          </div>
        </div>
      </section>
    </div>
  );
};
