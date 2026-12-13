import React from "react";
import { ArrowLeft } from "lucide-react";

interface SecondaryHeaderProps {
  title: string;
  subtitle?: string;
  rightAction?: React.ReactNode;
  onBack: () => void;
}

export const SecondaryHeader: React.FC<SecondaryHeaderProps> = ({
  title,
  subtitle,
  rightAction,
  onBack,
}) => {
  return (
    <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
      <button
        type="button"
        onClick={onBack}
        className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition active:bg-slate-200"
        aria-label="Back"
      >
        <ArrowLeft className="h-5 w-5" />
      </button>
      <div className="flex-1 min-w-0">
        <h1 className="truncate text-base font-extrabold text-slate-900">{title}</h1>
        {subtitle && (
          <p className="truncate text-xs font-semibold text-slate-500">{subtitle}</p>
        )}
      </div>
      {rightAction && <div className="flex shrink-0">{rightAction}</div>}
    </header>
  );
};
