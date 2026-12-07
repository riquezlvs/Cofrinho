"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Archive,
  Calendar,
  Check,
  ChevronDown,
  Link2,
  Loader2,
  Plane,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Unlink,
  Users,
} from "lucide-react";
import { ExtratoTransaction } from "@/types/finance";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  createEventAction,
  deleteEventAction,
  FinanceEvent,
  getEventsAction,
  linkTransactionToEventAction,
  toggleEventActiveAction,
} from "@/app/actions/events";

export interface EventsModeScreenProps {
  isOpen: boolean;
  onClose: () => void;
  allTransactions: ExtratoTransaction[];
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  onSelectTransaction?: (txId: string) => void;
}

type EventsTab = "active" | "archived";

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateShort(dateStr?: string | null): string {
  if (!dateStr) return "";
  const clean = dateStr.split("T")[0];
  const parts = clean.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/** Tela de Modo Viagem e Eventos para agrupar gastos atípicos isolados da média mensal. */
export function EventsModeScreen({
  isOpen,
  onClose,
  allTransactions,
  isPrivacyHidden,
  onTogglePrivacy,
  onSelectTransaction,
}: EventsModeScreenProps) {
  const [events, setEvents] = useState<FinanceEvent[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<EventsTab>("active");
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modal de criação de evento
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newBudget, setNewBudget] = useState("");
  const [newIsolate, setNewIsolate] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  // Modal de vínculo de transações
  const [linkingEventId, setLinkingEventId] = useState<string | null>(null);
  const [txSearch, setTxSearch] = useState("");
  const [togglingTxId, setTogglingTxId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const fetchEvents = async () => {
      try {
        const res = await getEventsAction();
        if (cancelled) return;
        if (!res.success || !res.data) {
          setErrorMsg(res.error || "Não foi possível carregar os eventos.");
        } else {
          setEvents(res.data);
          setErrorMsg(null);
        }
      } catch (err) {
        if (cancelled) return;
        console.error("Erro ao carregar eventos:", err);
        setErrorMsg("Erro inesperado ao carregar eventos.");
      } finally {
        if (!cancelled) {
          setHasLoadedOnce(true);
        }
      }
    };

    void fetchEvents();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const isLoading = !hasLoadedOnce && events.length === 0;

  const txMap = useMemo(() => {
    const map = new Map<string, ExtratoTransaction>();
    for (const tx of allTransactions) {
      map.set(tx.id, tx);
    }
    return map;
  }, [allTransactions]);

  const txToEventMap = useMemo(() => {
    const map = new Map<string, FinanceEvent>();
    for (const ev of events) {
      for (const txId of ev.linkedTransactionIds) {
        map.set(txId, ev);
      }
    }
    return map;
  }, [events]);

  const eventStats = useMemo(() => {
    return events.map((ev) => {
      const linkedTxs = ev.linkedTransactionIds
        .map((id) => txMap.get(id))
        .filter((tx): tx is ExtratoTransaction => Boolean(tx && !tx.isHidden))
        .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));

      const totalSpent = linkedTxs.reduce(
        (sum, tx) => (tx.type === "expense" ? sum + tx.amount : sum),
        0
      );

      let totalSplits = 0;
      let pendingSplits = 0;
      let splitEntriesCount = 0;

      for (const tx of linkedTxs) {
        for (const sp of tx.splits || []) {
          if (sp.direction === "payable") continue;
          const amount = Number(sp.amountOwed || 0);
          totalSplits += amount;
          splitEntriesCount += 1;
          if (!sp.isPaid) {
            pendingSplits += amount;
          }
        }
      }

      return {
        event: ev,
        linkedTxs,
        totalSpent: Number(totalSpent.toFixed(2)),
        totalSplits: Number(totalSplits.toFixed(2)),
        pendingSplits: Number(pendingSplits.toFixed(2)),
        splitEntriesCount,
      };
    });
  }, [events, txMap]);

  const activeCount = useMemo(
    () => eventStats.filter((item) => item.event.isActive).length,
    [eventStats]
  );
  const archivedCount = eventStats.length - activeCount;

  const filteredEvents = useMemo(
    () =>
      eventStats.filter((item) =>
        activeTab === "active" ? item.event.isActive : !item.event.isActive
      ),
    [eventStats, activeTab]
  );

  const totalTabSpent = useMemo(
    () =>
      Number(
        filteredEvents.reduce((sum, item) => sum + item.totalSpent, 0).toFixed(2)
      ),
    [filteredEvents]
  );

  const isolatedActiveCount = useMemo(
    () =>
      eventStats.filter(
        (item) => item.event.isActive && item.event.isolateFromMonthlyAverage
      ).length,
    [eventStats]
  );

  const linkingEvent = useMemo(
    () => events.find((ev) => ev.id === linkingEventId) ?? null,
    [events, linkingEventId]
  );

  const selectableTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return allTransactions
      .filter((tx) => !tx.isHidden)
      .filter((tx) => {
        if (!q) return true;
        return (
          tx.title.toLowerCase().includes(q) ||
          (tx.categoryName || "").toLowerCase().includes(q) ||
          (tx.accountOrCard || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));
  }, [allTransactions, txSearch]);

  if (!isOpen) return null;

  const resetCreateForm = () => {
    setNewName("");
    setNewDescription("");
    setNewStartDate("");
    setNewEndDate("");
    setNewBudget("");
    setNewIsolate(true);
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setErrorMsg("Informe o nome da viagem ou evento.");
      return;
    }

    const parsedBudget = newBudget.trim()
      ? parseFloat(newBudget.replace(",", "."))
      : undefined;

    if (
      parsedBudget !== undefined &&
      (Number.isNaN(parsedBudget) || parsedBudget < 0)
    ) {
      setErrorMsg("Informe um orçamento válido.");
      return;
    }

    setIsCreating(true);
    setErrorMsg(null);
    try {
      const res = await createEventAction({
        name: trimmedName,
        description: newDescription.trim() || undefined,
        startDate: newStartDate || undefined,
        endDate: newEndDate || undefined,
        budget: parsedBudget,
        isolateFromMonthlyAverage: newIsolate,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error || "Não foi possível criar o evento.");
        return;
      }

      setEvents((prev) => [res.data!, ...prev]);
      setActiveTab("active");
      setExpandedEventId(res.data.id);
      resetCreateForm();
      setIsCreateOpen(false);
    } catch (err) {
      console.error("Erro ao criar evento:", err);
      setErrorMsg("Erro inesperado ao criar evento.");
    } finally {
      setIsCreating(false);
    }
  };

  const handleToggleActive = async (ev: FinanceEvent) => {
    setBusyEventId(ev.id);
    setErrorMsg(null);
    try {
      const res = await toggleEventActiveAction(ev.id, !ev.isActive);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível atualizar o evento.");
        return;
      }
      setEvents((prev) =>
        prev.map((item) =>
          item.id === ev.id ? { ...item, isActive: !ev.isActive } : item
        )
      );
    } catch (err) {
      console.error("Erro ao alternar status do evento:", err);
      setErrorMsg("Erro inesperado ao atualizar evento.");
    } finally {
      setBusyEventId(null);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    setBusyEventId(eventId);
    setErrorMsg(null);
    try {
      const res = await deleteEventAction(eventId);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível excluir o evento.");
        return;
      }
      setEvents((prev) => prev.filter((item) => item.id !== eventId));
      setConfirmDeleteId(null);
    } catch (err) {
      console.error("Erro ao excluir evento:", err);
      setErrorMsg("Erro inesperado ao excluir evento.");
    } finally {
      setBusyEventId(null);
    }
  };

  const handleToggleTransactionLink = async (
    txId: string,
    targetEventId: string | null
  ) => {
    setTogglingTxId(txId);
    setErrorMsg(null);
    try {
      const res = await linkTransactionToEventAction(txId, targetEventId);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível atualizar vínculo.");
        return;
      }
      setEvents((prev) =>
        prev.map((ev) => {
          const withoutTx = ev.linkedTransactionIds.filter((id) => id !== txId);
          if (targetEventId && ev.id === targetEventId) {
            return { ...ev, linkedTransactionIds: [...withoutTx, txId] };
          }
          return { ...ev, linkedTransactionIds: withoutTx };
        })
      );
    } catch (err) {
      console.error("Erro ao vincular transação:", err);
      setErrorMsg("Erro inesperado ao vincular transação.");
    } finally {
      setTogglingTxId(null);
    }
  };

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Modo Viagem e Eventos"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="aurora"
      rightSlot={
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setIsCreateOpen(true);
          }}
          className="h-11 px-4 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Novo evento
        </button>
      }
    >
      <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-8 space-y-5">
        {/* Hero Summary */}
        <div className="pt-1 space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Modo Viagem & Eventos
          </span>
          <div className="flex items-baseline justify-between gap-2">
            <h2
              className={`text-3xl font-black tracking-tight text-white ${
                isPrivacyHidden ? "balance-blur" : ""
              }`}
            >
              R$ {formatCurrency(totalTabSpent)}
            </h2>
            <span className="text-xs font-medium text-zinc-400">
              {activeTab === "active" ? "em eventos ativos" : "em encerrados"}
            </span>
          </div>
          <p className="text-xs text-zinc-400">
            {activeCount} {activeCount === 1 ? "evento ativo" : "eventos ativos"} •{" "}
            {isolatedActiveCount}{" "}
            {isolatedActiveCount === 1
              ? "isolado da média mensal"
              : "isolados da média mensal"}
          </p>
        </div>

        {errorMsg && (
          <div className="px-4 py-3 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        <SegmentedControl
          size="sm"
          options={[
            { value: "active", label: `Ativos (${activeCount})` },
            { value: "archived", label: `Encerrados (${archivedCount})` },
          ]}
          value={activeTab}
          onChange={(val) => setActiveTab(val)}
        />

        {isLoading ? (
          <div className="rounded-[28px] liquid-glass-card p-10 flex flex-col items-center justify-center gap-2.5 text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#ccff00]" />
            <span className="text-xs font-medium">Carregando eventos...</span>
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="rounded-[28px] liquid-glass-card p-8 text-center flex flex-col items-center gap-3">
            <div className="w-12 h-12 rounded-full liquid-glass flex items-center justify-center text-[#ccff00]">
              <Plane className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-white">
              {activeTab === "active"
                ? "Nenhum evento ou viagem ativo"
                : "Nenhum evento encerrado"}
            </p>
            <p className="text-xs text-zinc-400 max-w-[260px]">
              {activeTab === "active"
                ? "Agrupe despesas de viagens, festas ou projetos para acompanhar o orçamento sem distorcer sua média mensal."
                : "Eventos encerrados aparecem aqui para você consultar o histórico."}
            </p>
            {activeTab === "active" && (
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="mt-1 h-10 px-4 rounded-full liquid-glass-btn-accent text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Criar primeiro evento
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredEvents.map(
              ({
                event,
                linkedTxs,
                totalSpent,
                totalSplits,
                pendingSplits,
                splitEntriesCount,
              }) => {
                const isExpanded = expandedEventId === event.id;
                const isBusy = busyEventId === event.id;
                const hasBudget = Boolean(event.budget && event.budget > 0);
                const budgetVal = event.budget ?? 0;
                const pct = hasBudget
                  ? Math.round((totalSpent / budgetVal) * 100)
                  : 0;
                const clampedPct = Math.min(100, Math.max(0, pct));
                const isOverBudget = hasBudget && totalSpent > budgetVal;
                const isWarningBudget =
                  hasBudget && !isOverBudget && pct >= 80;

                const barColorClass = isOverBudget
                  ? "bg-rose-500"
                  : isWarningBudget
                  ? "bg-amber-400"
                  : "bg-[#ccff00]";

                const dateLabel =
                  event.startDate && event.endDate
                    ? `${formatDateShort(event.startDate)} – ${formatDateShort(event.endDate)}`
                    : event.startDate
                    ? `Desde ${formatDateShort(event.startDate)}`
                    : event.endDate
                    ? `Até ${formatDateShort(event.endDate)}`
                    : null;

                return (
                  <div
                    key={event.id}
                    className="rounded-[28px] liquid-glass-card overflow-hidden"
                  >
                    <div
                      onClick={() =>
                        setExpandedEventId(isExpanded ? null : event.id)
                      }
                      className="p-4 space-y-3 cursor-pointer hover:bg-white/[0.02] transition-colors"
                    >
                      {/* Top Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-2xl liquid-glass flex items-center justify-center text-[#ccff00] shrink-0">
                            <Plane className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-bold text-white truncate">
                              {event.name}
                            </h3>
                            {event.description && (
                              <p className="text-xs text-zinc-400 line-clamp-1 mt-0.5">
                                {event.description}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              {dateLabel && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium liquid-glass-pill text-zinc-300">
                                  <Calendar className="w-2.5 h-2.5 text-zinc-400" />
                                  {dateLabel}
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  event.isolateFromMonthlyAverage
                                    ? "bg-[#ccff00]/12 text-[#ccff00] border-[#ccff00]/30"
                                    : "bg-zinc-800/80 text-zinc-400 border-white/10"
                                }`}
                              >
                                <ShieldCheck className="w-2.5 h-2.5" />
                                {event.isolateFromMonthlyAverage
                                  ? "Isolado da média"
                                  : "Na média mensal"}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <span
                              className={`block text-sm font-extrabold text-white ${
                                isPrivacyHidden ? "balance-blur" : ""
                              }`}
                            >
                              R$ {formatCurrency(totalSpent)}
                            </span>
                            <span className="block text-[10px] text-zinc-400">
                              {linkedTxs.length}{" "}
                              {linkedTxs.length === 1 ? "gasto" : "gastos"}
                            </span>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
                              isExpanded ? "rotate-180 text-white" : ""
                            }`}
                          />
                        </div>
                      </div>

                      {/* Progress Bar (Gasto vs Orçamento) */}
                      {hasBudget ? (
                        <div className="space-y-1.5">
                          <div className="w-full h-2 rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              style={{ width: `${clampedPct}%` }}
                              className={`h-full rounded-full transition-all duration-500 ${barColorClass}`}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={`font-semibold ${
                                isOverBudget ? "text-rose-400" : "text-zinc-300"
                              } ${isPrivacyHidden ? "balance-blur" : ""}`}
                            >
                              {pct}% de R$ {formatCurrency(budgetVal)}
                            </span>
                            <span
                              className={`text-zinc-400 ${
                                isPrivacyHidden ? "balance-blur" : ""
                              }`}
                            >
                              {isOverBudget
                                ? `Excedeu R$ ${formatCurrency(totalSpent - budgetVal)}`
                                : `Restam R$ ${formatCurrency(budgetVal - totalSpent)}`}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-[11px] text-zinc-500">
                          <span>Sem orçamento definido</span>
                          <span>Toque para ver detalhes</span>
                        </div>
                      )}

                      {/* Total de Rateios dentro do Evento */}
                      {splitEntriesCount > 0 && (
                        <div className="px-3 py-2 rounded-2xl liquid-glass-surface-subtle flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 text-zinc-300">
                            <Users className="w-3.5 h-3.5 text-[#ccff00]" />
                            <span>Rateios no evento ({splitEntriesCount})</span>
                          </div>
                          <div
                            className={`text-right font-bold ${
                              isPrivacyHidden ? "balance-blur" : ""
                            }`}
                          >
                            <span className="text-white">
                              R$ {formatCurrency(totalSplits)}
                            </span>
                            {pendingSplits > 0 && (
                              <span className="text-[10px] text-[#ccff00] ml-1.5">
                                (R$ {formatCurrency(pendingSplits)} a receber)
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Expanded Details & Actions */}
                    {isExpanded && (
                      <div className="px-4 pb-4 pt-3 border-t border-white/[0.06] bg-black/25 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-zinc-300">
                            Transações vinculadas
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setTxSearch("");
                              setLinkingEventId(event.id);
                            }}
                            className="h-8 px-3 rounded-full liquid-glass-btn text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5 text-[#ccff00]" />
                            Vincular gastos
                          </button>
                        </div>

                        {linkedTxs.length === 0 ? (
                          <div className="py-4 px-3 rounded-2xl liquid-glass-surface-subtle text-center text-xs text-zinc-500">
                            Nenhuma transação vinculada a este evento ainda.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {linkedTxs.map((tx) => {
                              const isToggling = togglingTxId === tx.id;
                              return (
                                <div
                                  key={tx.id}
                                  onClick={() => onSelectTransaction?.(tx.id)}
                                  role={onSelectTransaction ? "button" : undefined}
                                  tabIndex={onSelectTransaction ? 0 : undefined}
                                  onKeyDown={(e) => {
                                    if (
                                      onSelectTransaction &&
                                      (e.key === "Enter" || e.key === " ")
                                    ) {
                                      e.preventDefault();
                                      onSelectTransaction(tx.id);
                                    }
                                  }}
                                  className={`flex items-center justify-between gap-2 py-2.5 px-3 rounded-2xl liquid-glass-surface-subtle transition-colors ${
                                    onSelectTransaction
                                      ? "hover:bg-white/[0.08] cursor-pointer active:scale-[0.99]"
                                      : ""
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-white truncate">
                                      {tx.title}
                                    </p>
                                    <p className="text-[10px] text-zinc-400 truncate">
                                      {tx.formattedDate || tx.transactionDate} •{" "}
                                      {tx.accountOrCard || tx.categoryName || "Geral"}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <span
                                      className={`text-xs font-bold ${
                                        tx.type === "income"
                                          ? "text-emerald-400"
                                          : "text-white"
                                      } ${isPrivacyHidden ? "balance-blur" : ""}`}
                                    >
                                      {tx.type === "income" ? "+" : ""}R${" "}
                                      {formatCurrency(tx.amount)}
                                    </span>

                                    <button
                                      type="button"
                                      disabled={isToggling}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleToggleTransactionLink(tx.id, null);
                                      }}
                                      title="Desvincular do evento"
                                      aria-label="Desvincular transação"
                                      className="w-7 h-7 rounded-full liquid-glass-btn flex items-center justify-center text-zinc-400 hover:text-rose-300 cursor-pointer disabled:opacity-50"
                                    >
                                      {isToggling ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Unlink className="w-3 h-3" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Card Footer Actions */}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleActive(event)}
                            className="h-9 px-3.5 rounded-full liquid-glass-btn text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : event.isActive ? (
                              <Archive className="w-3.5 h-3.5 text-zinc-400" />
                            ) : (
                              <RotateCcw className="w-3.5 h-3.5 text-[#ccff00]" />
                            )}
                            {event.isActive ? "Encerrar evento" : "Reativar evento"}
                          </button>

                          {confirmDeleteId === event.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-9 px-3 rounded-full liquid-glass-btn text-xs text-zinc-300 cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteEvent(event.id)}
                                className="h-9 px-3 rounded-full liquid-glass-btn-danger text-xs font-bold cursor-pointer disabled:opacity-50"
                              >
                                Confirmar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(event.id)}
                              aria-label="Excluir evento"
                              className="w-9 h-9 rounded-full liquid-glass-btn-danger flex items-center justify-center cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }
            )}
          </div>
        )}
      </div>

      {/* Modal de Criar Novo Evento */}
      <BottomSheetModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        ariaLabel="Criar novo evento ou viagem"
        headerLeft={
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Plane className="w-4 h-4 text-[#ccff00]" />
            <span>Novo evento ou viagem</span>
          </div>
        }
      >
        <form onSubmit={handleCreateEvent} className="space-y-3.5">
          <div className="space-y-2.5">
            <input
              type="text"
              placeholder="Nome do evento (ex: Viagem Rio, Carnaval) *"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
              required
              autoFocus
            />
            <input
              type="text"
              placeholder="Descrição (opcional)"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="block text-[11px] text-zinc-400 px-1">
                  Início (opcional)
                </label>
                <input
                  type="date"
                  value={newStartDate}
                  onChange={(e) => setNewStartDate(e.target.value)}
                  className="w-full h-11 px-3 rounded-2xl liquid-glass-input text-xs text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] text-zinc-400 px-1">
                  Término (opcional)
                </label>
                <input
                  type="date"
                  value={newEndDate}
                  onChange={(e) => setNewEndDate(e.target.value)}
                  className="w-full h-11 px-3 rounded-2xl liquid-glass-input text-xs text-white"
                />
              </div>
            </div>
            <input
              type="number"
              step="0.01"
              min="0"
              placeholder="Orçamento máximo em R$ (opcional)"
              value={newBudget}
              onChange={(e) => setNewBudget(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
            />

            <button
              type="button"
              onClick={() => setNewIsolate((prev) => !prev)}
              className="w-full p-3.5 rounded-2xl liquid-glass-surface-subtle flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">
                  Isolar da média mensal
                </p>
                <p className="text-[11px] text-zinc-400">
                  Evita que gastos pontuais distorçam seu custo de vida normal.
                </p>
              </div>
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                  newIsolate
                    ? "bg-[#ccff00] border-[#ccff00] text-black"
                    : "border-zinc-600 bg-transparent text-transparent"
                }`}
              >
                <Check className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="px-4 h-11 rounded-full liquid-glass-btn text-xs font-semibold text-zinc-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isCreating || !newName.trim()}
              className="px-5 h-11 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isCreating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Criar evento
            </button>
          </div>
        </form>
      </BottomSheetModal>

      {/* Modal de Vincular / Desvincular Transações */}
      <BottomSheetModal
        isOpen={Boolean(linkingEvent)}
        onClose={() => setLinkingEventId(null)}
        ariaLabel="Vincular transações ao evento"
        headerLeft={
          <div className="flex items-center gap-2 text-sm font-bold text-white min-w-0">
            <Link2 className="w-4 h-4 text-[#ccff00] shrink-0" />
            <span className="truncate">
              Vincular gastos • {linkingEvent?.name ?? ""}
            </span>
          </div>
        }
      >
        {linkingEvent && (
          <div className="space-y-3.5">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Buscar transação, categoria ou conta..."
                className="w-full h-11 pl-10 pr-4 rounded-2xl liquid-glass-input text-xs text-white placeholder:text-zinc-500"
              />
            </div>

            {selectableTransactions.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">
                Nenhuma transação encontrada.
              </div>
            ) : (
              <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-0.5">
                {selectableTransactions.map((tx) => {
                  const linkedOwner = txToEventMap.get(tx.id);
                  const isLinkedToCurrent = linkedOwner?.id === linkingEvent.id;
                  const isLinkedElsewhere =
                    Boolean(linkedOwner) && !isLinkedToCurrent;
                  const isToggling = togglingTxId === tx.id;

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      disabled={isToggling}
                      onClick={() =>
                        handleToggleTransactionLink(
                          tx.id,
                          isLinkedToCurrent ? null : linkingEvent.id
                        )
                      }
                      className={`w-full p-3 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-60 ${
                        isLinkedToCurrent
                          ? "bg-[#ccff00]/12 border border-[#ccff00]/35"
                          : "liquid-glass-surface-subtle hover:bg-white/[0.08]"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {tx.title}
                        </p>
                        <p className="text-[10px] text-zinc-400 truncate">
                          {tx.formattedDate || tx.transactionDate} •{" "}
                          {tx.accountOrCard || tx.categoryName || "Geral"}
                          {isLinkedElsewhere && linkedOwner
                            ? ` • Em "${linkedOwner.name}"`
                            : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`text-xs font-bold ${
                            tx.type === "income"
                              ? "text-emerald-400"
                              : "text-white"
                          } ${isPrivacyHidden ? "balance-blur" : ""}`}
                        >
                          R$ {formatCurrency(tx.amount)}
                        </span>

                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 ${
                            isLinkedToCurrent
                              ? "bg-[#ccff00] border-[#ccff00] text-black"
                              : "border-zinc-600 text-zinc-400"
                          }`}
                        >
                          {isToggling ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isLinkedToCurrent ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Plus className="w-3.5 h-3.5" />
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </BottomSheetModal>
    </OverlayScreenShell>
  );
}
