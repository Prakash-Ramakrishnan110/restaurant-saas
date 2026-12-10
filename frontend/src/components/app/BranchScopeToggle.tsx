import React from "react";
import { GitBranch } from "lucide-react";

interface BranchScopeToggleProps {
  branchScope: "branch" | "all";
  onChange: (scope: "branch" | "all") => void;
  branchName?: string | null;
  branchCount: number;
  className?: string;
}

/**
 * Reusable segmented control for multi-branch owners/managers to switch
 * between the currently selected branch and all branches combined.
 */
export const BranchScopeToggle: React.FC<BranchScopeToggleProps> = ({
  branchScope,
  onChange,
  branchName,
  branchCount,
  className = "",
}) => {
  if (branchCount <= 1) return null;

  const isAll = branchScope === "all";

  return (
    <div
      className={`inline-flex items-center rounded-lg bg-muted p-0.5 border border-border shrink-0 ${className}`}
      role="group"
      aria-label="Branch report scope"
    >
      <button
        type="button"
        onClick={() => onChange("branch")}
        className={`px-2.5 py-1 text-xs font-bold rounded-md transition-colors ${
          !isAll
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        {branchName || "This Branch"}
      </button>
      <button
        type="button"
        onClick={() => onChange("all")}
        className={`px-2.5 py-1 text-xs font-bold rounded-md transition-colors flex items-center gap-1 ${
          isAll
            ? "bg-[#FF6A00] text-white shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        <GitBranch className="h-3 w-3" />
        All Branches ({branchCount})
      </button>
    </div>
  );
};
