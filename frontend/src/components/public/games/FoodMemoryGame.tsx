import React, { useState, useCallback } from "react";
import { RotateCcw, Trophy } from "lucide-react";
import { CustomerLang } from "../../../pages/public/publicQrStrings";

interface CardItem {
  id: number;
  emoji: string;
  label: string;
  flipped: boolean;
  matched: boolean;
}

const FOOD_PAIRS = [
  { emoji: "🍛", label: "Biryani" },
  { emoji: "🥘", label: "Curry" },
  { emoji: "☕", label: "Filter Coffee" },
  { emoji: "🍜", label: "Noodles" },
  { emoji: "🍕", label: "Pizza" },
  { emoji: "🍨", label: "Dessert" },
];

function createShuffledDeck(): CardItem[] {
  const doubled = [...FOOD_PAIRS, ...FOOD_PAIRS].map((item, idx) => ({
    id: idx,
    emoji: item.emoji,
    label: item.label,
    flipped: false,
    matched: false,
  }));
  for (let i = doubled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [doubled[i], doubled[j]] = [doubled[j], doubled[i]];
  }
  return doubled;
}

interface FoodMemoryGameProps {
  lang: CustomerLang;
}

export const FoodMemoryGame: React.FC<FoodMemoryGameProps> = ({ lang }) => {
  const isTa = lang === "ta";
  const [cards, setCards] = useState<CardItem[]>(() => createShuffledDeck());
  const [selected, setSelected] = useState<number[]>([]);
  const [moves, setMoves] = useState<number>(0);
  const [bestMoves, setBestMoves] = useState<number | null>(null);
  const [locked, setLocked] = useState<boolean>(false);

  const allMatched = cards.every((c) => c.matched);

  const resetGame = useCallback(() => {
    setCards(createShuffledDeck());
    setSelected([]);
    setMoves(0);
    setLocked(false);
  }, []);

  const handleFlip = (index: number) => {
    if (locked) return;
    const card = cards[index];
    if (!card || card.flipped || card.matched) return;

    const nextCards = cards.map((c, i) => (i === index ? { ...c, flipped: true } : c));
    const nextSelected = [...selected, index];
    setCards(nextCards);
    setSelected(nextSelected);

    if (nextSelected.length === 2) {
      const nextMoves = moves + 1;
      setMoves(nextMoves);
      const [firstIdx, secondIdx] = nextSelected;
      if (nextCards[firstIdx].emoji === nextCards[secondIdx].emoji) {
        const matchedCards = nextCards.map((c, i) =>
          i === firstIdx || i === secondIdx ? { ...c, matched: true } : c
        );
        setCards(matchedCards);
        setSelected([]);
        if (matchedCards.every((c) => c.matched)) {
          setBestMoves((prev) => (prev === null || nextMoves < prev ? nextMoves : prev));
        }
      } else {
        setLocked(true);
        window.setTimeout(() => {
          setCards((curr) =>
            curr.map((c, i) => (i === firstIdx || i === secondIdx ? { ...c, flipped: false } : c))
          );
          setSelected([]);
          setLocked(false);
        }, 650);
      }
    }
  };

  return (
    <div className="space-y-3" data-testid="game-memory">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3 font-semibold text-muted-foreground">
          <span>
            {isTa ? "நகர்வுகள்" : "Moves"}: <strong className="text-foreground">{moves}</strong>
          </span>
          {bestMoves !== null && (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
              <Trophy className="h-3.5 w-3.5" />
              {isTa ? "சிறந்தது" : "Best"}: {bestMoves}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={resetGame}
          className="min-h-[36px] px-3 rounded-lg border border-border bg-background hover:bg-muted text-xs font-bold flex items-center gap-1.5"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{isTa ? "மீண்டும்" : "Restart"}</span>
        </button>
      </div>

      {allMatched && (
        <div
          role="status"
          className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 px-3 py-2 text-center text-xs font-bold text-emerald-800 dark:text-emerald-200"
        >
          {isTa
            ? `அருமை! ${moves} நகர்வுகளில் அனைத்தையும் இணைத்தீர்கள்! 🎉`
            : `Awesome! You matched all pairs in ${moves} moves! 🎉`}
        </div>
      )}

      <div className="grid grid-cols-4 gap-2 max-w-[320px] mx-auto">
        {cards.map((card, idx) => {
          const revealed = card.flipped || card.matched;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleFlip(idx)}
              disabled={revealed}
              aria-label={revealed ? card.label : `Hidden food card ${idx + 1}`}
              className={`aspect-square min-h-[60px] rounded-xl border-2 text-2xl flex items-center justify-center transition-all ${
                card.matched
                  ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40"
                  : revealed
                    ? "border-[#FF6A00] bg-[#FF6A00]/10"
                    : "border-border bg-[#0B1F3B]/5 dark:bg-muted/50 hover:bg-muted active:scale-95"
              }`}
            >
              {revealed ? (
                <span role="img" aria-hidden="true">
                  {card.emoji}
                </span>
              ) : (
                <span className="text-sm font-extrabold text-muted-foreground">?</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
