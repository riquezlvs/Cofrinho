"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Check,
  CreditCard,
  List,
  Loader2,
  Plus,
  Repeat,
  Search,
  X,
} from "lucide-react";
import {
  ExtratoTransaction,
  SubscriptionItem,
  SubscriptionSummary,
  Transaction,
} from "@/types/finance";
import { TransactionIcon } from "@/components/finance/TransactionIcon";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { Portal } from "@/components/ui/Portal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { updateTransactionAction } from "@/app/actions/transactions";
import { detectBrand } from "@/lib/brands";

interface SubscriptionsDetailsScreenProps {
  isOpen: boolean;
  onClose: () => void;
  subscriptions: SubscriptionSummary;
  allTransactions?: ExtratoTransaction[];
  recentTransactions?: Transaction[];
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  onSelectTransaction?: (txId: string) => void;
  onSubscriptionAdded?: (newItem: SubscriptionItem) => void;
  inline?: boolean;
}

const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const MONTH_SHORTS = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

const WEEKDAYS_MON_FIRST = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const WEEKDAYS_SUN_FIRST = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return "";
  const parts = dateStr.split("T")[0].split("-");
  if (parts.length !== 3) return dateStr;
  const day = parseInt(parts[2], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  return `${day} ${MONTH_SHORTS[monthIdx] || ""}`.trim();
}

