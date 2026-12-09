"use client";

import React, { useMemo, useState } from "react";
import { Star } from "lucide-react";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { detectBrand, getGoogleFaviconUrl } from "@/lib/brands";

export interface CreditCardVisualProps {
  name: string;
  limitText: string;
  closingDay: string | number;
  dueDay: string | number;
  color?: string;
  lastDigits?: string;
  isDefault?: boolean;
  isNamePlaceholder?: boolean;
  isLimitPlaceholder?: boolean;
  isDatesPlaceholder?: boolean;
  isPrivacyHidden?: boolean;
  className?: string;
}

type KnownBankKey =
  | "nubank"
  | "santander"
  | "itau"
  | "inter"
  | "bradesco"
  | "c6"
  | "caixa"
  | "bb"
  | "xp"
  | "btg"
  | "picpay"
  | "mercadopago";

const BANK_DOMAINS: Record<KnownBankKey, string> = {
  nubank: "nubank.com.br",
  santander: "santander.com.br",
  itau: "itau.com.br",
  inter: "inter.co",
  bradesco: "bradesco.com.br",
  c6: "c6bank.com.br",
  caixa: "caixa.gov.br",
  bb: "bb.com.br",
  xp: "xpi.com.br",
  btg: "btgpactual.com",
  picpay: "picpay.com",
  mercadopago: "mercadopago.com.br",
};

const COLOR_TO_BANK: Record<string, KnownBankKey> = {
  "#820ad1": "nubank",
  "#ec0000": "santander",
  "#ec7000": "itau",
  "#ff7a00": "inter",
  "#cc092f": "bradesco",
  "#0066b3": "caixa",
  "#0d2040": "btg",
};

function resolveBank(
  cardName: string,
  color?: string
): { key: KnownBankKey | null; domain: string | null } {
  const n = (cardName || "").toLowerCase().trim();

  if (n) {
    if (
      n.includes("nubank") ||
      n.includes("roxinho") ||
      n.includes("ultravioleta") ||
      n === "nu" ||
      n.startsWith("nu ")
    ) {
      return { key: "nubank", domain: BANK_DOMAINS.nubank };
    }
    if (n.includes("santander")) return { key: "santander", domain: BANK_DOMAINS.santander };
    if (n.includes("itau") || n.includes("itaú")) return { key: "itau", domain: BANK_DOMAINS.itau };
    if (n.includes("inter")) return { key: "inter", domain: BANK_DOMAINS.inter };
    if (n.includes("bradesco")) return { key: "bradesco", domain: BANK_DOMAINS.bradesco };
    if (n.includes("c6")) return { key: "c6", domain: BANK_DOMAINS.c6 };
    if (n.includes("caixa")) return { key: "caixa", domain: BANK_DOMAINS.caixa };
    if (n.includes("bb") || n.includes("banco do brasil") || n.includes("brasil")) {
      return { key: "bb", domain: BANK_DOMAINS.bb };
    }
    if (n.includes("xp")) return { key: "xp", domain: BANK_DOMAINS.xp };
    if (n.includes("btg")) return { key: "btg", domain: BANK_DOMAINS.btg };
    if (n.includes("picpay")) return { key: "picpay", domain: BANK_DOMAINS.picpay };
    if (n.includes("mercado pago") || n.includes("mercadopago")) {
      return { key: "mercadopago", domain: BANK_DOMAINS.mercadopago };
    }

    const detected = detectBrand(cardName);
    if (detected?.domain) {
      return { key: null, domain: detected.domain };
    }
  }

  const normalizedColor = (color || "").toLowerCase().trim();
  const colorBank = COLOR_TO_BANK[normalizedColor];
  if (colorBank) {
    return { key: colorBank, domain: BANK_DOMAINS[colorBank] };
  }

  return { key: null, domain: null };
}

