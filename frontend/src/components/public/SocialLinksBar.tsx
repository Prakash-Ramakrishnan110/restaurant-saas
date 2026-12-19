import React from "react";
import {
  FacebookBrandIcon,
  GoogleBrandIcon,
  InstagramBrandIcon,
  YouTubeBrandIcon,
} from "./BrandSocialIcons";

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
        {gr && (
          <a
            href={gr}
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 px-4 rounded-xl bg-white text-slate-800 border border-slate-200 font-bold text-xs inline-flex items-center gap-2 shadow-sm hover:bg-slate-50"
          >
            <GoogleBrandIcon className="w-4 h-4 shrink-0" />
            Rate Us on Google
          </a>
        )}
        {ig && (
          <a
            href={ig}
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 px-4 rounded-xl bg-white text-slate-800 border border-slate-200 font-bold text-xs inline-flex items-center gap-2 shadow-sm hover:bg-pink-50"
          >
            <InstagramBrandIcon className="w-4 h-4 shrink-0" />
            Instagram
          </a>
        )}
        {yt && (
          <a
            href={yt}
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 px-4 rounded-xl bg-white text-slate-800 border border-slate-200 font-bold text-xs inline-flex items-center gap-2 shadow-sm hover:bg-red-50"
          >
            <YouTubeBrandIcon className="w-4 h-4 shrink-0" />
            YouTube
          </a>
        )}
        {fb && (
          <a
            href={fb}
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 px-4 rounded-xl bg-white text-slate-800 border border-slate-200 font-bold text-xs inline-flex items-center gap-2 shadow-sm hover:bg-blue-50"
          >
            <FacebookBrandIcon className="w-4 h-4 shrink-0" />
            Facebook
          </a>
        )}
      </div>
    </div>
  );
};
