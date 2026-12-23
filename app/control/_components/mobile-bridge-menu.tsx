"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Smartphone, X } from "lucide-react";
import * as QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select } from "@/components/ui/form";
import { toast } from "@/components/ui/toast";
import type { MobileBridgeInfo } from "@/lib/desktop-bridge";
import { bridgeNetworkChoiceFromValue, bridgeNetworkOptionValue } from "@/lib/mobile-bridge-network";

function buildLocalPairCode(bridgeUrl: string, pairingCode: string, operatorPinForQr: string): string {
  return [
    "ACPAIR:local",
    encodeURIComponent(bridgeUrl),
    encodeURIComponent(pairingCode),
    encodeURIComponent(operatorPinForQr),
  ].join("|");
}

function PairCodeQr({ pairCode, label }: { pairCode: string; label: string }) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!pairCode) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(pairCode, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 440,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pairCode]);

  // Vaste plaats, ook tijdens het tekenen: zo verspringt het venster niet. Groot genoeg voor een telefoon op armlengte.
  return (
    <div className="size-[220px] shrink-0 overflow-hidden rounded-lg bg-white" data-pair-qr>
      {qrDataUrl ? <img src={qrDataUrl} alt={label} className="size-full" draggable={false} /> : null}
    </div>
  );
}