export function BankLogoBadge({
  name,
  color = "#ec0000",
  isPlaceholder = false,
  className,
}: {
  name: string;
  color?: string;
  isPlaceholder?: boolean;
  className?: string;
}) {
  const [failedDomain, setFailedDomain] = useState<string | null>(null);
  const initial = (name.trim()[0] || "C").toUpperCase();

  const bank = useMemo(
    () => (isPlaceholder ? { key: null, domain: null } : resolveBank(name, color)),
    [name, color, isPlaceholder]
  );

  const imgError = Boolean(bank.domain && failedDomain === bank.domain);

  if (bank.domain && !imgError) {
    return (
      <div
        className={cn(
          "w-9 h-9 rounded-[10px] bg-white/95 border border-white/30 flex items-center justify-center overflow-hidden shadow-md shrink-0",
          className
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={getGoogleFaviconUrl(bank.domain, 128)}
          alt={name}
          className="w-full h-full object-cover"
          onError={() => setFailedDomain(bank.domain)}
        />
      </div>
    );
  }

  if (bank.key === "santander") {
    return (
      <div
        className={cn(
          "w-9 h-9 rounded-[10px] bg-[#ec0000] border border-white/25 flex items-center justify-center text-white shadow-md shrink-0",
          className
        )}
      >
        <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12.3 2.2c-.3.9-.1 1.9.5 2.7l.9 1.1c.7.9 1.1 2 1.1 3.1 0 1-.4 1.9-1 2.6-.1.1-.3.1-.4 0-.4-.6-.5-1.4-.2-2.1.2-.5.2-1.1 0-1.6-.4-.9-1.2-1.6-2.1-1.9-.2-.1-.4.1-.3.3.3.7.3 1.5-.1 2.2-.5.9-1.4 1.5-2.4 1.7-.2 0-.3.2-.2.4.3.7.4 1.5.1 2.3-.3.9-1 1.6-1.9 2-.8.4-1.3 1.2-1.3 2.1 0 1.7 1.9 3.1 4.5 3.7 1.1.3 2.3.4 3.5.4 4.2 0 7.6-2 7.6-4.5 0-1.5-1.1-2.8-2.8-3.6-.3-.1-.4-.5-.2-.8.7-.9 1-2.1.7-3.3-.4-1.5-1.6-2.7-3.2-3.1-.4-.1-.9-.2-1.3-.2-.3 0-.6.1-.7.3z" />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "w-9 h-9 rounded-[10px] flex items-center justify-center text-white font-extrabold text-sm shadow-md border border-white/20 shrink-0",
        className
      )}
      style={{ backgroundColor: color }}
    >
      {initial}
    </div>
  );
}

export function CreditCardVisual({
  name,
  limitText,
  closingDay,
  dueDay,
  color = "#ec0000",
  lastDigits,
  isDefault = false,
  isNamePlaceholder = false,
  isLimitPlaceholder = false,
  isDatesPlaceholder = false,
  isPrivacyHidden = false,
  className,
}: CreditCardVisualProps) {
  const cleanDigits = lastDigits
    ? lastDigits.replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase()
    : "";

  return (
    <Card
      className={cn(
        "relative w-full min-h-[205px] rounded-[24px] p-5 sm:p-6 flex flex-col justify-between overflow-hidden border-white/20 shadow-[0_20px_50px_rgba(0,0,0,0.65)] select-none transition-all duration-300",
        className
      )}
      style={{
        background: `
          radial-gradient(circle at 88% 12%, ${color}77 0%, transparent 55%),
          radial-gradient(circle at 12% 92%, ${color}33 0%, transparent 50%),
          linear-gradient(135deg, #222227 0%, #141418 52%, #0a0a0d 100%)
        `,
        boxShadow:
          "0 20px 50px rgba(0,0,0,0.65), inset 0 1px 1px rgba(255,255,255,0.28), inset 0 -1px 1px rgba(0,0,0,0.6)",
      }}
    >
      {/* Reflexo metálico diagonal */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-white/[0.08] via-transparent to-white/[0.04]" />
      <div className="pointer-events-none absolute -top-20 -right-16 w-52 h-52 rounded-full bg-white/[0.07] blur-2xl" />

      <CardContent className="relative z-10 p-0 flex flex-col justify-between flex-1">
        {/* Linha 1: Logo do Banco / Nome + Badge Padrão */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BankLogoBadge
              name={name}
              color={color}
              isPlaceholder={isNamePlaceholder}
            />

            <div className="flex flex-col min-w-0">
              <span
                className={cn(
                  "text-base sm:text-lg leading-tight font-extrabold tracking-tight truncate drop-shadow-sm",
                  isNamePlaceholder ? "text-white/45" : "text-white"
                )}
              >
                {name}
              </span>
              <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-white/50">
                Cartão de Crédito
              </span>
            </div>
          </div>

          {isDefault && (
            <Badge
              variant="secondary"
              className="bg-white/12 text-white border-white/20 px-2.5 py-0.5 text-[10px] backdrop-blur-md shrink-0"
            >
              <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
              Padrão
            </Badge>
          )}
        </div>

        {/* Linha 2: Chip EMV metálico realista + NFC + Limite */}
        <div className="my-auto py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {/* Chip EMV */}
            <div
              className="w-11 h-8 rounded-[6px] p-[2px] shadow-md border border-amber-200/50 shrink-0"
              style={{
                background: "linear-gradient(135deg, #f3e2a9 0%, #d4af5a 50%, #a88332 100%)",
              }}
            >
              <div className="w-full h-full rounded-[4px] border border-amber-950/35 grid grid-cols-3 grid-rows-2 gap-[1px] p-[2px] bg-amber-300/15">
                <div className="border-r border-b border-amber-950/35 rounded-tl-[2px]" />
                <div className="border-r border-b border-amber-950/35" />
                <div className="border-b border-amber-950/35 rounded-tr-[2px]" />
                <div className="border-r border-amber-950/35 rounded-bl-[2px]" />
                <div className="border-r border-amber-950/35" />
                <div className="rounded-br-[2px]" />
              </div>
            </div>

            {/* Símbolo Contactless (NFC) */}
            <svg
              className="w-5 h-5 text-white/70"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              aria-hidden="true"
            >
              <path d="M8.5 16.5a5 5 0 0 1 0-7" strokeLinecap="round" />
              <path d="M12 19a8.5 8.5 0 0 1 0-12" strokeLinecap="round" />
              <path d="M15.5 21.5a12 12 0 0 1 0-17" strokeLinecap="round" />
            </svg>
          </div>

          {/* Limite */}
          <div className="text-right">
            <span className="block text-[9px] font-semibold uppercase tracking-[0.14em] text-white/50">
              Limite
            </span>
            <span
              className={cn(
                "text-sm sm:text-base font-bold tracking-tight",
                isLimitPlaceholder ? "text-white/40" : "text-white/95",
                isPrivacyHidden && !isLimitPlaceholder && "balance-blur"
              )}
            >
              {limitText}
            </span>
          </div>
        </div>

        {/* Linha 3: Número em relevo */}
        <div className="font-mono text-xs sm:text-sm tracking-[0.22em] text-white/80 font-semibold drop-shadow-sm">
          •••• •••• •••• {cleanDigits || "••••"}
        </div>
      </CardContent>

      {/* Rodapé: Datas de fatura + Bandeira */}
      <CardFooter className="relative z-10 p-0 pt-2.5 mt-2 border-t border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3 text-[11px]">
          <div className="flex flex-col">
            <span className="text-[8px] uppercase tracking-[0.14em] text-white/45 font-semibold">
              Fecha / Vence
            </span>
            <span
              className={cn(
                "font-semibold",
                isDatesPlaceholder ? "text-white/40" : "text-white/85"
              )}
            >
              Dia {closingDay} · Dia {dueDay}
            </span>
          </div>
        </div>

        {/* Emblema estilo bandeira de cartão */}
        <div className="flex items-center -space-x-2" aria-hidden="true">
          <span className="w-6 h-6 rounded-full bg-rose-500/85 border border-white/10" />
          <span className="w-6 h-6 rounded-full bg-amber-400/85 border border-white/10" />
        </div>
      </CardFooter>
    </Card>
  );
}
