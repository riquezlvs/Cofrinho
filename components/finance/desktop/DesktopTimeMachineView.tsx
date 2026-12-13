"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Flame,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  CreditCardSummary,
  ExpectedIncome,
  SubscriptionSummary,
} from "@/types/finance";
import {
  ProjectionHorizon,
  TwelveMonthProjectionInput,
  TwelveMonthProjectionResult,
  VariableSpendMode,
  WhatIfScenario,
} from "@/lib/timeMachine";
import { formatCompactBRL, formatCurrencyBRL } from "@/lib/desktopAnalytics";
import {
  ChartLegend,
  ChartLegendItem,
  DesktopChartCard,
  DesktopChartTooltip,
} from "./DesktopChartCard";
import { ChartMetric } from "@/components/finance/simulator/SimulatorProjectionTab";
import { SimulatorIncomesTab } from "@/components/finance/simulator/SimulatorIncomesTab";
import {
  ManagedScenario,
  SimulatorWhatIfTab,
} from "@/components/finance/simulator/SimulatorWhatIfTab";
import { SimulatorBestCardTab } from "@/components/finance/simulator/SimulatorBestCardTab";

export type DesktopSimulatorTab = "projection" | "what_if" | "incomes" | "best_card";

export interface DesktopTimeMachineViewProps {
  activeTab: DesktopSimulatorTab;
  onTabChange: (tab: DesktopSimulatorTab) => void;
  projection: TwelveMonthProjectionResult;
  baseProjectionInput: TwelveMonthProjectionInput;
  horizonMonths: ProjectionHorizon;
  onHorizonChange: (h: ProjectionHorizon) => void;
  variableSpendMode: VariableSpendMode;
  onVariableSpendModeChange: (m: VariableSpendMode) => void;
  customVariableText: string;
  onCustomVariableTextChange: (val: string) => void;
  minReserveText: string;
  onMinReserveTextChange: (val: string) => void;
  includePersonDebts: boolean;
  onIncludePersonDebtsChange: (val: boolean) => void;
  selectedMonthIndex: number;
  onSelectMonthIndex: (idx: number) => void;
  chartMetric: ChartMetric;
  onChartMetricChange: (m: ChartMetric) => void;
  cards: CreditCardSummary[];
  subscriptions: SubscriptionSummary;
  expectedIncomes: ExpectedIncome[];
  onExpectedIncomesChange: (next: ExpectedIncome[]) => void;
  managedScenarios: ManagedScenario[];
  onAddScenario: (s: WhatIfScenario) => void;
  onToggleScenario: (id: string) => void;
  onRemoveScenario: (id: string) => void;
  onClearScenarios: () => void;
  isPrivacyHidden: boolean;
}

const HORIZON_OPTIONS: ProjectionHorizon[] = [3, 6, 12, 24];

const VARIABLE_MODES: { value: VariableSpendMode; label: string }[] = [
  { value: "realistic", label: "Realista" },
  { value: "lean", label: "Enxuto (-20%)" },
  { value: "custom", label: "Personalizado" },
  { value: "none", label: "Só fixos" },
];

