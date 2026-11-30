import React, { useState } from "react";
import { RotateCcw, CheckCircle2, XCircle } from "lucide-react";
import { CustomerLang } from "../../../pages/public/publicQrStrings";

interface TriviaQuestion {
  qEn: string;
  qTa: string;
  optionsEn: string[];
  optionsTa: string[];
  answerIdx: number;
  factEn: string;
  factTa: string;
}

const QUESTIONS: TriviaQuestion[] = [
  {
    qEn: "Which spice is famously known as the 'Queen of Spices' in India?",
    qTa: "இந்தியாவில் 'மசாலாக்களின் ராணி' என்று அழைக்கப்படும் மசாலா எது?",
    optionsEn: ["Black Pepper", "Cardamom", "Cinnamon", "Clove"],
    optionsTa: ["மிளகு", "ஏலக்காய்", "பட்டை", "கிராம்பு"],
    answerIdx: 1,
    factEn: "Green cardamom from Kerala & Tamil Nadu hills is prized worldwide!",
    factTa: "கேரளா & தமிழ்நாடு மலைகளில் விளையும் பச்சை ஏலக்காய் உலகப் புகழ்பெற்றது!",
  },
  {
    qEn: "What is the traditional South Indian coffee-to-chicory ratio for filter coffee?",
    qTa: "பாரம்பரிய தென்னிந்திய பில்டர் காபியில் காபி - சிக்கரி விகிதம் என்ன?",
    optionsEn: ["50:50", "80:20", "100:0", "60:40"],
    optionsTa: ["50:50", "80:20", "100:0", "60:40"],
    answerIdx: 1,
    factEn: "An 80% coffee + 20% chicory blend gives filter kaapi its rich aroma and body.",
    factTa: "80% காபி + 20% சிக்கரி கலவை பில்டர் காபிக்கு அருமையான சுவையைத் தருகிறது.",
  },
  {
    qEn: "Which South Indian city is famous for its GI-tagged Halwa?",
    qTa: "புவிசார் குறியீடு பெற்ற அல்வாவுக்கு புகழ்பெற்ற தமிழ்நாடு நகரம் எது?",
    optionsEn: ["Madurai", "Coimbatore", "Tirunelveli", "Salem"],
    optionsTa: ["மதுரை", "கோயம்புத்தூர்", "திருநெல்வேலி", "சேலம்"],
    answerIdx: 2,
    factEn:
      "Tirunelveli Iruttu Kadai Halwa is traditionally made with wheat milk & Thamirabarani water.",
    factTa: "திருநெல்வேலி அல்வா கோதுமைப் பால் மற்றும் தாமிரபரணி நீரில் செய்யப்படுகிறது.",
  },
  {
    qEn: "What gives crispy dosas their tangy flavor and airy texture?",
    qTa: "தோசைக்கு மொறுமொறுப்பும் மென்மையும் தருவது எது?",
    optionsEn: ["Baking soda", "Natural fermentation", "Corn flour", "Butter"],
    optionsTa: ["சமையல் சோடா", "இயற்கை புளிப்பு", "சோள மாவு", "வெண்ணெய்"],
    answerIdx: 1,
    factEn: "Overnight fermentation of rice & urad dal boosts natural probiotics and B vitamins.",
    factTa: "அரிசி & உளுந்து மாவு இயற்கையாக புளிப்பதால் சத்து மற்றும் சுவை அதிகரிக்கிறது.",
  },
  {
    qEn: "Which Indian spice gives biryani and curries their signature golden-yellow color?",
    qTa: "பிரியாணி மற்றும் குழம்பிற்கு தங்க மஞ்சள் நிறம் தரும் மசாலா எது?",
    optionsEn: ["Turmeric", "Cumin", "Coriander", "Mustard"],
    optionsTa: ["மஞ்சள்", "சீரகம்", "கொத்தமல்லி", "கடுகு"],
    answerIdx: 0,
    factEn: "Erode in Tamil Nadu is one of the largest turmeric trading hubs in India!",
    factTa: "தமிழ்நாட்டின் ஈரோடு இந்தியாவின் மிகப்பெரிய மஞ்சள் சந்தைகளில் ஒன்றாகும்!",
  },
];

