"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FilterX,
  Landmark,
  Layers,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { ExtratoData, ExtratoTransaction } from "@/types/finance";
import { deleteTransactionAction } from "@/app/actions/transactions";
import {
  buildExtratoCsv,
  formatCompactBRL,
  formatCurrencyBRL,
} from "@/lib/desktopAnalytics";
import {
  computeEffectiveMonthlyIncome,
  getExpectedIncomeForMonth,
} from "@/lib/expectedIncomes";
import { doesTransactionBelongToCycle, getBillingCycleByOffset } from "@/lib/billingCycle";
import { TransactionIcon } from "@/components/finance/TransactionIcon";

export interface DesktopExtratoFilterPreset {
  categoryName?: string;
  cardId?: string;
  period?: "invoice" | "month" | "3m" | "6m" | "all";
  nonce?: number;
}

export interface DesktopExtratoViewProps {
  extratoData: ExtratoData;
  isPrivacyHidden: boolean;
  filterPreset?: DesktopExtratoFilterPreset | null;
  selectedTxId?: string | null;
  onSelectTxId: (txId: string | null) => void;
  onAddTransaction: () => void;
  onOpenFullEditor?: (txId: string) => void;
}

type SortField = "date" | "title" | "category" | "amount";
type SortDir = "asc" | "desc";
type TypeFilter = "all" | "expense" | "income";
type PeriodFilter = "all" | "month" | "invoice" | "3m" | "6m";
type StatusFilter = "all" | "paid" | "pending";

