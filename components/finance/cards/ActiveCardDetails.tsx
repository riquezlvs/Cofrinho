"use client";

import React from "react";
import { ArrowRight, Clock, Pencil, Star, Trash2 } from "lucide-react";
import { CreditCardSummary } from "@/types/finance";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { BankLogoBadge } from "@/components/finance/CreditCardVisual";
import { formatCardCurrency, getBestPurchaseDay } from "@/lib/cards";

interface ActiveCardDetailsProps {
  card: CreditCardSummary;
  isPrivacyHidden: boolean;
  isSettingDefault: boolean;
  onSetDefault: (card: CreditCardSummary) => void;
  onEdit: (card: CreditCardSummary) => void;
  onDelete: (card: CreditCardSummary) => void;
  onOpenExtrato?: (cardId: string) => void;
}

export function ActiveCardDetails({
  card,
  isPrivacyHidden,
  isSettingDefault,
  onSetDefault,
  onEdit,
  onDelete,
  onOpenExtrato,
}: ActiveCardDetailsProps) {
  const availableLimit = Math.max(0, card.limit - card.spent);
  const bestPurchaseDay = getBestPurchaseDay(card.closingDay);

  return (
    <Card className="w-full rounded-[32px] liquid-glass p-5 sm:p-6">
      <CardContent className="p-0 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <BankLogoBadge name={card.cardName} color={card.color} />
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-white truncate">{card.cardName}</h3>
              <p className="text-[11px] text-zinc-400">
                {card.isDefault ? "Cartão padrão de compras" : "Cartão adicional"}
              </p>
            </div>
          </div>

          <Badge className="liquid-glass text-lime-400 border-lime-400/30 font-bold shrink-0">
            <Clock className="w-3 h-3" />
            <span>Fecha em {card.closingDays} dias</span>
          </Badge>
        </div>

        {/* Bento Fatura Atual vs Limite Disponível */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 rounded-2xl liquid-glass-surface-subtle flex flex-col gap-0.5">
            <span className="text-[11px] font-semibold text-zinc-400">Fatura Atual</span>
            <span
              className={`text-lg sm:text-xl font-black tracking-tight text-white ${
                isPrivacyHidden ? "balance-blur" : ""
              }`}
            >
              R$ {formatCardCurrency(card.spent)}
            </span>
            <span className="text-[10px] text-zinc-400">
              {card.percentage}% do limite usado
            </span>
          </div>

          <div className="p-3.5 rounded-2xl liquid-glass-surface-subtle flex flex-col gap-0.5">
            <span className="text-[11px] font-semibold text-zinc-400">Limite Disponível</span>
            <span
              className={`text-lg sm:text-xl font-black tracking-tight text-lime-400 ${
                isPrivacyHidden ? "balance-blur" : ""
              }`}
            >
              R$ {formatCardCurrency(availableLimit)}
            </span>
            <span className="text-[10px] text-zinc-400">
              Total: R$ {formatCardCurrency(card.limit)}
            </span>
          </div>
        </div>

        {/* Barra de Consumo */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400 font-medium">
            <span>Utilização deste cartão</span>
            <span className={`font-bold text-zinc-300 ${isPrivacyHidden ? "balance-blur" : ""}`}>
              R$ {formatCardCurrency(card.spent)} / R$ {formatCardCurrency(card.limit)}
            </span>
          </div>
          <Progress
            value={card.percentage}
            className="h-2 bg-white/[0.08]"
            indicatorClassName={
              card.percentage >= 80
                ? "bg-gradient-to-r from-amber-500 to-rose-500"
                : card.percentage >= 50
                ? "bg-gradient-to-r from-lime-400 to-amber-400"
                : "bg-gradient-to-r from-emerald-400 to-lime-400"
            }
          />
        </div>

        {/* Datas Críticas */}
        <div className="p-3.5 rounded-2xl liquid-glass-surface-subtle grid grid-cols-3 gap-2 text-center">
          <div className="flex flex-col items-center justify-center border-r border-white/10 pr-2">
            <span className="text-[10px] text-zinc-400 font-semibold">Fechamento</span>
            <span className="text-sm font-extrabold text-white mt-0.5">
              Dia {card.closingDay || 24}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center border-r border-white/10 px-2">
            <span className="text-[10px] text-zinc-400 font-semibold">Vencimento</span>
            <span className="text-sm font-extrabold text-white mt-0.5">
              Dia {card.dueDay || 1}
            </span>
          </div>

          <div className="flex flex-col items-center justify-center pl-2">
            <span className="text-[10px] text-zinc-400 font-semibold">Melhor Compra</span>
            <span className="text-sm font-extrabold text-amber-300 mt-0.5">
              Dia {bestPurchaseDay}
            </span>
          </div>
        </div>

        {/* Ações */}
        <div className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          {(!card.isDefault || (onOpenExtrato && card.id)) && (
            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              {!card.isDefault && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isSettingDefault}
                  onClick={() => onSetDefault(card)}
                  className="liquid-glass-btn text-xs font-bold text-zinc-200 flex-1 sm:flex-initial disabled:opacity-50"
                  title="Definir como cartão padrão para lançamentos rápidos"
                >
                  <Star className="w-3.5 h-3.5 text-amber-300" />
                  <span>{isSettingDefault ? "Atualizando..." : "Tornar padrão"}</span>
                </Button>
              )}

              {onOpenExtrato && card.id && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenExtrato(card.id!)}
                  className="liquid-glass-btn text-xs font-bold text-zinc-200 flex-1 sm:flex-initial"
                >
                  <span>Ver compras</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onEdit(card)}
              className="liquid-glass-btn text-white flex-1 sm:flex-initial sm:w-9 sm:px-0"
              title="Editar informações do cartão"
              aria-label="Editar cartão"
            >
              <Pencil className="w-4 h-4" />
              <span className="sm:hidden text-xs font-bold">Editar</span>
            </Button>

            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => onDelete(card)}
              className="liquid-glass-btn-danger flex-1 sm:flex-initial sm:w-9 sm:px-0"
              title="Excluir este cartão"
              aria-label="Excluir cartão"
            >
              <Trash2 className="w-4 h-4" />
              <span className="sm:hidden text-xs font-bold">Excluir</span>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
