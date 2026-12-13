"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Clock,
  CreditCard,
  Landmark,
  Repeat,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import {
  AccountSummary,
  CreditCardSummary,
  DashboardData,
  ExpectedIncome,
  ExtratoCategory,
  ExtratoTransaction,
  Person,
  PersonDebt,
  SubscriptionSummary,
} from "@/types/finance";
import {
  DESKTOP_PERIOD_LABELS,
  DesktopPeriodKey,
  computeCategoryBreakdown,
  computeDesktopKpis,
  computeIncomeVsExpenseSeries,
  computeMonthlyBurnSeries,
  computeTopMerchants,
  computeWeekdaySpendingSeries,
  computeWeeklyIncomeVsExpenseSeries,
  formatCompactBRL,
  formatCurrencyBRL,
} from "@/lib/desktopAnalytics";
import { buildTwelveMonthProjection } from "@/lib/timeMachine";
import { computePeopleDebtSummary } from "@/lib/peopleSummary";
import { PredictiveAlert } from "@/lib/wrappedAndAlerts";
import { TransactionIcon } from "@/components/finance/TransactionIcon";
import {
  ChartLegend,
  ChartLegendItem,
  DesktopChartCard,
  DesktopChartTooltip,
} from "./DesktopChartCard";
import { DesktopNavSection } from "./types";

export interface DesktopOverviewViewProps {
  dashboardData: DashboardData;
  allTransactions: ExtratoTransaction[];
  allCategories: ExtratoCategory[];
  accounts: AccountSummary[];
  cards: CreditCardSummary[];
  subscriptions: SubscriptionSummary;
  people: Person[];
  personDebts: PersonDebt[];
  expectedIncomes: ExpectedIncome[];
  predictiveAlerts: PredictiveAlert[];
  period: DesktopPeriodKey;
  isPrivacyHidden: boolean;
  onNavigateSection: (section: DesktopNavSection) => void;
  onOpenExtratoFiltered: (options: {
    categoryName?: string;
    cardId?: string;
    period?: "invoice";
  }) => void;
  onSelectTransaction: (txId: string) => void;
  onOpenAlerts: () => void;
}