interface FoodTriviaGameProps {
  lang: CustomerLang;
}

export const FoodTriviaGame: React.FC<FoodTriviaGameProps> = ({ lang }) => {
  const isTa = lang === "ta";
  const [step, setStep] = useState<number>(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState<number>(0);

  const finished = step >= QUESTIONS.length;
  const current = QUESTIONS[Math.min(step, QUESTIONS.length - 1)];

  const handleSelect = (idx: number) => {
    if (picked !== null) return;
    setPicked(idx);
    if (idx === current.answerIdx) {
      setScore((s) => s + 1);
    }
  };

  const handleNext = () => {
    setPicked(null);
    setStep((s) => s + 1);
  };

  const handleRestart = () => {
    setStep(0);
    setPicked(null);
    setScore(0);
  };

  if (finished) {
    return (
      <div className="text-center space-y-3 py-3" data-testid="game-trivia-result">
        <div className="text-3xl font-black text-[#FF6A00]">
          {score} / {QUESTIONS.length}
        </div>
        <div className="text-sm font-bold text-foreground">
          {score >= 4
            ? isTa
              ? "சூப்பர் உணவு நிபுணர்! 🏆"
              : "Certified Foodie Expert! 🏆"
            : isTa
              ? "நல்ல முயற்சி! மீண்டும் விளையாடுங்கள்"
              : "Nice try! Play again while you wait"}
        </div>
        <button
          type="button"
          onClick={handleRestart}
          className="min-h-[44px] px-4 rounded-xl bg-[#FF6A00] text-[#0B1F3B] text-xs font-extrabold inline-flex items-center gap-1.5"
        >
          <RotateCcw className="h-4 w-4" />
          <span>{isTa ? "மீண்டும் விளையாடு" : "Play Again"}</span>
        </button>
      </div>
    );
  }

  const options = isTa ? current.optionsTa : current.optionsEn;

  return (
    <div className="space-y-3" data-testid="game-trivia">
      <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
        <span>
          {isTa
            ? `கேள்வி ${step + 1} / ${QUESTIONS.length}`
            : `Question ${step + 1} of ${QUESTIONS.length}`}
        </span>
        <span>
          {isTa ? "மதிப்பெண்" : "Score"}: <strong className="text-foreground">{score}</strong>
        </span>
      </div>

      <p className="text-sm font-bold text-foreground leading-snug">
        {isTa ? current.qTa : current.qEn}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {options.map((opt, idx) => {
          const isCorrect = idx === current.answerIdx;
          const isPicked = picked === idx;
          let cls = "border-border bg-background hover:bg-muted text-foreground";
          if (picked !== null) {
            if (isCorrect) {
              cls =
                "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100";
            } else if (isPicked) {
              cls =
                "border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100";
            } else {
              cls = "border-border bg-muted/30 text-muted-foreground";
            }
          }

          return (
            <button
              key={idx}
              type="button"
              disabled={picked !== null}
              onClick={() => handleSelect(idx)}
              className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs font-bold flex items-center justify-between gap-2 transition-colors ${cls}`}
            >
              <span>{opt}</span>
              {picked !== null && isCorrect && (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              )}
              {picked !== null && isPicked && !isCorrect && (
                <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
              )}
            </button>
          );
        })}
      </div>

      {picked !== null && (
        <div className="rounded-xl bg-muted/60 px-3 py-2.5 text-xs space-y-2">
          <p className="text-foreground font-medium">{isTa ? current.factTa : current.factEn}</p>
          <button
            type="button"
            onClick={handleNext}
            className="min-h-[40px] px-4 rounded-lg bg-[#0B1F3B] text-white text-xs font-bold"
          >
            {step + 1 < QUESTIONS.length
              ? isTa
                ? "அடுத்த கேள்வி →"
                : "Next Question →"
              : isTa
                ? "முடிவை பார்"
                : "See Score"}
          </button>
        </div>
      )}
    </div>
  );
};
