import React from "react";
import { UtensilsCrossed } from "lucide-react";
import { resolveMediaUrl } from "../../native/bridge";

export interface ComboVisualItem {
  item_name: string;
  image_card?: string;
  image_thumb?: string;
}

interface ComboImageCollageProps {
  customImage?: string | null;
  comboItems?: ComboVisualItem[];
  alt: string;
  className?: string;
}

export const ComboImageCollage: React.FC<ComboImageCollageProps> = ({
  customImage,
  comboItems = [],
  alt,
  className = "w-full h-full",
}) => {
  const resolvedCustomImage = resolveMediaUrl(customImage);
  if (resolvedCustomImage) {
    return (
      <img
        src={resolvedCustomImage}
        alt={alt}
        loading="lazy"
        className={`${className} object-cover`}
      />
    );
  }

  const slots = comboItems.slice(0, 4);
  if (slots.length === 0) {
    return (
      <div className={`${className} flex items-center justify-center bg-muted/40`}>
        <UtensilsCrossed className="w-7 h-7 text-muted-foreground/40" />
      </div>
    );
  }

  const renderTile = (slot: ComboVisualItem, idx: number, extraClass = "") => {
    const src = resolveMediaUrl(slot.image_card || slot.image_thumb);
    if (src) {
      return (
        <div key={idx} className={`relative overflow-hidden bg-muted ${extraClass}`}>
          <img
            src={src}
            alt={slot.item_name}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        </div>
      );
    }
    return (
      <div
        key={idx}
        className={`relative overflow-hidden bg-gradient-to-br from-amber-50 to-orange-100 dark:from-muted dark:to-muted/60 flex items-center justify-center p-1 text-center ${extraClass}`}
      >
        <span className="text-[10px] font-bold text-[#0B1F3B] dark:text-foreground line-clamp-2 leading-tight">
          {slot.item_name}
        </span>
      </div>
    );
  };

  if (slots.length === 1) {
    return <div className={`${className} grid grid-cols-1`}>{renderTile(slots[0], 0)}</div>;
  }

  if (slots.length === 2) {
    return (
      <div className={`${className} grid grid-cols-2 gap-0.5 bg-background`}>
        {renderTile(slots[0], 0)}
        {renderTile(slots[1], 1)}
      </div>
    );
  }

  if (slots.length === 3) {
    return (
      <div className={`${className} grid grid-cols-2 grid-rows-2 gap-0.5 bg-background`}>
        {renderTile(slots[0], 0, "row-span-2")}
        {renderTile(slots[1], 1)}
        {renderTile(slots[2], 2)}
      </div>
    );
  }

  return (
    <div className={`${className} grid grid-cols-2 grid-rows-2 gap-0.5 bg-background`}>
      {slots.map((s, idx) => renderTile(s, idx))}
    </div>
  );
};
