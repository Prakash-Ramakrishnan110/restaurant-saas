import React from "react";
import { Instagram, Youtube, Facebook, Star } from "lucide-react";

interface SocialLinksBarProps {
  instagramUrl?: string;
  youtubeUrl?: string;
  facebookUrl?: string;
  googleReviewUrl?: string;
  showGoogleReview?: boolean;
  title?: string;
}

function safeHttpUrl(raw?: string): string | null {
  const val = (raw || "").trim();
  if (!val) return null;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const SocialLinksBar: React.FC<SocialLinksBarProps> = ({
  instagramUrl,
  youtubeUrl,
  facebookUrl,
  googleReviewUrl,
  showGoogleReview = false,
  title = "Follow us for updates & specials",
}) => {
  const ig = safeHttpUrl(instagramUrl);
  const yt = safeHttpUrl(youtubeUrl);
  const fb = safeHttpUrl(facebookUrl);
  const gr = showGoogleReview ? safeHttpUrl(googleReviewUrl) : null;

  if (!ig && !yt && !fb && !gr) return null;

  return (
    <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border p-4 text-center space-y-2.5 shadow-sm print:hidden">
      <p className="text-xs font-bold text-slate-600 dark:text-muted-foreground">{title}</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {ig && (
          <a
            href={ig}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-sm hover:opacity-95"
          >
            <Instagram className="w-3.5 h-3.5" />
            Instagram
          </a>
        )}
        {yt && (
          <a
            href={yt}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 rounded-xl bg-red-600 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-sm hover:opacity-95"
          >
            <Youtube className="w-3.5 h-3.5" />
            YouTube
          </a>
        )}
        {fb && (
          <a
            href={fb}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 rounded-xl bg-blue-600 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-sm hover:opacity-95"
          >
            <Facebook className="w-3.5 h-3.5" />
            Facebook
          </a>
        )}
        {gr && (
          <a
            href={gr}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 rounded-xl bg-[#FF6A00] text-[#0B1F3A] font-extrabold text-xs inline-flex items-center gap-1.5 shadow-sm hover:opacity-95"
          >
            <Star className="w-3.5 h-3.5" />
            Rate Us on Google
          </a>
        )}
      </div>
    </div>
  );
};
