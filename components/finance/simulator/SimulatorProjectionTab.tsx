"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flame,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  ProjectionHorizon,
  ProjectionMonthPoint,
  TwelveMonthProjectionResult,
  VariableSpendMode,
} from "@/lib/timeMachine";
import { DesktopChartTooltip } from "@/components/finance/desktop/DesktopChartCard";

export type ChartMetric = "safeToSpend" | "netBalance" | "cardBills";

interface SimulatorProjectionTabProps {
  projection: TwelveMonthProjectionResult;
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
  isPrivacyHidden: boolean;
  onOpenIncomesTab: () => void;
  onOpenWhatIfTab: () => void;
}

const HORIZON_OPTIONS: ProjectionHorizon[] = [3, 6, 12, 24];

const VARIABLE_MODE_OPTIONS: { value: VariableSpendMode; label: string; desc: string }[] = [
  { value: "realistic", label: "Realista", desc: "Mediana dos últimos 3 meses" },
  { value: "lean", label: "Enxuto (-20%)", desc: "Corte de 20% nos variáveis" },
  { value: "custom", label: "Personalizado", desc: "Defina seu teto mensal" },
  { value: "none", label: "Só fixos", desc: "Ignora variáveis do dia a dia" },
];

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatSignedCurrency(val: number): string {
  const absFormatted = formatCurrency(Math.abs(val));
  if (val > 0.009) return `+R$ ${absFormatted}`;
  if (val < -0.009) return `-R$ ${absFormatted}`;
  return "R$ 0,00";
}

