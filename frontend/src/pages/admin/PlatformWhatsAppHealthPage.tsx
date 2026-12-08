import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { PlatformWhatsAppHealth, whatsappApi } from "../../api/whatsapp";
import { PageHeader } from "../../components/app/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";

export const PlatformWhatsAppHealthPage: React.FC = () => {
  const { t } = useTranslation();
  const [health, setHealth] = useState<PlatformWhatsAppHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await whatsappApi.getPlatformHealth();
      setHealth(res.data);
      setError(null);
    } catch {
      setError("Could not load WhatsApp health status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("whatsapp.healthTitle")}
        description={t("whatsapp.healthSubtitle")}
        actions={
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {health && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Platform Configuration &amp; Webhook</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <div className="flex justify-between py-1 border-b">
                <span>Client Backend</span>
                <span className="font-mono font-bold uppercase">{health.backend}</span>
              </div>
              <div className="flex justify-between py-1 border-b">
                <span>Active WhatsApp Branches</span>
                <span className="font-bold">{health.active_branches_count}</span>
              </div>
              <div className="flex justify-between py-1 border-b">
                <span>Last Webhook Received</span>
                <span className="font-mono">
                  {health.webhook_last_received_at
                    ? new Date(health.webhook_last_received_at).toLocaleString()
                    : "Never"}
                </span>
              </div>
              <div className="pt-2 space-y-1.5">
                {Object.entries(health.env_checks).map(([key, ok]) => (
                  <div key={key} className="flex items-center justify-between">
                    <span className="font-mono">{key.toUpperCase()}</span>
                    {ok ? (
                      <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Set
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-amber-700 font-semibold">
                        <XCircle className="w-3.5 h-3.5" /> Missing
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Outbound Messages (Last 24h)</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 text-xs">
              {Object.entries(health.outbound_24h).map(([k, val]) => (
                <div key={k} className="p-3 rounded-lg border bg-muted/30">
                  <p className="text-muted-foreground uppercase text-[10px] font-bold">
                    {k.replace(/_/g, " ")}
                  </p>
                  <p className="text-xl font-bold mt-1">{val}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
export default PlatformWhatsAppHealthPage;
