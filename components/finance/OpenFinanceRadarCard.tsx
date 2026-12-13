"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  CopyCheck,
  EyeOff,
  Loader2,
  Radar,
  Repeat,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { ExtratoTransaction, Person } from "@/types/finance";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";
import {
  analyzeOpenFinanceRadar,
  PixSplitMatchAlert,
  PossibleDuplicateAlert,
  UndiscoveredSubscriptionAlert,
} from "@/lib/openFinanceIntelligence";
import {
  settlePersonSplitsAction,
  updateTransactionAction,
} from "@/app/actions/transactions";

export interface OpenFinanceRadarCardProps {
  allTransactions: ExtratoTransaction[];
  people: Person[];
  isPrivacyHidden: boolean;
  onActionComplete?: () => void;
  onSelectTransaction?: (txId: string) => void;
}

type RadarFilterTab = "all" | "pix" | "subscriptions" | "hikes" | "duplicates";

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatShortDate(dateStr: string): string {
  if (!dateStr) return "";
  const parts = dateStr.split("T")[0].split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
}

function formatTxDateTime(dateStr?: string): string {
  if (!dateStr) return "";
  const [datePart, timePart] = dateStr.split("T");
  const parts = datePart.split("-");
  const formattedDate =
    parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
  if (timePart) {
    const hm = timePart.slice(0, 5);
    if (/^\d{2}:\d{2}$/.test(hm) && hm !== "00:00") {
      return `${formattedDate} às ${hm}`;
    }
  }
  return formattedDate;
}

