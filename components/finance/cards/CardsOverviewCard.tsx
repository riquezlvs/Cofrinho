"use client";

import React from "react";
import { CreditCard as CreditCardIcon, Plus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatCardCurrency } from "@/lib/cards";

interface CardsOverviewCardProps {
  cardsCount: number;
  totalSpent: number;
  totalAvailable: number;
  totalLimit: number;
  globalPercentage: number;
  isPrivacyHidden: boolean;
  onAddCard: () => void;
}

export function CardsOverviewCard({
  cardsCount,
  totalSpent,
  totalAvailable,
  totalLimit,
  globalPercentage,
  isPrivacyHidden,
  onAddCard,
}: CardsOverviewCardProps) {
  return (
    <Card className="w-full rounded-[32px] liquid-glass p-5 sm:p-6 relative overflow-hidden">
      <div className="absolute -top-14 -right-14 w-48 h-48 bg-gradient-to-br from-lime-400/20 via-purple-600/10 to-transparent rounded-full blur-3xl pointer-events-none" />

      <CardContent className="p-0 relative z-10 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-full liquid-glass flex items-center justify-center text-lime-400 shadow-md border border-white/20 shrink-0">
              <CreditCardIcon className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-extrabold text-white tracking-tight">
                  Meus Cartões
                </h2>
                <Badge className="bg-white/10 text-lime-300 border-lime-400/30 font-bold">
                  {cardsCount} {cardsCount === 1 ? "cartão" : "cartões"}
                </Badge>
              </div>
              <p className="text-[11px] text-zinc-400 truncate">
                Gerencie limites, faturas e vencimentos
              </p>
            </div>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={onAddCard}
            className="liquid-glass-btn-accent rounded-full px-4 py-2.5 h-auto font-extrabold text-xs"
          >
            <Plus className="w-4 h-4 stroke-[2.6]" />
            <span>Novo Cartão</span>
          </Button>
        </div>

        {/* Métricas Combinadas em Bento Grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-0.5 p-3.5 rounded-2xl liquid-glass-surface-subtle">
            <span className="text-[11px] font-semibold text-zinc-400">Total em Faturas</span>
            <span
              className={`text-lg sm:text-xl font-black tracking-tight text-white ${
                isPrivacyHidden ? "balance-blur" : ""
              }`}
            >
              R$ {formatCardCurrency(totalSpent)}
            </span>
          </div>

          <div className="flex flex-col gap-0.5 p-3.5 rounded-2xl liquid-glass-surface-subtle">
            <span className="text-[11px] font-semibold text-zinc-400">Disponível Total</span>
            <span
              className={`text-lg sm:text-xl font-black tracking-tight text-lime-400 ${
                isPrivacyHidden ? "balance-blur" : ""
              }`}
            >
              R$ {formatCardCurrency(totalAvailable)}
            </span>
          </div>
        </div>

        {/* Barra de Progresso Global */}
        <div className="pt-1 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400 font-medium">
            <span>Limite combinado</span>
            <span className={isPrivacyHidden ? "balance-blur" : ""}>
              R$ {formatCardCurrency(totalLimit)} ({globalPercentage}% usado)
            </span>
          </div>
          <Progress
            value={globalPercentage}
            className="h-2 bg-white/[0.08]"
            indicatorClassName={
              globalPercentage >= 80
                ? "bg-gradient-to-r from-amber-500 to-rose-500"
                : globalPercentage >= 50
                ? "bg-gradient-to-r from-lime-400 to-amber-400"
                : "bg-gradient-to-r from-emerald-400 to-lime-400"
            }
          />
        </div>
      </CardContent>
    </Card>
  );
}
