import React, { useEffect, useState } from "react";
import { Gamepad2, Newspaper, ChevronDown, ChevronUp, ExternalLink, RefreshCw } from "lucide-react";
import { publicQrApi, PublicNewsItem } from "../../api/publicQr";
import { CustomerLang } from "../../pages/public/publicQrStrings";
import { TicTacToeGame } from "./games/TicTacToeGame";
import { FoodMemoryGame } from "./games/FoodMemoryGame";
import { FoodTriviaGame } from "./games/FoodTriviaGame";

type HubTab = "games" | "news";
type GameKey = "tictactoe" | "memory" | "trivia";
type NewsCategory = "top" | "sports" | "tech" | "food";

interface CustomerWaitHubProps {
  lang: CustomerLang;
  isOrderReady: boolean;
}

export const CustomerWaitHub: React.FC<CustomerWaitHubProps> = ({ lang, isOrderReady }) => {
  const isTa = lang === "ta";
  const [expanded, setExpanded] = useState<boolean>(!isOrderReady);
  const [activeTab, setActiveTab] = useState<HubTab>("games");
  const [activeGame, setActiveGame] = useState<GameKey>("tictactoe");
  const [newsCategory, setNewsCategory] = useState<NewsCategory>("top");
  const [newsItems, setNewsItems] = useState<PublicNewsItem[]>([]);
  const [newsLoading, setNewsLoading] = useState<boolean>(false);
  const [newsFallback, setNewsFallback] = useState<boolean>(false);

  // Auto-collapse when food becomes READY so pickup code & READY banner stay front and center
  useEffect(() => {
    if (isOrderReady) {
      setExpanded(false);
    }
  }, [isOrderReady]);

  const loadNews = async (targetLang: CustomerLang, category: NewsCategory) => {
    setNewsLoading(true);
    try {
      const res = await publicQrApi.getNews(targetLang === "ta" ? "ta" : "en", category);
      setNewsItems(res.data?.items || []);
      setNewsFallback(Boolean(res.data?.is_fallback));
    } catch {
      setNewsItems([]);
      setNewsFallback(true);
    } finally {
      setNewsLoading(false);
    }
  };

  useEffect(() => {
    if (expanded && activeTab === "news") {
      loadNews(lang, newsCategory);
    }
  }, [expanded, activeTab, lang, newsCategory]);

  const categories: Array<{ key: NewsCategory; en: string; ta: string }> = [
    { key: "top", en: "Top", ta: "முக்கியம்" },
    { key: "sports", en: "Sports", ta: "விளையாட்டு" },
    { key: "tech", en: "Tech", ta: "தொழில்நுட்பம்" },
    { key: "food", en: "Food", ta: "உணவு" },
  ];

  const games: Array<{ key: GameKey; en: string; ta: string }> = [
    { key: "tictactoe", en: "Tic-Tac-Toe", ta: "டிக்-டாக்-டோ" },
    { key: "memory", en: "Food Match", ta: "உணவு இணை" },
    { key: "trivia", en: "Food Quiz", ta: "உணவு வினாடி வினா" },
  ];

  return (
    <section
      data-testid="customer-wait-hub"
      aria-label={isTa ? "காத்திருக்கும் நேர பொழுதுபோக்கு" : "While your food is being prepared"}
      className="print:hidden rounded-2xl border border-border bg-card shadow-sm overflow-hidden"
    >
      {/* Header / Collapse Toggle */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 bg-[#0B1F3B]/5 dark:bg-white/5 hover:bg-[#0B1F3B]/10 transition-colors text-left"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#FF6A00] text-[#0B1F3B] flex items-center justify-center shrink-0">
            <Gamepad2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-foreground truncate">
              {isTa ? "உணவு தயாராகும் வரை விளையாடுங்கள் & செய்திகள்" : "Play & Read While You Wait"}
            </div>
            <div className="text-xs text-muted-foreground truncate">
              {isTa
                ? "இலவச சிறிய விளையாட்டுகள் · இலவச செய்திகள் · விளம்பரமில்லை"
                : "Free mini-games & live headlines · Ad-free"}
            </div>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="h-5 w-5 text-muted-foreground shrink-0" />
        ) : (
          <ChevronDown className="h-5 w-5 text-muted-foreground shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="p-4 space-y-4 border-t border-border">
          {/* Primary Tabs: Games | Free News */}
          <div className="grid grid-cols-2 gap-2" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "games"}
              onClick={() => setActiveTab("games")}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 border transition-colors ${
                activeTab === "games"
                  ? "bg-[#FF6A00] border-[#FF6A00] text-[#0B1F3B]"
                  : "bg-background border-border text-foreground hover:bg-muted"
              }`}
            >
              <Gamepad2 className="h-4 w-4" />
              <span>{isTa ? "விளையாட்டுகள்" : "Mini-Games"}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "news"}
              onClick={() => setActiveTab("news")}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 border transition-colors ${
                activeTab === "news"
                  ? "bg-[#FF6A00] border-[#FF6A00] text-[#0B1F3B]"
                  : "bg-background border-border text-foreground hover:bg-muted"
              }`}
            >
              <Newspaper className="h-4 w-4" />
              <span>{isTa ? "இலவச செய்திகள்" : "Free News"}</span>
            </button>
          </div>

          {activeTab === "games" ? (
            <div className="space-y-4">
              {/* Game Picker Pills */}
              <div className="flex flex-wrap gap-1.5">
                {games.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => setActiveGame(g.key)}
                    className={`min-h-[36px] px-3 rounded-full text-xs font-bold border transition-colors ${
                      activeGame === g.key
                        ? "bg-[#0B1F3B] border-[#0B1F3B] text-white"
                        : "bg-background border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {isTa ? g.ta : g.en}
                  </button>
                ))}
              </div>

              {activeGame === "tictactoe" && <TicTacToeGame lang={lang} />}
              {activeGame === "memory" && <FoodMemoryGame lang={lang} />}
              {activeGame === "trivia" && <FoodTriviaGame lang={lang} />}
            </div>
          ) : (
            <div className="space-y-3" data-testid="wait-hub-news">
              {/* Category Pills + Refresh */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setNewsCategory(cat.key)}
                      className={`min-h-[36px] px-3 rounded-full text-xs font-bold border transition-colors ${
                        newsCategory === cat.key
                          ? "bg-[#0B1F3B] border-[#0B1F3B] text-white"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {isTa ? cat.ta : cat.en}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => loadNews(lang, newsCategory)}
                  disabled={newsLoading}
                  aria-label={isTa ? "செய்திகளை புதுப்பி" : "Refresh news"}
                  className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground flex items-center justify-center"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${newsLoading ? "animate-spin" : ""}`} />
                </button>
              </div>

              {newsLoading ? (
                <div className="space-y-2 py-2">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-14 rounded-xl bg-muted/60 animate-pulse" />
                  ))}
                </div>
              ) : newsItems.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">
                  {isTa
                    ? "இப்போது செய்திகள் ஏற்ற முடியவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்."
                    : "Headlines are temporarily unavailable. Try refreshing in a moment."}
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
                  {newsItems.map((item, idx) => (
                    <li key={idx} className="bg-background hover:bg-muted/40 transition-colors">
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block p-3 space-y-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-foreground leading-snug break-words">
                              {item.title}
                            </span>
                            <ExternalLink className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
                          </div>
                          <div className="text-[11px] font-semibold text-muted-foreground">
                            {item.source}
                          </div>
                        </a>
                      ) : (
                        <div className="p-3 space-y-1">
                          <div className="text-xs font-semibold text-foreground leading-snug break-words">
                            {item.title}
                          </div>
                          <div className="text-[11px] font-semibold text-muted-foreground">
                            {item.source}
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {newsFallback && newsItems.length > 0 && (
                <p className="text-[11px] text-muted-foreground text-center">
                  {isTa
                    ? "ஆஃப்லைன் உணவு தகவல்கள் காட்டப்படுகின்றன"
                    : "Showing offline food facts while live headlines reconnect"}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
