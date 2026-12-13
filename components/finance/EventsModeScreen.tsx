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
  X,
} from "lucide-react";
import { ExtratoTransaction } from "@/types/finance";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { Portal } from "@/components/ui/Portal";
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
  inline?: boolean;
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

export function EventsModeScreen({
  isOpen,
  onClose,
  allTransactions,
  isPrivacyHidden,
  onTogglePrivacy,
  onSelectTransaction,
  inline = false,
}: EventsModeScreenProps) {
  const [events, setEvents] = useState<FinanceEvent[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<EventsTab>("active");
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modal de criação de evento (padrão Nova Transação)
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [budgetCents, setBudgetCents] = useState<number>(0);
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

  const formattedBudgetInput = useMemo(
    () =>
      `R$ ${(budgetCents / 100).toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
    [budgetCents]
  );

  if (!isOpen) return null;

  const handleBudgetInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    const num = parseInt(digits || "0", 10);
    if (!isNaN(num) && num <= 999999999) {
      setBudgetCents(num);
    }
  };

  const resetCreateForm = () => {
    setNewName("");
    setNewDescription("");
    setNewStartDate("");
    setNewEndDate("");
    setBudgetCents(0);
    setNewIsolate(true);
  };

  const handleCreateEvent = async () => {
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setErrorMsg("Informe o nome da viagem ou evento.");
      return;
    }

    const parsedBudget = budgetCents > 0 ? Number((budgetCents / 100).toFixed(2)) : undefined;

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
      inline={inline}
      ariaLabel="Modo Viagem e Eventos"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="none"
      centerSlot={
        <span className="text-sm font-semibold text-white tracking-tight">Viagens</span>
      }
      rightSlot={
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            resetCreateForm();
            setIsCreateOpen(true);
          }}
          className="h-9 px-3.5 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          Novo
        </button>
      }
    >
      <div
        className={
          inline
            ? "flex-1 space-y-5 pb-10"
            : "flex-1 overflow-y-auto no-scrollbar bg-black px-5 pb-10"
        }
      >
        {/* Hero Summary */}
        {inline ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="desktop-glass-panel rounded-2xl p-4 space-y-1">
              <span className="text-xs font-medium text-zinc-400">
                {activeTab === "active"
                  ? "Total em viagens e eventos ativos"
                  : "Total em eventos encerrados"}
              </span>
              <h2
                className={`text-2xl font-extrabold tracking-tight text-white tabular-nums ${
                  isPrivacyHidden ? "balance-blur" : ""
                }`}
              >
                R$ {formatCurrency(totalTabSpent)}
              </h2>
            </div>

            <div className="desktop-glass-panel rounded-2xl p-4 space-y-1">
              <span className="text-xs font-medium text-zinc-400">Eventos ativos</span>
              <div className="text-2xl font-extrabold text-[#ccff00] tabular-nums">
                {activeCount}
              </div>
              <p className="text-[11px] text-zinc-400">
                {archivedCount} {archivedCount === 1 ? "encerrado" : "encerrados"} no histórico
              </p>
            </div>

            <div className="desktop-glass-panel rounded-2xl p-4 space-y-1">
              <span className="text-xs font-medium text-zinc-400">Isolados da média mensal</span>
              <div className="text-2xl font-extrabold text-sky-400 tabular-nums">
                {isolatedActiveCount}
              </div>
              <p className="text-[11px] text-zinc-400">
                Não distorcem seu gasto mensal recorrente
              </p>
            </div>
          </div>
        ) : (
          <div className="pt-2 pb-5 border-b border-zinc-900 space-y-1">
            <span className="text-xs font-medium text-zinc-400">
              {activeTab === "active"
                ? "Total em viagens e eventos ativos"
                : "Total em encerrados"}
            </span>
            <h2
              className={`text-3xl font-extrabold tracking-tight text-white tabular-nums ${
                isPrivacyHidden ? "balance-blur" : ""
              }`}
            >
              R$ {formatCurrency(totalTabSpent)}
            </h2>
            <p className="text-xs text-zinc-500">
              {activeCount} {activeCount === 1 ? "evento ativo" : "eventos ativos"} •{" "}
              {isolatedActiveCount}{" "}
              {isolatedActiveCount === 1
                ? "isolado da média mensal"
                : "isolados da média mensal"}
            </p>
          </div>
        )}

        {errorMsg && !isCreateOpen && (
          <div className="py-3 border-b border-zinc-900 text-xs text-rose-400">
            {errorMsg}
          </div>
        )}

        <div
          className={
            inline
              ? "desktop-glass-panel rounded-2xl p-3 flex items-center justify-between gap-3"
              : "py-4 border-b border-zinc-900"
          }
        >
          <div className={inline ? "w-72" : "w-full"}>
            <SegmentedControl
              size="sm"
              variant="solid"
              options={[
                { value: "active", label: `Ativos (${activeCount})` },
                { value: "archived", label: `Encerrados (${archivedCount})` },
              ]}
              value={activeTab}
              onChange={(val) => setActiveTab(val)}
            />
          </div>
        </div>

        {isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-zinc-500">
            <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
            <span className="text-xs font-medium">Carregando eventos...</span>
          </div>
        ) : filteredEvents.length === 0 ? (
          <div
            className={`py-16 text-center flex flex-col items-center gap-2.5 ${
              inline ? "desktop-glass-panel rounded-2xl" : ""
            }`}
          >
            <Plane className="w-6 h-6 text-zinc-600" />
            <p className="text-sm font-semibold text-white">
              {activeTab === "active"
                ? "Nenhum evento ou viagem ativo"
                : "Nenhum evento encerrado"}
            </p>
            <p className="text-xs text-zinc-500 max-w-[320px]">
              {activeTab === "active"
                ? "Agrupe despesas de viagens, festas ou projetos para acompanhar o orçamento sem distorcer sua média mensal."
                : "Eventos encerrados aparecem aqui para você consultar o histórico."}
            </p>
            {activeTab === "active" && (
              <button
                type="button"
                onClick={() => {
                  resetCreateForm();
                  setIsCreateOpen(true);
                }}
                className="mt-1 h-10 px-5 rounded-full bg-[#ccff00] hover:brightness-110 text-black text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Criar primeiro evento
              </button>
            )}
          </div>
        ) : (
          <ul
            className={
              inline
                ? "grid grid-cols-1 lg:grid-cols-2 gap-4 items-start"
                : "divide-y divide-zinc-900"
            }
          >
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
                const isWarningBudget = hasBudget && !isOverBudget && pct >= 80;

                const barColorClass = isOverBudget
                  ? "bg-rose-500"
                  : isWarningBudget
                  ? "bg-amber-400"
                  : "bg-white";

                const dateLabel =
                  event.startDate && event.endDate
                    ? `${formatDateShort(event.startDate)} – ${formatDateShort(event.endDate)}`
                    : event.startDate
                    ? `Desde ${formatDateShort(event.startDate)}`
                    : event.endDate
                    ? `Até ${formatDateShort(event.endDate)}`
                    : null;

                return (
                  <li
                    key={event.id}
                    className={
                      inline
                        ? "desktop-glass-panel rounded-2xl p-5 flex flex-col gap-3 hover:border-white/20 transition-colors"
                        : "py-4 flex flex-col gap-3"
                    }
                  >
                    <div
                      onClick={() => setExpandedEventId(isExpanded ? null : event.id)}
                      className="space-y-3 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="mt-0.5 text-zinc-400 shrink-0">
                            <Plane className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-white truncate">
                              {event.name}
                            </h3>
                            {event.description && (
                              <p className="text-xs text-zinc-500 line-clamp-1 mt-0.5">
                                {event.description}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-[11px] text-zinc-500">
                              {dateLabel && (
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="w-3 h-3" />
                                  {dateLabel}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1">
                                <ShieldCheck className="w-3 h-3" />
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
                              className={`block text-sm font-bold text-white tabular-nums ${
                                isPrivacyHidden ? "balance-blur" : ""
                              }`}
                            >
                              R$ {formatCurrency(totalSpent)}
                            </span>
                            <span className="block text-[11px] text-zinc-500">
                              {linkedTxs.length}{" "}
                              {linkedTxs.length === 1 ? "gasto" : "gastos"}
                            </span>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-zinc-500 transition-transform duration-200 ${
                              isExpanded ? "rotate-180 text-white" : ""
                            }`}
                          />
                        </div>
                      </div>

                      {/* Progresso Gasto vs Orçamento */}
                      {hasBudget ? (
                        <div className="space-y-1.5 pl-7">
                          <div className="w-full h-1.5 rounded-full bg-zinc-900 overflow-hidden">
                            <div
                              style={{ width: `${clampedPct}%` }}
                              className={`h-full rounded-full transition-all duration-500 ${barColorClass}`}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={`font-medium ${
                                isOverBudget ? "text-rose-400" : "text-zinc-400"
                              } ${isPrivacyHidden ? "balance-blur" : ""}`}
                            >
                              {pct}% de R$ {formatCurrency(budgetVal)}
                            </span>
                            <span
                              className={`text-zinc-500 ${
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
                        <div className="pl-7 text-[11px] text-zinc-600">
                          Sem orçamento definido
                        </div>
                      )}

                      {splitEntriesCount > 0 && (
                        <div className="pl-7 flex items-center justify-between gap-2 text-xs text-zinc-400">
                          <span className="inline-flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-zinc-500" />
                            Rateios ({splitEntriesCount})
                          </span>
                          <span className={`font-semibold text-white tabular-nums ${isPrivacyHidden ? "balance-blur" : ""}`}>
                            R$ {formatCurrency(totalSplits)}
                            {pendingSplits > 0 && (
                              <span className="text-[11px] text-zinc-400 ml-1">
                                (R$ {formatCurrency(pendingSplits)} a receber)
                              </span>
                            )}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Área Expandida */}
                    {isExpanded && (
                      <div className="pt-3 mt-1 border-t border-zinc-900 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                            Transações vinculadas
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setTxSearch("");
                              setLinkingEventId(event.id);
                            }}
                            className="h-8 px-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5 text-zinc-400" />
                            Vincular gastos
                          </button>
                        </div>

                        {linkedTxs.length === 0 ? (
                          <p className="py-2 text-xs text-zinc-500">
                            Nenhuma transação vinculada a este evento ainda.
                          </p>
                        ) : (
                          <div className="divide-y divide-zinc-900">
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
                                  className={`flex items-center justify-between gap-2 py-2.5 transition-colors ${
                                    onSelectTransaction ? "hover:bg-white/[0.02] cursor-pointer" : ""
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-white truncate">
                                      {tx.title}
                                    </p>
                                    <p className="text-[11px] text-zinc-500 truncate">
                                      {tx.formattedDate || tx.transactionDate} •{" "}
                                      {tx.accountOrCard || tx.categoryName || "Geral"}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <span
                                      className={`text-xs font-bold tabular-nums ${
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
                                      className="w-7 h-7 rounded-full bg-zinc-900 hover:bg-rose-950 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-rose-400 cursor-pointer disabled:opacity-50"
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

                        {/* Ações do Evento */}
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-900">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleActive(event)}
                            className="h-9 px-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : event.isActive ? (
                              <Archive className="w-3.5 h-3.5 text-zinc-400" />
                            ) : (
                              <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                            )}
                            {event.isActive ? "Encerrar evento" : "Reativar evento"}
                          </button>

                          {confirmDeleteId === event.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-9 px-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-zinc-300 cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteEvent(event.id)}
                                className="h-9 px-3.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer disabled:opacity-50"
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
                              className="h-9 px-3.5 rounded-full bg-zinc-900 hover:bg-rose-950 border border-white/10 text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Excluir
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                );
              }
            )}
          </ul>
        )}
      </div>

      {/* MODAL FULL-SCREEN CRIAR NOVO EVENTO / VIAGEM (Padrão Nova Transação) */}
      {isCreateOpen && (
        <Portal>
          <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex justify-center md:items-center md:p-6 overflow-hidden select-none">
            <div className="w-full max-w-full sm:max-w-[460px] md:max-w-lg h-[100dvh] md:h-auto md:max-h-[88vh] max-h-[100dvh] bg-[#0c0c10] text-white flex flex-col animate-in slide-in-from-bottom duration-300 overflow-hidden sm:border-x md:border md:border-white/15 md:rounded-2xl sm:shadow-2xl relative">
              <div className="shrink-0 px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08] relative flex items-center justify-center bg-black z-10">
                <h2 className="text-base sm:text-[17px] font-bold text-white tracking-tight">
                  Novo evento ou viagem
                </h2>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  aria-label="Fechar"
                  className="absolute right-5 sm:right-6 w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 flex flex-col gap-4 no-scrollbar">
                {/* Orçamento Grande (opcional) */}
                <div className="py-2">
                  <span className="text-xs font-medium text-zinc-500">
                    Orçamento máximo (opcional)
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formattedBudgetInput}
                    onChange={handleBudgetInputChange}
                    placeholder="R$ 0,00"
                    className="w-full text-4xl sm:text-[46px] font-black text-white bg-transparent tracking-tight focus:outline-none font-mono py-1 select-all"
                  />
                  <div className="w-full border-b border-white/[0.08] mt-3" />
                </div>

                {/* Linhas limpas */}
                <div className="flex flex-col divide-y divide-white/[0.06] text-sm">
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Nome</span>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Ex: Viagem Rio, Carnaval"
                      autoFocus
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Descrição</span>
                    <input
                      type="text"
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      placeholder="Opcional"
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4 relative">
                    <span className="text-zinc-400 font-normal shrink-0">Início</span>
                    <div className="flex items-center gap-1.5 text-zinc-200 hover:text-white cursor-pointer relative">
                      <span className={`font-medium text-sm ${newStartDate ? "text-white" : "text-zinc-600"}`}>
                        {newStartDate ? formatDateShort(newStartDate) : "Opcional"}
                      </span>
                      <ChevronDown className="w-4 h-4 text-zinc-500" />
                      <input
                        type="date"
                        value={newStartDate}
                        onChange={(e) => setNewStartDate(e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full"
                      />
                    </div>
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4 relative">
                    <span className="text-zinc-400 font-normal shrink-0">Término</span>
                    <div className="flex items-center gap-1.5 text-zinc-200 hover:text-white cursor-pointer relative">
                      <span className={`font-medium text-sm ${newEndDate ? "text-white" : "text-zinc-600"}`}>
                        {newEndDate ? formatDateShort(newEndDate) : "Opcional"}
                      </span>
                      <ChevronDown className="w-4 h-4 text-zinc-500" />
                      <input
                        type="date"
                        value={newEndDate}
                        onChange={(e) => setNewEndDate(e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full"
                      />
                    </div>
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white">Isolar da média mensal</p>
                      <p className="text-[11px] text-zinc-500">
                        Evita que gastos pontuais distorçam seu custo de vida normal.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={newIsolate}
                      onClick={() => setNewIsolate((prev) => !prev)}
                      className={`relative w-10 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                        newIsolate ? "bg-[#ccff00]" : "bg-zinc-800"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform ${
                          newIsolate ? "translate-x-4 bg-black" : "translate-x-0 bg-zinc-400"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <p className="text-xs font-semibold text-rose-400">{errorMsg}</p>
                )}
              </div>

              <div className="shrink-0 p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black border-t border-white/[0.08] z-20">
                <button
                  type="button"
                  disabled={isCreating || !newName.trim()}
                  onClick={() => void handleCreateEvent()}
                  className={`w-full py-4 rounded-full font-bold text-base transition-all active:scale-[0.98] flex items-center justify-center gap-2 ${
                    newName.trim() && !isCreating
                      ? "bg-[#ccff00] hover:bg-[#b8e600] text-black cursor-pointer"
                      : "bg-[#27272a] text-zinc-500 cursor-not-allowed"
                  }`}
                >
                  {isCreating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Criar evento</span>
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* MODAL FULL-SCREEN VINCULAR TRANSAÇÕES */}
      {linkingEvent && (
        <Portal>
          <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex justify-center md:items-center md:p-6 overflow-hidden select-none">
            <div className="w-full max-w-full sm:max-w-[460px] md:max-w-lg h-[100dvh] md:h-auto md:max-h-[88vh] max-h-[100dvh] bg-[#0c0c10] text-white flex flex-col animate-in slide-in-from-bottom duration-300 overflow-hidden sm:border-x md:border md:border-white/15 md:rounded-2xl sm:shadow-2xl relative">
              <div className="shrink-0 px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08] relative flex items-center justify-center bg-black z-10">
                <h2 className="text-base sm:text-[17px] font-bold text-white tracking-tight truncate px-10">
                  Vincular • {linkingEvent.name}
                </h2>
                <button
                  type="button"
                  onClick={() => setLinkingEventId(null)}
                  aria-label="Fechar"
                  className="absolute right-5 sm:right-6 w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="shrink-0 px-5 py-3 border-b border-zinc-900">
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Buscar transação, categoria ou conta..."
                    className="w-full h-10 pl-10 pr-4 rounded-full bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-5 pb-8 no-scrollbar">
                {selectableTransactions.length === 0 ? (
                  <div className="py-12 text-center text-xs text-zinc-500">
                    Nenhuma transação encontrada.
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-900">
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
                          className="w-full py-3.5 flex items-center justify-between gap-3 text-left transition-colors hover:bg-white/[0.02] cursor-pointer disabled:opacity-60"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {tx.title}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                              {tx.formattedDate || tx.transactionDate} •{" "}
                              {tx.accountOrCard || tx.categoryName || "Geral"}
                              {isLinkedElsewhere && linkedOwner
                                ? ` • Em "${linkedOwner.name}"`
                                : ""}
                            </p>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <span
                              className={`text-xs font-bold tabular-nums ${
                                tx.type === "income" ? "text-emerald-400" : "text-white"
                              } ${isPrivacyHidden ? "balance-blur" : ""}`}
                            >
                              R$ {formatCurrency(tx.amount)}
                            </span>

                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 transition-colors ${
                                isLinkedToCurrent
                                  ? "bg-[#ccff00] border-[#ccff00] text-black"
                                  : "border-zinc-700 text-zinc-500"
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
            </div>
          </div>
        </Portal>
      )}
    </OverlayScreenShell>
  );
}