function formatCompactBRL(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1000) {
    return `${sign}R$ ${(abs / 1000).toFixed(1).replace(".", ",")}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
}

export function SimulatorProjectionTab({
  projection,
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
  isPrivacyHidden,
  onOpenIncomesTab,
  onOpenWhatIfTab,
}: SimulatorProjectionTabProps) {
  const [showSettings, setShowSettings] = useState(false);

  const hasActiveScenarios = projection.activeScenarioCount > 0;
  const safeIndex = Math.min(Math.max(0, selectedMonthIndex), Math.max(0, projection.months.length - 1));
  const selectedPoint: ProjectionMonthPoint | undefined = projection.months[safeIndex];
  const lastMonthPoint = projection.months[projection.months.length - 1];

  const activeHealthScore = hasActiveScenarios
    ? projection.simulatedHealthScore
    : projection.healthScore;
  const activeBelowReserveCount = hasActiveScenarios
    ? projection.simulatedMonthsBelowReserveCount
    : projection.monthsBelowReserveCount;
  const activePeakMonth = hasActiveScenarios
    ? projection.simulatedPeakInvoiceMonth
    : projection.peakInvoiceMonth;
  const activeWorstMonth = hasActiveScenarios
    ? projection.simulatedWorstSafeToSpendMonth
    : projection.worstSafeToSpendMonth;

  const chartModel = useMemo(() => {
    const pickBase = (m: ProjectionMonthPoint) =>
      chartMetric === "safeToSpend"
        ? m.safeToSpend
        : chartMetric === "netBalance"
        ? m.netBalance
        : m.cardBills;
    const pickSim = (m: ProjectionMonthPoint) =>
      chartMetric === "safeToSpend"
        ? m.simulatedSafeToSpend
        : chartMetric === "netBalance"
        ? m.simulatedNetBalance
        : m.simulatedCardBills;

    const data = projection.months.map((m, idx) => ({
      idx,
      label: m.shortLabel,
      fullLabel: m.fullLabel,
      base: Number(pickBase(m).toFixed(2)),
      simulado: Number(pickSim(m).toFixed(2)),
    }));

    const values = data.flatMap((d) => [d.base, d.simulado]);
    const maxVal = Math.max(...values, 100);
    const minVal = Math.min(...values, 0);

    return { data, maxVal, minVal };
  }, [projection.months, chartMetric]);

  if (!selectedPoint) return null;

  const displayedSafe = hasActiveScenarios
    ? selectedPoint.simulatedSafeToSpend
    : selectedPoint.safeToSpend;
  const displayedNet = hasActiveScenarios
    ? selectedPoint.simulatedNetBalance
    : selectedPoint.netBalance;
  const displayedIncome = hasActiveScenarios
    ? selectedPoint.simulatedIncome
    : selectedPoint.income;
  const displayedBills = hasActiveScenarios
    ? selectedPoint.simulatedCardBills
    : selectedPoint.cardBills;
  const displayedFixed = hasActiveScenarios
    ? selectedPoint.simulatedFixedCosts
    : selectedPoint.fixedCosts;
  const displayedVar = hasActiveScenarios
    ? selectedPoint.simulatedVariableCosts
    : selectedPoint.variableCosts;
  const isSelectedBelowReserve = hasActiveScenarios
    ? selectedPoint.simulatedBelowReserveFloor
    : selectedPoint.belowReserveFloor;

  const healthColor =
    activeHealthScore >= 75
      ? "text-emerald-400"
      : activeHealthScore >= 50
      ? "text-amber-400"
      : "text-rose-400";

  return (
    <div className="flex flex-col divide-y divide-zinc-900">
      {/* Aviso discreto se ainda não cadastrou Rendas Previstas */}
      {projection.incomeSource !== "expected_incomes" && (
        <button
          type="button"
          onClick={onOpenIncomesTab}
          className="w-full py-3.5 flex items-center justify-between gap-3 text-left group cursor-pointer"
        >
          <div className="flex items-start gap-3 min-w-0">
            <TrendingUp className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">
                Configure seu salário e rendas previstas
              </p>
              <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                Estimativa automática: R$ {formatCurrency(projection.estimatedMonthlyIncome)}/mês
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-white shrink-0" />
        </button>
      )}

      {/* Barra de Horizonte + Personalizar */}
      <div className="py-3.5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {HORIZON_OPTIONS.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onHorizonChange(h)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  horizonMonths === h
                    ? "bg-white text-black"
                    : "bg-zinc-900 text-zinc-400 hover:text-white"
                }`}
              >
                {h}m
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
              showSettings
                ? "bg-white text-black border-white"
                : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Personalizar</span>
            {showSettings ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Painel Retrátil de Customização (sem fundo de card) */}
        {showSettings && (
          <div className="pt-3 border-t border-zinc-900 flex flex-col gap-3.5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Gastos variáveis mensais</span>
                <span className="text-[11px] text-zinc-500">
                  Histórico: R$ {formatCurrency(projection.historicalVariableMonthly)}/mês
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {VARIABLE_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onVariableSpendModeChange(opt.value)}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      variableSpendMode === opt.value
                        ? "bg-white text-black border-white"
                        : "bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    <span className="block text-xs font-bold">{opt.label}</span>
                    <span
                      className={`block text-[10px] mt-0.5 ${
                        variableSpendMode === opt.value ? "text-zinc-700" : "text-zinc-500"
                      }`}
                    >
                      {opt.desc}
                    </span>
                  </button>
                ))}
              </div>
              {variableSpendMode === "custom" && (
                <div className="relative mt-1">
                  <span className="absolute left-3.5 top-2.5 text-xs font-semibold text-zinc-500">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={customVariableText}
                    onChange={(e) => onCustomVariableTextChange(e.target.value)}
                    placeholder="Ex: 1.200,00"
                    className="w-full h-10 pl-10 pr-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-semibold text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-900">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium text-zinc-400">
                  Reserva mínima (piso de segurança)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-2.5 text-xs font-semibold text-zinc-500">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={minReserveText}
                    onChange={(e) => onMinReserveTextChange(e.target.value)}
                    placeholder="Ex: 1.000,00"
                    className="w-full h-10 pl-10 pr-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-semibold text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 py-2 cursor-pointer select-none self-end">
                <div>
                  <span className="block text-xs font-semibold text-white">Dívidas de Pessoas</span>
                  <span className="block text-[10px] text-zinc-500">
                    Incluir &quot;Eu devo&quot; nos vencimentos
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={includePersonDebts}
                  onChange={(e) => onIncludePersonDebtsChange(e.target.checked)}
                  className="w-4 h-4 accent-[#ccff00] cursor-pointer"
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Hero da Projeção + Gráfico (direto no fundo preto) */}
      <div className="py-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-300">{selectedPoint.fullLabel}</span>
              <span>•</span>
              <span className={`font-semibold ${healthColor}`}>Saúde {activeHealthScore}/100</span>
            </div>
            <div className="flex items-baseline gap-2 mt-1 flex-wrap">
              <p
                className={`text-3xl font-extrabold tracking-tight tabular-nums ${
                  displayedSafe >= 0 ? "text-white" : "text-rose-400"
                } ${isPrivacyHidden ? "balance-blur" : ""}`}
              >
                R$ {formatCurrency(displayedSafe)}
              </p>
              <span className="text-xs text-zinc-500">sobra do mês</span>
              {hasActiveScenarios && Math.abs(selectedPoint.deltaSafeToSpend) >= 0.01 && (
                <span
                  className={`text-xs font-semibold ${
                    selectedPoint.deltaSafeToSpend > 0 ? "text-emerald-400" : "text-rose-400"
                  } ${isPrivacyHidden ? "balance-blur" : ""}`}
                >
                  ({formatSignedCurrency(selectedPoint.deltaSafeToSpend)})
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={safeIndex === 0}
              onClick={() => onSelectMonthIndex(Math.max(0, safeIndex - 1))}
              aria-label="Mês anterior"
              className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 flex items-center justify-center text-white disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={safeIndex >= projection.months.length - 1}
              onClick={() => onSelectMonthIndex(Math.min(projection.months.length - 1, safeIndex + 1))}
              aria-label="Próximo mês"
              className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-zinc-800 flex items-center justify-center text-white disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Saldo Acumulado */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-1.5 text-zinc-400">
            <Wallet className="w-3.5 h-3.5 text-zinc-500" />
            Saldo acumulado
          </span>
          <div className="flex items-center gap-2">
            <span
              className={`font-bold tabular-nums ${
                displayedNet < 0
                  ? "text-rose-400"
                  : isSelectedBelowReserve
                  ? "text-amber-400"
                  : "text-white"
              } ${isPrivacyHidden ? "balance-blur" : ""}`}
            >
              R$ {formatCurrency(displayedNet)}
            </span>
            {isSelectedBelowReserve && projection.minReserveTarget > 0 && (
              <span className="text-[10px] font-semibold text-amber-400">
                • Abaixo da reserva
              </span>
            )}
          </div>
        </div>

        {/* Métricas do Gráfico */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: "safeToSpend", label: "Sobra" },
                { id: "netBalance", label: "Saldo" },
                { id: "cardBills", label: "Faturas" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChartMetricChange(m.id)}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                  chartMetric === m.id
                    ? "bg-white text-black"
                    : "bg-zinc-900 text-zinc-400 hover:text-white"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <span className={`text-[11px] text-zinc-500 ${isPrivacyHidden ? "balance-blur" : ""}`}>
            Pico: {formatCompactBRL(chartModel.maxVal)}
          </span>
        </div>

        {/* Gráfico Recharts interativo por toque */}
        <div className="pt-2">
          <div className="w-full h-[175px]" role="img" aria-label="Gráfico de projeção financeira">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartModel.data}
                margin={{ top: 8, right: 6, left: -18, bottom: 0 }}
                onClick={(state) => {
                  if (state && typeof state.activeTooltipIndex === "number") {
                    onSelectMonthIndex(state.activeTooltipIndex);
                  }
                }}
              >
                <defs>
                  <linearGradient id="mobileSimAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ccff00" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#ccff00" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => (isPrivacyHidden ? "••" : formatCompactBRL(Number(v)))}
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={<DesktopChartTooltip isPrivacyHidden={isPrivacyHidden} />}
                  cursor={{ stroke: "rgba(255,255,255,0.18)", strokeDasharray: "3 3" }}
                />
                {chartModel.minVal < 0 && (
                  <ReferenceLine y={0} stroke="rgba(244,63,94,0.4)" strokeDasharray="3 3" />
                )}
                {chartMetric === "netBalance" && projection.minReserveTarget > 0 && (
                  <ReferenceLine
                    y={projection.minReserveTarget}
                    stroke="#fbbf24"
                    strokeDasharray="4 4"
                  />
                )}
                {!hasActiveScenarios ? (
                  <Area
                    type="monotone"
                    dataKey="base"
                    name={
                      chartMetric === "netBalance"
                        ? "Saldo"
                        : chartMetric === "cardBills"
                        ? "Faturas"
                        : "Sobra"
                    }
                    stroke="#ccff00"
                    strokeWidth={2.2}
                    fill="url(#mobileSimAreaGrad)"
                    dot={{ r: 2.5, fill: "#ccff00", strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: "#ccff00", stroke: "#000", strokeWidth: 2 }}
                  />
                ) : (
                  <>
                    <Line
                      type="monotone"
                      dataKey="base"
                      name="Base"
                      stroke="rgba(255,255,255,0.4)"
                      strokeDasharray="4 3"
                      strokeWidth={1.8}
                      dot={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="simulado"
                      name="Simulado"
                      stroke="#ccff00"
                      strokeWidth={2.4}
                      fill="url(#mobileSimAreaGrad)"
                      dot={{ r: 2.5, fill: "#ccff00", strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: "#ccff00", stroke: "#000", strokeWidth: 2 }}
                    />
                  </>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Seletor horizontal de meses */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2">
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
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 transition-colors cursor-pointer flex items-center gap-1 ${
                    isSel
                      ? "bg-white text-black"
                      : "text-zinc-500 hover:text-zinc-200"
                  }`}
                >
                  <span>{m.shortLabel}</span>
                  {warn && !isSel && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Raio-X do Mês (lista limpa sem cards) */}
      <div className="py-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Raio-X de {selectedPoint.fullLabel}
          </h3>
          <button
            type="button"
            onClick={onOpenIncomesTab}
            className="text-xs font-semibold text-zinc-300 hover:text-white underline underline-offset-4 cursor-pointer"
          >
            Editar rendas
          </button>
        </div>

        <div className="divide-y divide-zinc-900">
          <div className="py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">Entradas previstas</p>
              {selectedPoint.incomeItems.length > 0 && (
                <p className="text-[11px] text-zinc-500 truncate">
                  {selectedPoint.incomeItems.map((i) => i.title).join(" + ")}
                </p>
              )}
            </div>
            <span className={`text-sm font-bold text-white tabular-nums shrink-0 ${isPrivacyHidden ? "balance-blur" : ""}`}>
              +R$ {formatCurrency(displayedIncome)}
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">Faturas e parcelas</p>
              <p className="text-[11px] text-zinc-500">
                Parcelamentos: R$ {formatCurrency(hasActiveScenarios ? selectedPoint.simulatedInstallmentsAmount : selectedPoint.installmentsAmount)}
              </p>
            </div>
            <span className={`text-sm font-bold text-zinc-300 tabular-nums shrink-0 ${isPrivacyHidden ? "balance-blur" : ""}`}>
              -R$ {formatCurrency(displayedBills)}
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">Custos fixos</p>
              <p className="text-[11px] text-zinc-500">Assinaturas e contas recorrentes</p>
            </div>
            <span className={`text-sm font-bold text-zinc-300 tabular-nums shrink-0 ${isPrivacyHidden ? "balance-blur" : ""}`}>
              -R$ {formatCurrency(displayedFixed)}
            </span>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">Variáveis estimados</p>
              <p className="text-[11px] text-zinc-500">
                {selectedPoint.personDebtsDue > 0
                  ? `+ R$ ${formatCurrency(selectedPoint.personDebtsDue)} em dívidas de Pessoas`
                  : `Modo ${VARIABLE_MODE_OPTIONS.find((o) => o.value === variableSpendMode)?.label}`}
              </p>
            </div>
            <span className={`text-sm font-bold text-zinc-300 tabular-nums shrink-0 ${isPrivacyHidden ? "balance-blur" : ""}`}>
              -R$ {formatCurrency(displayedVar)}
            </span>
          </div>
        </div>
      </div>

      {/* Resumo do Horizonte (sem fundos de card) */}
      <div className="py-4 grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-medium text-zinc-500 flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            Pico de fatura
          </span>
          <span className="text-xs font-semibold text-zinc-300">{activePeakMonth.fullLabel}</span>
          <span className={`text-base font-bold text-white tabular-nums ${isPrivacyHidden ? "balance-blur" : ""}`}>
            R$ {formatCurrency(hasActiveScenarios ? activePeakMonth.simulatedCardBills : activePeakMonth.cardBills)}
          </span>
        </div>

        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] font-medium text-zinc-500 flex items-center gap-1">
            {activeBelowReserveCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-zinc-400" />
            )}
            Saldo em {horizonMonths}m
          </span>
          <span className="text-xs font-semibold text-zinc-300">
            Pior mês: {activeWorstMonth.shortLabel} ({formatCompactBRL(hasActiveScenarios ? activeWorstMonth.simulatedSafeToSpend : activeWorstMonth.safeToSpend)})
          </span>
          <span className={`text-base font-bold text-white tabular-nums ${isPrivacyHidden ? "balance-blur" : ""}`}>
            {formatCompactBRL(hasActiveScenarios ? lastMonthPoint.simulatedNetBalance : lastMonthPoint.netBalance)}
          </span>
        </div>
      </div>

      {/* CTA para testar uma compra */}
      <div className="pt-4">
        <button
          type="button"
          onClick={onOpenWhatIfTab}
          className="w-full py-3 px-5 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black flex items-center justify-between text-xs font-bold transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Sparkles className="w-4 h-4" />
            Testar se uma compra cabe no bolso
          </span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