export function SubscriptionsDetailsScreen({
  isOpen,
  onClose,
  subscriptions,
  allTransactions,
  recentTransactions = [],
  isPrivacyHidden,
  onTogglePrivacy,
  onSelectTransaction,
  onSubscriptionAdded,
  inline = false,
}: SubscriptionsDetailsScreenProps) {
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [calendarSubMode, setCalendarSubMode] = useState<"mensal" | "diaria">("mensal");
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Search & selection state for "Adicionar assinatura"
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isAddModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setIsAddModalOpen(false);
        setSelectedTxIds([]);
        setSearchQuery("");
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isAddModalOpen]);

  const items = useMemo(
    () => subscriptions.items || [],
    [subscriptions.items]
  );
  const thisMonthAmount =
    subscriptions.thisMonthAmount !== undefined
      ? subscriptions.thisMonthAmount
      : subscriptions.monthlyAmount;

  // Calendar grid data for current month (Monday-first)
  const { calYear, calMonthIdx, calTodayDay, daysInCalMonth, firstMondayOffset } =
    useMemo(() => {
      const today = new Date();
      const y = today.getFullYear();
      const m = today.getMonth();
      const jsDay = new Date(y, m, 1).getDay(); // 0=Sun..6=Sat
      const mondayOffset = (jsDay + 6) % 7; // 0=Mon..6=Sun
      return {
        calYear: y,
        calMonthIdx: m,
        calTodayDay: today.getDate(),
        daysInCalMonth: new Date(y, m + 1, 0).getDate(),
        firstMondayOffset: mondayOffset,
      };
    }, []);

  const itemsByDay = useMemo(() => {
    const map = new Map<number, SubscriptionItem[]>();
    for (const item of items) {
      const clampedDay = Math.min(Math.max(1, item.billingDay), daysInCalMonth);
      const list = map.get(clampedDay) || [];
      list.push(item);
      map.set(clampedDay, list);
    }
    return map;
  }, [items, daysInCalMonth]);

  // Sorted list of days that have subscriptions for "Diária" view
  const dailyGroups = useMemo(() => {
    const days = Array.from(itemsByDay.keys()).sort((a, b) => a - b);
    const filteredDays =
      selectedDay !== null ? days.filter((d) => d === selectedDay) : days;
    return filteredDays.map((day) => {
      const dayItems = itemsByDay.get(day) || [];
      const dayTotal = dayItems.reduce((sum, it) => sum + it.amount, 0);
      const weekdayIdx = new Date(calYear, calMonthIdx, day).getDay();
      return {
        day,
        weekdayShort: WEEKDAYS_SUN_FIRST[weekdayIdx],
        items: dayItems,
        total: dayTotal,
      };
    });
  }, [itemsByDay, selectedDay, calYear, calMonthIdx]);

  // Candidate expense transactions to mark as subscription
  const candidateTransactions = useMemo(() => {
    const existingNames = new Set(
      items.map((it) => it.name.trim().toLowerCase())
    );
    const source: Array<{
      id: string;
      title: string;
      amount: number;
      transactionDate: string;
      paymentMethod?: string;
      accountOrCard?: string;
      categoryIcon?: string;
      domain?: string;
      isFixed?: boolean;
    }> =
      allTransactions && allTransactions.length > 0
        ? allTransactions
            .filter((t) => t.type === "expense" && !t.isHidden)
            .map((t) => ({
              id: t.id,
              title: t.title,
              amount: t.amount,
              transactionDate: t.transactionDate,
              paymentMethod: t.paymentMethod,
              accountOrCard: t.accountOrCard || t.accountName,
              categoryIcon: t.categoryIcon,
              isFixed: t.isFixed,
            }))
        : recentTransactions
            .filter((t) => t.type === "expense")
            .map((t) => ({
              id: t.id,
              title: t.title,
              amount: t.amount,
              transactionDate: t.transactionDate || "",
              accountOrCard: t.accountName,
              categoryIcon: t.categoryIcon,
              domain: t.domain,
            }));

    const available = source.filter(
      (t) => !t.isFixed && !existingNames.has(t.title.trim().toLowerCase())
    );

    const q = searchQuery.trim().toLowerCase();
    if (!q) return available;
    return available.filter((t) => t.title.toLowerCase().includes(q));
  }, [allTransactions, recentTransactions, items, searchQuery]);

  if (!isOpen) return null;

  const toggleSelectTx = (id: string) => {
    setSelectedTxIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleMarkAsSubscription = async () => {
    if (selectedTxIds.length === 0) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      for (const txId of selectedTxIds) {
        const tx = candidateTransactions.find((t) => t.id === txId);
        if (!tx) continue;

        const res = await updateTransactionAction(txId, { isFixed: true });
        if (!res.success) {
          setErrorMsg(res.error || "Não foi possível marcar como assinatura.");
          setIsSubmitting(false);
          return;
        }

        const dateStr = (tx.transactionDate || "").split("T")[0];
        const parts = dateStr.split("-");
        const billingDay =
          parts.length === 3 ? parseInt(parts[2], 10) : calTodayDay;
        const txYear = parts.length === 3 ? parseInt(parts[0], 10) : calYear;
        const txMonthIdx =
          parts.length === 3 ? parseInt(parts[1], 10) - 1 : calMonthIdx;
        const isCurrentMonth = txYear === calYear && txMonthIdx === calMonthIdx;

        let nextMonthIdx = isCurrentMonth ? calMonthIdx + 1 : calMonthIdx;
        let nextYear = calYear;
        if (nextMonthIdx > 11) {
          nextMonthIdx = 0;
          nextYear += 1;
        }
        const maxNextDay = new Date(nextYear, nextMonthIdx + 1, 0).getDate();
        const clampedDay = Math.min(billingDay, maxNextDay);
        const nextBillingDate = `${nextYear}-${String(
          nextMonthIdx + 1
        ).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
        const todayMs = Date.UTC(calYear, calMonthIdx, calTodayDay);
        const nextMs = Date.UTC(nextYear, nextMonthIdx, clampedDay);
        const daysUntilNext = Math.max(
          0,
          Math.round((nextMs - todayMs) / (1000 * 60 * 60 * 24))
        );

        const detected = detectBrand(tx.title);
        const newItem: SubscriptionItem = {
          id: tx.id,
          name: tx.title,
          amount: tx.amount,
          billingDay,
          nextBillingDate,
          daysUntilNext,
          lastPaidDate: dateStr || undefined,
          status: isCurrentMonth ? "paid" : "pending",
          paymentMethod: tx.paymentMethod,
          accountOrCardName: tx.accountOrCard,
          categoryIcon: tx.categoryIcon,
          domain: tx.domain || detected?.domain,
          initial: tx.title ? tx.title[0].toUpperCase() : "A",
          bgColor: detected?.color || "#27272a",
        };

        onSubscriptionAdded?.(newItem);
      }

      setSelectedTxIds([]);
      setSearchQuery("");
      setIsAddModalOpen(false);
    } catch (err) {
      console.error("Erro ao marcar assinatura:", err);
      setErrorMsg("Erro inesperado ao marcar transação como assinatura.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderSubscriptionRow = (item: SubscriptionItem) => {
    const recurrenceText =
      item.status === "paid"
        ? `Pago todo dia ${item.billingDay}`
        : `Vence todo dia ${item.billingDay}`;

    const hasMatchingTx = Boolean(
      allTransactions?.some((t) => t.id === item.id)
    );

    return (
      <div
        key={item.id}
        onClick={() => {
          if (hasMatchingTx && onSelectTransaction) {
            onSelectTransaction(item.id);
          }
        }}
        role={hasMatchingTx && onSelectTransaction ? "button" : undefined}
        tabIndex={hasMatchingTx && onSelectTransaction ? 0 : undefined}
        onKeyDown={(e) => {
          if (
            hasMatchingTx &&
            onSelectTransaction &&
            (e.key === "Enter" || e.key === " ")
          ) {
            e.preventDefault();
            onSelectTransaction(item.id);
          }
        }}
        className={`flex items-center justify-between py-2.5 px-1 rounded-xl hover:bg-white/[0.03] transition-colors ${
          hasMatchingTx && onSelectTransaction ? "cursor-pointer active:scale-[0.99]" : ""
        }`}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="relative shrink-0">
            <TransactionIcon
              title={item.name}
              categoryIcon={item.categoryIcon || "cart"}
              domain={item.domain}
              type="expense"
              size={44}
            />
            <span
              className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#18181b] border border-white/15 flex items-center justify-center text-zinc-300 shadow"
              title={item.accountOrCardName || "Assinatura mensal"}
            >
              {item.paymentMethod === "credit" ? (
                <CreditCard className="w-2.5 h-2.5" />
              ) : (
                <Repeat className="w-2.5 h-2.5" />
              )}
            </span>
          </div>

          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">
              {item.name}
            </p>
            <p className="text-xs text-zinc-400 mt-0.5 truncate">
              {recurrenceText}
            </p>
          </div>
        </div>

        <span
          className={`text-sm font-bold text-white shrink-0 ml-3 ${
            isPrivacyHidden ? "balance-blur" : ""
          }`}
        >
          R$ {formatCurrency(item.amount)}
        </span>
      </div>
    );
  };

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      inline={inline}
      ariaLabel="Assinaturas"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="none"
      rightSlot={
        <div className="h-11 p-1 rounded-full bg-zinc-900/90 border border-white/[0.08] flex items-center">
          <button
            type="button"
            onClick={() => setViewMode("list")}
            aria-label="Visualização em lista"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              viewMode === "list"
                ? "bg-white text-black shadow-sm"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode("calendar")}
            aria-label="Visualização em calendário"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              viewMode === "calendar"
                ? "bg-white text-black shadow-sm"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Calendar className="w-4 h-4" />
          </button>
        </div>
      }
    >
          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-10 flex flex-col">
            {viewMode === "list" ? (
              <>
                {/* Hero Summary */}
                <div className="pt-2 pb-6">
                  <p className="text-xs font-medium text-zinc-400">
                    Compromisso Mensal
                  </p>
                  <h2
                    className={`text-4xl font-extrabold tracking-tight text-white mt-0.5 leading-tight ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R$ {formatCurrency(subscriptions.monthlyAmount)}
                  </h2>

                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setIsAddModalOpen(true);
                    }}
                    className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 transition-colors text-sm font-semibold text-white cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-zinc-300" />
                    <span>Adicionar assinatura</span>
                  </button>
                </div>

                {/* Próximos pagamentos do mês (carrossel de cards) */}
                {items.length > 0 && (
                  <div className="pb-7 flex flex-col gap-3">
                    <h3 className="text-sm font-medium text-zinc-400">
                      Próximos pagamentos de {MONTH_NAMES[calMonthIdx].toLowerCase()}
                    </h3>
                    <div className="flex items-stretch gap-3 overflow-x-auto pb-1 no-scrollbar">
                      {items.map((item) => {
                        const hasMatchingTx = Boolean(
                          allTransactions?.some((t) => t.id === item.id)
                        );
                        const dueLabel =
                          item.billingDay === calTodayDay || item.daysUntilNext === 0
                            ? "Pag. hoje"
                            : item.daysUntilNext === 1
                            ? "Pag. amanhã"
                            : item.status === "paid"
                            ? `Pago dia ${item.billingDay}`
                            : `Dia ${item.billingDay}`;

                        return (
                          <div
                            key={`upcoming-${item.id}`}
                            onClick={() => {
                              if (hasMatchingTx && onSelectTransaction) {
                                onSelectTransaction(item.id);
                              }
                            }}
                            role={hasMatchingTx && onSelectTransaction ? "button" : undefined}
                            tabIndex={hasMatchingTx && onSelectTransaction ? 0 : undefined}
                            onKeyDown={(e) => {
                              if (
                                hasMatchingTx &&
                                onSelectTransaction &&
                                (e.key === "Enter" || e.key === " ")
                              ) {
                                e.preventDefault();
                                onSelectTransaction(item.id);
                              }
                            }}
                            className={`w-[138px] shrink-0 rounded-[22px] bg-[#16161a] border border-white/[0.08] p-4 flex flex-col items-center text-center gap-1.5 transition-colors ${
                              hasMatchingTx && onSelectTransaction
                                ? "cursor-pointer hover:border-white/20 active:scale-[0.98]"
                                : ""
                            }`}
                          >
                            <div className="relative mb-1">
                              {item.domain ? (
                                <TransactionIcon
                                  title={item.name}
                                  categoryIcon={item.categoryIcon || "cart"}
                                  domain={item.domain}
                                  type="expense"
                                  size={46}
                                />
                              ) : (
                                <div className="w-[46px] h-[46px] rounded-full bg-zinc-800 border border-white/10 flex items-center justify-center text-sm font-bold text-zinc-200">
                                  {item.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <span
                                className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#18181b] border border-white/15 flex items-center justify-center text-zinc-300 shadow"
                                title={item.accountOrCardName || "Assinatura mensal"}
                              >
                                {item.paymentMethod === "credit" ? (
                                  <CreditCard className="w-2.5 h-2.5" />
                                ) : (
                                  <Repeat className="w-2.5 h-2.5" />
                                )}
                              </span>
                            </div>

                            <span className="text-xs font-semibold text-zinc-300 uppercase truncate max-w-full">
                              {item.name}
                            </span>
                            <span
                              className={`text-sm font-bold text-white ${
                                isPrivacyHidden ? "balance-blur" : ""
                              }`}
                            >
                              R$ {formatCurrency(item.amount)}
                            </span>
                            <span className="text-xs text-zinc-400">
                              {dueLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  {/* Count & Month Summary Row */}
                  <div className="flex items-center justify-between pb-2 text-xs font-medium text-zinc-400">
                    <span>
                      {subscriptions.activeCount}{" "}
                      {subscriptions.activeCount === 1 ? "assinatura" : "assinaturas"}
                    </span>
                    <span className={isPrivacyHidden ? "balance-blur" : ""}>
                      R$ {formatCurrency(thisMonthAmount)} esse mês
                    </span>
                  </div>

                  {/* List View */}
                  <div className="pt-1 flex flex-col gap-1">
                    {items.length > 0 ? (
                      items.map(renderSubscriptionRow)
                    ) : (
                      <div className="py-10 text-center flex flex-col items-center gap-2">
                        <div className="w-12 h-12 rounded-full bg-white/[0.06] border border-white/10 flex items-center justify-center text-zinc-400">
                          <Repeat className="w-5 h-5" />
                        </div>
                        <p className="text-sm font-semibold text-white mt-1">
                          Nenhuma assinatura cadastrada
                        </p>
                        <p className="text-xs text-zinc-400 max-w-[240px]">
                          Toque em &ldquo;Adicionar assinatura&rdquo; para marcar uma transação recorrente.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              /* Calendar View (Mensal / Diária) */
              <div className="pt-2 flex flex-col gap-5">
                <h2 className="text-2xl font-extrabold tracking-tight text-white">
                  {MONTH_NAMES[calMonthIdx]}
                </h2>

                {/* Segmented Pill: Mensal | Diária */}
                <SegmentedControl
                  options={[
                    { value: "mensal", label: "Mensal" },
                    { value: "diaria", label: "Diária" },
                  ]}
                  value={calendarSubMode}
                  onChange={(mode) => {
                    setCalendarSubMode(mode);
                    if (mode === "mensal") setSelectedDay(null);
                  }}
                  variant="solid"
                />

                {calendarSubMode === "mensal" ? (
                  <div className="flex flex-col gap-2">
                    {/* Monday-first weekday headers */}
                    <div className="grid grid-cols-7 gap-1.5 text-center pb-1">
                      {WEEKDAYS_MON_FIRST.map((wd) => (
                        <span
                          key={wd}
                          className="text-xs font-medium text-zinc-400"
                        >
                          {wd}
                        </span>
                      ))}
                    </div>

                    {/* Grid of rounded day cards */}
                    <div className="grid grid-cols-7 gap-1.5">
                      {Array.from({ length: firstMondayOffset }).map((_, idx) => (
                        <div key={`empty-${idx}`} className="min-h-[62px]" />
                      ))}
                      {Array.from({ length: daysInCalMonth }).map((_, idx) => {
                        const day = idx + 1;
                        const daySubs = itemsByDay.get(day) || [];
                        const isToday = day === calTodayDay;

                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              if (daySubs.length > 0) {
                                setSelectedDay(day);
                                setCalendarSubMode("diaria");
                              }
                            }}
                            className={`min-h-[62px] rounded-xl bg-white/[0.04] border border-white/[0.06] p-1.5 flex flex-col justify-between items-start transition-colors ${
                              daySubs.length > 0
                                ? "border-white/20 hover:border-white/35 cursor-pointer"
                                : isToday
                                ? "border-[#ccff00]/45 cursor-default"
                                : "cursor-default"
                            }`}
                          >
                            <span
                              className={`text-[11px] font-medium leading-none ${
                                isToday ? "text-[#ccff00] font-bold" : "text-zinc-200"
                              }`}
                            >
                              {day}
                            </span>

                            {daySubs.length > 0 && (
                              <div className="w-full flex items-center justify-center pt-1 -space-x-1.5">
                                {daySubs.slice(0, 2).map((sub) => (
                                  <TransactionIcon
                                    key={sub.id}
                                    title={sub.name}
                                    categoryIcon={sub.categoryIcon || "cart"}
                                    domain={sub.domain}
                                    type="expense"
                                    size={22}
                                  />
                                ))}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  /* Diária View */
                  <div className="flex flex-col gap-5 border-t border-white/[0.08] pt-4">
                    {selectedDay !== null && (
                      <div className="flex items-center justify-between text-xs text-zinc-400">
                        <span>
                          Exibindo dia {String(selectedDay).padStart(2, "0")}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedDay(null)}
                          className="text-white hover:underline font-medium cursor-pointer"
                        >
                          Ver todos os dias
                        </button>
                      </div>
                    )}

                    {dailyGroups.length > 0 ? (
                      dailyGroups.map((group) => (
                        <div key={group.day} className="flex items-start gap-4">
                          {/* Left: Weekday + White Day Circle */}
                          <div className="flex flex-col items-center gap-1.5 shrink-0 pt-0.5">
                            <span className="text-xs font-medium text-zinc-400">
                              {group.weekdayShort}
                            </span>
                            <div className="w-9 h-9 rounded-full bg-white text-black font-bold text-sm flex items-center justify-center">
                              {String(group.day).padStart(2, "0")}
                            </div>
                          </div>

                          {/* Right: Subscriptions for this day + Total */}
                          <div className="flex-1 min-w-0 flex flex-col gap-2.5 pt-4">
                            {group.items.map((item) => {
                              const hasMatchingTx = Boolean(
                                allTransactions?.some((t) => t.id === item.id)
                              );
                              return (
                                <div
                                  key={item.id}
                                  onClick={() => {
                                    if (hasMatchingTx && onSelectTransaction) {
                                      onSelectTransaction(item.id);
                                    }
                                  }}
                                  role={hasMatchingTx && onSelectTransaction ? "button" : undefined}
                                  tabIndex={hasMatchingTx && onSelectTransaction ? 0 : undefined}
                                  onKeyDown={(e) => {
                                    if (
                                      hasMatchingTx &&
                                      onSelectTransaction &&
                                      (e.key === "Enter" || e.key === " ")
                                    ) {
                                      e.preventDefault();
                                      onSelectTransaction(item.id);
                                    }
                                  }}
                                  className={`rounded-2xl bg-[#16161a] border border-white/[0.08] px-4 py-3.5 flex items-center gap-3.5 min-w-0 transition-colors ${
                                    hasMatchingTx && onSelectTransaction
                                      ? "cursor-pointer hover:border-white/20 active:scale-[0.99]"
                                      : ""
                                  }`}
                                >
                                  <TransactionIcon
                                    title={item.name}
                                    categoryIcon={item.categoryIcon || "cart"}
                                    domain={item.domain}
                                    type="expense"
                                    size={40}
                                  />
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-white truncate">
                                      {item.name}
                                    </p>
                                    <p
                                      className={`text-xs font-medium text-zinc-400 mt-0.5 ${
                                        isPrivacyHidden ? "balance-blur" : ""
                                      }`}
                                    >
                                      R$ {formatCurrency(item.amount)}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}

                            <p className="text-xs text-zinc-400 text-center pt-1.5">
                              Total a ser pago no dia:{" "}
                              <span
                                className={`font-bold text-white ${
                                  isPrivacyHidden ? "balance-blur" : ""
                                }`}
                              >
                                R$ {formatCurrency(group.total)}
                              </span>
                            </p>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-zinc-500 text-center py-8">
                        Nenhuma assinatura prevista para {MONTH_NAMES[calMonthIdx].toLowerCase()}.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Modal: Encontre uma transação recorrente para definir como assinatura */}
          {isAddModalOpen && (
            <Portal>
              <div
                className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4 animate-in fade-in duration-200"
                role="dialog"
                aria-modal="true"
                aria-label="Assinaturas"
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    setIsAddModalOpen(false);
                    setSelectedTxIds([]);
                    setSearchQuery("");
                  }
                }}
              >
                <div className="w-full max-w-[460px] h-[92vh] sm:h-[85vh] bg-black rounded-t-[32px] sm:rounded-[32px] sm:border sm:border-zinc-800/80 text-white flex flex-col overflow-hidden shadow-2xl">
                  {/* Top Bar: Título centralizado + botão X à direita */}
                  <div className="relative flex items-center justify-center px-5 pt-5 pb-3 shrink-0">
                    <h2 className="text-sm font-semibold text-white">
                      Assinaturas
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddModalOpen(false);
                        setSelectedTxIds([]);
                        setSearchQuery("");
                      }}
                      aria-label="Fechar"
                      className="absolute right-5 top-4 w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Título e Busca */}
                  <div className="px-5 pt-4 pb-3 shrink-0 flex flex-col gap-5">
                    <p className="text-lg font-semibold text-white leading-snug">
                      Encontre uma transação recorrente para definir como assinatura
                    </p>

                    <div className="relative">
                      <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Buscar transação"
                        className="w-full rounded-full bg-[#121215] border border-white/10 focus:outline-none focus:border-white/25 pl-11 pr-4 py-3 text-sm text-white placeholder:text-zinc-500"
                      />
                    </div>
                  </div>

                  {/* Lista de transações candidatas */}
                  <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-1.5">
                    {candidateTransactions.length > 0 ? (
                      candidateTransactions.map((tx) => {
                        const isSelected = selectedTxIds.includes(tx.id);
                        return (
                          <button
                            key={tx.id}
                            type="button"
                            onClick={() => toggleSelectTx(tx.id)}
                            className={`w-full flex items-center justify-between p-3 rounded-2xl border transition-colors text-left cursor-pointer ${
                              isSelected
                                ? "bg-white/[0.08] border-white/25"
                                : "bg-transparent border-transparent hover:bg-white/[0.04]"
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <TransactionIcon
                                title={tx.title}
                                categoryIcon={tx.categoryIcon || "cart"}
                                domain={tx.domain}
                                type="expense"
                                size={40}
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-white truncate">
                                  {tx.title}
                                </p>
                                <p className="text-xs text-zinc-400">
                                  {formatShortDate(tx.transactionDate)}
                                  {tx.accountOrCard ? ` • ${tx.accountOrCard}` : ""}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0 ml-2">
                              <span
                                className={`text-sm font-bold text-white ${
                                  isPrivacyHidden ? "balance-blur" : ""
                                }`}
                              >
                                R$ {formatCurrency(tx.amount)}
                              </span>
                              <span
                                className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
                                  isSelected
                                    ? "bg-white border-white text-black"
                                    : "border-zinc-600 text-transparent"
                                }`}
                              >
                                <Check className="w-3 h-3 stroke-[3]" />
                              </span>
                            </div>
                          </button>
                        );
                      })
                    ) : (
                      <p className="text-xs text-zinc-500 text-center py-8">
                        Nenhuma transação encontrada para marcar como assinatura.
                      </p>
                    )}
                  </div>

                  {/* Footer CTA branco */}
                  <div className="px-5 pt-3 pb-6 shrink-0">
                    {errorMsg && (
                      <p className="text-xs text-rose-400 font-medium mb-2 text-center">
                        {errorMsg}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={selectedTxIds.length === 0 || isSubmitting}
                      onClick={handleMarkAsSubscription}
                      className="w-full py-3.5 rounded-full bg-white text-black hover:bg-zinc-200 transition-colors disabled:opacity-40 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Marcar como assinatura</span>
                    </button>
                  </div>
                </div>
              </div>
            </Portal>
          )}
    </OverlayScreenShell>
  );
}
