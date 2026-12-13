"use client";

import React from "react";
import {
  Bell,
  Eye,
  EyeOff,
  PiggyBank,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import {
  DESKTOP_PERIOD_LABELS,
  DesktopPeriodKey,
} from "@/lib/desktopAnalytics";
import { DESKTOP_SECTIONS, DesktopNavSection } from "./types";

export interface DesktopTopbarProps {
  activeSection: DesktopNavSection;
  period: DesktopPeriodKey;
  onPeriodChange: (period: DesktopPeriodKey) => void;
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  isAiPanelOpen: boolean;
  onToggleAiPanel: () => void;
  onOpenCommandPalette: () => void;
  onAddTransaction: () => void;
  alertsCount: number;
  onOpenAlerts: () => void;
}

const PERIOD_KEYS: DesktopPeriodKey[] = ["month", "3m", "6m", "12m"];

export function DesktopTopbar({
  activeSection,
  period,
  onPeriodChange,
  isPrivacyHidden,
  onTogglePrivacy,
  isAiPanelOpen,
  onToggleAiPanel,
  onOpenCommandPalette,
  onAddTransaction,
  alertsCount,
  onOpenAlerts,
}: DesktopTopbarProps) {
  const sectionMeta =
    DESKTOP_SECTIONS.find((s) => s.id === activeSection) || DESKTOP_SECTIONS[0];

  return (
    <header className="sticky top-0 z-20 h-16 px-5 lg:px-7 bg-[#060609]/85 backdrop-blur-2xl border-b border-white/[0.07] flex items-center justify-between gap-4 shrink-0">
      {/* Left: Section title */}
      <div className="min-w-0 flex flex-col">
        <h1 className="text-base lg:text-lg font-extrabold tracking-tight text-white truncate leading-tight">
          {sectionMeta.label}
        </h1>
        <p className="text-[11px] text-zinc-400 truncate hidden lg:block">
          {sectionMeta.subtitle}
        </p>
      </div>

      {/* Center/Right Controls */}
      <div className="flex items-center gap-2 lg:gap-2.5 shrink-0">
        {/* Global Period Switcher */}
        <div
          className="flex items-center p-1 rounded-xl bg-white/[0.04] border border-white/[0.08]"
          role="group"
          aria-label="Período global do dashboard"
        >
          {PERIOD_KEYS.map((key) => {
            const active = period === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onPeriodChange(key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-white text-black shadow-sm"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {DESKTOP_PERIOD_LABELS[key]}
              </button>
            );
          })}
        </div>

        {/* Command Palette Trigger (Ctrl+K) */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="hidden xl:flex items-center gap-2.5 h-9 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer w-52 justify-between"
          title="Busca global e comandos (Ctrl+K)"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="truncate">Buscar ou comandar...</span>
          </span>
          <kbd className="px-1.5 py-0.5 rounded bg-black/50 border border-white/10 text-[10px] font-mono text-zinc-400 shrink-0">
            Ctrl K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Busca global (Ctrl+K)"
          title="Busca global (Ctrl+K)"
          className="xl:hidden w-9 h-9 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer transition-colors"
        >
          <Search className="w-4 h-4" />
        </button>

        {/* Privacy Toggle (P) */}
        <button
          type="button"
          onClick={onTogglePrivacy}
          aria-label={isPrivacyHidden ? "Mostrar valores (P)" : "Ocultar valores (P)"}
          title={isPrivacyHidden ? "Mostrar valores (P)" : "Ocultar valores (P)"}
          className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
            isPrivacyHidden
              ? "bg-amber-500/15 border-amber-400/40 text-amber-300"
              : "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.09] text-zinc-300 hover:text-white"
          }`}
        >
          {isPrivacyHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>

        {/* Alerts */}
        <button
          type="button"
          data-alerts-trigger="true"
          onClick={onOpenAlerts}
          aria-label="Alertas preditivos"
          title="Alertas preditivos"
          className="relative w-9 h-9 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer transition-colors"
        >
          <Bell className="w-4 h-4" />
          {alertsCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#ccff00] text-black text-[9px] font-black flex items-center justify-center border border-black">
              {alertsCount > 9 ? "9+" : alertsCount}
            </span>
          )}
        </button>

        {/* Dockable AI Panel Toggle (I) */}
        <button
          type="button"
          onClick={onToggleAiPanel}
          title="Abrir/fechar painel Cofrinho IA (I)"
          className={`h-9 px-3 rounded-xl border flex items-center gap-2 text-xs font-semibold cursor-pointer transition-all ${
            isAiPanelOpen
              ? "bg-[#ccff00]/15 border-[#ccff00]/45 text-[#ccff00]"
              : "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.09] text-zinc-200 hover:text-white"
          }`}
        >
          <PiggyBank className="w-4 h-4 text-[#ccff00]" />
          <span className="hidden lg:inline">Cofrinho IA</span>
          <Sparkles className="w-3 h-3 text-[#ccff00]" />
        </button>

        {/* Primary CTA: New Transaction (N) */}
        <button
          type="button"
          onClick={onAddTransaction}
          title="Novo lançamento (N)"
          className="h-9 px-3.5 rounded-xl bg-[#ccff00] hover:brightness-110 active:scale-[0.98] text-black text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all shadow-[0_0_20px_rgba(204,255,0,0.22)]"
        >
          <Plus className="w-4 h-4 stroke-[2.6]" />
          <span className="hidden sm:inline">Novo</span>
          <kbd className="hidden xl:inline ml-1 px-1 py-0.5 rounded bg-black/15 text-[10px] font-mono">
            N
          </kbd>
        </button>
      </div>
    </header>
  );
}
