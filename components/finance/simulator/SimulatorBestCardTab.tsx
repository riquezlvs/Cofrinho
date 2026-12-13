"use client";

import React, { useMemo, useState } from "react";
import { Award, CalendarClock, CreditCard } from "lucide-react";
import { CreditCardSummary } from "@/types/finance";
import { BankLogoBadge } from "@/components/finance/CreditCardVisual";
import { recommendBestCardToday } from "@/lib/timeMachine";

interface SimulatorBestCardTabProps {
  cards: CreditCardSummary[];
  isPrivacyHidden: boolean;
}

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseAmountInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", ".");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function SimulatorBestCardTab({
  cards,
  isPrivacyHidden,
}: SimulatorBestCardTabProps) {
  const [purchaseAmountText, setPurchaseAmountText] = useState("");
  const parsedAmount = parseAmountInput(purchaseAmountText);

  const recommendation = useMemo(
    () => recommendBestCardToday(cards, new Date(), parsedAmount > 0 ? parsedAmount : undefined),
    [cards, parsedAmount]
  );

  if (cards.length === 0) {
    return (
      <div className="py-16 text-center flex flex-col items-center gap-2">
        <CreditCard className="w-6 h-6 text-zinc-600" />
        <p className="text-sm font-semibold text-white">Nenhum cartão cadastrado</p>
        <p className="text-xs text-zinc-500 max-w-[260px]">
          Cadastre seus cartões na aba Cartões para descobrir qual dá mais dias de prazo hoje.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col divide-y divide-zinc-900">
      {/* Filtro opcional por valor da compra */}
      <div className="py-4 flex flex-col gap-2">
        <label className="text-xs font-medium text-zinc-400">
          Valor da compra (opcional — verifica se o limite cobre)
        </label>
        <div className="relative">
          <span className="absolute left-3.5 top-2.5 text-xs font-semibold text-zinc-500">R$</span>
          <input
            type="text"
            inputMode="decimal"
            value={purchaseAmountText}
            onChange={(e) => setPurchaseAmountText(e.target.value)}
            placeholder="Ex: 450,00"
            className="w-full h-10 pl-10 pr-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-bold text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
          />
        </div>
      </div>

      {/* Resumo da Recomendação */}
      <div className="py-4 flex flex-col gap-1.5">
        <div className="flex items-center gap-2 text-zinc-300">
          <Award className="w-4 h-4 text-zinc-400 shrink-0" />
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Recomendação de hoje
          </span>
        </div>
        <p className="text-sm font-medium text-white leading-relaxed">
          {recommendation.summaryReason}
        </p>
      </div>

      {/* Ranking dos Cartões (lista limpa sem cards) */}
      <ul className="divide-y divide-zinc-900">
        {recommendation.ranking.map((item) => (
          <li key={item.cardId} className="py-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <BankLogoBadge name={item.cardName} color={item.card.color} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{item.cardName}</p>
                  <p className="text-[11px] text-zinc-500 flex items-center gap-1">
                    <CalendarClock className="w-3 h-3" />
                    Fecha dia {item.closingDay} • Vence dia {item.dueDay}
                  </p>
                </div>
              </div>

              <span
                className={`text-[11px] font-semibold shrink-0 ${
                  item.isRecommended
                    ? "text-white"
                    : !item.fitsPurchase
                    ? "text-rose-400"
                    : "text-zinc-500"
                }`}
              >
                {item.badge}
              </span>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">{item.reason}</p>

            <div className="flex items-center justify-between text-xs pt-0.5">
              <span className="text-zinc-500">
                Prazo: <strong className="text-zinc-200">{item.daysUntilDue} dias</strong>
              </span>
              <span className={`font-semibold text-white tabular-nums ${isPrivacyHidden ? "balance-blur" : ""}`}>
                Livre: R$ {formatCurrency(item.availableLimit)}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
