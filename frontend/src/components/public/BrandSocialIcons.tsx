import React from "react";

interface IconProps {
  className?: string;
}

export const GoogleBrandIcon: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.29 14.3A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.3V6.6H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.4l4.01-3.1z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4.01 3.1C6.23 6.86 8.88 4.75 12 4.75z"
    />
  </svg>
);

export const InstagramBrandIcon: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <defs>
      <radialGradient id="smf-ig-grad" cx="30%" cy="107%" r="150%">
        <stop offset="0%" stopColor="#fdf497" />
        <stop offset="5%" stopColor="#fdf497" />
        <stop offset="45%" stopColor="#fd5949" />
        <stop offset="60%" stopColor="#d6249f" />
        <stop offset="90%" stopColor="#285AEB" />
      </radialGradient>
    </defs>
    <rect x="0" y="0" width="24" height="24" rx="6" fill="url(#smf-ig-grad)" />
    <rect
      x="5"
      y="5"
      width="14"
      height="14"
      rx="4"
      fill="none"
      stroke="#ffffff"
      strokeWidth="1.8"
    />
    <circle cx="12" cy="12" r="3.4" fill="none" stroke="#ffffff" strokeWidth="1.8" />
    <circle cx="16.4" cy="7.6" r="1.1" fill="#ffffff" />
  </svg>
);

export const YouTubeBrandIcon: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="1" y="4" width="22" height="16" rx="4.5" fill="#FF0000" />
    <path d="M10 8.75L15.75 12L10 15.25V8.75Z" fill="#ffffff" />
  </svg>
);

export const FacebookBrandIcon: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#1877F2" />
    <path
      fill="#ffffff"
      d="M15.12 12.92l.48-3.12h-3V7.78c0-.85.42-1.69 1.76-1.69h1.36V3.43s-1.24-.21-2.42-.21c-2.47 0-4.08 1.5-4.08 4.2v2.38H6.48v3.12h2.74v7.55a10.9 10.9 0 0 0 3.38 0v-7.55h2.52z"
    />
  </svg>
);