/** Op welk netwerk van deze pc de telefoonbediening luistert. */
function BridgeNetworkPicker({
  info,
  onChange,
}: {
  info: MobileBridgeInfo;
  onChange?: (info: MobileBridgeInfo) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const network = info.network;
  if (!network || !window.electronAPI?.setMobileBridgeNetwork) return null;

  const { choice, bind } = network;
  const value = bridgeNetworkOptionValue(choice);
  const chosenMissing =
    choice.mode === "interface" &&
    !network.options.some((option) => option.name === choice.name || option.address === choice.address);

  async function choose(next: string) {
    const picked = bridgeNetworkChoiceFromValue(next);
    if (!picked || !window.electronAPI?.setMobileBridgeNetwork) return;
    setBusy(true);
    try {
      const result = await window.electronAPI.setMobileBridgeNetwork(picked);
      onChange?.(result.info);
      if (!result.ok) toast({ title: t("bridge.networkSaveFailed"), variant: "error" });
    } catch {
      toast({ title: t("bridge.networkSaveFailed"), variant: "error" });
    } finally {
      setBusy(false);
    }
  }

  const adapterLabel = bind.adapter ? `${bind.adapter.name} (${bind.host})` : bind.host;
  let status: { text: string; tone: "ok" | "warn" };
  if (bind.via === "all") {
    status = {
      text: choice.mode === "all" && choice.fromUpgrade ? t("bridge.networkUpgradeHint") : t("bridge.networkAllWarning"),
      tone: "warn",
    };
  } else if (bind.via === "none") {
    status = { text: t("bridge.networkNone"), tone: "warn" };
  } else if (bind.via === "fallback") {
    status = { text: t("bridge.networkFallback", { network: adapterLabel }), tone: "warn" };
  } else {
    status = { text: t("bridge.networkListening", { network: adapterLabel }), tone: "ok" };
  }

  return (
    <div className="rounded-lg border border-border bg-card p-3 text-xs shadow-sm" data-bridge-network>
      <label className="flex flex-col gap-1">
        <span className="font-semibold text-foreground">{t("bridge.networkLabel")}</span>
        <Select
          className="h-8 w-full text-xs"
          value={value}
          disabled={busy || network.fixedByEnv}
          aria-label={t("bridge.networkLabel")}
          onChange={(e) => void choose(e.target.value)}
        >
          <option value="auto">{t("bridge.networkAuto")}</option>
          {chosenMissing && choice.mode === "interface" ? (
            <option value={value} disabled>
              {t("bridge.networkMissing", { name: choice.name || choice.address })}
            </option>
          ) : null}
          {network.options.map((option) => {
            const optionValue = bridgeNetworkOptionValue({ mode: "interface", name: option.name, address: option.address });
            return (
              <option key={optionValue} value={optionValue}>
                {option.name} · {option.address}
              </option>
            );
          })}
          <option value="all">{t("bridge.networkAll")}</option>
        </Select>
      </label>
      <p className={`mt-1 ${status.tone === "ok" ? "text-muted-foreground" : "text-amber-500"}`} data-bridge-network-status>
        {network.fixedByEnv ? t("bridge.networkFixedByEnv", { network: adapterLabel }) : status.text}
      </p>
    </div>
  );
}

function MobileBridgePanel({ info, onChange }: { info: MobileBridgeInfo; onChange?: (info: MobileBridgeInfo) => void }) {
  const { t } = useTranslation();
  // Standaard zonder PIN: wie de QR van het scherm fotografeert, kan dan alleen meekijken.
  const [operator, setOperator] = useState(false);
  const bridgeUrl = info.bridgeUrls[0] ?? (info.port ? `http://localhost:${info.port}` : "");
  const pairCodeViewer =
    info.pairCodes[0] ??
    (bridgeUrl && info.pairingCode ? buildLocalPairCode(bridgeUrl, info.pairingCode, "") : "");
  const pairCodeOperator =
    info.pairCodesOperator?.[0] ??
    (bridgeUrl && info.pairingCode ? buildLocalPairCode(bridgeUrl, info.pairingCode, info.operatorPin ?? "") : "");
  const pairCode = operator ? pairCodeOperator : pairCodeViewer;

  function copy(text: string, title: string, description?: string) {
    void navigator.clipboard?.writeText(text);
    toast({ title, description });
  }

  return (
    <div className="flex flex-col gap-3">
      {info.enabled && info.pairingCode ? (
        <div className="rounded-lg border border-border bg-background/60 p-4 text-sm">
          <p className="font-semibold">{t("bridge.lanTitle")}</p>
          <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("bridge.accessLabel")}>
            {[false, true].map((value) => (
              <Button
                key={String(value)}
                type="button"
                size="sm"
                role="radio"
                aria-checked={operator === value}
                variant={operator === value ? "default" : "outline"}
                disabled={value && !info.operatorPin}
                data-pair-role={value ? "operator" : "viewer"}
                onClick={() => setOperator(value)}
              >
                {t(value ? "bridge.accessOperator" : "bridge.accessViewer")}
              </Button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-start gap-4">
            <PairCodeQr pairCode={pairCode} label={t("bridge.lanQrAlt")} />
            <div className="flex min-w-[180px] flex-1 flex-col gap-2">
              <p className="text-muted-foreground">
                {t(operator ? "bridge.accessOperatorHint" : "bridge.accessViewerHint")}
              </p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">{t("bridge.addressLabel")}</dt>
                <dd className="select-text break-all font-mono">{bridgeUrl}</dd>
                <dt className="text-muted-foreground">{t("bridge.pairingLabel")}</dt>
                <dd className="select-text font-mono">{info.pairingCode}</dd>
                {operator && info.operatorPin ? (
                  <>
                    <dt className="text-muted-foreground">{t("bridge.operatorPinLabel")}</dt>
                    <dd className="select-text font-mono">{info.operatorPin}</dd>
                  </>
                ) : null}
              </dl>
              <button
                type="button"
                className="w-fit text-xs text-primary underline"
                onClick={() =>
                  copy(pairCode, t("bridge.lanCodeCopied"), t(operator ? "bridge.withPin" : "bridge.viewerOnly"))
                }
              >
                {t("bridge.copyCode")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {info.cloud.enabled && info.cloud.pairCode ? (
        <div className="rounded-lg border border-border bg-background/60 p-4 text-sm">
          <p className="font-semibold">{t("bridge.cloudTitle")}</p>
          <div className="mt-3 flex flex-wrap items-start gap-4">
            <PairCodeQr pairCode={info.cloud.pairCode} label={t("bridge.cloudQrAlt")} />
            <div className="flex min-w-[180px] flex-1 flex-col gap-2">
              <p className="text-muted-foreground">{t("bridge.cloudHint")}</p>
              <p className="break-all font-mono text-xs text-muted-foreground">venue: {info.cloud.venueId}</p>
              <button
                type="button"
                className="w-fit text-xs text-primary underline"
                onClick={() => copy(info.cloud.pairCode ?? "", t("bridge.cloudCodeCopied"))}
              >
                {t("bridge.copyCode")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {info.enabled ? <BridgeNetworkPicker info={info} onChange={onChange} /> : null}
    </div>
  );
}

export function MobileBridgeMenu({
  info,
  onChange,
}: {
  info: MobileBridgeInfo | null;
  /** Nieuwe toestand na een netwerkkeuze, zodat het menu niet op de volgende peiling wacht. */
  onChange?: (info: MobileBridgeInfo) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  if (!info?.enabled && !info?.cloud.enabled) return null;

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 gap-2"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t("bridge.title")}
        data-mobile-bridge-open
        onClick={() => setOpen(true)}
      >
        <Smartphone className="size-4" />
        <span className="hidden sm:inline">{t("bridge.title")}</span>
      </Button>

      {/* Buiten de kopbalk renderen: die heeft backdrop-blur en is een eigen laag, waardoor het wedstrijdpaneel
          eronder over de QR-code heen tekende. */}
      {createPortal(
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent size="md">
            <div className="mb-4 flex items-start justify-between gap-3" data-mobile-bridge-dialog>
              <div>
                <DialogTitle>{t("bridge.title")}</DialogTitle>
                <DialogDescription>{t("bridge.hint")}</DialogDescription>
              </div>
              <Button type="button" size="sm" variant="ghost" aria-label={t("common.close")} onClick={() => setOpen(false)}>
                <X className="size-4" />
              </Button>
            </div>
            <MobileBridgePanel info={info} onChange={onChange} />
          </DialogContent>
        </Dialog>,
        document.body,
      )}
    </>
  );
}