export function OpenFinanceRadarCard({
  allTransactions,
  people,
  isPrivacyHidden,
  onActionComplete,
  onSelectTransaction,
}: OpenFinanceRadarCardProps) {
  const router = useRouter();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<RadarFilterTab>("all");
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const report = useMemo(
    () => analyzeOpenFinanceRadar(allTransactions, people),
    [allTransactions, people]
  );

  const transactionsById = useMemo(() => {
    const map = new Map<string, ExtratoTransaction>();
    for (const tx of allTransactions) {
      map.set(tx.id, tx);
    }
    return map;
  }, [allTransactions]);

  const priceHikes = useMemo(
    () => report.priceHikes.filter((item) => !dismissedIds.has(item.id)),
    [report.priceHikes, dismissedIds]
  );
  const possibleDuplicates = useMemo(
    () => report.possibleDuplicates.filter((item) => !dismissedIds.has(item.id)),
    [report.possibleDuplicates, dismissedIds]
  );
  const undiscoveredSubscriptions = useMemo(
    () => report.undiscoveredSubscriptions.filter((item) => !dismissedIds.has(item.id)),
    [report.undiscoveredSubscriptions, dismissedIds]
  );
  const pixSplitMatches = useMemo(
    () => report.pixSplitMatches.filter((item) => !dismissedIds.has(item.id)),
    [report.pixSplitMatches, dismissedIds]
  );

  const totalAlerts =
    priceHikes.length +
    possibleDuplicates.length +
    undiscoveredSubscriptions.length +
    pixSplitMatches.length;

  const markDismissed = (id: string) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const handleMarkAsSubscription = async (item: UndiscoveredSubscriptionAlert) => {
    setBusyId(item.id);
    setFeedback(null);
    try {
      const res = await updateTransactionAction(item.latestTransactionId, {
        isFixed: true,
      });
      if (!res.success) {
        setFeedback({
          type: "error",
          message: res.error || "Não foi possível marcar como assinatura.",
        });
        return;
      }
      markDismissed(item.id);
      setFeedback({
        type: "success",
        message: `${item.merchantName} marcada como assinatura recorrente.`,
      });
      router.refresh();
      onActionComplete?.();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao marcar assinatura.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSettlePixSplit = async (match: PixSplitMatchAlert) => {
    setBusyId(match.id);
    setFeedback(null);
    try {
      const res = await settlePersonSplitsAction(
        match.personId,
        undefined,
        match.dueNowTransactionIds.length > 0 ? match.dueNowTransactionIds : undefined
      );
      if (!res.success) {
        setFeedback({
          type: "error",
          message: res.error || "Não foi possível quitar o rateio.",
        });
        return;
      }
      markDismissed(match.id);
      setFeedback({
        type: "success",
        message: `Rateio de ${match.personName} quitado com sucesso.`,
      });
      router.refresh();
      onActionComplete?.();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao quitar rateio.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleHideDuplicate = async (dup: PossibleDuplicateAlert) => {
    setBusyId(dup.id);
    setFeedback(null);
    try {
      const res = await updateTransactionAction(dup.secondTransactionId, {
        isHidden: true,
      });
      if (!res.success) {
        setFeedback({
          type: "error",
          message: res.error || "Não foi possível ocultar a duplicata.",
        });
        return;
      }
      markDismissed(dup.id);
      setFeedback({
        type: "success",
        message: `Cobrança duplicada de ${dup.merchantName} ocultada.`,
      });
      router.refresh();
      onActionComplete?.();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao ocultar duplicata.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const blurClass = isPrivacyHidden ? "balance-blur" : "";

  const previewHeadline = useMemo(() => {
    if (pixSplitMatches.length > 0) {
      const first = pixSplitMatches[0];
      return `Pix de ${first.personName} bate com rateio pendente`;
    }
    if (possibleDuplicates.length > 0) {
      const first = possibleDuplicates[0];
      return `Possível cobrança duplicada: ${first.merchantName}`;
    }
    if (priceHikes.length > 0) {
      const first = priceHikes[0];
      return `${first.merchantName} subiu +${first.increasePercent}%`;
    }
    if (undiscoveredSubscriptions.length > 0) {
      const first = undiscoveredSubscriptions[0];
      return `Assinatura detectada: ${first.merchantName}`;
    }
    return "Radar Open Finance: tudo certo";
  }, [pixSplitMatches, possibleDuplicates, priceHikes, undiscoveredSubscriptions]);

  const showPix = activeTab === "all" || activeTab === "pix";
  const showSubs = activeTab === "all" || activeTab === "subscriptions";
  const showHikes = activeTab === "all" || activeTab === "hikes";
  const showDups = activeTab === "all" || activeTab === "duplicates";

  return (
    <>
      {totalAlerts === 0 ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            setFeedback(null);
            setIsModalOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setFeedback(null);
              setIsModalOpen(true);
            }
          }}
          className="w-full rounded-[28px] liquid-glass-card px-5 py-4 border border-white/[0.1] flex items-center justify-between gap-3 cursor-pointer group hover:border-white/25 transition-all duration-300 active:scale-[0.99] select-none"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full liquid-glass-surface-subtle flex items-center justify-center shrink-0 text-[#ccff00]">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-[13px] font-semibold text-zinc-200 truncate">
                Radar Open Finance: tudo certo
              </p>
              <p className="text-[11px] text-zinc-400 truncate">
                Sem duplicatas, aumentos ou rateios pendentes
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-zinc-200 transition-colors shrink-0" />
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            setFeedback(null);
            setIsModalOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setFeedback(null);
              setIsModalOpen(true);
            }
          }}
          className="w-full rounded-[28px] liquid-glass-card p-5 border border-white/[0.12] flex flex-col gap-3.5 shadow-2xl cursor-pointer group hover:border-[#ccff00]/35 transition-all duration-300 active:scale-[0.99] select-none"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#ccff00]/15 border border-[#ccff00]/30 flex items-center justify-center shrink-0 text-[#ccff00]">
                <Radar className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-[13px] font-medium text-zinc-400 group-hover:text-zinc-200 transition-colors">
                    Radar Open Finance
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ccff00] text-black tabular-nums">
                    {totalAlerts} {totalAlerts === 1 ? "insight" : "insights"}
                  </span>
                </div>
                <p className="text-sm font-bold text-white truncate mt-0.5">
                  {previewHeadline}
                </p>
              </div>
            </div>

            <div className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0">
              <ChevronRight className="w-4 h-4" />
            </div>
          </div>

          {/* Mini resumo de categorias encontradas */}
          <div className="flex flex-wrap items-center gap-1.5">
            {pixSplitMatches.length > 0 && (
              <span className="liquid-glass-pill px-2.5 py-1 rounded-full text-[11px] font-semibold text-[#ccff00] flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                {pixSplitMatches.length} Pix de rateio
              </span>
            )}
            {undiscoveredSubscriptions.length > 0 && (
              <span className="liquid-glass-pill px-2.5 py-1 rounded-full text-[11px] font-semibold text-sky-300 flex items-center gap-1">
                <Repeat className="w-3 h-3" />
                {undiscoveredSubscriptions.length} assinatura{undiscoveredSubscriptions.length > 1 ? "s" : ""}
              </span>
            )}
            {priceHikes.length > 0 && (
              <span className="liquid-glass-pill px-2.5 py-1 rounded-full text-[11px] font-semibold text-amber-300 flex items-center gap-1">
                <TrendingUp className="w-3 h-3" />
                {priceHikes.length} aumento{priceHikes.length > 1 ? "s" : ""}
              </span>
            )}
            {possibleDuplicates.length > 0 && (
              <span className="liquid-glass-pill px-2.5 py-1 rounded-full text-[11px] font-semibold text-rose-300 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                {possibleDuplicates.length} duplicata{possibleDuplicates.length > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
      )}

      <BottomSheetModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Radar Open Finance"
        subtitle={
          totalAlerts > 0
            ? `${totalAlerts} ${totalAlerts === 1 ? "alerta inteligente encontrado" : "alertas inteligentes encontrados"}`
            : "Monitoramento automático pós-sincronização"
        }
      >
        <div className="flex flex-col gap-4">
          {/* Feedback de ação */}
          {feedback && (
            <div
              className={`rounded-2xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 border ${
                feedback.type === "success"
                  ? "bg-emerald-500/15 border-emerald-400/30 text-emerald-200"
                  : "bg-rose-500/15 border-rose-400/30 text-rose-200"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {totalAlerts === 0 ? (
            <div className="rounded-[24px] liquid-glass-surface-subtle p-6 text-center flex flex-col items-center gap-2.5">
              <div className="w-12 h-12 rounded-full bg-[#ccff00]/15 border border-[#ccff00]/30 flex items-center justify-center text-[#ccff00]">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-white">
                Radar Open Finance: tudo certo
              </p>
              <p className="text-xs text-zinc-400 max-w-[280px]">
                Nenhum aumento inesperado, cobrança duplicada, assinatura oculta ou Pix de rateio pendente foi detectado agora.
              </p>
            </div>
          ) : (
            <>
              {/* Filtros rápidos */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveTab("all")}
                  className={`liquid-glass-pill px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-all ${
                    activeTab === "all" ? "active" : "text-zinc-300"
                  }`}
                >
                  Todos ({totalAlerts})
                </button>
                {pixSplitMatches.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("pix")}
                    className={`liquid-glass-pill px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-all ${
                      activeTab === "pix" ? "active" : "text-zinc-300"
                    }`}
                  >
                    Pix ({pixSplitMatches.length})
                  </button>
                )}
                {undiscoveredSubscriptions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("subscriptions")}
                    className={`liquid-glass-pill px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-all ${
                      activeTab === "subscriptions" ? "active" : "text-zinc-300"
                    }`}
                  >
                    Assinaturas ({undiscoveredSubscriptions.length})
                  </button>
                )}
                {priceHikes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("hikes")}
                    className={`liquid-glass-pill px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-all ${
                      activeTab === "hikes" ? "active" : "text-zinc-300"
                    }`}
                  >
                    Aumentos ({priceHikes.length})
                  </button>
                )}
                {possibleDuplicates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("duplicates")}
                    className={`liquid-glass-pill px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-all ${
                      activeTab === "duplicates" ? "active" : "text-zinc-300"
                    }`}
                  >
                    Duplicatas ({possibleDuplicates.length})
                  </button>
                )}
              </div>

              {/* 1. Matches de Pix recebido com rateios pendentes */}
              {showPix && pixSplitMatches.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-1">
                    Pix recebido de rateio
                  </h3>
                  {pixSplitMatches.map((match) => {
                    const isBusy = busyId === match.id;
                    return (
                      <div
                        key={match.id}
                        className="rounded-2xl liquid-glass-surface-subtle p-3.5 flex flex-col gap-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-white truncate">
                                {match.personName}
                              </span>
                              {match.amountMatchesExact && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ccff00]/15 text-[#ccff00] border border-[#ccff00]/30">
                                  Valor exato
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-zinc-400 truncate mt-0.5">
                              Pix recebido ({match.transactionTitle}) em{" "}
                              {formatShortDate(match.transactionDate)}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className={`text-sm font-extrabold text-[#ccff00] tabular-nums ${blurClass}`}>
                              +R$ {formatCurrency(match.receivedAmount)}
                            </p>
                            <p className={`text-[11px] text-zinc-400 tabular-nums ${blurClass}`}>
                              Deve R$ {formatCurrency(match.pendingTotalOwed)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                          <span className="text-[11px] text-zinc-400">
                            {match.pendingSplitsCount}{" "}
                            {match.pendingSplitsCount === 1 ? "pendência em aberto" : "pendências em aberto"}
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSettlePixSplit(match)}
                            className="liquid-glass-btn-accent px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            Quitar rateio
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              {/* 2. Assinaturas não descobertas */}
              {showSubs && undiscoveredSubscriptions.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-1">
                    Assinaturas detectadas
                  </h3>
                  {undiscoveredSubscriptions.map((sub) => {
                    const isBusy = busyId === sub.id;
                    return (
                      <div
                        key={sub.id}
                        className="rounded-2xl liquid-glass-surface-subtle p-3.5 flex flex-col gap-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">
                              {sub.merchantName}
                            </p>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              Cobrado em {sub.distinctMonthsCount} meses distintos • última em{" "}
                              {formatShortDate(sub.latestDate)}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className={`text-sm font-extrabold text-white tabular-nums ${blurClass}`}>
                              R$ {formatCurrency(sub.latestAmount)}
                            </p>
                            <p className={`text-[11px] text-zinc-400 tabular-nums ${blurClass}`}>
                              média R$ {formatCurrency(sub.averageAmount)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/[0.06]">
                          <button
                            type="button"
                            onClick={() => markDismissed(sub.id)}
                            className="px-3 py-1.5 rounded-full text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
                          >
                            Ignorar
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleMarkAsSubscription(sub)}
                            className="liquid-glass-btn px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#ccff00] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Repeat className="w-3.5 h-3.5" />
                            )}
                            Marcar como assinatura
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              {/* 3. Aumentos de preço >= 5% */}
              {showHikes && priceHikes.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-1">
                    Aumentos de preço (≥ 5%)
                  </h3>
                  {priceHikes.map((hike) => (
                    <div
                      key={hike.id}
                      className="rounded-2xl liquid-glass-surface-subtle p-3.5 flex flex-col gap-2"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-white truncate">
                              {hike.merchantName}
                            </p>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30 tabular-nums">
                              +{hike.increasePercent}%
                            </span>
                          </div>
                          <p className="text-xs text-zinc-400 mt-0.5">
                            {formatShortDate(hike.previousDate)} → {formatShortDate(hike.currentDate)}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`text-sm font-extrabold text-amber-300 tabular-nums ${blurClass}`}>
                            R$ {formatCurrency(hike.currentAmount)}
                          </p>
                          <p className={`text-[11px] text-zinc-400 tabular-nums ${blurClass}`}>
                            antes R$ {formatCurrency(hike.previousAmount)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                        <span className={`text-[11px] text-zinc-400 flex items-center gap-1 ${blurClass}`}>
                          <ArrowUpRight className="w-3 h-3 text-amber-400" />
                          +R$ {formatCurrency(hike.increaseAmount)} por cobrança
                        </span>
                        <button
                          type="button"
                          onClick={() => markDismissed(hike.id)}
                          className="liquid-glass-btn px-3 py-1 rounded-full text-[11px] font-semibold text-zinc-200 cursor-pointer"
                        >
                          Entendido
                        </button>
                      </div>
                    </div>
                  ))}
                </section>
              )}

              {/* 4. Possíveis duplicatas em até 48h */}
              {showDups && possibleDuplicates.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-1">
                    Possíveis duplicatas (até 48h)
                  </h3>
                  {possibleDuplicates.map((dup) => {
                    const isBusy = busyId === dup.id;
                    const firstTx = transactionsById.get(dup.firstTransactionId);
                    const secondTx = transactionsById.get(dup.secondTransactionId);
                    const duplicateEntries = [
                      {
                        label: "1º lançamento",
                        txId: dup.firstTransactionId,
                        tx: firstTx,
                        fallbackDate: dup.firstDate,
                      },
                      {
                        label: "2º lançamento",
                        txId: dup.secondTransactionId,
                        tx: secondTx,
                        fallbackDate: dup.secondDate,
                      },
                    ];

                    return (
                      <div
                        key={dup.id}
                        className="rounded-2xl liquid-glass-surface-subtle p-3.5 flex flex-col gap-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <CopyCheck className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                              <p className="text-sm font-bold text-white truncate">
                                {dup.merchantName}
                              </p>
                            </div>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              2 cobranças em {dup.hoursApart === 0 ? "menos de 1h" : `${dup.hoursApart}h`} (
                              {formatShortDate(dup.firstDate)} e {formatShortDate(dup.secondDate)})
                            </p>
                          </div>
                          <p className={`text-sm font-extrabold text-rose-300 tabular-nums shrink-0 ${blurClass}`}>
                            R$ {formatCurrency(dup.amount)}
                          </p>
                        </div>

                        {/* Lançamentos comparados */}
                        <div className="flex flex-col gap-1.5">
                          {duplicateEntries.map(({ label, txId, tx, fallbackDate }) => {
                            const title = tx?.title || dup.merchantName;
                            const description =
                              tx?.description && tx.description.trim() !== title.trim()
                                ? tx.description
                                : null;
                            const dateText = formatTxDateTime(tx?.transactionDate || fallbackDate);
                            const metaParts = [
                              dateText,
                              tx?.accountOrCard || tx?.accountName,
                              tx?.paymentMethod,
                              tx?.categoryName,
                            ].filter(Boolean);
                            const amount = tx ? Number(tx.amount || 0) : dup.amount;
                            const isClickable = Boolean(onSelectTransaction);

                            return (
                              <div
                                key={`${dup.id}-${txId}`}
                                role={isClickable ? "button" : undefined}
                                tabIndex={isClickable ? 0 : undefined}
                                onClick={() => onSelectTransaction?.(txId)}
                                onKeyDown={(e) => {
                                  if (onSelectTransaction && (e.key === "Enter" || e.key === " ")) {
                                    e.preventDefault();
                                    onSelectTransaction(txId);
                                  }
                                }}
                                className={`rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                                  isClickable
                                    ? "hover:bg-white/[0.07] active:scale-[0.99] cursor-pointer"
                                    : ""
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-300">
                                      {label}
                                    </span>
                                    {tx?.origin === "open_finance" && (
                                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-sky-500/15 text-sky-300">
                                        Open Finance
                                      </span>
                                    )}
                                    {tx?.origin === "manual" && (
                                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-zinc-500/20 text-zinc-300">
                                        Manual
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs font-semibold text-white truncate mt-1">
                                    {title}
                                  </p>
                                  {description && (
                                    <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                                      {description}
                                    </p>
                                  )}
                                  {metaParts.length > 0 && (
                                    <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                                      {metaParts.join(" • ")}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className={`text-xs font-bold text-zinc-200 tabular-nums ${blurClass}`}>
                                    R$ {formatCurrency(amount)}
                                  </span>
                                  {isClickable && (
                                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/[0.06]">
                          <button
                            type="button"
                            onClick={() => markDismissed(dup.id)}
                            className="px-3 py-1.5 rounded-full text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
                          >
                            Não é duplicata
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleHideDuplicate(dup)}
                            className="liquid-glass-btn px-3.5 py-1.5 rounded-full text-xs font-semibold text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                            Ocultar duplicata
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}
            </>
          )}
        </div>
      </BottomSheetModal>
    </>
  );
}