export function DesktopTimeMachineView({
  activeTab,
  onTabChange,
  projection,
  baseProjectionInput,
  horizonMonths,
  onHorizonChange,
  variableSpendMode,
  onVariableSpendModeChange,
  customVariableText,
  onCustomVariableTextChange,
  minReserveText,
  onMinReserveTextChange,
  includePersonDebts,
  onIncludePersonDebtsChange,
  selectedMonthIndex,
  onSelectMonthIndex,
  chartMetric,
  onChartMetricChange,
  cards,
  subscriptions,
  expectedIncomes,
  onExpectedIncomesChange,
  managedScenarios,
  onAddScenario,
  onToggleScenario,
  onRemoveScenario,
  onClearScenarios,
  isPrivacyHidden,
}: DesktopTimeMachineViewProps) {
  const [showAssumptions, setShowAssumptions] = useState(false);
  const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(() => new Set());

  const hasActiveScenarios = projection.activeScenarioCount > 0;
  const safeIndex = Math.min(
    Math.max(0, selectedMonthIndex),
    Math.max(0, projection.months.length - 1)
  );
  const selectedPoint = projection.months[safeIndex];
  const lastMonthPoint = projection.months[projection.months.length - 1];

  const activeHealthScore = hasActiveScenarios
    ? projection.simulatedHealthScore
    : projection.healthScore;
  const activePeakMonth = hasActiveScenarios
    ? projection.simulatedPeakInvoiceMonth
    : projection.peakInvoiceMonth;
  const activeWorstMonth = hasActiveScenarios
    ? projection.simulatedWorstSafeToSpendMonth
    : projection.worstSafeToSpendMonth;

  const chartData = useMemo(() => {
    return projection.months.map((m, idx) => {
      const baseValue =
        chartMetric === "netBalance"
          ? m.netBalance
          : chartMetric === "cardBills"
          ? m.cardBills
          : m.safeToSpend;
      const simValue =
        chartMetric === "netBalance"
          ? m.simulatedNetBalance
          : chartMetric === "cardBills"
          ? m.simulatedCardBills
          : m.simulatedSafeToSpend;

      return {
        idx,
        label: m.shortLabel,
        fullLabel: m.fullLabel,
        base: Number(baseValue.toFixed(2)),
        simulado: Number(simValue.toFixed(2)),
        faturas: Number((hasActiveScenarios ? m.simulatedCardBills : m.cardBills).toFixed(2)),
        fixos: Number((hasActiveScenarios ? m.simulatedFixedCosts : m.fixedCosts).toFixed(2)),
        variaveis: Number(
          (hasActiveScenarios ? m.simulatedVariableCosts : m.variableCosts).toFixed(2)
        ),
        totalCosts: Number(
          (
            (hasActiveScenarios ? m.simulatedCardBills : m.cardBills) +
            (hasActiveScenarios ? m.simulatedFixedCosts : m.fixedCosts) +
            (hasActiveScenarios ? m.simulatedVariableCosts : m.variableCosts)
          ).toFixed(2)
        ),
        deltaSim: Number((simValue - baseValue).toFixed(2)),
      };
    });
  }, [projection.months, chartMetric, hasActiveScenarios]);

  const blurClass = isPrivacyHidden ? "balance-blur" : "";

  const metricLabel =
    chartMetric === "netBalance"
      ? "Saldo Líquido"
      : chartMetric === "cardBills"
      ? "Faturas"
      : "Livre Seguro";

  const simLegendItems: ChartLegendItem[] =
    chartMetric === "cardBills"
      ? [
          { key: "faturas", label: "Faturas & Parcelas", color: "#38bdf8", variant: "bar" },
          { key: "fixos", label: "Custos Fixos", color: "#a78bfa", variant: "bar" },
          { key: "variaveis", label: "Variáveis", color: "#fb7185", variant: "bar" },
        ]
      : hasActiveScenarios
      ? [
          { key: "simulado", label: `${metricLabel} (Simulado)`, color: "#ccff00", variant: "line" },
          { key: "base", label: `${metricLabel} (Base)`, color: "#94a3b8", variant: "dashed" },
          ...(chartMetric === "netBalance" && projection.minReserveTarget > 0
            ? [{ key: "reserve", label: "Reserva Mínima", color: "#fbbf24", variant: "dashed" as const }]
            : []),
        ]
      : [
          { key: "base", label: metricLabel, color: "#ccff00", variant: "line" },
          ...(chartMetric === "netBalance" && projection.minReserveTarget > 0
            ? [{ key: "reserve", label: "Reserva Mínima", color: "#fbbf24", variant: "dashed" as const }]
            : []),
        ];

  const toggleSimLegend = (k: string) => {
    setHiddenSeries((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const renderInteractiveProjectionChart = (heightClass = "h-[330px]") => (
    <DesktopChartCard
      title={`Projeção de ${metricLabel} (${horizonMonths} meses)`}
      subtitle={
        hasActiveScenarios
          ? `${projection.activeScenarioCount} cenário(s) ativo(s) comparado(s) com sua linha base`
          : "Passe o mouse para inspecionar e clique no mês para abrir o Raio-X"
      }
      action={
        <div className="flex flex-wrap items-center gap-2">
          {/* Metric switcher */}
          <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
            {(
              [
                ["safeToSpend", "Livre"],
                ["netBalance", "Saldo"],
                ["cardBills", "Faturas"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => onChartMetricChange(k)}
                className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                  chartMetric === k ? "bg-white text-black" : "text-zinc-400 hover:text-white"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {/* Horizon switcher */}
          <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] text-[11px]">
            {HORIZON_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onHorizonChange(h)}
                className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                  horizonMonths === h ? "bg-[#ccff00] text-black" : "text-zinc-400 hover:text-white"
                }`}
              >
                {h}m
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAssumptions((prev) => !prev)}
            className={`h-7 px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              showAssumptions
                ? "bg-white text-black border-white"
                : "bg-white/[0.04] border-white/[0.1] text-zinc-300 hover:text-white"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Premissas
          </button>
        </div>
      }
    >
      {/* Premissas retráteis inline */}
      {showAssumptions && (
        <div className="mb-4 p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-zinc-400">
              Gastos variáveis mensais
            </label>
            <div className="flex flex-wrap gap-1">
              {VARIABLE_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => onVariableSpendModeChange(m.value)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                    variableSpendMode === m.value
                      ? "bg-[#ccff00] text-black"
                      : "bg-white/[0.05] text-zinc-300 hover:text-white"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {variableSpendMode === "custom" && (
              <input
                type="text"
                value={customVariableText}
                onChange={(e) => onCustomVariableTextChange(e.target.value)}
                placeholder="Ex: 1500"
                className="w-full h-8 px-2.5 rounded-lg bg-black/50 border border-white/10 text-xs text-white"
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-zinc-400">
              Reserva mínima desejada (R$)
            </label>
            <input
              type="text"
              value={minReserveText}
              onChange={(e) => onMinReserveTextChange(e.target.value)}
              placeholder="Ex: 2000"
              className="w-full h-8 px-2.5 rounded-lg bg-black/50 border border-white/10 text-xs text-white"
            />
          </div>

          <div className="flex items-center justify-between md:justify-start gap-2.5 pt-4 md:pt-5">
            <input
              id="desktop-sim-person-debts"
              type="checkbox"
              checked={includePersonDebts}
              onChange={(e) => onIncludePersonDebtsChange(e.target.checked)}
              className="w-4 h-4 accent-[#ccff00] cursor-pointer"
            />
            <label
              htmlFor="desktop-sim-person-debts"
              className="text-xs text-zinc-200 cursor-pointer"
            >
              Incluir dívidas cadastradas em Pessoas
            </label>
          </div>
        </div>
      )}

      <ChartLegend
        items={simLegendItems}
        hiddenKeys={hiddenSeries}
        onToggleKey={toggleSimLegend}
        className="mb-3"
      />

      <div className={`w-full ${heightClass}`}>
        <ResponsiveContainer width="100%" height="100%">
          {chartMetric === "cardBills" ? (
            <BarChart
              data={chartData}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              onClick={(state) => {
                if (state && typeof state.activeTooltipIndex === "number") {
                  onSelectMonthIndex(state.activeTooltipIndex);
                }
              }}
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
                width={70}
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
              {!hiddenSeries.has("faturas") && (
                <Bar
                  dataKey="faturas"
                  name="Faturas & Parcelas"
                  stackId="out"
                  fill="#38bdf8"
                  maxBarSize={28}
                />
              )}
              {!hiddenSeries.has("fixos") && (
                <Bar
                  dataKey="fixos"
                  name="Custos Fixos"
                  stackId="out"
                  fill="#a78bfa"
                  maxBarSize={28}
                />
              )}
              {!hiddenSeries.has("variaveis") && (
                <Bar
                  dataKey="variaveis"
                  name="Variáveis"
                  stackId="out"
                  fill="#fb7185"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
              )}
            </BarChart>
          ) : (
            <AreaChart
              data={chartData}
              margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              onClick={(state) => {
                if (state && typeof state.activeTooltipIndex === "number") {
                  onSelectMonthIndex(state.activeTooltipIndex);
                }
              }}
            >
              <defs>
                <linearGradient id="desktopSimPrimaryGrad" x1="0" y1="0" x2="0" y2="1">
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
                width={70}
              />
              <Tooltip
                content={
                  <DesktopChartTooltip
                    isPrivacyHidden={isPrivacyHidden}
                    hideZeroRows={false}
                    footerRenderer={(row) => {
                      if (!hasActiveScenarios) return null;
                      const delta = Number(row.deltaSim ?? 0);
                      return {
                        label: "Impacto do cenário",
                        value: delta,
                        showSign: true,
                        tone: delta >= 0 ? "positive" : "negative",
                      };
                    }}
                  />
                }
                cursor={{ stroke: "rgba(204,255,0,0.35)", strokeDasharray: "3 3" }}
              />
              <ReferenceLine y={0} stroke="rgba(255,255,255,0.14)" strokeDasharray="3 3" />
              {chartMetric === "netBalance" &&
                projection.minReserveTarget > 0 &&
                !hiddenSeries.has("reserve") && (
                  <ReferenceLine
                    y={projection.minReserveTarget}
                    stroke="#fbbf24"
                    strokeDasharray="4 4"
                  />
                )}
              {!hasActiveScenarios ? (
                !hiddenSeries.has("base") && (
                  <Area
                    type="monotone"
                    dataKey="base"
                    name={metricLabel}
                    stroke="#ccff00"
                    strokeWidth={2.6}
                    fill="url(#desktopSimPrimaryGrad)"
                    dot={{ r: 3.5, fill: "#ccff00", strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: "#ccff00", stroke: "#000", strokeWidth: 2 }}
                  />
                )
              ) : (
                <>
                  {!hiddenSeries.has("base") && (
                    <Line
                      type="monotone"
                      dataKey="base"
                      name={`${metricLabel} (Base)`}
                      stroke="#94a3b8"
                      strokeDasharray="5 5"
                      strokeWidth={2}
                      dot={false}
                    />
                  )}
                  {!hiddenSeries.has("simulado") && (
                    <Area
                      type="monotone"
                      dataKey="simulado"
                      name={`${metricLabel} (Simulado)`}
                      stroke="#ccff00"
                      strokeWidth={2.6}
                      fill="url(#desktopSimPrimaryGrad)"
                      dot={{ r: 3.5, fill: "#ccff00", strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: "#ccff00", stroke: "#000", strokeWidth: 2 }}
                    />
                  )}
                </>
              )}
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Month Pills Selector */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-3 border-t border-white/[0.06] mt-3">
        {projection.months.map((m, idx) => {
          const isSel = idx === safeIndex;
          const warn = hasActiveScenarios
            ? m.simulatedSafeToSpend < 0 || m.simulatedBelowReserveFloor
            : m.safeToSpend < 0 || m.belowReserveFloor;
          return (
            <button
              key={m.monthKey}
              type="button"
              onClick={() => onSelectMonthIndex(idx)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 transition-colors cursor-pointer flex items-center gap-1.5 ${
                isSel
                  ? "bg-white text-black"
                  : "bg-white/[0.03] text-zinc-400 hover:text-white hover:bg-white/[0.07]"
              }`}
            >
              <span>{m.shortLabel}</span>
              {warn && !isSel && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
            </button>
          );
        })}
      </div>
    </DesktopChartCard>
  );

  return (
    <div className="w-full space-y-5">
      {/* Top Toolbar Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center p-1 rounded-xl bg-white/[0.04] border border-white/[0.08]">
          {(
            [
              ["projection", "Projeção Futura"],
              ["what_if", `Cenários "E se..."${managedScenarios.length ? ` (${managedScenarios.length})` : ""}`],
              ["incomes", "Rendas Previstas"],
              ["best_card", "Melhor Cartão"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onTabChange(key)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === key
                  ? "bg-white text-black shadow-sm"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {managedScenarios.length > 0 && (
          <button
            type="button"
            onClick={onClearScenarios}
            className="h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-zinc-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Limpar simulações ({managedScenarios.length})
          </button>
        )}
      </div>

      {/* KPI Strip (always visible on Projection & What-If) */}
      {(activeTab === "projection" || activeTab === "what_if") && selectedPoint && lastMonthPoint && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="desktop-glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Saúde da Projeção</span>
              <ShieldCheck className="w-4 h-4 text-[#ccff00]" />
            </div>
            <div
              className={`text-2xl font-extrabold mt-1.5 tabular-nums ${
                activeHealthScore >= 75
                  ? "text-emerald-400"
                  : activeHealthScore >= 50
                  ? "text-amber-400"
                  : "text-rose-400"
              }`}
            >
              {activeHealthScore}/100
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              Pior mês: {activeWorstMonth.shortLabel}
            </div>
          </div>

          <div className="desktop-glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Saldo em {horizonMonths} meses</span>
              <TrendingUp className="w-4 h-4 text-emerald-400" />
            </div>
            <div className={`text-2xl font-extrabold text-white mt-1.5 tabular-nums ${blurClass}`}>
              {formatCurrencyBRL(
                hasActiveScenarios ? lastMonthPoint.simulatedNetBalance : lastMonthPoint.netBalance
              )}
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              Final em {lastMonthPoint.fullLabel}
            </div>
          </div>

          <div className="desktop-glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Pico de Fatura</span>
              <Flame className="w-4 h-4 text-amber-400" />
            </div>
            <div className={`text-2xl font-extrabold text-white mt-1.5 tabular-nums ${blurClass}`}>
              {formatCurrencyBRL(
                hasActiveScenarios ? activePeakMonth.simulatedCardBills : activePeakMonth.cardBills
              )}
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">{activePeakMonth.fullLabel}</div>
          </div>

          <div className="desktop-glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Livre em {selectedPoint.shortLabel}</span>
              <Sparkles className="w-4 h-4 text-[#ccff00]" />
            </div>
            <div className={`text-2xl font-extrabold text-[#ccff00] mt-1.5 tabular-nums ${blurClass}`}>
              {formatCurrencyBRL(
                hasActiveScenarios ? selectedPoint.simulatedSafeToSpend : selectedPoint.safeToSpend
              )}
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              {(hasActiveScenarios
                ? selectedPoint.simulatedBelowReserveFloor
                : selectedPoint.belowReserveFloor) ? (
                <span className="text-amber-400 inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Abaixo da reserva
                </span>
              ) : (
                "Dentro da meta de reserva"
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: PROJECTION (8 cols Chart + 4 cols Month X-Ray) */}
      {activeTab === "projection" && selectedPoint && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 min-w-0">{renderInteractiveProjectionChart("h-[340px]")}</div>

          {/* Right Panel: Selected Month X-Ray */}
          <aside className="lg:col-span-4 desktop-glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Raio-X do Mês
                </div>
                <h3 className="text-base font-extrabold text-white mt-0.5">
                  {selectedPoint.fullLabel}
                </h3>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safeIndex <= 0}
                  onClick={() => onSelectMonthIndex(Math.max(0, safeIndex - 1))}
                  className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-30 flex items-center justify-center text-white cursor-pointer"
                  aria-label="Mês anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={safeIndex >= projection.months.length - 1}
                  onClick={() =>
                    onSelectMonthIndex(Math.min(projection.months.length - 1, safeIndex + 1))
                  }
                  className="w-8 h-8 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-30 flex items-center justify-center text-white cursor-pointer"
                  aria-label="Próximo mês"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/[0.06] text-xs">
              <div className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-white">Entradas previstas</div>
                  {selectedPoint.incomeItems.length > 0 && (
                    <div className="text-[11px] text-zinc-500 truncate">
                      {selectedPoint.incomeItems.map((i) => i.title).join(" + ")}
                    </div>
                  )}
                </div>
                <span className={`font-bold text-emerald-400 tabular-nums ${blurClass}`}>
                  +{formatCurrencyBRL(
                    hasActiveScenarios ? selectedPoint.simulatedIncome : selectedPoint.income
                  )}
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-white">Faturas & Parcelas</div>
                  <div className="text-[11px] text-zinc-500">
                    Parcelas:{" "}
                    <span className={blurClass}>
                      {formatCurrencyBRL(
                        hasActiveScenarios
                          ? selectedPoint.simulatedInstallmentsAmount
                          : selectedPoint.installmentsAmount
                      )}
                    </span>
                  </div>
                </div>
                <span className={`font-bold text-sky-300 tabular-nums ${blurClass}`}>
                  -{formatCurrencyBRL(
                    hasActiveScenarios ? selectedPoint.simulatedCardBills : selectedPoint.cardBills
                  )}
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-white">Custos fixos</div>
                  <div className="text-[11px] text-zinc-500">Assinaturas e recorrentes</div>
                </div>
                <span className={`font-bold text-purple-300 tabular-nums ${blurClass}`}>
                  -{formatCurrencyBRL(
                    hasActiveScenarios
                      ? selectedPoint.simulatedFixedCosts
                      : selectedPoint.fixedCosts
                  )}
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-white">Variáveis estimados</div>
                  <div className="text-[11px] text-zinc-500">
                    {selectedPoint.personDebtsDue > 0
                      ? `+ ${formatCompactBRL(selectedPoint.personDebtsDue)} dívidas Pessoas`
                      : `Modo ${VARIABLE_MODES.find((v) => v.value === variableSpendMode)?.label}`}
                  </div>
                </div>
                <span className={`font-bold text-rose-300 tabular-nums ${blurClass}`}>
                  -{formatCurrencyBRL(
                    hasActiveScenarios
                      ? selectedPoint.simulatedVariableCosts
                      : selectedPoint.variableCosts
                  )}
                </span>
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div className="font-bold text-white">Saldo líquido projetado</div>
                <span className={`text-sm font-extrabold text-[#ccff00] tabular-nums ${blurClass}`}>
                  {formatCurrencyBRL(
                    hasActiveScenarios
                      ? selectedPoint.simulatedNetBalance
                      : selectedPoint.netBalance
                  )}
                </span>
              </div>
            </div>

            <div className="pt-2 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onTabChange("what_if")}
                className="w-full py-2.5 px-4 rounded-xl bg-[#ccff00] hover:brightness-110 text-black text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" /> Testar cenário &ldquo;E se...&rdquo;
              </button>
              <button
                type="button"
                onClick={() => onTabChange("incomes")}
                className="w-full py-2 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-zinc-200 cursor-pointer"
              >
                Configurar rendas previstas
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: WHAT-IF (Side by side: Builder Left + Live Chart Right!) */}
      {activeTab === "what_if" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 desktop-glass-panel rounded-2xl p-5">
            <SimulatorWhatIfTab
              projection={projection}
              baseProjectionInput={baseProjectionInput}
              cards={cards}
              subscriptions={subscriptions}
              managedScenarios={managedScenarios}
              onAddScenario={onAddScenario}
              onToggleScenario={onToggleScenario}
              onRemoveScenario={onRemoveScenario}
              isPrivacyHidden={isPrivacyHidden}
            />
          </div>
          <div className="lg:col-span-7 min-w-0 sticky top-20">
            {renderInteractiveProjectionChart("h-[380px]")}
          </div>
        </div>
      )}

      {/* TAB 3: EXPECTED INCOMES */}
      {activeTab === "incomes" && (
        <div className="desktop-glass-panel rounded-2xl p-6 max-w-4xl">
          <SimulatorIncomesTab
            expectedIncomes={expectedIncomes}
            onIncomesChange={onExpectedIncomesChange}
            isPrivacyHidden={isPrivacyHidden}
          />
        </div>
      )}

      {/* TAB 4: BEST CARD */}
      {activeTab === "best_card" && (
        <div className="desktop-glass-panel rounded-2xl p-6 max-w-4xl">
          <SimulatorBestCardTab cards={cards} isPrivacyHidden={isPrivacyHidden} />
        </div>
      )}
    </div>
  );
}
