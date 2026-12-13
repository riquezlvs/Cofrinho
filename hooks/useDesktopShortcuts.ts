"use client";

import { useEffect } from "react";

export interface DesktopShortcutsOptions {
  enabled: boolean;
  onToggleCommandPalette: () => void;
  onNewTransaction: () => void;
  onTogglePrivacy: () => void;
  onToggleAiPanel: () => void;
  onNavigateIndex?: (index: number) => void;
  onEscape?: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return false;
}

/**
 * Atalhos de teclado globais para produtividade no modo Desktop/PC.
 * - Ctrl+K / Cmd+K: Command Palette
 * - N: Novo lançamento
 * - P: Alternar privacidade
 * - I: Alternar painel lateral Cofrinho IA
 * - 1..6: Navegação rápida entre módulos principais
 * - Esc: Fechar painéis/modais
 */
export function useDesktopShortcuts({
  enabled,
  onToggleCommandPalette,
  onNewTransaction,
  onTogglePrivacy,
  onToggleAiPanel,
  onNavigateIndex,
  onEscape,
}: DesktopShortcutsOptions) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();

      // Ctrl+K / Cmd+K funciona mesmo dentro de inputs
      if ((e.ctrlKey || e.metaKey) && key === "k") {
        e.preventDefault();
        onToggleCommandPalette();
        return;
      }

      if (key === "escape" && onEscape) {
        onEscape();
        return;
      }

      // Ignora demais atalhos se houver modificadores ou foco em campo editável
      if (e.ctrlKey || e.metaKey || e.altKey || isEditableTarget(e.target)) {
        return;
      }

      if (key === "n") {
        e.preventDefault();
        onNewTransaction();
        return;
      }

      if (key === "p") {
        e.preventDefault();
        onTogglePrivacy();
        return;
      }

      if (key === "i") {
        e.preventDefault();
        onToggleAiPanel();
        return;
      }

      if (onNavigateIndex && key >= "1" && key <= "6") {
        e.preventDefault();
        onNavigateIndex(Number(key) - 1);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    enabled,
    onToggleCommandPalette,
    onNewTransaction,
    onTogglePrivacy,
    onToggleAiPanel,
    onNavigateIndex,
    onEscape,
  ]);
}
