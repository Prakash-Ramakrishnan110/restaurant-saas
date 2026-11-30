import React, { useState, useCallback } from "react";
import { RotateCcw, Users, Cpu } from "lucide-react";
import { CustomerLang } from "../../../pages/public/publicQrStrings";

type Cell = "X" | "O" | null;
type GameMode = "AI" | "TWO_PLAYER";

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkWinner(board: Cell[]): { winner: "X" | "O" | "DRAW" | null; line: number[] } {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line };
    }
  }
  if (board.every((cell) => cell !== null)) {
    return { winner: "DRAW", line: [] };
  }
  return { winner: null, line: [] };
}

function pickAiMove(board: Cell[]): number {
  const empty = board.map((v, i) => (v === null ? i : -1)).filter((i) => i !== -1);
  if (empty.length === 0) return -1;

  // 1. Win if possible
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = "O";
    if (checkWinner(copy).winner === "O") return idx;
  }
  // 2. Block player win
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = "X";
    if (checkWinner(copy).winner === "X") return idx;
  }
  // 3. Take center if free
  if (board[4] === null) return 4;
  // 4. Take a corner or random open spot
  const corners = [0, 2, 6, 8].filter((i) => board[i] === null);
  if (corners.length > 0) {
    return corners[Math.floor(Math.random() * corners.length)];
  }
  return empty[Math.floor(Math.random() * empty.length)];
}

interface TicTacToeGameProps {
  lang: CustomerLang;
}

export const TicTacToeGame: React.FC<TicTacToeGameProps> = ({ lang }) => {
  const isTa = lang === "ta";
  const [mode, setMode] = useState<GameMode>("AI");
  const [board, setBoard] = useState<Cell[]>(Array(9).fill(null));
  const [xIsNext, setXIsNext] = useState<boolean>(true);
  const [scores, setScores] = useState({ X: 0, O: 0, draw: 0 });

  const { winner, line } = checkWinner(board);

  const resetBoard = useCallback((nextMode?: GameMode) => {
    if (nextMode) setMode(nextMode);
    setBoard(Array(9).fill(null));
    setXIsNext(true);
  }, []);

  const handleCellClick = (index: number) => {
    if (board[index] || winner) return;
    const nextBoard = [...board];
    const currentMark: "X" | "O" = xIsNext ? "X" : "O";
    nextBoard[index] = currentMark;

    const afterPlayer = checkWinner(nextBoard);
    if (afterPlayer.winner) {
      setBoard(nextBoard);
      setScores((prev) => ({
        ...prev,
        X: prev.X + (afterPlayer.winner === "X" ? 1 : 0),
        O: prev.O + (afterPlayer.winner === "O" ? 1 : 0),
        draw: prev.draw + (afterPlayer.winner === "DRAW" ? 1 : 0),
      }));
      return;
    }

    if (mode === "AI") {
      const aiIdx = pickAiMove(nextBoard);
      if (aiIdx !== -1) {
        nextBoard[aiIdx] = "O";
      }
      setBoard(nextBoard);
      const afterAi = checkWinner(nextBoard);
      if (afterAi.winner) {
        setScores((prev) => ({
          ...prev,
          O: prev.O + (afterAi.winner === "O" ? 1 : 0),
          draw: prev.draw + (afterAi.winner === "DRAW" ? 1 : 0),
        }));
      }
      setXIsNext(true);
    } else {
      setBoard(nextBoard);
      setXIsNext(!xIsNext);
    }
  };

  const statusText = winner
    ? winner === "DRAW"
      ? isTa
        ? "சமநிலை! மீண்டும் விளையாடுங்கள்"
        : "It's a draw!"
      : winner === "X"
        ? isTa
          ? mode === "AI"
            ? "நீங்கள் வென்றீர்கள்! 🎉"
            : "வீரர் X வென்றார்! 🎉"
          : mode === "AI"
            ? "You win! 🎉"
            : "Player X wins! 🎉"
        : isTa
          ? mode === "AI"
            ? "AI வென்றது!"
            : "வீரர் O வென்றார்! 🎉"
          : mode === "AI"
            ? "AI wins!"
            : "Player O wins! 🎉"
    : mode === "AI"
      ? isTa
        ? "உங்கள் முறை (X)"
        : "Your turn (X)"
      : isTa
        ? `வீரர் ${xIsNext ? "X" : "O"} முறை`
        : `Player ${xIsNext ? "X" : "O"}'s turn`;

  return (
    <div className="space-y-3" data-testid="game-tictactoe">
      {/* Mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-border bg-muted/40 p-1 gap-1">
          <button
            type="button"
            onClick={() => resetBoard("AI")}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
              mode === "AI"
                ? "bg-[#0B1F3B] text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>{isTa ? "1 வீரர் (AI)" : "vs AI"}</span>
          </button>
          <button
            type="button"
            onClick={() => resetBoard("TWO_PLAYER")}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
              mode === "TWO_PLAYER"
                ? "bg-[#0B1F3B] text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>{isTa ? "2 வீரர்கள்" : "2 Players"}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => resetBoard()}
          className="min-h-[36px] px-3 rounded-lg border border-border bg-background hover:bg-muted text-xs font-bold flex items-center gap-1.5"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{isTa ? "புதிய ஆட்டம்" : "New Round"}</span>
        </button>
      </div>

      {/* Status + Score */}
      <div className="flex items-center justify-between gap-2 text-xs px-1">
        <span className="font-bold text-foreground" role="status">
          {statusText}
        </span>
        <span className="text-muted-foreground font-semibold">
          X: {scores.X} · O: {scores.O} · {isTa ? "சமம்" : "Draw"}: {scores.draw}
        </span>
      </div>

      {/* 3x3 Responsive Grid */}
      <div className="grid grid-cols-3 gap-2 max-w-[264px] mx-auto">
        {board.map((cell, idx) => {
          const isWinningCell = line.includes(idx);
          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleCellClick(idx)}
              disabled={Boolean(cell || winner)}
              aria-label={`Cell ${idx + 1}${cell ? `: ${cell}` : ""}`}
              className={`aspect-square min-h-[72px] rounded-xl border-2 text-2xl font-black flex items-center justify-center transition-all ${
                isWinningCell
                  ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 scale-[1.02]"
                  : cell === "X"
                    ? "border-[#FF6A00]/50 bg-[#FF6A00]/10 text-[#0B1F3B] dark:text-[#FF6A00]"
                    : cell === "O"
                      ? "border-[#0B1F3B]/30 bg-muted/60 text-[#0B1F3B] dark:text-sky-300"
                      : "border-border bg-background hover:bg-muted/60 active:scale-95"
              }`}
            >
              {cell || ""}
            </button>
          );
        })}
      </div>
    </div>
  );
};
