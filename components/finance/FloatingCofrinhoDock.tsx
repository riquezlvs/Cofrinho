"use client";

import React from "react";
import { PiggyBank, Sparkles } from "lucide-react";

export interface FloatingCofrinhoDockProps {
  activeTab?: "home" | "extrato";
  onAskCofrinho?: (prompt?: string) => void;
  onNavigateHome?: () => void;
  onTransfer?: () => void;
  onOpenMascot?: () => void;
  onAddTransaction?: () => void;
  placeholder?: string;
  hidden?: boolean;
}

export function FloatingCofrinhoDock({
  activeTab = "home",
  onAskCofrinho,
  onNavigateHome,
  onTransfer,
  onOpenMascot,
  onAddTransaction,
  hidden = false,
}: FloatingCofrinhoDockProps) {
  if (hidden) return null;

  return (
    <div
      className="fixed bottom-0 left-0 right-0 w-full max-w-full sm:max-w-[440px] md:max-w-[460px] mx-auto px-4 pb-5 sm:pb-6 pt-2 z-40 pointer-events-none flex flex-col gap-2.5"
      data-purpose="floating-bottom-dock"
    >
      {/* Glass Capsule Navigation Bar + Add Transaction Button */}
      <div className="pointer-events-auto relative w-full flex items-center justify-between">
        {/* Main Glass Nav Dock */}
        <nav className="flex-1 mr-3 h-16 rounded-full liquid-glass-dock px-6 flex items-center justify-between shadow-2xl border border-white/[0.18]">
          {/* Home Icon */}
          <button
            type="button"
            onClick={onNavigateHome}
            aria-label="Início"
            className={`transition-all duration-300 active:scale-95 cursor-pointer flex items-center justify-center ${
              activeTab === "home"
                ? "bg-[#1f2026] text-lime-400 px-4 py-2 rounded-full border border-white/10 shadow-inner"
                : "p-2.5 text-zinc-400 hover:text-white rounded-full"
            }`}
          >
            <svg
              className="w-6 h-6 stroke-[2.2]"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                d="M3 10.5L12 3l9 7.5V20a1.5 1.5 0 01-1.5 1.5H15a1 1 0 01-1-1v-4.5h-4V20a1 1 0 01-1 1.5H4.5A1.5 1.5 0 013 20v-9.5z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {/* Transfer / Extrato Double Arrow Icon (Setinhas) */}
          <button
            type="button"
            onClick={onTransfer}
            aria-label="Extrato e atividades"
            className={`transition-all duration-300 active:scale-95 cursor-pointer flex items-center justify-center ${
              activeTab === "extrato"
                ? "bg-[#1f2026] text-lime-400 px-4 py-2 rounded-full border border-white/10 shadow-inner"
                : "p-2.5 text-zinc-300 hover:text-white rounded-full"
            }`}
          >
            <svg
              className="w-5.5 h-5.5 stroke-[2.4]"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                d="M7 16h11m0 0l-3.5-3.5M18 16l-3.5 3.5M17 8H6m0 0l3.5-3.5M6 8l3.5 3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {/* AI Chat Piggy Button */}
          <button
            type="button"
            onClick={() => (onOpenMascot ? onOpenMascot() : onAskCofrinho?.())}
            aria-label="Conversar com o Cofrinho IA"
            className="relative p-2.5 text-zinc-300 hover:text-lime-400 rounded-full transition-all duration-300 active:scale-95 cursor-pointer flex items-center justify-center"
          >
            <PiggyBank className="w-6 h-6 stroke-[2]" />
            <Sparkles className="w-3 h-3 text-[#ccff00] fill-[#ccff00] absolute top-1.5 right-1" />
          </button>
        </nav>

        {/* Floating Add Transaction (+) Button */}
        <button
          type="button"
          onClick={onAddTransaction}
          aria-label="Adicionar lançamento"
          className="relative w-16 h-16 rounded-full bg-[#ccff00] text-black flex items-center justify-center group hover:brightness-110 active:scale-95 transition-all cursor-pointer shrink-0 shadow-[0_8px_28px_rgba(204,255,0,0.32)] border border-white/30"
        >
          <svg
            className="w-7 h-7 stroke-[2.8]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>
    </div>
  );
}
