"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Download,
  Eye,
  PiggyBank,
  Plus,
  ReceiptText,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { Portal } from "@/components/ui/Portal";
import { ExtratoTransaction } from "@/types/finance";
import {
  DESKTOP_PERIOD_LABELS,
  DesktopPeriodKey,
  formatCurrencyBRL,
} from "@/lib/desktopAnalytics";
import { DESKTOP_SECTIONS, DesktopNavSection } from "./types";

export interface DesktopCommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  transactions: ExtratoTransaction[];
  isPrivacyHidden: boolean;
  onNavigateSection: (section: DesktopNavSection) => void;
  onSelectTransaction: (txId: string) => void;
  onNewTransaction: () => void;
  onTogglePrivacy: () => void;
  onToggleAiPanel: () => void;
  onExportCsv: () => void;
  onPeriodChange: (period: DesktopPeriodKey) => void;
}

interface CommandItem {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  badge?: string;
  icon: "nav" | "action" | "tx";
  run: () => void;
}

export function DesktopCommandPalette({
  isOpen,
  onClose,
  transactions,
  isPrivacyHidden,
  onNavigateSection,
  onSelectTransaction,
  onNewTransaction,
  onTogglePrivacy,
  onToggleAiPanel,
  onExportCsv,
  onPeriodChange,
}: DesktopCommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const inputRef = useRef<HTMLInputElement>(null);

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setQuery("");
      setSelectedIndex(0);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [isOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();

    const quickActions: CommandItem[] = [
      {
        id: "act-new",
        group: "Ações Rápidas",
        label: "Novo lançamento",
        subtitle: "Registrar receita, despesa ou compra parcelada",
        badge: "N",
        icon: "action",
        run: () => {
          onClose();
          onNewTransaction();
        },
      },
      {
        id: "act-ai",
        group: "Ações Rápidas",
        label: "Abrir / fechar Cofrinho IA",
        subtitle: "Painel lateral do assistente financeiro",
        badge: "I",
        icon: "action",
        run: () => {
          onClose();
          onToggleAiPanel();
        },
      },
      {
        id: "act-privacy",
        group: "Ações Rápidas",
        label: isPrivacyHidden ? "Mostrar valores" : "Ocultar valores (Modo Privacidade)",
        subtitle: "Alterna desfoque nos valores financeiros",
        badge: "P",
        icon: "action",
        run: () => {
          onClose();
          onTogglePrivacy();
        },
      },
      {
        id: "act-csv",
        group: "Ações Rápidas",
        label: "Exportar extrato completo em CSV",
        subtitle: "Baixar planilha compatível com Excel / Sheets",
        icon: "action",
        run: () => {
          onClose();
          onExportCsv();
        },
      },
      ...(["month", "3m", "6m", "12m"] as DesktopPeriodKey[]).map((pk) => ({
        id: `act-period-${pk}`,
        group: "Período do Dashboard",
        label: `Alterar período para ${DESKTOP_PERIOD_LABELS[pk]}`,
        subtitle: "Atualiza todos os gráficos da Visão Geral",
        icon: "action" as const,
        run: () => {
          onPeriodChange(pk);
          onClose();
        },
      })),
    ];

    const navItems: CommandItem[] = DESKTOP_SECTIONS.map((s) => ({
      id: `nav-${s.id}`,
      group: "Navegação",
      label: s.label,
      subtitle: s.subtitle,
      badge: s.shortcut,
      icon: "nav",
      run: () => {
        onNavigateSection(s.id);
        onClose();
      },
    }));

    const txMatches: CommandItem[] = (q.length >= 2 ? transactions : transactions.slice(0, 6))
      .filter((tx) => {
        if (!q) return true;
        const hay = `${tx.title} ${tx.description} ${tx.categoryName || ""} ${tx.accountOrCard || ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8)
      .map((tx) => ({
        id: `tx-${tx.id}`,
        group: "Transações",
        label: tx.title || tx.description || "Transação",
        subtitle: `${tx.categoryName || "Sem categoria"} • ${tx.formattedDate || tx.transactionDate.slice(0, 10)}`,
        badge: isPrivacyHidden
          ? "••••"
          : formatCurrencyBRL(tx.type === "expense" ? -tx.amount : tx.amount, true),
        icon: "tx",
        run: () => {
          onClose();
          onSelectTransaction(tx.id);
        },
      }));

    const all = [...quickActions, ...navItems];
    const filteredBase = q
      ? all.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            (item.subtitle || "").toLowerCase().includes(q) ||
            item.group.toLowerCase().includes(q)
        )
      : [...quickActions.slice(0, 4), ...navItems];

    return [...filteredBase, ...txMatches];
  }, [
    query,
    transactions,
    isPrivacyHidden,
    onClose,
    onNewTransaction,
    onToggleAiPanel,
    onTogglePrivacy,
    onExportCsv,
    onPeriodChange,
    onNavigateSection,
    onSelectTransaction,
  ]);

  const safeIndex = Math.min(selectedIndex, Math.max(0, items.length - 1));

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          items.length ? (prev - 1 + items.length) % items.length : 0
        );
      } else if (e.key === "Enter" && items[safeIndex]) {
        e.preventDefault();
        items[safeIndex].run();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, items, safeIndex, onClose]);

  if (!isOpen) return null;

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[130] bg-black/75 backdrop-blur-md flex items-start justify-center pt-[12vh] px-4"
        role="dialog"
        aria-modal="true"
        aria-label="Paleta de comandos"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="w-full max-w-2xl rounded-2xl bg-[#101015]/95 border border-white/[0.14] shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col">
          {/* Search Input */}
          <div className="flex items-center gap-3 px-4 h-14 border-b border-white/[0.08]">
            <Search className="w-4 h-4 text-[#ccff00] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              placeholder="Buscar páginas, transações, categorias ou comandos..."
              className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 outline-none"
            />
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
              aria-label="Fechar busca"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Results */}
          <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
            {items.length === 0 ? (
              <div className="py-12 text-center text-sm text-zinc-500">
                Nenhum resultado encontrado para &ldquo;{query}&rdquo;.
              </div>
            ) : (
              items.map((item, idx) => {
                const isSelected = idx === safeIndex;
                const prevGroup = idx > 0 ? items[idx - 1].group : null;
                const showGroupHeader = item.group !== prevGroup;

                return (
                  <React.Fragment key={item.id}>
                    {showGroupHeader && (
                      <div className="px-3 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                        {item.group}
                      </div>
                    )}
                    <button
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={item.run}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-[#ccff00]/14 text-white border border-[#ccff00]/30"
                          : "text-zinc-300 hover:bg-white/[0.05] border border-transparent"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected
                              ? "bg-[#ccff00]/20 text-[#ccff00]"
                              : "bg-white/[0.05] text-zinc-400"
                          }`}
                        >
                          {item.id === "act-new" ? (
                            <Plus className="w-4 h-4" />
                          ) : item.id === "act-ai" ? (
                            <PiggyBank className="w-4 h-4" />
                          ) : item.id === "act-privacy" ? (
                            <Eye className="w-4 h-4" />
                          ) : item.id === "act-csv" ? (
                            <Download className="w-4 h-4" />
                          ) : item.icon === "tx" ? (
                            <ReceiptText className="w-4 h-4" />
                          ) : item.icon === "action" ? (
                            <Sparkles className="w-4 h-4" />
                          ) : (
                            <ArrowRight className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{item.label}</div>
                          {item.subtitle && (
                            <div className="text-[11px] text-zinc-400 truncate">
                              {item.subtitle}
                            </div>
                          )}
                        </div>
                      </div>
                      {item.badge && (
                        <span className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.09] text-[11px] font-mono text-zinc-300 shrink-0 tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </div>

          {/* Footer hints */}
          <div className="px-4 py-2.5 border-t border-white/[0.07] bg-black/30 flex items-center justify-between text-[11px] text-zinc-500">
            <div className="flex items-center gap-3">
              <span>↑↓ navegar</span>
              <span>↵ selecionar</span>
              <span>Esc fechar</span>
            </div>
            <span>Atalhos: N Novo • P Privacidade • I IA</span>
          </div>
        </div>
      </div>
    </Portal>
  );
}