function toggleKeyInSet(prev: Set<string>, key: string): Set<string> {
  const next = new Set(prev);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

export function DesktopOverviewView({
  dashboardData,
  allTransactions,
  allCategories,
  accounts,
  cards,
  subscriptions,
  people,
  personDebts,
  expectedIncomes,
  predictiveAlerts,
  period,
  isPrivacyHidden,
  onNavigateSection,
  onOpenExtratoFiltered,
  onSelectTransaction,
  onOpenAlerts,
}: DesktopOverviewViewProps) {
  const [flowChartMode, setFlowChartMode] = useState<"bars" | "balance">("bars");
  const [monthGranularity, setMonthGranularity] = useState<"weekly" | "daily">("weekly");
  const [hiddenFlowKeys, setHiddenFlowKeys] = useState<Set<string>>(() => new Set());
  const [hiddenBurnKeys, setHiddenBurnKeys] = useState<Set<string>>(() => new Set());
  const [projChartMode, setProjChartMode] = useState<"balance" | "costs">("balance");
  const [hiddenProjKeys, setHiddenProjKeys] = useState<Set<string>>(() => new Set());
  const [weekdayMode, setWeekdayMode] = useState<"weekday" | "merchants">("weekday");
  const [quickHubTab, setQuickHubTab] = useState<"subscriptions" | "people" | "alerts">(
    "subscriptions"
  );
  const [activeCategoryIdx, setActiveCategoryIdx] = useState<number | null>(null);

  const kpis = useMemo(
    () => computeDesktopKpis(dashboardData, allTransactions, period, expectedIncomes),
    [dashboardData, allTransactions, period, expectedIncomes]
  );

  const incomeVsExpense = useMemo(() => {
    if (period === "month" && monthGranularity === "weekly") {
      return computeWeeklyIncomeVsExpenseSeries(allTransactions, expectedIncomes);
    }
    return computeIncomeVsExpenseSeries(allTransactions, period, expectedIncomes);
  }, [allTransactions, period, monthGranularity, expectedIncomes]);

  const hasExpectedInFlow = useMemo(
    () => incomeVsExpense.some((p) => p.expectedIncome > 0),
    [incomeVsExpense]
  );

  const burnData = useMemo(
    () =>
      computeMonthlyBurnSeries(
        allTransactions,
        kpis.limitPlanned || dashboardData.monthOverview?.limitPlanned || 0,
        dashboardData.monthOverview?.totalSpent || 0
      ),
    [allTransactions, kpis.limitPlanned, dashboardData.monthOverview]
  );

  const categoryBreakdown = useMemo(
    () => computeCategoryBreakdown(allTransactions, allCategories, period),
    [allTransactions, allCategories, period]
  );

  // Agrupa categorias pequenas (7ª em diante) em "Outros" para manter o Donut limpo
  const donutCategories = useMemo(() => {
    if (categoryBreakdown.length <= 6) return categoryBreakdown;
    const top = categoryBreakdown.slice(0, 5);
    const rest = categoryBreakdown.slice(5);
    const restAmount = Number(rest.reduce((s, c) => s + c.amount, 0).toFixed(2));
    const restPct = Number(rest.reduce((s, c) => s + c.percentage, 0).toFixed(1));
    const restCount = rest.reduce((s, c) => s + c.count, 0);
    return [
      ...top,
      {
        id: "__others__",
        name: "Outros",
        color: "#52525b",
        amount: restAmount,
        percentage: restPct,
        count: restCount,
      },
    ];
  }, [categoryBreakdown]);

  const weekdaySeries = useMemo(
    () => computeWeekdaySpendingSeries(allTransactions, period),
    [allTransactions, period]
  );

  const peakWeekday = useMemo(() => {
    return weekdaySeries.reduce(
      (best, cur) => (cur.total > best.total ? cur : best),
      weekdaySeries[0] || { label: "—", total: 0, average: 0, count: 0, dayIndex: 0 }
    );
  }, [weekdaySeries]);

  const topMerchants = useMemo(
    () => computeTopMerchants(allTransactions, period, 6),
    [allTransactions, period]
  );

  const projection = useMemo(
    () =>
      buildTwelveMonthProjection({
        accounts,
        cards,
        subscriptions,
        allTransactions,
        totalAccountsBalance: kpis.totalBalance,
        monthlyIncome: dashboardData.cashFlow?.income || 0,
        expectedIncomes,
        personDebts,
        horizonMonths: 6,
        variableSpendMode: "realistic",
      }),
    [
      accounts,
      cards,
      subscriptions,
      allTransactions,
      kpis.totalBalance,
      dashboardData.cashFlow?.income,
      expectedIncomes,
      personDebts,
    ]
  );

  const projectionChartData = useMemo(
    () =>
      projection.months.map((m) => ({
        label: m.shortLabel,
        fullLabel: m.fullLabel,
        faturas: Number(m.cardBills.toFixed(2)),
        fixos: Number(m.fixedCosts.toFixed(2)),
        variaveis: Number(m.variableCosts.toFixed(2)),
        totalCosts: Number((m.cardBills + m.fixedCosts + m.variableCosts).toFixed(2)),
        saldo: Number(m.netBalance.toFixed(2)),
        livre: Number(m.safeToSpend.toFixed(2)),
      })),
    [projection.months]
  );

  const peopleSummary = useMemo(
    () =>
      computePeopleDebtSummary(people, allTransactions, {
        creditCards: cards,
        personDebts,
      }),
    [people, allTransactions, cards, personDebts]
  );

  const recentTxList = useMemo(() => {
    return [...allTransactions]
      .filter((t) => !t.isHidden)
      .sort((a, b) =>
        (b.dateGroup || b.transactionDate).localeCompare(a.dateGroup || a.transactionDate)
      )
      .slice(0, 8);
  }, [allTransactions]);

  const blurClass = isPrivacyHidden ? "balance-blur" : "";
  const totalCategorySpent = categoryBreakdown.reduce((sum, c) => sum + c.amount, 0);
  const activeDonutItem =
    activeCategoryIdx !== null ? donutCategories[activeCategoryIdx] ?? null : null;

  const flowLegendItems: ChartLegendItem[] = useMemo(() => {
    if (flowChartMode === "balance") {
      return [{ key: "cumulativeNet", label: "Saldo Acumulado", color: "#ccff00", variant: "line" }];
    }
    const items: ChartLegendItem[] = [
      { key: "income", label: "Receitas", color: "#52e374", variant: "bar" },
    ];
    if (hasExpectedInFlow) {
      items.push({
        key: "expectedIncome",
        label: "Renda Prevista",
        color: "rgba(82, 227, 116, 0.45)",
        variant: "bar",
      });
    }
    items.push({ key: "expense", label: "Despesas", color: "#f2545b", variant: "bar" });
    return items;
  }, [flowChartMode, hasExpectedInFlow]);

  const burnLegendItems: ChartLegendItem[] = [
    { key: "actual", label: "Gasto Real", color: "#ccff00", variant: "line" },
    { key: "ideal", label: "Meta Ideal", color: "#71717a", variant: "dashed" },
    { key: "projected", label: "Projeção do Mês", color: "#fb7185", variant: "dashed" },
  ];

  const projLegendItems: ChartLegendItem[] =
    projChartMode === "balance"
      ? [
          { key: "saldo", label: "Saldo Projetado", color: "#ccff00", variant: "line" },
          { key: "livre", label: "Livre Seguro", color: "#38bdf8", variant: "dashed" },
        ]
      : [
          { key: "faturas", label: "Faturas & Parcelas", color: "#38bdf8", variant: "bar" },
          { key: "fixos", label: "Custos Fixos", color: "#a78bfa", variant: "bar" },
          { key: "variaveis", label: "Variáveis", color: "#fb7185", variant: "bar" },
        ];

  return (
    <div className="w-full max-w-[1680px] mx-auto px-5 lg:px-7 py-6 space-y-6">
      {/* ROW 1: 5 KPI CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
        {/* KPI 1: Saldo Total */}
        <button
          type="button"
          onClick={() => onNavigateSection("contas")}
          className="desktop-glass-panel rounded-2xl p-4 text-left hover:border-white/25 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-medium">Saldo em Contas</span>
            <Landmark className="w-4 h-4 text-[#ccff00] opacity-80 group-hover:opacity-100" />
          </div>
          <div className={`text-2xl font-extrabold text-white mt-2 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(kpis.totalBalance)}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
            <span>{kpis.accountsCount} contas ativas</span>
            <span className={`text-emerald-400 font-semibold ${blurClass}`}>
              Livre {formatCompactBRL(kpis.liquidBalance)}
            </span>
          </div>
        </button>

        {/* KPI 2: Receitas no Período */}
        <button
          type="button"
          onClick={() => onNavigateSection("fluxo")}
          className="desktop-glass-panel rounded-2xl p-4 text-left hover:border-emerald-400/30 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-medium">Receitas ({DESKTOP_PERIOD_LABELS[period]})</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className={`text-2xl font-extrabold text-emerald-400 mt-2 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(kpis.periodIncome)}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px]">
            {kpis.incomeDeltaPct !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 font-semibold ${
                  kpis.incomeDeltaPct >= 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {kpis.incomeDeltaPct >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                {Math.abs(kpis.incomeDeltaPct)}% vs anterior
              </span>
            ) : (
              <span className="text-zinc-500">Período selecionado</span>
            )}
            {kpis.pendingExpectedIncome > 0 && (
              <span className={`text-zinc-400 ${blurClass}`}>
                +{formatCompactBRL(kpis.pendingExpectedIncome)} prev.
              </span>
            )}
          </div>
        </button>

        {/* KPI 3: Despesas no Período */}
        <button
          type="button"
          onClick={() => onNavigateSection("extrato")}
          className="desktop-glass-panel rounded-2xl p-4 text-left hover:border-rose-400/30 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-medium">Despesas ({DESKTOP_PERIOD_LABELS[period]})</span>
            <TrendingDown className="w-4 h-4 text-rose-400" />
          </div>
          <div className={`text-2xl font-extrabold text-white mt-2 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(kpis.periodExpense)}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px]">
            {kpis.expenseDeltaPct !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 font-semibold ${
                  kpis.expenseDeltaPct <= 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {kpis.expenseDeltaPct > 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                {Math.abs(kpis.expenseDeltaPct)}% vs anterior
              </span>
            ) : (
              <span className="text-zinc-500">Total gasto</span>
            )}
            {kpis.limitPlanned > 0 && (
              <span className="text-zinc-400 tabular-nums">
                {kpis.monthBudgetUsedPct}% da meta
              </span>
            )}
          </div>
        </button>

        {/* KPI 4: Faturas & Limite */}
        <button
          type="button"
          onClick={() => onNavigateSection("cartoes")}
          className="desktop-glass-panel rounded-2xl p-4 text-left hover:border-white/25 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-medium">Faturas Abertas</span>
            <CreditCard className="w-4 h-4 text-sky-400" />
          </div>
          <div className={`text-2xl font-extrabold text-white mt-2 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(kpis.totalInvoices)}
          </div>
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>{cards.length} cartões</span>
              <span className="tabular-nums font-semibold text-sky-300">
                {kpis.cardLimitUsedPct}% do limite
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  kpis.cardLimitUsedPct > 80
                    ? "bg-rose-400"
                    : kpis.cardLimitUsedPct > 55
                    ? "bg-amber-400"
                    : "bg-sky-400"
                }`}
                style={{ width: `${Math.min(100, kpis.cardLimitUsedPct)}%` }}
              />
            </div>
          </div>
        </button>

        {/* KPI 5: Livre Seguro & Taxa de Poupança */}
        <button
          type="button"
          onClick={() => onNavigateSection("simulador")}
          className="desktop-glass-panel rounded-2xl p-4 text-left hover:border-[#ccff00]/40 transition-all cursor-pointer md:col-span-2 xl:col-span-1"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-medium">Livre Seguro</span>
            <ShieldCheck className="w-4 h-4 text-[#ccff00]" />
          </div>
          <div className={`text-2xl font-extrabold text-[#ccff00] mt-2 tabular-nums ${blurClass}`}>
            {formatCurrencyBRL(kpis.safeToSpend)}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
            <span className={blurClass}>{formatCompactBRL(kpis.dailyFree)}/dia</span>
            <span
              className={`font-semibold tabular-nums ${
                kpis.savingsRatePct >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              Poupança {kpis.savingsRatePct}%
            </span>
          </div>
        </button>
      </div>

      {/* ROW 2: RECEITAS VS DESPESAS / SALDO (8 cols) + CATEGORIAS DONUT (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <DesktopChartCard
          title={
            flowChartMode === "bars"
              ? "Receitas vs Despesas"
              : "Evolução do Saldo Acumulado"
          }
          subtitle={`Período: ${DESKTOP_PERIOD_LABELS[period]} • Clique na legenda para filtrar séries`}
          summary={
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                kpis.periodNet >= 0
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-rose-500/15 text-rose-300"
              } ${blurClass}`}
            >
              {kpis.periodNet >= 0 ? "Superávit" : "Déficit"}{" "}
              {formatCurrencyBRL(kpis.periodNet, true)}
            </span>
          }
          className="lg:col-span-8 min-h-[380px]"
          action={
            <div className="flex flex-wrap items-center gap-2">
              {period === "month" && (
                <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
                  <button
                    type="button"
                    onClick={() => setMonthGranularity("weekly")}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      monthGranularity === "weekly"
                        ? "bg-white/15 text-white"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Semanal
                  </button>
                  <button
                    type="button"
                    onClick={() => setMonthGranularity("daily")}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      monthGranularity === "daily"
                        ? "bg-white/15 text-white"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Diário
                  </button>
                </div>
              )}

              <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
                <button
                  type="button"
                  onClick={() => setFlowChartMode("bars")}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    flowChartMode === "bars"
                      ? "bg-white text-black"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Receitas × Despesas
                </button>
                <button
                  type="button"
                  onClick={() => setFlowChartMode("balance")}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    flowChartMode === "balance"
                      ? "bg-white text-black"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Saldo Acumulado
                </button>
              </div>
            </div>
          }
        >
          <ChartLegend
            items={flowLegendItems}
            hiddenKeys={hiddenFlowKeys}
            onToggleKey={(k) => setHiddenFlowKeys((prev) => toggleKeyInSet(prev, k))}
            className="mb-3"
          />

          <div className="w-full h-[270px]">
            <ResponsiveContainer width="100%" height="100%">
              {flowChartMode === "bars" ? (
                <BarChart
                  data={incomeVsExpense}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  barGap={4}
                >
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
                    width={68}
                  />
                  <Tooltip
                    content={
                      <DesktopChartTooltip
                        isPrivacyHidden={isPrivacyHidden}
                        footerRenderer={(row) => {
                          const net = Number(row.net ?? 0);
                          return {
                            label: "Saldo do período",
                            value: net,
                            showSign: true,
                            tone: net >= 0 ? "positive" : "negative",
                          };
                        }}
                      />
                    }
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  />
                  {!hiddenFlowKeys.has("income") && (
                    <Bar
                      dataKey="income"
                      name="Receitas"
                      stackId="inc"
                      fill="#52e374"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  )}
                  {hasExpectedInFlow && !hiddenFlowKeys.has("expectedIncome") && (
                    <Bar
                      dataKey="expectedIncome"
                      name="Renda Prevista"
                      stackId="inc"
                      fill="rgba(82, 227, 116, 0.4)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  )}
                  {!hiddenFlowKeys.has("expense") && (
                    <Bar
                      dataKey="expense"
                      name="Despesas"
                      fill="#f2545b"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  )}
                </BarChart>
              ) : (
                <AreaChart
                  data={incomeVsExpense}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="overviewCumNetGrad" x1="0" y1="0" x2="0" y2="1">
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
                    width={68}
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
                    fill="url(#overviewCumNetGrad)"
                    dot={{ r: 3, fill: "#ccff00", strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: "#ccff00", stroke: "#000", strokeWidth: 2 }}
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </DesktopChartCard>

        {/* Donut de Categorias */}
        <DesktopChartCard
          title="Distribuição por Categoria"
          subtitle="Clique em uma categoria para filtrar no extrato"
          className="lg:col-span-4 min-h-[380px]"
        >
          {donutCategories.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">
              Sem despesas registradas neste período.
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div className="relative w-full h-[195px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutCategories}
                      dataKey="amount"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={86}
                      paddingAngle={2.5}
                      stroke="rgba(0,0,0,0.45)"
                      strokeWidth={2}
                      onMouseEnter={(_, idx) => setActiveCategoryIdx(idx)}
                      onMouseLeave={() => setActiveCategoryIdx(null)}
                      onClick={(_, idx) => {
                        const cat = donutCategories[idx];
                        if (cat && cat.id !== "__others__") {
                          onOpenExtratoFiltered({ categoryName: cat.name });
                        }
                      }}
                      className="cursor-pointer outline-none"
                    >
                      {donutCategories.map((cat, idx) => (
                        <Cell
                          key={cat.id}
                          fill={cat.color}
                          opacity={
                            activeCategoryIdx === null || activeCategoryIdx === idx ? 1 : 0.35
                          }
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      content={<DesktopChartTooltip isPrivacyHidden={isPrivacyHidden} />}
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Centro interativo: mostra categoria em hover ou Total */}
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center px-8 text-center">
                  <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold truncate max-w-[110px]">
                    {activeDonutItem ? activeDonutItem.name : "Total"}
                  </span>
                  <span className={`text-sm font-extrabold text-white tabular-nums ${blurClass}`}>
                    {formatCompactBRL(
                      activeDonutItem ? activeDonutItem.amount : totalCategorySpent
                    )}
                  </span>
                  {activeDonutItem && (
                    <span className="text-[10px] font-bold text-[#ccff00] tabular-nums">
                      {activeDonutItem.percentage}%
                    </span>
                  )}
                </div>
              </div>

              {/* Interactive Legend List */}
              <div className="space-y-1 max-h-[126px] overflow-y-auto pr-1">
                {donutCategories.map((cat, idx) => (
                  <button
                    key={cat.id}
                    type="button"
                    onMouseEnter={() => setActiveCategoryIdx(idx)}
                    onMouseLeave={() => setActiveCategoryIdx(null)}
                    onClick={() => {
                      if (cat.id !== "__others__") {
                        onOpenExtratoFiltered({ categoryName: cat.name });
                      }
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                      activeCategoryIdx === idx ? "bg-white/[0.08]" : "hover:bg-white/[0.05]"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="text-zinc-200 truncate font-medium">{cat.name}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="text-zinc-500 text-[11px]">{cat.percentage}%</span>
                      <span className={`font-bold text-white ${blurClass}`}>
                        {formatCompactBRL(cat.amount)}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </DesktopChartCard>
      </div>

      {/* ROW 3: RITMO DO MÊS VS ORÇAMENTO (6 cols) + PROJEÇÃO 6 MESES (6 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <DesktopChartCard
          title="Ritmo de Gastos do Mês"
          subtitle={`Média: ${
            isPrivacyHidden ? "••••" : formatCurrencyBRL(burnData.dailyAverage)
          }/dia • Fechamento est.: ${
            isPrivacyHidden ? "••••" : formatCurrencyBRL(burnData.projectedMonthEnd)
          }`}
          summary={
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                burnData.deltaTodayVsIdeal <= 0
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-rose-500/15 text-rose-300"
              } ${blurClass}`}
            >
              {burnData.deltaTodayVsIdeal <= 0
                ? `${formatCompactBRL(Math.abs(burnData.deltaTodayVsIdeal))} abaixo da meta`
                : `${formatCompactBRL(burnData.deltaTodayVsIdeal)} acima da meta`}
            </span>
          }
          className="lg:col-span-6 min-h-[340px]"
        >
          <ChartLegend
            items={burnLegendItems}
            hiddenKeys={hiddenBurnKeys}
            onToggleKey={(k) => setHiddenBurnKeys((prev) => toggleKeyInSet(prev, k))}
            className="mb-3"
          />

          <div className="w-full h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={burnData.points}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="burnActualGrad" x1="0" y1="0" x2="0" y2="1">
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
                  dataKey="day"
                  tick={{ fill: "#a1a1aa", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => (isPrivacyHidden ? "••" : formatCompactBRL(Number(v)))}
                  tick={{ fill: "#a1a1aa", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                />
                <Tooltip
                  content={
                    <DesktopChartTooltip
                      isPrivacyHidden={isPrivacyHidden}
                      labelFormatter={(l) => `Dia ${l} do mês`}
                      footerRenderer={(row) => {
                        const actual = row.actual as number | null;
                        const ideal = Number(row.ideal ?? 0);
                        if (actual === null || actual === undefined) return null;
                        const diff = actual - ideal;
                        return {
                          label: diff <= 0 ? "Abaixo da meta" : "Acima da meta",
                          value: Math.abs(diff),
                          tone: diff <= 0 ? "positive" : "negative",
                        };
                      }}
                    />
                  }
                />
                {!hiddenBurnKeys.has("ideal") && (
                  <Line
                    type="monotone"
                    dataKey="ideal"
                    name="Meta Ideal"
                    stroke="#71717a"
                    strokeDasharray="5 5"
                    strokeWidth={1.8}
                    dot={false}
                  />
                )}
                {!hiddenBurnKeys.has("actual") && (
                  <Area
                    type="monotone"
                    dataKey="actual"
                    name="Gasto Real"
                    stroke="#ccff00"
                    strokeWidth={2.5}
                    fill="url(#burnActualGrad)"
                    connectNulls={false}
                  />
                )}
                {!hiddenBurnKeys.has("projected") && (
                  <Line
                    type="monotone"
                    dataKey="projected"
                    name="Projeção"
                    stroke="#fb7185"
                    strokeDasharray="4 4"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </DesktopChartCard>

        {/* Projeção Futura 6 Meses (Escalas Separadas: Saldo Projetado vs Composição de Custos) */}
        <DesktopChartCard
          title={
            projChartMode === "balance"
              ? "Projeção de Saldo (6 Meses)"
              : "Composição de Custos Futuros (6 Meses)"
          }
          subtitle="Alterne entre trajetória de saldo e custos empilhados"
          className="lg:col-span-6 min-h-[340px]"
          action={
            <div className="flex items-center gap-2">
              <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
                <button
                  type="button"
                  onClick={() => setProjChartMode("balance")}
                  className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    projChartMode === "balance"
                      ? "bg-white text-black"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Saldo
                </button>
                <button
                  type="button"
                  onClick={() => setProjChartMode("costs")}
                  className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                    projChartMode === "costs"
                      ? "bg-white text-black"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Custos
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigateSection("simulador")}
                className="text-xs font-semibold text-zinc-400 hover:text-[#ccff00] flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Clock className="w-3.5 h-3.5" /> Simulador
              </button>
            </div>
          }
        >
          <ChartLegend
            items={projLegendItems}
            hiddenKeys={hiddenProjKeys}
            onToggleKey={(k) => setHiddenProjKeys((prev) => toggleKeyInSet(prev, k))}
            className="mb-3"
          />

          <div className="w-full h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              {projChartMode === "balance" ? (
                <AreaChart
                  data={projectionChartData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="projBalanceGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ccff00" stopOpacity={0.3} />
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
                    width={68}
                  />
                  <Tooltip
                    content={<DesktopChartTooltip isPrivacyHidden={isPrivacyHidden} hideZeroRows={false} />}
                    cursor={{ stroke: "rgba(204,255,0,0.35)", strokeDasharray: "3 3" }}
                  />
                  <ReferenceLine y={0} stroke="rgba(244,63,94,0.35)" strokeDasharray="3 3" />
                  {!hiddenProjKeys.has("saldo") && (
                    <Area
                      type="monotone"
                      dataKey="saldo"
                      name="Saldo Projetado"
                      stroke="#ccff00"
                      strokeWidth={2.5}
                      fill="url(#projBalanceGrad)"
                      dot={{ r: 3.5, fill: "#ccff00" }}
                    />
                  )}
                  {!hiddenProjKeys.has("livre") && (
                    <Line
                      type="monotone"
                      dataKey="livre"
                      name="Livre Seguro"
                      stroke="#38bdf8"
                      strokeDasharray="4 4"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#38bdf8" }}
                    />
                  )}
                </AreaChart>
              ) : (
                <BarChart
                  data={projectionChartData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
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
                    width={68}
                  />
                  <Tooltip
                    content={
                      <DesktopChartTooltip
                        isPrivacyHidden={isPrivacyHidden}
                        footerRenderer={(row) => ({
                          label: "Total de custos",
                          value: Number(row.totalCosts ?? 0),
                          tone: "neutral",
                        })}
                      />
                    }
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  />
                  {!hiddenProjKeys.has("faturas") && (
                    <Bar
                      dataKey="faturas"
                      name="Faturas & Parcelas"
                      stackId="cost"
                      fill="#38bdf8"
                      maxBarSize={30}
                    />
                  )}
                  {!hiddenProjKeys.has("fixos") && (
                    <Bar
                      dataKey="fixos"
                      name="Custos Fixos"
                      stackId="cost"
                      fill="#a78bfa"
                      maxBarSize={30}
                    />
                  )}
                  {!hiddenProjKeys.has("variaveis") && (
                    <Bar
                      dataKey="variaveis"
                      name="Variáveis"
                      stackId="cost"
                      fill="#fb7185"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={30}
                    />
                  )}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </DesktopChartCard>
      </div>

      {/* ROW 4: CONTAS (4 cols) + CARTÕES (4 cols) + DIA DA SEMANA / TOP ESTABELECIMENTOS (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Contas & Liquidez */}
        <DesktopChartCard
          title="Contas & Liquidez"
          subtitle={`${accounts.length} contas conectadas`}
          className="lg:col-span-4"
          action={
            <button
              type="button"
              onClick={() => onNavigateSection("contas")}
              className="text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
            >
              Gerenciar
            </button>
          }
        >
          <div className="space-y-3">
            {accounts.length === 0 ? (
              <p className="text-xs text-zinc-500 py-6 text-center">Nenhuma conta cadastrada.</p>
            ) : (
              accounts.slice(0, 5).map((acc) => (
                <div
                  key={acc.id}
                  onClick={() => onNavigateSection("contas")}
                  className="p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition-colors cursor-pointer space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-lg bg-white/[0.07] flex items-center justify-center shrink-0">
                        <Wallet className="w-3.5 h-3.5 text-[#ccff00]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{acc.name}</div>
                        <div className="text-[10px] text-zinc-400 uppercase">
                          {acc.isIsolated ? "Cofrinho / Isolada" : acc.type}
                        </div>
                      </div>
                    </div>
                    <div className={`text-xs font-extrabold text-white tabular-nums ${blurClass}`}>
                      {formatCurrencyBRL(acc.amount)}
                    </div>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#ccff00]"
                      style={{ width: `${Math.min(100, Math.max(4, acc.percentage || 0))}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </DesktopChartCard>

        {/* Cartões & Limites */}
        <DesktopChartCard
          title="Cartões & Uso de Limite"
          subtitle="Clique no cartão para abrir a fatura no extrato"
          className="lg:col-span-4"
          action={
            <button
              type="button"
              onClick={() => onNavigateSection("cartoes")}
              className="text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
            >
              Ver todos
            </button>
          }
        >
          <div className="space-y-3">
            {cards.length === 0 ? (
              <p className="text-xs text-zinc-500 py-6 text-center">Nenhum cartão cadastrado.</p>
            ) : (
              cards.slice(0, 4).map((card) => {
                const pct =
                  card.limit > 0
                    ? Math.min(100, Math.round((card.spent / card.limit) * 100))
                    : 0;
                return (
                  <div
                    key={card.id || card.cardName}
                    onClick={() => {
                      if (card.id) {
                        onOpenExtratoFiltered({ cardId: card.id, period: "invoice" });
                      } else {
                        onNavigateSection("cartoes");
                      }
                    }}
                    className="p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition-colors cursor-pointer space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: card.color || "#38bdf8" }}
                          />
                          {card.cardName}
                        </div>
                        <div className="text-[10px] text-zinc-400 mt-0.5">
                          Fecha em {card.closingDays}d • Limite{" "}
                          <span className={blurClass}>{formatCompactBRL(card.limit)}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`text-xs font-extrabold text-white tabular-nums ${blurClass}`}>
                          {formatCurrencyBRL(card.spent)}
                        </div>
                        <div className="text-[10px] font-semibold text-zinc-400 tabular-nums">
                          {pct}% usado
                        </div>
                      </div>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            pct > 80 ? "#f2545b" : pct > 55 ? "#fbbf24" : card.color || "#38bdf8",
                        }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </DesktopChartCard>

        {/* Dia da Semana / Top Estabelecimentos */}
        <DesktopChartCard
          title={
            weekdayMode === "weekday" ? "Gastos por Dia da Semana" : "Maiores Estabelecimentos"
          }
          subtitle={
            weekdayMode === "weekday" && peakWeekday.total > 0
              ? `Maior gasto: ${peakWeekday.label} (${
                  isPrivacyHidden ? "••••" : formatCompactBRL(peakWeekday.total)
                })`
              : `Período: ${DESKTOP_PERIOD_LABELS[period]}`
          }
          className="lg:col-span-4"
          action={
            <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
              <button
                type="button"
                onClick={() => setWeekdayMode("weekday")}
                className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                  weekdayMode === "weekday"
                    ? "bg-white text-black"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Semana
              </button>
              <button
                type="button"
                onClick={() => setWeekdayMode("merchants")}
                className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer ${
                  weekdayMode === "merchants"
                    ? "bg-white text-black"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                Top Locais
              </button>
            </div>
          }
        >
          {weekdayMode === "weekday" ? (
            <div className="w-full h-[215px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={weekdaySeries}
                  margin={{ top: 8, right: 4, left: -16, bottom: 0 }}
                >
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
                    tick={{ fill: "#a1a1aa", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={
                      <DesktopChartTooltip
                        isPrivacyHidden={isPrivacyHidden}
                        footerRenderer={(row) => {
                          const avg = Number(row.average ?? 0);
                          if (avg <= 0) return null;
                          return {
                            label: `Ticket médio (${row.count}x)`,
                            value: avg,
                            tone: "neutral",
                          };
                        }}
                      />
                    }
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  />
                  <Bar dataKey="total" name="Total Gasto" radius={[6, 6, 0, 0]} maxBarSize={28}>
                    {weekdaySeries.map((entry) => (
                      <Cell
                        key={entry.label}
                        fill={
                          entry.total > 0 && entry.dayIndex === peakWeekday.dayIndex
                            ? "#ccff00"
                            : "#8b7ff0"
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="space-y-2">
              {topMerchants.length === 0 ? (
                <p className="text-xs text-zinc-500 py-8 text-center">Sem despesas no período.</p>
              ) : (
                topMerchants.map((m, i) => (
                  <div
                    key={`${m.name}-${i}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/[0.03] border border-white/[0.05] text-xs"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-white/[0.07] text-[10px] font-bold text-zinc-300 flex items-center justify-center shrink-0">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{m.name}</div>
                        <div className="text-[10px] text-zinc-400">
                          {m.categoryName} • {m.count}x
                        </div>
                      </div>
                    </div>
                    <span className={`font-bold text-white tabular-nums shrink-0 ${blurClass}`}>
                      {formatCurrencyBRL(m.total)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </DesktopChartCard>
      </div>

      {/* ROW 5: ÚLTIMAS TRANSAÇÕES (7 cols) + CENTRAL RÁPIDA (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <DesktopChartCard
          title="Últimos Lançamentos"
          subtitle="Clique em uma linha para abrir detalhes no extrato"
          className="lg:col-span-7"
          action={
            <button
              type="button"
              onClick={() => onNavigateSection("extrato")}
              className="text-xs font-semibold text-zinc-400 hover:text-[#ccff00] flex items-center gap-1 cursor-pointer"
            >
              Abrir tabela completa <ArrowRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.07] text-[11px] uppercase tracking-wider text-zinc-500">
                  <th className="py-2 pr-3 font-semibold">Descrição</th>
                  <th className="py-2 px-2 font-semibold">Categoria</th>
                  <th className="py-2 px-2 font-semibold hidden xl:table-cell">Conta / Cartão</th>
                  <th className="py-2 px-2 font-semibold">Data</th>
                  <th className="py-2 pl-2 font-semibold text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {recentTxList.map((tx) => (
                  <tr
                    key={tx.id}
                    onClick={() => onSelectTransaction(tx.id)}
                    className="hover:bg-white/[0.04] transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TransactionIcon
                          title={tx.title || tx.description}
                          categoryIcon={tx.categoryIcon}
                          type={tx.type}
                          size={32}
                        />
                        <span className="font-semibold text-zinc-100 truncate max-w-[200px]">
                          {tx.title || tx.description}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] text-[11px] text-zinc-300">
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: tx.categoryColor || "#a1a1aa" }}
                        />
                        {tx.categoryName || "Outros"}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-zinc-400 hidden xl:table-cell truncate max-w-[140px]">
                      {tx.accountOrCard || tx.accountName || "—"}
                    </td>
                    <td className="py-2.5 px-2 text-zinc-400 tabular-nums whitespace-nowrap">
                      {tx.formattedDate || tx.transactionDate.slice(0, 10)}
                    </td>
                    <td
                      className={`py-2.5 pl-2 text-right font-bold tabular-nums whitespace-nowrap ${
                        tx.type === "income" ? "text-emerald-400" : "text-white"
                      } ${blurClass}`}
                    >
                      {formatCurrencyBRL(
                        tx.type === "expense" ? -tx.amount : tx.amount,
                        true
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DesktopChartCard>

        {/* Central Rápida: Assinaturas | Pessoas | Alertas */}
        <DesktopChartCard
          title="Central Rápida"
          subtitle="Acompanhamento de recorrências, rateios e alertas"
          className="lg:col-span-5"
          action={
            <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
              <button
                type="button"
                onClick={() => setQuickHubTab("subscriptions")}
                className={`px-2 py-1 rounded-md font-semibold flex items-center gap-1 cursor-pointer ${
                  quickHubTab === "subscriptions"
                    ? "bg-white text-black"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Repeat className="w-3 h-3" /> Assin.
              </button>
              <button
                type="button"
                onClick={() => setQuickHubTab("people")}
                className={`px-2 py-1 rounded-md font-semibold flex items-center gap-1 cursor-pointer ${
                  quickHubTab === "people"
                    ? "bg-white text-black"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Users className="w-3 h-3" /> Pessoas
              </button>
              <button
                type="button"
                onClick={() => setQuickHubTab("alerts")}
                className={`px-2 py-1 rounded-md font-semibold flex items-center gap-1 cursor-pointer ${
                  quickHubTab === "alerts"
                    ? "bg-white text-black"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                <Bell className="w-3 h-3" /> Alertas ({predictiveAlerts.length})
              </button>
            </div>
          }
        >
          {quickHubTab === "subscriptions" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.04] border border-white/[0.07]">
                <div>
                  <div className="text-[11px] text-zinc-400">
                    Total Mensal ({subscriptions.activeCount} ativas)
                  </div>
                  <div className={`text-lg font-extrabold text-white tabular-nums ${blurClass}`}>
                    {formatCurrencyBRL(subscriptions.monthlyAmount)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateSection("assinaturas")}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs font-semibold text-white cursor-pointer"
                >
                  Detalhes
                </button>
              </div>
              <div className="space-y-1.5">
                {(subscriptions.items || []).slice(0, 5).map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.02] border border-white/[0.05] text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-zinc-100 truncate">{sub.name}</div>
                      <div className="text-[10px] text-zinc-400">
                        Dia {sub.billingDay} • em {sub.daysUntilNext}d
                      </div>
                    </div>
                    <span className={`font-bold text-white tabular-nums ${blurClass}`}>
                      {formatCurrencyBRL(sub.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {quickHubTab === "people" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                  <div className="text-[10px] text-emerald-300 uppercase font-semibold">
                    A Receber
                  </div>
                  <div
                    className={`text-base font-extrabold text-emerald-400 tabular-nums mt-0.5 ${blurClass}`}
                  >
                    {formatCurrencyBRL(peopleSummary.totalOwed)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20">
                  <div className="text-[10px] text-rose-300 uppercase font-semibold">
                    A Pagar
                  </div>
                  <div
                    className={`text-base font-extrabold text-rose-400 tabular-nums mt-0.5 ${blurClass}`}
                  >
                    {formatCurrencyBRL(peopleSummary.totalPayable)}
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                {peopleSummary.summaries.slice(0, 4).map((entry) => (
                  <div
                    key={entry.person.id}
                    onClick={() => onNavigateSection("pessoas")}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.05] text-xs cursor-pointer"
                  >
                    <span className="font-semibold text-zinc-200 truncate">
                      {entry.person.name}
                    </span>
                    <span
                      className={`font-bold tabular-nums ${
                        entry.netBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                      } ${blurClass}`}
                    >
                      {formatCurrencyBRL(entry.netBalance, true)}
                    </span>
                  </div>
                ))}
                {peopleSummary.summaries.length === 0 && (
                  <p className="text-xs text-zinc-500 py-6 text-center">
                    Nenhum rateio pendente com pessoas.
                  </p>
                )}
              </div>
            </div>
          )}

          {quickHubTab === "alerts" && (
            <div className="space-y-2">
              {predictiveAlerts.length === 0 ? (
                <p className="text-xs text-zinc-500 py-8 text-center">
                  Tudo sob controle! Nenhum alerta preditivo ativo.
                </p>
              ) : (
                predictiveAlerts.slice(0, 4).map((alert) => (
                  <div
                    key={alert.id}
                    onClick={onOpenAlerts}
                    className="p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] cursor-pointer flex items-start gap-2.5"
                  >
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        alert.severity === "high"
                          ? "text-rose-400"
                          : alert.severity === "medium"
                          ? "text-amber-400"
                          : "text-[#ccff00]"
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">{alert.title}</div>
                      <div className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5">
                        {alert.description}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </DesktopChartCard>
      </div>
    </div>
  );
}