export function DesktopExtratoView({
  extratoData,
  isPrivacyHidden,
  filterPreset,
  selectedTxId,
  onSelectTxId,
  onAddTransaction,
  onOpenFullEditor,
}: DesktopExtratoViewProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>(
    filterPreset?.period || "month"
  );
  const [categoryFilter, setCategoryFilter] = useState<string>(
    filterPreset?.categoryName || "all"
  );
  const [accountOrCardFilter, setAccountOrCardFilter] = useState<string>(
    filterPreset?.cardId ? `card:${filterPreset.cardId}` : "all"
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [prevPresetNonce, setPrevPresetNonce] = useState<number | undefined>(
    filterPreset?.nonce
  );
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);

  if (filterPreset?.nonce && filterPreset.nonce !== prevPresetNonce) {
    setPrevPresetNonce(filterPreset.nonce);
    if (filterPreset.categoryName) {
      setCategoryFilter(filterPreset.categoryName);
      setPeriodFilter(filterPreset.period || "all");
    }
    if (filterPreset.cardId) {
      setAccountOrCardFilter(`card:${filterPreset.cardId}`);
      setPeriodFilter(filterPreset.period || "invoice");
    }
  }

  const allTransactions = useMemo(
    () =>
      (extratoData.transactions || []).filter(
        (tx) => !tx.isHidden && !deletedIds.has(tx.id)
      ),
    [extratoData.transactions, deletedIds]
  );

  const uniqueCategories = useMemo(() => {
    const names = new Set<string>();
    for (const tx of allTransactions) {
      if (tx.categoryName) names.add(tx.categoryName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [allTransactions]);

  const filteredTransactions = useMemo(() => {
    const now = new Date();
    const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      "0"
    )}`;
    const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const q = search.trim().toLowerCase();

    const selectedCardId = accountOrCardFilter.startsWith("card:")
      ? accountOrCardFilter.slice(5)
      : null;
    const selectedAccountId = accountOrCardFilter.startsWith("acc:")
      ? accountOrCardFilter.slice(4)
      : null;
    const selectedCardObj = selectedCardId
      ? (extratoData.creditCards || []).find((c) => c.id === selectedCardId)
      : undefined;
    const invoiceCycle = selectedCardObj
      ? getBillingCycleByOffset(
          selectedCardObj.closingDay || 10,
          selectedCardObj.dueDay || 1,
          0,
          now
        )
      : getBillingCycleByOffset(10, 1, 0, now);

    const list = allTransactions.filter((tx) => {
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      if (statusFilter !== "all") {
        const txStatus = tx.status === "pending" ? "pending" : "paid";
        if (txStatus !== statusFilter) return false;
      }
      if (categoryFilter !== "all") {
        if ((tx.categoryName || "").toLowerCase() !== categoryFilter.toLowerCase()) {
          return false;
        }
      }
      if (selectedCardId && tx.creditCardId !== selectedCardId) return false;
      if (selectedAccountId && tx.accountId !== selectedAccountId) return false;

      const dateIso = (tx.dateGroup || tx.transactionDate || "").split("T")[0];
      if (periodFilter === "month" && !dateIso.startsWith(currentMonthPrefix)) {
        return false;
      }
      if (periodFilter === "invoice") {
        if (tx.paymentMethod !== "credit" && tx.accountType !== "credit" && !tx.creditCardId) {
          return false;
        }
        if (!doesTransactionBelongToCycle(dateIso, invoiceCycle)) return false;
      }
      if (periodFilter === "3m" || periodFilter === "6m") {
        const [y, m, d] = dateIso.split("-").map(Number);
        if (!y || !m || !d) return false;
        const dt = new Date(y, m - 1, d);
        if (periodFilter === "3m" && dt < threeMonthsAgo) return false;
        if (periodFilter === "6m" && dt < sixMonthsAgo) return false;
      }

      if (q) {
        const hay = `${tx.title} ${tx.description} ${tx.categoryName || ""} ${
          tx.accountOrCard || ""
        } ${tx.accountName || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortField === "date") {
        cmp = (a.dateGroup || a.transactionDate).localeCompare(
          b.dateGroup || b.transactionDate
        );
      } else if (sortField === "title") {
        cmp = (a.title || a.description).localeCompare(b.title || b.description, "pt-BR");
      } else if (sortField === "category") {
        cmp = (a.categoryName || "").localeCompare(b.categoryName || "", "pt-BR");
      } else if (sortField === "amount") {
        const av = a.type === "expense" ? -a.amount : a.amount;
        const bv = b.type === "expense" ? -b.amount : b.amount;
        cmp = av - bv;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [
    allTransactions,
    typeFilter,
    statusFilter,
    categoryFilter,
    accountOrCardFilter,
    periodFilter,
    search,
    sortField,
    sortDir,
    extratoData.creditCards,
  ]);

  const summary = useMemo(() => {
    let realizedIncome = 0;
    let expense = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === "income") realizedIncome += Number(tx.amount || 0);
      else expense += Number(tx.amount || 0);
    }

    // Incorpora renda prevista pendente quando não há filtro restritivo de despesa/cartão/categoria
    let pendingExpected = 0;
    const includeExpected =
      typeFilter !== "expense" &&
      categoryFilter === "all" &&
      accountOrCardFilter === "all" &&
      search.trim() === "" &&
      periodFilter !== "invoice" &&
      (extratoData.expectedIncomes || []).length > 0;

    if (includeExpected) {
      const now = new Date();
      const monthsToCount =
        periodFilter === "month" ? 1 : periodFilter === "3m" ? 3 : periodFilter === "6m" ? 6 : 1;
      let expectedTotal = 0;
      for (let i = 0; i < monthsToCount; i++) {
        const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
        expectedTotal += getExpectedIncomeForMonth(extratoData.expectedIncomes || [], key).total;
      }
      pendingExpected = computeEffectiveMonthlyIncome(realizedIncome, expectedTotal).pendingExpected;
    }

    const income = realizedIncome + pendingExpected;
    return {
      income,
      realizedIncome,
      pendingExpected,
      expense,
      net: income - expense,
      count: filteredTransactions.length,
    };
  }, [
    filteredTransactions,
    typeFilter,
    categoryFilter,
    accountOrCardFilter,
    search,
    periodFilter,
    extratoData.expectedIncomes,
  ]);

  const selectedTransaction: ExtratoTransaction | null = useMemo(
    () => allTransactions.find((tx) => tx.id === selectedTxId) || null,
    [allTransactions, selectedTxId]
  );

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "date" || field === "amount" ? "desc" : "asc");
    }
  };

  const handleExportCsv = () => {
    const csv = buildExtratoCsv(filteredTransactions);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const today = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `cofrinho-extrato-${today}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleResetFilters = () => {
    setSearch("");
    setTypeFilter("all");
    setPeriodFilter("month");
    setCategoryFilter("all");
    setAccountOrCardFilter("all");
    setStatusFilter("all");
  };

  const handleDeleteTx = async (tx: ExtratoTransaction) => {
    const confirmed = window.confirm(
      `Excluir o lançamento "${tx.title || tx.description}" (${formatCurrencyBRL(tx.amount)})?`
    );
    if (!confirmed) return;
    setIsDeletingId(tx.id);
    try {
      const res = await deleteTransactionAction(tx.id);
      if (res?.success !== false) {
        setDeletedIds((prev) => {
          const next = new Set(prev);
          next.add(tx.id);
          return next;
        });
        if (selectedTxId === tx.id) onSelectTxId(null);
        router.refresh();
      }
    } finally {
      setIsDeletingId(null);
    }
  };

  const hasActiveFilters =
    search !== "" ||
    typeFilter !== "all" ||
    periodFilter !== "month" ||
    categoryFilter !== "all" ||
    accountOrCardFilter !== "all" ||
    statusFilter !== "all";

  const blurClass = isPrivacyHidden ? "balance-blur" : "";

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-zinc-600" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#ccff00]" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#ccff00]" />
    );
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto px-5 lg:px-7 py-6 space-y-5">
      {/* KPI Summary Strip for Filtered Selection */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="desktop-glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-zinc-400">Lançamentos Filtrados</div>
          <div className="text-xl font-extrabold text-white mt-1 tabular-nums">
            {summary.count}
          </div>
        </div>
        <div className="desktop-glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-zinc-400">
            Entradas {summary.pendingExpected > 0 ? "(c/ Renda Prevista)" : "no Filtro"}
          </div>
          <div className={`text-xl font-extrabold text-emerald-400 mt-1 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(summary.income)}
          </div>
          {summary.pendingExpected > 0 && (
            <div className={`text-[10px] text-zinc-400 mt-0.5 tabular-nums ${blurClass}`}>
              Realizado {formatCompactBRL(summary.realizedIncome)} • Previsto +
              {formatCompactBRL(summary.pendingExpected)}
            </div>
          )}
        </div>
        <div className="desktop-glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-zinc-400">Saídas no Filtro</div>
          <div className={`text-xl font-extrabold text-rose-400 mt-1 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(summary.expense)}
          </div>
        </div>
        <div className="desktop-glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-zinc-400">Saldo Líquido</div>
          <div
            className={`text-xl font-extrabold mt-1 tabular-nums ${
              summary.net >= 0 ? "text-[#ccff00]" : "text-rose-400"
            } ${blurClass}`}
          >
            {formatCurrencyBRL(summary.net, true)}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="desktop-glass-panel rounded-2xl p-3.5 flex flex-wrap items-center gap-2.5">
        {/* Search */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por estabelecimento, descrição, categoria..."
            className="w-full h-9 pl-9 pr-8 rounded-xl bg-white/[0.04] border border-white/[0.09] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#ccff00]/50"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Period */}
        <select
          value={periodFilter}
          onChange={(e) => setPeriodFilter(e.target.value as PeriodFilter)}
          aria-label="Filtrar período"
          className="h-9 px-3 rounded-xl bg-[#121218] border border-white/[0.09] text-xs text-zinc-200 focus:outline-none focus:border-[#ccff00]/50 cursor-pointer"
        >
          <option value="month">Este mês</option>
          <option value="invoice">Fatura atual</option>
          <option value="3m">Últimos 3 meses</option>
          <option value="6m">Últimos 6 meses</option>
          <option value="all">Todo o histórico</option>
        </select>

        {/* Type */}
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
          aria-label="Filtrar tipo"
          className="h-9 px-3 rounded-xl bg-[#121218] border border-white/[0.09] text-xs text-zinc-200 focus:outline-none focus:border-[#ccff00]/50 cursor-pointer"
        >
          <option value="all">Todos os tipos</option>
          <option value="expense">Apenas despesas</option>
          <option value="income">Apenas receitas</option>
        </select>

        {/* Category */}
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filtrar categoria"
          className="h-9 px-3 rounded-xl bg-[#121218] border border-white/[0.09] text-xs text-zinc-200 focus:outline-none focus:border-[#ccff00]/50 cursor-pointer max-w-[170px]"
        >
          <option value="all">Todas categorias</option>
          {uniqueCategories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        {/* Account / Card */}
        <select
          value={accountOrCardFilter}
          onChange={(e) => setAccountOrCardFilter(e.target.value)}
          aria-label="Filtrar conta ou cartão"
          className="h-9 px-3 rounded-xl bg-[#121218] border border-white/[0.09] text-xs text-zinc-200 focus:outline-none focus:border-[#ccff00]/50 cursor-pointer max-w-[170px]"
        >
          <option value="all">Todas contas/cartões</option>
          {(extratoData.accounts || []).map((acc) => (
            <option key={`acc:${acc.id}`} value={`acc:${acc.id}`}>
              Conta: {acc.name}
            </option>
          ))}
          {(extratoData.creditCards || []).map((card) => (
            <option key={`card:${card.id}`} value={`card:${card.id}`}>
              Cartão: {card.name}
            </option>
          ))}
        </select>

        {/* Status */}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          aria-label="Filtrar status"
          className="h-9 px-3 rounded-xl bg-[#121218] border border-white/[0.09] text-xs text-zinc-200 focus:outline-none focus:border-[#ccff00]/50 cursor-pointer"
        >
          <option value="all">Todos status</option>
          <option value="paid">Pago</option>
          <option value="pending">Pendente</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-300 flex items-center gap-1.5 cursor-pointer"
          >
            <FilterX className="w-3.5 h-3.5" /> Limpar
          </button>
        )}

        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-zinc-200 flex items-center gap-1.5 cursor-pointer transition-colors"
            title="Exportar linhas filtradas para CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#ccff00]" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={onAddTransaction}
            className="h-9 px-3.5 rounded-xl bg-[#ccff00] hover:brightness-110 text-black text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.6]" />
            Lançar
          </button>
        </div>
      </div>

      {/* Main Split-View: Table + Optional Right Detail Inspector */}
      <div className="flex items-start gap-5">
        {/* Data Table */}
        <div className="flex-1 min-w-0 desktop-glass-panel rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] bg-white/[0.02] text-[11px] uppercase tracking-wider text-zinc-400">
                  <th className="py-3 pl-4 pr-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleSort("date")}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                    >
                      Data {renderSortIcon("date")}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleSort("title")}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                    >
                      Descrição {renderSortIcon("title")}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">
                    <button
                      type="button"
                      onClick={() => toggleSort("category")}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                    >
                      Categoria {renderSortIcon("category")}
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">Conta / Cartão</th>
                  <th className="py-3 px-3 font-semibold">Status</th>
                  <th className="py-3 px-3 font-semibold text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("amount")}
                      className="inline-flex items-center gap-1 hover:text-white cursor-pointer ml-auto"
                    >
                      Valor {renderSortIcon("amount")}
                    </button>
                  </th>
                  <th className="py-3 pl-2 pr-4 font-semibold text-right w-16">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-zinc-500">
                      Nenhum lançamento encontrado com os filtros atuais.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => {
                    const isSelected = tx.id === selectedTxId;
                    const dateIso = (tx.dateGroup || tx.transactionDate || "").split("T")[0];
                    const [y, m, d] = dateIso.split("-");
                    const dateBr = y && m && d ? `${d}/${m}/${y}` : dateIso;

                    return (
                      <tr
                        key={tx.id}
                        onClick={() => onSelectTxId(isSelected ? null : tx.id)}
                        className={`transition-colors cursor-pointer group ${
                          isSelected
                            ? "bg-[#ccff00]/10"
                            : "hover:bg-white/[0.04]"
                        }`}
                      >
                        <td className="py-3 pl-4 pr-3 text-zinc-400 tabular-nums whitespace-nowrap">
                          {dateBr}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <TransactionIcon
                              title={tx.title || tx.description}
                              categoryIcon={tx.categoryIcon}
                              type={tx.type}
                              size={32}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-zinc-100 truncate max-w-[240px]">
                                {tx.title || tx.description}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                {tx.installmentTotal && tx.installmentTotal > 1 && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 font-semibold">
                                    {tx.installmentNumber || 1}/{tx.installmentTotal}x
                                  </span>
                                )}
                                {tx.splits && tx.splits.length > 0 && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-300 font-semibold inline-flex items-center gap-0.5">
                                    <Users className="w-2.5 h-2.5" /> {tx.splits.length}
                                  </span>
                                )}
                                {tx.origin === "open_finance" && (
                                  <span className="text-[10px] text-emerald-400/80">
                                    Open Finance
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.08] text-[11px] text-zinc-200">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: tx.categoryColor || "#a1a1aa" }}
                            />
                            {tx.categoryName || "Sem categoria"}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-zinc-300 truncate max-w-[160px]">
                          {tx.accountOrCard || tx.accountName || "—"}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {tx.status === "pending" ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[11px] font-semibold">
                              <Clock className="w-3 h-3" /> Pendente
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-300 text-[11px] font-semibold">
                              <CheckCircle2 className="w-3 h-3" /> Pago
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-bold tabular-nums whitespace-nowrap ${
                            tx.type === "income" ? "text-emerald-400" : "text-white"
                          } ${blurClass}`}
                        >
                          {formatCurrencyBRL(
                            tx.type === "expense" ? -tx.amount : tx.amount,
                            true
                          )}
                        </td>
                        <td className="py-3 pl-2 pr-4 text-right">
                          <button
                            type="button"
                            disabled={isDeletingId === tx.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteTx(tx);
                            }}
                            aria-label="Excluir transação"
                            title="Excluir lançamento"
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 opacity-0 group-hover:opacity-100 transition-all cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Split-View Detail Panel */}
        {selectedTransaction && (
          <aside className="w-[340px] xl:w-[380px] shrink-0 desktop-glass-panel rounded-2xl p-5 sticky top-20 space-y-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <TransactionIcon
                  title={selectedTransaction.title || selectedTransaction.description}
                  categoryIcon={selectedTransaction.categoryIcon}
                  type={selectedTransaction.type}
                  size={42}
                />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white truncate">
                    {selectedTransaction.title || selectedTransaction.description}
                  </h3>
                  <p className="text-xs text-zinc-400 truncate">
                    {selectedTransaction.categoryName || "Sem categoria"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectTxId(null)}
                className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Fechar detalhes"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.08]">
              <div className="text-[11px] text-zinc-400">Valor do lançamento</div>
              <div
                className={`text-2xl font-extrabold mt-1 tabular-nums ${
                  selectedTransaction.type === "income" ? "text-emerald-400" : "text-white"
                } ${blurClass}`}
              >
                {formatCurrencyBRL(
                  selectedTransaction.type === "expense"
                    ? -selectedTransaction.amount
                    : selectedTransaction.amount,
                  true
                )}
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between py-1.5 border-b border-white/[0.06]">
                <span className="text-zinc-400">Data</span>
                <span className="text-zinc-100 font-semibold tabular-nums">
                  {selectedTransaction.formattedDate ||
                    (selectedTransaction.dateGroup || selectedTransaction.transactionDate).slice(
                      0,
                      10
                    )}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-white/[0.06]">
                <span className="text-zinc-400 flex items-center gap-1.5">
                  {selectedTransaction.creditCardId ? (
                    <CreditCard className="w-3.5 h-3.5" />
                  ) : (
                    <Landmark className="w-3.5 h-3.5" />
                  )}
                  Origem
                </span>
                <span className="text-zinc-100 font-semibold">
                  {selectedTransaction.accountOrCard || selectedTransaction.accountName || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-white/[0.06]">
                <span className="text-zinc-400">Método</span>
                <span className="text-zinc-100 font-semibold uppercase">
                  {selectedTransaction.paymentMethod || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-white/[0.06]">
                <span className="text-zinc-400">Status</span>
                <span className="text-zinc-100 font-semibold">
                  {selectedTransaction.status === "pending" ? "Pendente" : "Pago"}
                </span>
              </div>
            </div>

            {/* Parcelamento */}
            {selectedTransaction.installmentSchedule &&
              selectedTransaction.installmentSchedule.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-sky-400" />
                    Parcelamento ({selectedTransaction.installmentNumber}/
                    {selectedTransaction.installmentTotal})
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                    {selectedTransaction.installmentSchedule.map((inst) => (
                      <div
                        key={inst.number}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03] text-[11px]"
                      >
                        <span className="text-zinc-300">
                          {inst.number}/{inst.total} • {inst.formattedDate}
                        </span>
                        <span className={`font-bold text-white tabular-nums ${blurClass}`}>
                          {formatCurrencyBRL(inst.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* Rateios / Splits */}
            {selectedTransaction.splits && selectedTransaction.splits.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-purple-400" />
                  Rateio com Pessoas
                </div>
                <div className="space-y-1.5">
                  {selectedTransaction.splits.map((sp, i) => (
                    <div
                      key={`${sp.personId}-${i}`}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/[0.03] text-xs"
                    >
                      <span className="text-zinc-200 font-medium">
                        {sp.personName || "Pessoa"}
                      </span>
                      <span className={`font-bold text-[#ccff00] tabular-nums ${blurClass}`}>
                        {formatCurrencyBRL(sp.amountOwed)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2 flex items-center gap-2">
              {onOpenFullEditor && (
                <button
                  type="button"
                  onClick={() => onOpenFullEditor(selectedTransaction.id)}
                  className="flex-1 h-9 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white cursor-pointer transition-colors"
                >
                  Editar completo
                </button>
              )}
              <button
                type="button"
                disabled={isDeletingId === selectedTransaction.id}
                onClick={() => void handleDeleteTx(selectedTransaction)}
                className="h-9 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-semibold text-rose-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" /> Excluir
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
