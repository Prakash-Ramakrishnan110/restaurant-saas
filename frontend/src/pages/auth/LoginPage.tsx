import React, { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Utensils, ShieldCheck, Zap, Globe, Eye, EyeOff } from "lucide-react";
import { BrandLogo } from "../../components/brand/BrandLogo";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "../../components/ui/card";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { RateLimitCountdown } from "../../components/app/RateLimitCountdown";
import { getRoleHome } from "../../app/navigation";
import { getInstalledAppVersion, isNativeApp } from "../../native/bridge";
import { TurnstileWidget, isTurnstileConfigured } from "../../components/auth/TurnstileWidget";

export const LoginPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { login } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rateLimitSeconds, setRateLimitSeconds] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showForgotNotice, setShowForgotNotice] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const nativeApp = isNativeApp();
  const [nativeVersion, setNativeVersion] = useState("1.10.0");

  React.useEffect(() => {
    if (!nativeApp) return;
    void getInstalledAppVersion().then((v) => {
      if (v?.name) setNativeVersion(v.name);
    });
  }, [nativeApp]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      if (!nativeApp && isTurnstileConfigured() && !turnstileToken) {
        setErrorMsg("Please complete the security check before signing in.");
        setIsSubmitting(false);
        return;
      }
      const res = await login(email, password, turnstileToken || undefined);
      if (res?.mustChangePassword) {
        navigate("/change-password");
      } else {
        const defaultHome = getRoleHome(res?.role, res?.isPlatformAdmin);
        const locationState = location.state as { from?: { pathname?: string } } | null;
        const requestedPath = locationState?.from?.pathname;

        const isDisallowedForRole = (path: string) => {
          if (res?.isPlatformAdmin) {
            return !path.startsWith("/admin");
          }
          if (path.startsWith("/admin")) {
            return true;
          }
          if (res?.role === "WAITER" || res?.role === "CASHIER" || res?.role === "KITCHEN") {
            if (path.startsWith("/dashboard")) return true;
          }
          return false;
        };

        const target =
          requestedPath && requestedPath !== "/login" && !isDisallowedForRole(requestedPath)
            ? requestedPath
            : defaultHome;

        navigate(target, { replace: true });
      }
    } catch (err: unknown) {
      const authErr = err as {
        error?: { code?: string; message?: string; details?: { retry_after?: number } };
        message?: string;
      };
      if (authErr?.error?.code === "RATE_LIMITED") {
        const retryAfter = Number(authErr?.error?.details?.retry_after) || 60;
        setRateLimitSeconds(retryAfter);
      }
      const msg =
        authErr?.error?.message ||
        authErr?.message ||
        "Invalid email or password. Please verify your credentials.";
      setErrorMsg(msg);
      if (!nativeApp && isTurnstileConfigured()) {
        setTurnstileToken("");
        setTurnstileResetSignal((prev) => prev + 1);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLanguageToggle = () => {
    const nextLang = (i18n.language || "en").startsWith("ta") ? "en" : "ta";
    i18n.changeLanguage(nextLang);
  };

  if (nativeApp) {
    return (
      <div
        data-testid="native-login-screen"
        className="min-h-screen bg-background flex flex-col justify-between px-6 py-8 max-w-md mx-auto"
        style={{
          paddingTop: "max(2rem, env(safe-area-inset-top))",
          paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))",
        }}
      >
        <div className="space-y-6">
          {/* App Brand Header */}
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <BrandLogo variant="icon" size={32} theme={theme === "dark" ? "dark" : "auto"} />
              <span className="text-lg font-extrabold tracking-tight text-foreground font-display">
                ServeMy<span className="text-[#FF6A00]">Food</span>
              </span>
            </div>
            <p className="text-xs font-semibold text-muted-foreground">Staff app</p>
          </div>

          <h1 className="text-3xl font-extrabold tracking-tight text-[#0B1F3B] dark:text-white font-display">
            {t("auth.signIn")}
          </h1>

          {rateLimitSeconds && (
            <RateLimitCountdown
              initialWaitSeconds={rateLimitSeconds}
              onFinished={() => setRateLimitSeconds(null)}
            />
          )}

          {errorMsg && !rateLimitSeconds && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-400 font-medium"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="email-input" className="text-xs font-semibold text-muted-foreground">
                {t("auth.email")}
              </label>
              <Input
                id="email-input"
                type="email"
                required
                placeholder="name@restaurant.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                disabled={isSubmitting}
                className="h-12 rounded-xl text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="password-input"
                className="text-xs font-semibold text-muted-foreground"
              >
                {t("auth.password")}
              </label>
              <div className="relative">
                <Input
                  id="password-input"
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  disabled={isSubmitting}
                  className="h-14 rounded-xl text-base pr-14"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-0 top-0 h-14 w-14 flex items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              className="w-full h-14 rounded-xl text-base font-extrabold bg-[#FF6A00] hover:bg-[#E55F00] text-[#0B1F3B] shadow-sm"
              disabled={isSubmitting}
            >
              {isSubmitting ? t("auth.signingIn") : t("auth.signIn")}
            </Button>
          </form>

          <p className="text-center text-xs text-muted-foreground pt-1">
            Forgot your password? Ask your manager.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLanguageToggle}
          className="text-center text-xs text-muted-foreground hover:text-foreground pt-6"
        >
          Version {nativeVersion} · Tamil and English
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background">
      {/* Desktop Left Brand Hero Panel (Warm Cream #FFF3E0) */}
      <div className="hidden lg:flex lg:w-1/2 bg-[#FFF3E0] dark:bg-[#0B1F3B] p-12 flex-col justify-between border-r border-orange-200 dark:border-navy-800 relative overflow-hidden">
        {/* Subtle decorative chef's hat background glow */}
        <div className="absolute -right-24 -bottom-24 w-96 h-96 rounded-full bg-[#FF6A00]/10 blur-3xl pointer-events-none" />
        <div className="absolute -left-20 -top-20 w-80 h-80 rounded-full bg-[#FF6A00]/5 blur-2xl pointer-events-none" />

        <div className="relative z-10">
          <BrandLogo size={44} theme={theme === "dark" ? "dark" : "light"} />
          <div className="mt-16 max-w-md">
            <h1 className="text-4xl font-extrabold tracking-tight text-[#0B1F3B] dark:text-white leading-tight font-display [text-wrap:balance]">
              {t("brand.tagline")}
            </h1>
            <p className="mt-4 text-base text-gray-700 dark:text-gray-300 leading-relaxed font-sans">
              {t("auth.introParagraph")}
            </p>
          </div>
        </div>

        {/* Feature Pills */}
        <div className="relative z-10 space-y-4 my-8 max-w-md">
          <div className="flex items-center gap-3.5 p-3 rounded-lg bg-white/70 dark:bg-white/5 border border-orange-100 dark:border-gray-800 shadow-sm">
            <div className="w-9 h-9 rounded-md bg-[#FF6A00] flex items-center justify-center text-[#0B1F3B] shrink-0 font-bold">
              <Utensils className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm text-[#0B1F3B] dark:text-white">
                {t("auth.benefit1Title")}
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                {t("auth.benefit1Desc")}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5 p-3 rounded-lg bg-white/70 dark:bg-white/5 border border-orange-100 dark:border-gray-800 shadow-sm">
            <div className="w-9 h-9 rounded-md bg-[#FF6A00] flex items-center justify-center text-[#0B1F3B] shrink-0 font-bold">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm text-[#0B1F3B] dark:text-white">
                {t("auth.benefit2Title")}
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                {t("auth.benefit2Desc")}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5 p-3 rounded-lg bg-white/70 dark:bg-white/5 border border-orange-100 dark:border-gray-800 shadow-sm">
            <div className="w-9 h-9 rounded-md bg-[#FF6A00] flex items-center justify-center text-[#0B1F3B] shrink-0 font-bold">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm text-[#0B1F3B] dark:text-white">
                {t("auth.benefit3Title")}
              </div>
              <div className="text-xs text-gray-600 dark:text-gray-400">
                {t("auth.benefit3Desc")}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Meta */}
        <div className="relative z-10 flex items-center justify-between text-xs text-gray-600 dark:text-gray-400 font-sans">
          <span>
            ServeMyFood {typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev"}
          </span>
          <span>© 2026 {t("brand.company")}</span>
        </div>
      </div>

      {/* Right Column: Form Container */}
      <div className="flex-1 flex flex-col justify-between p-6 sm:p-12">
        {/* Top bar with language & theme toggles */}
        <div className="flex items-center justify-between">
          <div className="lg:hidden">
            <BrandLogo size={32} theme={theme === "dark" ? "dark" : "light"} />
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleLanguageToggle}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium hover:bg-muted transition-colors"
              title="Switch language (EN / Tamil)"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{(i18n.language || "en").startsWith("ta") ? "English" : "தமிழ்"}</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="p-1.5 rounded-md border text-xs hover:bg-muted transition-colors"
              title="Toggle theme"
            >
              {theme === "dark" ? "☀️" : "🌙"}
            </button>
          </div>
        </div>

        {/* Center: Sign In Card */}
        <div className="max-w-xl w-full mx-auto my-6">
          <Card className="border shadow-md">
            <CardHeader className="space-y-1">
              <CardTitle className="text-2xl font-bold font-display text-[#0B1F3B] dark:text-white">
                {t("auth.signIn")}
              </CardTitle>
              <CardDescription>{t("auth.signInDescription")}</CardDescription>
            </CardHeader>
            <CardContent>
              {rateLimitSeconds && (
                <div className="mb-4">
                  <RateLimitCountdown
                    initialWaitSeconds={rateLimitSeconds}
                    onFinished={() => setRateLimitSeconds(null)}
                  />
                </div>
              )}

              {errorMsg && !rateLimitSeconds && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-400 font-medium"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="email-input"
                    className="text-xs font-semibold text-gray-700 dark:text-gray-300"
                  >
                    {t("auth.email")}
                  </label>
                  <Input
                    id="email-input"
                    type="email"
                    required
                    placeholder="name@restaurant.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    disabled={isSubmitting}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="password-input"
                      className="text-xs font-semibold text-gray-700 dark:text-gray-300"
                    >
                      {t("auth.password")}
                    </label>
                    <button
                      type="button"
                      className="text-xs text-[#C2410C] hover:underline"
                      onClick={() => setShowForgotNotice((prev) => !prev)}
                    >
                      {t("auth.forgotPassword")}
                    </button>
                  </div>

                  {showForgotNotice && (
                    <div
                      role="status"
                      className="p-2.5 rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-700 dark:text-blue-300 flex items-start justify-between gap-2"
                    >
                      <span>{t("auth.forgotPasswordHelp")}</span>
                      <button
                        type="button"
                        onClick={() => setShowForgotNotice(false)}
                        className="font-bold text-blue-800 dark:text-blue-200 hover:opacity-75"
                        aria-label="Dismiss help"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                  <div className="relative">
                    <Input
                      id="password-input"
                      type={showPassword ? "text" : "password"}
                      required
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      disabled={isSubmitting}
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {/* Optional Cloudflare Turnstile CAPTCHA (renders only when VITE_TURNSTILE_SITE_KEY is set) */}
                {!nativeApp && isTurnstileConfigured() && (
                  <TurnstileWidget
                    theme={theme === "dark" ? "dark" : "light"}
                    resetSignal={turnstileResetSignal}
                    onVerify={(tok) => setTurnstileToken(tok)}
                    onExpire={() => setTurnstileToken("")}
                  />
                )}

                {/* Primary Button: #FF6A00 bg with #0B1F3B text (5.7:1 AAA) */}
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full h-11 text-base font-bold shadow"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? t("auth.signingIn") : t("auth.signIn")}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Footer links */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          <a
            href={import.meta.env.VITE_MARKETING_URL || "/"}
            className="hover:text-foreground underline font-medium"
          >
            ← Back to website
          </a>
          <a href="/dev/brand" className="hover:text-foreground underline">
            {t("nav.devBrand")}
          </a>
          <a href="/dev/design-system" className="hover:text-foreground underline">
            {t("nav.devComponents")}
          </a>
        </div>
      </div>
    </div>
  );
};
