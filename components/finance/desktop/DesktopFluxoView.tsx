"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowDownLeft, ArrowUpRight, TrendingUp } from "lucide-react";
import { ExpectedIncome, ExtratoData, ExtratoTransaction } from "@/types/finance";
import {
  DESKTOP_PERIOD_LABELS,
  DesktopPeriodKey,
  computeIncomeVsExpenseSeries,
  filterTransactionsByPeriod,
  formatCompactBRL,
  formatCurrencyBRL,
} from "@/lib/desktopAnalytics";
import { TransactionIcon } from "@/components/finance/TransactionIcon";
import {
  ChartLegend,
  ChartLegendItem,
  DesktopChartCard,
  DesktopChartTooltip,
} from "./DesktopChartCard";

export interface DesktopFluxoViewProps {
  extratoData: ExtratoData;
  expectedIncomes?: ExpectedIncome[];
  period: DesktopPeriodKey;
  onPeriodChange: (period: DesktopPeriodKey) => void;
  isPrivacyHidden: boolean;
  onSelectTransaction: (txId: string) => void;
}

export function DesktopFluxoView({
  extratoData,
  expectedIncomes,
  period,
  onPeriodChange,
  isPrivacyHidden,
  onSelectTransaction,
}: DesktopFluxoViewProps) {
  const effectiveExpectedIncomes = useMemo(
    () => expectedIncomes ?? extratoData.expectedIncomes ?? [],
    [expectedIncomes, extratoData.expectedIncomes]
  );
  const [flowFilter, setFlowFilter] = useState<"all" | "income" | "expense">("all");
  const [chartView, setChartView] = useState<"bars" | "balance">("bars");
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set());

  // Fluxo de caixa real: movimentações efetivadas (exclui pendentes/ocultas)
  const cashTransactions = useMemo<ExtratoTransaction[]>(() => {
    return (extratoData.transactions || []).filter((t) => {
      if (t.isHidden || t.status === "pending") return false;
      if (t.paymentMethod === "credit" || t.accountType === "credit") return false;
      return true;
    });
  }, [extratoData.transactions]);

  const series = useMemo(
    () => computeIncomeVsExpenseSeries(cashTransactions, period, effectiveExpectedIncomes),
    [cashTransactions, period, effectiveExpectedIncomes]
  );

  const periodTxs = useMemo(() => {
    return filterTransactionsByPeriod(cashTransactions, period)
      .filter((t) => (flowFilter === "all" ? true : t.type === flowFilter))
      .sort((a, b) =>
        (b.dateGroup || b.transactionDate).localeCompare(a.dateGroup || a.transactionDate)
      );
  }, [cashTransactions, period, flowFilter]);

  const totals = useMemo(() => {
    let realizedIncome = 0;
    let pendingExpected = 0;
    let expense = 0;
    for (const p of series) {
      realizedIncome += p.income;
      pendingExpected += p.expectedIncome;
      expense += p.expense;
    }
    const income = realizedIncome + pendingExpected;
    const net = income - expense;
    const avgNet = series.length > 0 ? net / series.length : 0;
    return { income, realizedIncome, pendingExpected, expense, net, avgNet };
  }, [series]);

  const blurClass = isPrivacyHidden ? "balance-blur" : "";
  const hasExpected = totals.pendingExpected > 0;

  const legendItems: ChartLegendItem[] =
    chartView === "balance"
      ? [{ key: "cumulativeNet", label: "Saldo Acumulado", color: "#ccff00", variant: "line" }]
      : [
          { key: "income", label: "Entradas Realizadas", color: "#52e374", variant: "bar" },
          ...(hasExpected
            ? [
                {
                  key: "expectedIncome",
                  label: "Renda Prevista",
                  color: "rgba(82, 227, 116, 0.42)",
                  variant: "bar" as const,
                },
              ]
            : []),
          { key: "expense", label: "Saídas", color: "#f2545b", variant: "bar" },
        ];

  const toggleLegendKey = (k: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto px-5 lg:px-7 py-6 space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="desktop-glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Entradas ({totals.pendingExpected > 0 ? "c/ Prevista" : "em Conta"})</span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
          </div>
          <div className={`text-2xl font-extrabold text-emerald-400 mt-1.5 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(totals.income)}
          </div>
          {totals.pendingExpected > 0 && (
            <div className={`text-[11px] text-zinc-400 mt-1 tabular-nums ${blurClass}`}>
              Realizado {formatCompactBRL(totals.realizedIncome)} • Previsto +
              {formatCompactBRL(totals.pendingExpected)}
            </div>
          )}
        </div>
        <div className="desktop-glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Saídas em Conta</span>
            <ArrowUpRight className="w-4 h-4 text-rose-400" />
          </div>
          <div className={`text-2xl font-extrabold text-rose-400 mt-1.5 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(totals.expense)}
          </div>
        </div>
        <div className="desktop-glass-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Fluxo Líquido</span>
            <TrendingUp className="w-4 h-4 text-[#ccff00]" />
          </div>
          <div
            className={`text-2xl font-extrabold mt-1.5 tabular-nums ${
              totals.net >= 0 ? "text-[#ccff00]" : "text-rose-400"
            } ${blurClass}`}
          >
            {formatCurrencyBRL(totals.net, true)}
          </div>
        </div>
        <div className="desktop-glass-panel rounded-2xl p-4">
          <div className="text-xs text-zinc-400">
            Média por {period === "month" ? "Dia" : "Mês"}
          </div>
          <div className={`text-2xl font-extrabold text-white mt-1.5 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(totals.avgNet, true)}
          </div>
        </div>
      </div>

      {/* Main Chart */}
      <DesktopChartCard
        title={
          chartView === "bars"
            ? `Entradas vs Saídas — ${DESKTOP_PERIOD_LABELS[period]}`
            : `Evolução do Saldo Acumulado — ${DESKTOP_PERIOD_LABELS[period]}`
        }
        subtitle="Movimentações efetivadas em conta + renda prevista pendente"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
              <button
                type="button"
                onClick={() => setChartView("bars")}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  chartView === "bars" ? "bg-white text-black" : "text-zinc-400 hover:text-white"
                }`}
              >
                Entradas × Saídas
              </button>
              <button
                type="button"
                onClick={() => setChartView("balance")}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  chartView === "balance"
                    ? "bg-white text-black"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Saldo Acumulado
              </button>
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
              {(["month", "3m", "6m", "12m"] as DesktopPeriodKey[]).map((pk) => (
                <button
                  key={pk}
                  type="button"
                  onClick={() => onPeriodChange(pk)}
                  className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    period === pk ? "bg-[#ccff00] text-black" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {DESKTOP_PERIOD_LABELS[pk]}
                </button>
              ))}
            </div>
          </div>
        }
      >
        <ChartLegend
          items={legendItems}
          hiddenKeys={hiddenKeys}
          onToggleKey={toggleLegendKey}
          className="mb-3"
        />

        <div className="w-full h-[320px]">
          <ResponsiveContainer width="100%" height="100%">
            {chartView === "bars" ? (
              <BarChart data={series} margin={{ top: 10, right: 16, left: 0, bottom: 0 }} barGap={4}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(255,255,255,0.06)"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#a1a1aa", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => (isPrivacyHidden ? "••" : formatCompactBRL(Number(v)))}
                  tick={{ fill: "#a1a1aa", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={72}
                />
                <Tooltip
                  content={
                    <DesktopChartTooltip
                      isPrivacyHidden={isPrivacyHidden}
                      footerRenderer={(row) => {
                        const net = Number(row.net ?? 0);
                        return {
                          label: "Saldo do ponto",
                          value: net,
                          showSign: true,
                          tone: net >= 0 ? "positive" : "negative",
                        };
                      }}
                    />
                  }
                  cursor={{ fill: "rgba(255,255,255,0.04)" }}
                />
                {!hiddenKeys.has("income") && (
                  <Bar
                    dataKey="income"
                    name="Entradas Realizadas"
                    stackId="inc"
                    fill="#52e374"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                  />
                )}
                {hasExpected && !hiddenKeys.has("expectedIncome") && (
                  <Bar
                    dataKey="expectedIncome"
                    name="Renda Prevista"
                    stackId="inc"
                    fill="rgba(82, 227, 116, 0.38)"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={26}
                  />
                )}
                {!hiddenKeys.has("expense") && (
                  <Bar
                    dataKey="expense"
                    name="Saídas"
                    fill="#f2545b"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={26}
                  />
                )}
              </BarChart>
            ) : (
              <AreaChart data={series} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="fluxoCumGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ccff00" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#ccff00" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(255,255,255,0.06)"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#a1a1aa", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => (isPrivacyHidden ? "••" : formatCompactBRL(Number(v)))}
                  tick={{ fill: "#a1a1aa", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={72}
                />
                <Tooltip
                  content={<DesktopChartTooltip isPrivacyHidden={isPrivacyHidden} hideZeroRows={false} />}
                  cursor={{ stroke: "rgba(204,255,0,0.35)", strokeDasharray: "3 3" }}
                />
                <ReferenceLine y={0} stroke="rgba(255,255,255,0.16)" strokeDasharray="3 3" />
                <Area
                  type="monotone"
                  dataKey="cumulativeNet"
                  name="Saldo Acumulado"
                  stroke="#ccff00"
                  strokeWidth={2.5}
                  fill="url(#fluxoCumGrad)"
                  dot={{ r: 3, fill: "#ccff00", strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: "#ccff00", stroke: "#000", strokeWidth: 2 }}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      </DesktopChartCard>

      {/* Cash Movements Table */}
      <DesktopChartCard
        title="Movimentações de Caixa no Período"
        subtitle={`${periodTxs.length} movimentações efetivadas`}
        action={
          <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
            {(
              [
                ["all", "Todas"],
                ["income", "Entradas"],
                ["expense", "Saídas"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFlowFilter(k)}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  flowFilter === k ? "bg-white text-black" : "text-zinc-400 hover:text-white"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        }
      >
        <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#121218] z-10">
              <tr className="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-zinc-500">
                <th className="py-2.5 pr-3">Data</th>
                <th className="py-2.5 px-3">Descrição</th>
                <th className="py-2.5 px-3">Conta</th>
                <th className="py-2.5 px-3">Categoria</th>
                <th className="py-2.5 pl-3 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs">
              {periodTxs.map((tx) => (
                <tr
                  key={tx.id}
                  onClick={() => onSelectTransaction(tx.id)}
                  className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                >
                  <td className="py-2.5 pr-3 text-zinc-400 tabular-nums whitespace-nowrap">
                    {tx.formattedDate || (tx.dateGroup || tx.transactionDate).slice(0, 10)}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2.5">
                      <TransactionIcon
                        title={tx.title || tx.description}
                        categoryIcon={tx.categoryIcon}
                        type={tx.type}
                        size={28}
                      />
                      <span className="font-semibold text-zinc-100 truncate max-w-[260px]">
                        {tx.title || tx.description}
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-zinc-400">
                    {tx.accountName || tx.accountOrCard || "—"}
                  </td>
                  <td className="py-2.5 px-3 text-zinc-300">{tx.categoryName || "Outros"}</td>
                  <td
                    className={`py-2.5 pl-3 text-right font-bold tabular-nums whitespace-nowrap ${
                      tx.type === "income" ? "text-emerald-400" : "text-rose-400"
                    } ${blurClass}`}
                  >
                    {formatCurrencyBRL(tx.type === "expense" ? -tx.amount : tx.amount, true)}
                  </td>
                </tr>
              ))}
              {periodTxs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-zinc-500">
                    Nenhuma movimentação de caixa encontrada neste período.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </DesktopChartCard>
    </div>
  );
}
