"use client";

import React from "react";
import { AlertCircle, Trash2 } from "lucide-react";
import { CreditCardSummary } from "@/types/finance";

interface DeleteCardDialogProps {
  card: CreditCardSummary;
  isSubmitting: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteCardDialog({
  card,
  isSubmitting,
  error,
  onCancel,
  onConfirm,
}: DeleteCardDialogProps) {
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-sm liquid-glass-sheet border border-rose-500/35 rounded-[32px] p-6 shadow-2xl flex flex-col gap-4 text-center">
        <div className="w-14 h-14 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto border border-rose-500/30 shadow-md">
          <Trash2 className="w-7 h-7 stroke-[2.2]" />
        </div>

        <div className="space-y-1">
          <h3 className="text-base font-extrabold text-white">Excluir Cartão?</h3>
          <p className="text-xs text-zinc-400">
            Tem certeza que deseja remover o cartão{" "}
            <span className="font-bold text-white">{card.cardName}</span>?
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold text-left">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="flex-1 py-3 rounded-full liquid-glass-btn font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="flex-1 py-3 rounded-full liquid-glass-btn-danger font-bold text-xs cursor-pointer shadow-lg disabled:opacity-50"
          >
            {isSubmitting ? "Excluindo..." : "Excluir"}
          </button>
        </div>
      </div>
    </div>
  );
}
