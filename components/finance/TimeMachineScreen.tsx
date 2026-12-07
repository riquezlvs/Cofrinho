"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Flame,
  Plus,
  RotateCcw,
  Scissors,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import {
  AccountSummary,
  CreditCardSummary,
  ExtratoTransaction,
  SubscriptionSummary,
} from "@/types/finance";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { SegmentedControl, SegmentedOption } from "@/components/ui/SegmentedControl";
import { detectBrand, getGoogleFaviconUrl } from "@/lib/brands";
import {
  buildTwelveMonthProjection,
  recommendBestCardToday,
  WhatIfScenario,
} from "@/lib/timeMachine";

export interface TimeMachineScreenProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: AccountSummary[];
  cards: CreditCardSummary[];
  subscriptions: SubscriptionSummary;
  allTransactions: ExtratoTransaction[];
  totalAccountsBalance: number;
  monthlyIncome?: number;
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
}

type TimeMachineTab = "projection" | "what_if" | "best_card";
type ScenarioType = WhatIfScenario["type"];
type ChartMetric = "safeToSpend" | "cardBills";

interface ManagedScenario {
  id: string;
  enabled: boolean;
  scenario: WhatIfScenario;
}

const TAB_OPTIONS: SegmentedOption<TimeMachineTab>[] = [
  { value: "projection", label: "Projeção 12m" },
  { value: "what_if", label: "E se..." },
  { value: "best_card", label: "Melhor Cartão" },
];

const SCENARIO_TYPE_OPTIONS: {
  value: ScenarioType;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: "new_installment_purchase", label: "Parcelar", Icon: ShoppingBag },
  { value: "cancel_subscription", label: "Cancelar", Icon: Scissors },
  { value: "extra_income", label: "Renda extra", Icon: TrendingUp },
  { value: "monthly_cut", label: "Corte/mês", Icon: TrendingDown },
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
  return `R$ 0,00`;
}

function formatCompactBRL(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1000) {
    return `${sign}R$ ${(abs / 1000).toFixed(1).replace(".", ",")}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
}

function parseAmountInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", ".");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildSmoothCurvePath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = (p0.x + p1.x) / 2;
    d += ` C ${midX.toFixed(2)} ${p0.y.toFixed(2)}, ${midX.toFixed(2)} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }
  return d;
}

function CardBrandAvatar({ cardName, color }: { cardName: string; color?: string }) {
  const [imgError, setImgError] = useState(false);
  const n = (cardName || "").toLowerCase();

  const domain = useMemo(() => {
    if (n.includes("santander")) return "santander.com.br";
    if (n.includes("nubank") || n.includes("roxinho") || n.includes("nu "))
      return "nubank.com.br";
    if (n.includes("itau") || n.includes("itaú")) return "itau.com.br";
    if (n.includes("inter")) return "inter.co";
    if (n.includes("bradesco")) return "bradesco.com.br";
    if (n.includes("c6")) return "c6bank.com.br";
    return detectBrand(cardName)?.domain || null;
  }, [cardName, n]);

  if (domain && !imgError) {
    return (
      <div className="w-10 h-10 rounded-full bg-[#1b1c22] border border-white/15 flex items-center justify-center overflow-hidden shrink-0">
        <img
          src={getGoogleFaviconUrl(domain, 64)}
          alt={cardName}
          className="w-full h-full object-cover rounded-full"
          onError={() => setImgError(true)}
        />
      </div>
    );
  }

  return (
    <div
      className="w-10 h-10 rounded-full border border-white/15 flex items-center justify-center text-white shrink-0"
      style={{ backgroundColor: color || "#27272a" }}
    >
      <CreditCard className="w-4 h-4" />
    </div>
  );
}

function describeScenarioChip(s: WhatIfScenario): {
  title: string;
  subtitle: string;
  tone: "negative" | "positive";
} {
  if (s.type === "new_installment_purchase") {
    const parcel = s.totalAmount / Math.max(1, s.installments);
    return {
      title: s.title,
      subtitle: `${s.installments}x de R$ ${formatCurrency(parcel)}`,
      tone: "negative",
    };
  }
  if (s.type === "cancel_subscription") {
    return {
      title: `Cancelar ${s.title}`,
      subtitle: `+R$ ${formatCurrency(s.monthlyAmount)}/mês`,
      tone: "positive",
    };
  }
  if (s.type === "extra_income") {
    return {
      title: s.title,
      subtitle: s.monthlyRecurring
        ? `+R$ ${formatCurrency(s.amount)}/mês`
        : `+R$ ${formatCurrency(s.amount)} (1x)`,
      tone: "positive",
    };
  }
  return {
    title: s.title,
    subtitle: `+R$ ${formatCurrency(s.monthlyAmount)}/mês`,
    tone: "positive",
  };
}

export function TimeMachineScreen({
  isOpen,
  onClose,
  accounts,
  cards,
  subscriptions,
  allTransactions,
  totalAccountsBalance,
  monthlyIncome,
  isPrivacyHidden,
  onTogglePrivacy,
}: TimeMachineScreenProps) {
  const [activeTab, setActiveTab] = useState<TimeMachineTab>("projection");
  const [selectedMonthIndex, setSelectedMonthIndex] = useState<number>(0);
  const [chartMetric, setChartMetric] = useState<ChartMetric>("safeToSpend");

  // "E se..." Scenarios State
  const [managedScenarios, setManagedScenarios] = useState<ManagedScenario[]>([]);
  const [scenarioType, setScenarioType] = useState<ScenarioType>(
    "new_installment_purchase"
  );
  const [formTitle, setFormTitle] = useState("");
  const [formAmount, setFormAmount] = useState("");
  const [formInstallments, setFormInstallments] = useState("12");
  const [formStartOffset, setFormStartOffset] = useState("0");
  const [formRecurring, setFormRecurring] = useState(true);
  const [selectedSubId, setSelectedSubId] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);

  const scenariosForProjection = useMemo<WhatIfScenario[]>(
    () =>
      managedScenarios.map((item) => ({
        ...item.scenario,
        id: item.id,
        enabled: item.enabled,
      })),
    [managedScenarios]
  );

  const projection = useMemo(
    () =>
      buildTwelveMonthProjection({
        accounts,
        cards,
        subscriptions,
        allTransactions,
        totalAccountsBalance,
        monthlyIncome,
        scenarios: scenariosForProjection,
      }),
    [
      accounts,
      cards,
      subscriptions,
      allTransactions,
      totalAccountsBalance,
      monthlyIncome,
      scenariosForProjection,
    ]
  );

  const cardRecommendation = useMemo(
    () => recommendBestCardToday(cards),
    [cards]
  );

  const hasActiveScenarios = projection.activeScenarioCount > 0;
  const selectedPoint =
    projection.months[selectedMonthIndex] || projection.months[0];

  const activePeakMonth = hasActiveScenarios
    ? projection.simulatedPeakInvoiceMonth
    : projection.peakInvoiceMonth;
  const activeWorstMonth = hasActiveScenarios
    ? projection.simulatedWorstSafeToSpendMonth
    : projection.worstSafeToSpendMonth;

  const avgBaselineSafeToSpend = useMemo(
    () =>
      projection.months.reduce((s, m) => s + m.safeToSpend, 0) /
      Math.max(1, projection.months.length),
    [projection.months]
  );
  const avgSimulatedSafeToSpend = useMemo(
    () =>
      projection.months.reduce((s, m) => s + m.simulatedSafeToSpend, 0) /
      Math.max(1, projection.months.length),
    [projection.months]
  );

  const lastMonthPoint = projection.months[projection.months.length - 1];

  // Chart scaling & SVG curve points
  const chartModel = useMemo(() => {
    const values = projection.months.flatMap((m) =>
      chartMetric === "safeToSpend"
        ? [m.safeToSpend, m.simulatedSafeToSpend]
        : [m.cardBills, m.simulatedCardBills]
    );
    const maxVal = Math.max(...values, 100);
    const minVal = Math.min(...values, 0);
    const range = Math.max(maxVal - minVal, 1);

    const svgWidth = 360;
    const svgHeight = 96;
    const padTop = 10;
    const padBottom = 10;
    const usableHeight = svgHeight - padTop - padBottom;

    const toY = (val: number) =>
      padTop + usableHeight - ((val - minVal) / range) * usableHeight;

    const baselinePts = projection.months.map((m, idx) => {
      const val = chartMetric === "safeToSpend" ? m.safeToSpend : m.cardBills;
      return {
        x: ((idx + 0.5) / 12) * svgWidth,
        y: toY(val),
      };
    });

    const simulatedPts = projection.months.map((m, idx) => {
      const val =
        chartMetric === "safeToSpend"
          ? m.simulatedSafeToSpend
          : m.simulatedCardBills;
      return {
        x: ((idx + 0.5) / 12) * svgWidth,
        y: toY(val),
      };
    });

    return {
      maxVal,
      minVal,
      range,
      svgWidth,
      svgHeight,
      baselinePath: buildSmoothCurvePath(baselinePts),
      simulatedPath: buildSmoothCurvePath(simulatedPts),
      baselinePts,
      simulatedPts,
    };
  }, [projection.months, chartMetric]);

  const addManagedScenario = (scenario: WhatIfScenario) => {
    const id = `sc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setManagedScenarios((prev) => [...prev, { id, enabled: true, scenario }]);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = parseAmountInput(formAmount);
    if (parsedAmount <= 0) {
      setFormError("Informe um valor maior que R$ 0,00.");
      return;
    }

    const startOffset = Math.max(0, Math.min(11, parseInt(formStartOffset, 10) || 0));

    if (scenarioType === "new_installment_purchase") {
      const inst = Math.max(1, Math.min(36, parseInt(formInstallments, 10) || 12));
      addManagedScenario({
        type: "new_installment_purchase",
        title: formTitle.trim() || "Nova compra parcelada",
        totalAmount: parsedAmount,
        installments: inst,
        startMonthOffset: startOffset,
      });
    } else if (scenarioType === "cancel_subscription") {
      addManagedScenario({
        type: "cancel_subscription",
        subscriptionId: selectedSubId,
        title: formTitle.trim() || "Assinatura",
        monthlyAmount: parsedAmount,
      });
    } else if (scenarioType === "extra_income") {
      addManagedScenario({
        type: "extra_income",
        title: formTitle.trim() || "Renda extra",
        amount: parsedAmount,
        monthlyRecurring: formRecurring,
        startMonthOffset: startOffset,
      });
    } else {
      addManagedScenario({
        type: "monthly_cut",
        title: formTitle.trim() || "Corte mensal",
        monthlyAmount: parsedAmount,
      });
    }

    setFormTitle("");
    setFormAmount("");
    setSelectedSubId(undefined);
  };

  const toggleScenarioEnabled = (id: string) => {
    setManagedScenarios((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, enabled: !item.enabled } : item
      )
    );
  };

  const removeScenario = (id: string) => {
    setManagedScenarios((prev) => prev.filter((item) => item.id !== id));
  };

  const resetFormForType = (nextType: ScenarioType) => {
    setScenarioType(nextType);
    setFormError(null);
    setSelectedSubId(undefined);
    setFormTitle("");
    setFormAmount("");
  };

  const previewInstallmentValue = useMemo(() => {
    if (scenarioType !== "new_installment_purchase") return 0;
    const amt = parseAmountInput(formAmount);
    const inst = Math.max(1, parseInt(formInstallments, 10) || 1);
    return amt > 0 ? amt / inst : 0;
  }, [scenarioType, formAmount, formInstallments]);

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Máquina do Tempo Financeira"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="emerald"
      centerSlot={
        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-glass-surface-subtle">
          <Clock className="w-3.5 h-3.5 text-[#ccff00] shrink-0" />
          <span className="text-xs font-semibold text-white tracking-tight truncate">
            Máquina do Tempo
          </span>
        </div>
      }
      rightSlot={
        managedScenarios.length > 0 ? (
          <button
            type="button"
            onClick={() => setManagedScenarios([])}
            aria-label="Limpar simulações"
            title="Limpar simulações"
            className="w-11 h-11 rounded-full liquid-glass-btn flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        ) : undefined
      }
    >
      {/* Tabs */}
      <div className="px-4 sm:px-5 pb-3 shrink-0">
        <SegmentedControl
          options={TAB_OPTIONS}
          value={activeTab}
          onChange={setActiveTab}
        />
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto no-scrollbar px-4 sm:px-5 pb-10 flex flex-col gap-4">
        {/* ======================== TAB 1: PROJEÇÃO 12M ======================== */}
        {activeTab === "projection" && selectedPoint && (
          <>
            {/* Hero Summary Card */}
            <div className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
                    {selectedPoint.fullLabel}
                  </span>
                  <div className="flex items-baseline gap-2 mt-0.5">
                    <p
                      className={`text-2xl font-extrabold tracking-tight ${
                        (hasActiveScenarios
                          ? selectedPoint.simulatedSafeToSpend
                          : selectedPoint.safeToSpend) >= 0
                          ? "text-white"
                          : "text-rose-400"
                      } ${isPrivacyHidden ? "balance-blur" : ""}`}
                    >
                      R${" "}
                      {formatCurrency(
                        hasActiveScenarios
                          ? selectedPoint.simulatedSafeToSpend
                          : selectedPoint.safeToSpend
                      )}
                    </p>
                    {hasActiveScenarios &&
                      Math.abs(selectedPoint.deltaSafeToSpend) >= 0.01 && (
                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                            selectedPoint.deltaSafeToSpend > 0
                              ? "bg-[#ccff00]/15 text-[#ccff00]"
                              : "bg-rose-500/20 text-rose-300"
                          } ${isPrivacyHidden ? "balance-blur" : ""}`}
                        >
                          {formatSignedCurrency(selectedPoint.deltaSafeToSpend)}
                        </span>
                      )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Safe to Spend projetado{" "}
                    {hasActiveScenarios ? "(simulado)" : "(cenário atual)"}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1 shrink-0">
                  {selectedPoint.monthIndex === activePeakMonth.monthIndex &&
                    activePeakMonth.simulatedCardBills > 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/30 text-[11px] font-semibold text-amber-300">
                        <Flame className="w-3 h-3" />
                        Pico de fatura
                      </span>
                    )}
                  {hasActiveScenarios && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#ccff00]/15 border border-[#ccff00]/30 text-[11px] font-semibold text-[#ccff00]">
                      {projection.activeScenarioCount}{" "}
                      {projection.activeScenarioCount === 1
                        ? "cenário"
                        : "cenários"}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.08]">
                <div className="rounded-2xl liquid-glass-surface-subtle p-2.5">
                  <span className="text-[11px] text-zinc-400 block">
                    Saldo acumulado
                  </span>
                  <span
                    className={`text-sm font-bold ${
                      (hasActiveScenarios
                        ? selectedPoint.simulatedNetBalance
                        : selectedPoint.netBalance) >= 0
                        ? "text-[#ccff00]"
                        : "text-rose-400"
                    } ${isPrivacyHidden ? "balance-blur" : ""}`}
                  >
                    R${" "}
                    {formatCurrency(
                      hasActiveScenarios
                        ? selectedPoint.simulatedNetBalance
                        : selectedPoint.netBalance
                    )}
                  </span>
                </div>
                <div className="rounded-2xl liquid-glass-surface-subtle p-2.5">
                  <span className="text-[11px] text-zinc-400 block">
                    Fatura prevista
                  </span>
                  <span
                    className={`text-sm font-bold text-white ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R${" "}
                    {formatCurrency(
                      hasActiveScenarios
                        ? selectedPoint.simulatedCardBills
                        : selectedPoint.cardBills
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Interactive 12-Month Chart & Scrubber */}
            <div className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  Horizonte de 12 meses
                </span>
                <div className="flex items-center gap-1 p-0.5 rounded-full liquid-glass-surface-subtle">
                  <button
                    type="button"
                    onClick={() => setChartMetric("safeToSpend")}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                      chartMetric === "safeToSpend"
                        ? "bg-white text-black"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Saldo Livre
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMetric("cardBills")}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                      chartMetric === "cardBills"
                        ? "bg-white text-black"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Faturas
                  </button>
                </div>
              </div>

              {/* Combined SVG Curve + Interactive 12 Bars */}
              <div className="relative pt-2 pb-1">
                <div className="relative h-28 w-full">
                  {/* Smooth Curve Overlay */}
                  <svg
                    viewBox={`0 0 ${chartModel.svgWidth} ${chartModel.svgHeight}`}
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-24 pointer-events-none z-10 overflow-visible"
                    aria-hidden="true"
                  >
                    {hasActiveScenarios && (
                      <path
                        d={chartModel.baselinePath}
                        fill="none"
                        stroke="rgba(161, 161, 170, 0.55)"
                        strokeWidth="1.75"
                        strokeDasharray="4 4"
                      />
                    )}
                    <path
                      d={
                        hasActiveScenarios
                          ? chartModel.simulatedPath
                          : chartModel.baselinePath
                      }
                      fill="none"
                      stroke={chartMetric === "safeToSpend" ? "#ccff00" : "#f59e0b"}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                    {(hasActiveScenarios
                      ? chartModel.simulatedPts
                      : chartModel.baselinePts
                    ).map((pt, i) => {
                      const isSel = i === selectedMonthIndex;
                      return (
                        <circle
                          key={i}
                          cx={pt.x}
                          cy={pt.y}
                          r={isSel ? 4.5 : 2.5}
                          fill={
                            isSel
                              ? "#ccff00"
                              : chartMetric === "safeToSpend"
                              ? "#ccff00"
                              : "#f59e0b"
                          }
                          stroke="#000000"
                          strokeWidth={isSel ? 1.5 : 0.75}
                        />
                      );
                    })}
                  </svg>

                  {/* 12 Clickable Month Columns */}
                  <div className="relative z-20 grid grid-cols-12 gap-1 h-24 items-end">
                    {projection.months.map((m) => {
                      const val =
                        chartMetric === "safeToSpend"
                          ? hasActiveScenarios
                            ? m.simulatedSafeToSpend
                            : m.safeToSpend
                          : hasActiveScenarios
                          ? m.simulatedCardBills
                          : m.cardBills;
                      const normalizedPct = Math.max(
                        10,
                        Math.min(
                          95,
                          Math.round(
                            ((val - chartModel.minVal) /
                              Math.max(chartModel.range, 1)) *
                              85 +
                              10
                          )
                        )
                      );
                      const isNegative = val < 0;
                      const isSelected = m.monthIndex === selectedMonthIndex;
                      const isPeak =
                        m.monthIndex === activePeakMonth.monthIndex &&
                        activePeakMonth.simulatedCardBills > 0;

                      return (
                        <button
                          key={m.monthKey}
                          type="button"
                          onClick={() => setSelectedMonthIndex(m.monthIndex)}
                          aria-label={`Selecionar ${m.fullLabel}`}
                          className="h-full flex flex-col justify-end items-center group cursor-pointer focus:outline-none"
                        >
                          <div
                            className={`w-full rounded-t-lg transition-all relative ${
                              isSelected
                                ? isNegative
                                  ? "bg-rose-500/40 border border-rose-400/75"
                                  : chartMetric === "safeToSpend"
                                  ? "bg-[#ccff00]/35 border border-[#ccff00]/70"
                                  : "bg-amber-400/35 border border-amber-300/70"
                                : isNegative
                                ? "bg-rose-500/20 group-hover:bg-rose-500/30 border border-transparent"
                                : "bg-white/[0.06] group-hover:bg-white/[0.14] border border-transparent"
                            }`}
                            style={{ height: `${normalizedPct}%` }}
                          >
                            {isPeak && (
                              <span
                                className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-amber-400"
                                title="Mês de pico de fatura"
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Month Axis Labels */}
                <div className="grid grid-cols-12 gap-1 mt-1.5 text-center">
                  {projection.months.map((m) => {
                    const isSelected = m.monthIndex === selectedMonthIndex;
                    return (
                      <button
                        key={m.monthKey}
                        type="button"
                        onClick={() => setSelectedMonthIndex(m.monthIndex)}
                        className={`text-[9px] font-semibold tracking-tighter truncate cursor-pointer ${
                          isSelected ? "text-[#ccff00]" : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        {m.shortLabel.slice(0, 3)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrubber Slider + Stepper */}
              <div className="flex items-center gap-2 pt-2 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonthIndex((prev) => Math.max(0, prev - 1))
                  }
                  disabled={selectedMonthIndex === 0}
                  aria-label="Mês anterior"
                  className="w-8 h-8 rounded-full liquid-glass-btn flex items-center justify-center text-white disabled:opacity-35 cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="flex-1 flex flex-col gap-1">
                  <input
                    type="range"
                    min={0}
                    max={11}
                    step={1}
                    value={selectedMonthIndex}
                    onChange={(e) =>
                      setSelectedMonthIndex(parseInt(e.target.value, 10))
                    }
                    aria-label="Selecionar mês da projeção"
                    className="w-full accent-[#ccff00] cursor-pointer h-1.5 bg-white/10 rounded-full"
                  />
                  <div className="flex items-center justify-between text-[10px] text-zinc-400">
                    <span>{selectedPoint.monthLabel}</span>
                    <span>Mês {selectedMonthIndex + 1} de 12</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonthIndex((prev) => Math.min(11, prev + 1))
                  }
                  disabled={selectedMonthIndex === 11}
                  aria-label="Próximo mês"
                  className="w-8 h-8 rounded-full liquid-glass-btn flex items-center justify-center text-white disabled:opacity-35 cursor-pointer shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Selected Month Detailed Breakdown */}
            <div className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white">
                  Detalhamento • {selectedPoint.fullLabel}
                </h3>
                <span className="text-[11px] text-zinc-400">
                  {projection.incomeSource === "transactions"
                    ? "Renda do extrato"
                    : projection.incomeSource === "explicit"
                    ? "Renda informada"
                    : "Renda estimada"}
                </span>
              </div>

              <div className="flex flex-col gap-2">
                <div className="rounded-2xl liquid-glass-surface-subtle p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                      <ArrowUpRight className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-white">
                        Renda prevista
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Entradas mensais estimadas
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-sm font-bold text-emerald-400 ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R${" "}
                    {formatCurrency(
                      hasActiveScenarios
                        ? selectedPoint.simulatedIncome
                        : selectedPoint.income
                    )}
                  </span>
                </div>

                <div className="rounded-2xl liquid-glass-surface-subtle p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-amber-500/15 text-amber-400 flex items-center justify-center">
                      <CreditCard className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-white">
                        Faturas previstas
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Parcelas e gastos no crédito
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-sm font-bold text-white ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    -R${" "}
                    {formatCurrency(
                      hasActiveScenarios
                        ? selectedPoint.simulatedCardBills
                        : selectedPoint.cardBills
                    )}
                  </span>
                </div>

                <div className="rounded-2xl liquid-glass-surface-subtle p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-purple-500/15 text-purple-300 flex items-center justify-center">
                      <CalendarClock className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-white">
                        Assinaturas e fixos
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        {subscriptions.activeCount} assinaturas ativas
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-sm font-bold text-zinc-200 ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    -R${" "}
                    {formatCurrency(
                      hasActiveScenarios
                        ? selectedPoint.simulatedFixedCosts
                        : selectedPoint.fixedCosts
                    )}
                  </span>
                </div>

                {hasActiveScenarios && selectedPoint.monthlyCutSavings > 0 && (
                  <div className="rounded-2xl liquid-glass-surface-subtle p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-[#ccff00]/15 text-[#ccff00] flex items-center justify-center">
                        <Scissors className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-white">
                          Economia com cortes
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          Redução mensal simulada
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-sm font-bold text-[#ccff00] ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      +R$ {formatCurrency(selectedPoint.monthlyCutSavings)}
                    </span>
                  </div>
                )}

                <div className="rounded-2xl bg-white/[0.06] border border-white/[0.12] p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-[#ccff00]/15 text-[#ccff00] flex items-center justify-center">
                      <Wallet className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-white">
                        Safe to Spend projetado
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Sobra livre estimada no mês
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-sm font-extrabold ${
                      (hasActiveScenarios
                        ? selectedPoint.simulatedSafeToSpend
                        : selectedPoint.safeToSpend) >= 0
                        ? "text-[#ccff00]"
                        : "text-rose-400"
                    } ${isPrivacyHidden ? "balance-blur" : ""}`}
                  >
                    R${" "}
                    {formatCurrency(
                      hasActiveScenarios
                        ? selectedPoint.simulatedSafeToSpend
                        : selectedPoint.safeToSpend
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Peak Invoice & Tightest Month Highlight */}
            <div className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Flame className="w-4 h-4 text-amber-400 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Pico de fatura: {activePeakMonth.fullLabel}
                    </p>
                    <p
                      className={`text-[11px] text-zinc-400 ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      Total previsto de R${" "}
                      {formatCurrency(
                        hasActiveScenarios
                          ? activePeakMonth.simulatedCardBills
                          : activePeakMonth.cardBills
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMonthIndex(activePeakMonth.monthIndex)}
                  className="px-3 py-1.5 rounded-full liquid-glass-btn text-[11px] font-semibold text-white cursor-pointer shrink-0"
                >
                  Ver pico
                </button>
              </div>

              <div className="pt-2.5 border-t border-white/[0.08] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ArrowDownRight className="w-4 h-4 text-zinc-400 shrink-0" />
                  <div>
                    <p className="text-xs font-medium text-zinc-200">
                      Mês mais apertado: {activeWorstMonth.fullLabel}
                    </p>
                    <p
                      className={`text-[11px] text-zinc-400 ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      Safe to Spend de R${" "}
                      {formatCurrency(
                        hasActiveScenarios
                          ? activeWorstMonth.simulatedSafeToSpend
                          : activeWorstMonth.safeToSpend
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("what_if")}
                  className="px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] font-semibold text-[#ccff00] cursor-pointer shrink-0"
                >
                  Simular &ldquo;E se...&rdquo;
                </button>
              </div>
            </div>
          </>
        )}

        {/* ======================== TAB 2: E SE... ======================== */}
        {activeTab === "what_if" && (
          <>
            {/* Quick Scenario Form */}
            <form
              onSubmit={handleFormSubmit}
              className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#ccff00]" />
                  <h3 className="text-xs font-semibold text-white">
                    Simular decisão financeira
                  </h3>
                </div>
                <span className="text-[11px] text-zinc-400">
                  Tempo real
                </span>
              </div>

              {/* Scenario Type Selector */}
              <div className="grid grid-cols-4 gap-1.5">
                {SCENARIO_TYPE_OPTIONS.map(({ value, label, Icon }) => {
                  const isActive = scenarioType === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => resetFormForType(value)}
                      className={`liquid-glass-pill rounded-2xl py-2 px-1 flex flex-col items-center gap-1 text-[11px] font-medium transition-all cursor-pointer ${
                        isActive ? "active" : "text-zinc-300"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="truncate max-w-full">{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* One-tap quick presets */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() =>
                    addManagedScenario({
                      type: "new_installment_purchase",
                      title: "Compra R$ 6.000",
                      totalAmount: 6000,
                      installments: 12,
                      startMonthOffset: 0,
                    })
                  }
                  className="px-2.5 py-1 rounded-full liquid-glass-surface-subtle hover:bg-white/10 text-[11px] text-zinc-300 whitespace-nowrap cursor-pointer shrink-0"
                >
                  + Compra R$ 6.000 em 12x
                </button>
                <button
                  type="button"
                  onClick={() =>
                    addManagedScenario({
                      type: "extra_income",
                      title: "Renda extra",
                      amount: 1000,
                      monthlyRecurring: true,
                    })
                  }
                  className="px-2.5 py-1 rounded-full liquid-glass-surface-subtle hover:bg-white/10 text-[11px] text-zinc-300 whitespace-nowrap cursor-pointer shrink-0"
                >
                  + R$ 1.000/mês
                </button>
                <button
                  type="button"
                  onClick={() =>
                    addManagedScenario({
                      type: "monthly_cut",
                      title: "Corte de gastos",
                      monthlyAmount: 350,
                    })
                  }
                  className="px-2.5 py-1 rounded-full liquid-glass-surface-subtle hover:bg-white/10 text-[11px] text-zinc-300 whitespace-nowrap cursor-pointer shrink-0"
                >
                  - R$ 350/mês
                </button>
              </div>

              {/* Subscription Quick-Pick if cancelling */}
              {scenarioType === "cancel_subscription" &&
                subscriptions.items &&
                subscriptions.items.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {subscriptions.items.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setSelectedSubId(sub.id);
                          setFormTitle(sub.name);
                          setFormAmount(formatCurrency(sub.amount));
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap cursor-pointer shrink-0 border transition-colors ${
                          selectedSubId === sub.id
                            ? "bg-[#ccff00]/20 border-[#ccff00]/50 text-[#ccff00] font-semibold"
                            : "liquid-glass-surface-subtle text-zinc-300 border-white/10"
                        }`}
                      >
                        {sub.name} (R$ {formatCurrency(sub.amount)})
                      </button>
                    ))}
                  </div>
                )}

              {/* Inputs */}
              <div className="flex flex-col gap-2">
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={
                    scenarioType === "new_installment_purchase"
                      ? "Nome da compra (ex: Notebook, Viagem)"
                      : scenarioType === "cancel_subscription"
                      ? "Qual assinatura cancelar? (ex: Netflix)"
                      : scenarioType === "extra_income"
                      ? "Origem da renda (ex: Freelance, Bônus)"
                      : "Onde cortar gastos? (ex: Delivery)"
                  }
                  className="w-full rounded-2xl liquid-glass-input px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500"
                />

                <div className="grid grid-cols-2 gap-2">
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formAmount}
                      onChange={(e) => setFormAmount(e.target.value)}
                      placeholder={
                        scenarioType === "new_installment_purchase"
                          ? "6.000,00"
                          : "300,00"
                      }
                      className="w-full rounded-2xl liquid-glass-input pl-9 pr-3 py-2.5 text-sm text-white placeholder:text-zinc-500"
                    />
                  </div>

                  {scenarioType === "new_installment_purchase" && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={formInstallments}
                        onChange={(e) => setFormInstallments(e.target.value)}
                        aria-label="Número de parcelas"
                        className="rounded-2xl liquid-glass-input px-2.5 py-2.5 text-sm text-white bg-zinc-900"
                      >
                        {[2, 3, 4, 6, 8, 10, 12, 18, 24].map((n) => (
                          <option key={n} value={String(n)} className="bg-zinc-900">
                            {n}x
                          </option>
                        ))}
                      </select>
                      <select
                        value={formStartOffset}
                        onChange={(e) => setFormStartOffset(e.target.value)}
                        aria-label="Mês de início"
                        className="rounded-2xl liquid-glass-input px-2 py-2.5 text-xs text-white bg-zinc-900"
                      >
                        <option value="0" className="bg-zinc-900">
                          Hoje
                        </option>
                        <option value="1" className="bg-zinc-900">
                          +1 mês
                        </option>
                        <option value="2" className="bg-zinc-900">
                          +2 meses
                        </option>
                        <option value="3" className="bg-zinc-900">
                          +3 meses
                        </option>
                      </select>
                    </div>
                  )}

                  {scenarioType === "extra_income" && (
                    <div className="flex items-center gap-1 p-1 rounded-2xl liquid-glass-surface-subtle">
                      <button
                        type="button"
                        onClick={() => setFormRecurring(true)}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                          formRecurring
                            ? "bg-white text-black"
                            : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        Mensal
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormRecurring(false)}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                          !formRecurring
                            ? "bg-white text-black"
                            : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        1 vez
                      </button>
                    </div>
                  )}

                  {(scenarioType === "cancel_subscription" ||
                    scenarioType === "monthly_cut") && (
                    <div className="rounded-2xl liquid-glass-surface-subtle px-3 py-2.5 flex items-center text-xs text-zinc-400">
                      Economia mensal fixa
                    </div>
                  )}
                </div>

                {previewInstallmentValue > 0 && (
                  <p className="text-[11px] text-zinc-400 px-1">
                    Impacto na fatura:{" "}
                    <span className="text-white font-semibold">
                      {formInstallments}x de R$ {formatCurrency(previewInstallmentValue)}
                    </span>
                  </p>
                )}

                {formError && (
                  <p className="text-xs text-rose-400 px-1">{formError}</p>
                )}
              </div>

              <button
                type="submit"
                className="w-full rounded-2xl liquid-glass-btn-accent py-2.5 px-4 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Adicionar cenário</span>
              </button>
            </form>

            {/* Scenario Chips */}
            {managedScenarios.length > 0 && (
              <div className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Cenários na simulação ({managedScenarios.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setManagedScenarios([])}
                    className="text-[11px] text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Limpar
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {managedScenarios.map((item) => {
                    const desc = describeScenarioChip(item.scenario);
                    return (
                      <div
                        key={item.id}
                        className={`inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-full border text-xs transition-all ${
                          item.enabled
                            ? desc.tone === "positive"
                              ? "bg-[#ccff00]/12 border-[#ccff00]/40 text-white"
                              : "bg-amber-500/15 border-amber-400/40 text-white"
                            : "liquid-glass-surface-subtle border-white/10 text-zinc-500 opacity-60"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleScenarioEnabled(item.id)}
                          className="flex items-center gap-1.5 cursor-pointer text-left"
                          title={
                            item.enabled
                              ? "Clique para pausar cenário"
                              : "Clique para reativar cenário"
                          }
                        >
                          <span
                            className={`font-semibold ${
                              !item.enabled ? "line-through" : ""
                            }`}
                          >
                            {desc.title}
                          </span>
                          <span
                            className={`text-[11px] ${
                              item.enabled
                                ? desc.tone === "positive"
                                  ? "text-[#ccff00]"
                                  : "text-amber-300"
                                : "text-zinc-500"
                            } ${isPrivacyHidden ? "balance-blur" : ""}`}
                          >
                            {desc.subtitle}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeScenario(item.id)}
                          aria-label={`Remover cenário ${desc.title}`}
                          className="w-5 h-5 rounded-full hover:bg-white/15 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Side-by-Side Comparison: Atual vs Simulado */}
            <div className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white">
                  Comparação em 12 meses
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab("projection")}
                  className="text-[11px] font-semibold text-[#ccff00] hover:underline cursor-pointer"
                >
                  Ver gráfico 12m
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {/* Atual */}
                <div className="rounded-2xl liquid-glass-surface-subtle p-3 flex flex-col gap-2.5">
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
                    Atual
                  </span>

                  <div>
                    <span className="text-[11px] text-zinc-400 block">
                      Safe to Spend médio
                    </span>
                    <span
                      className={`text-sm font-bold text-white ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      R$ {formatCurrency(avgBaselineSafeToSpend)}/mês
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-zinc-400 block">
                      Pico de fatura
                    </span>
                    <span
                      className={`text-xs font-semibold text-zinc-200 ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      R$ {formatCurrency(projection.peakInvoiceMonth.cardBills)}
                    </span>
                    <span className="text-[10px] text-zinc-500 block">
                      {projection.peakInvoiceMonth.monthLabel}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-zinc-400 block">
                      Saldo em 12 meses
                    </span>
                    <span
                      className={`text-sm font-bold text-white ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      R$ {formatCurrency(lastMonthPoint?.netBalance || 0)}
                    </span>
                  </div>
                </div>

                {/* Simulado */}
                <div
                  className={`rounded-2xl p-3 flex flex-col gap-2.5 border ${
                    hasActiveScenarios
                      ? "bg-[#ccff00]/[0.06] border-[#ccff00]/30"
                      : "liquid-glass-surface-subtle border-white/[0.08]"
                  }`}
                >
                  <span className="text-[11px] uppercase tracking-wider font-semibold text-[#ccff00]">
                    Simulado
                  </span>

                  <div>
                    <span className="text-[11px] text-zinc-400 block">
                      Safe to Spend médio
                    </span>
                    <span
                      className={`text-sm font-bold text-white ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      R$ {formatCurrency(avgSimulatedSafeToSpend)}/mês
                    </span>
                    {hasActiveScenarios && (
                      <span
                        className={`text-[10px] font-semibold block ${
                          projection.averageMonthlyImpact >= 0
                            ? "text-[#ccff00]"
                            : "text-rose-400"
                        } ${isPrivacyHidden ? "balance-blur" : ""}`}
                      >
                        {formatSignedCurrency(projection.averageMonthlyImpact)}/mês
                      </span>
                    )}
                  </div>

                  <div>
                    <span className="text-[11px] text-zinc-400 block">
                      Pico de fatura
                    </span>
                    <span
                      className={`text-xs font-semibold text-white ${
                        isPrivacyHidden ? "balance-blur" : ""
                      }`}
                    >
                      R${" "}
                      {formatCurrency(
                        projection.simulatedPeakInvoiceMonth.simulatedCardBills
                      )}
                    </span>
                    <span className="text-[10px] text-zinc-400 block">
                      {projection.simulatedPeakInvoiceMonth.monthLabel}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] text-zinc-400 block">
                      Saldo em 12 meses
                    </span>
                    <span
                      className={`text-sm font-bold ${
                        (lastMonthPoint?.simulatedNetBalance || 0) >=
                        (lastMonthPoint?.netBalance || 0)
                          ? "text-[#ccff00]"
                          : "text-rose-300"
                      } ${isPrivacyHidden ? "balance-blur" : ""}`}
                    >
                      R$ {formatCurrency(lastMonthPoint?.simulatedNetBalance || 0)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Impacto acumulado */}
              <div className="rounded-2xl liquid-glass-surface-subtle px-3 py-2.5 flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-300">
                  Impacto acumulado em 12 meses
                </span>
                <span
                  className={`text-sm font-extrabold ${
                    projection.accumulatedMonthlyImpact > 0
                      ? "text-[#ccff00]"
                      : projection.accumulatedMonthlyImpact < 0
                      ? "text-rose-400"
                      : "text-zinc-300"
                  } ${isPrivacyHidden ? "balance-blur" : ""}`}
                >
                  {formatSignedCurrency(projection.accumulatedMonthlyImpact)}
                </span>
              </div>
            </div>
          </>
        )}

        {/* ======================== TAB 3: MELHOR CARTÃO ======================== */}
        {activeTab === "best_card" && (
          <>
            {!cardRecommendation.bestCard ? (
              <div className="rounded-[28px] liquid-glass-card p-6 flex flex-col items-center text-center gap-2">
                <CreditCard className="w-8 h-8 text-zinc-500" />
                <p className="text-sm font-semibold text-white">
                  Nenhum cartão cadastrado
                </p>
                <p className="text-xs text-zinc-400">
                  Adicione seus cartões para descobrir em qual deles sua compra ganha mais prazo hoje.
                </p>
              </div>
            ) : (
              <>
                {/* Featured Best Card */}
                {(() => {
                  const best = cardRecommendation.bestCard;
                  return (
                    <div className="rounded-[28px] liquid-glass-card p-4 border border-[#ccff00]/35 flex flex-col gap-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ccff00]/15 border border-[#ccff00]/35 text-[11px] font-bold text-[#ccff00]">
                          <Award className="w-3.5 h-3.5" />
                          Melhor cartão hoje
                        </span>
                        <span className="px-2.5 py-1 rounded-full liquid-glass-surface-subtle text-[11px] font-semibold text-zinc-200">
                          {best.badge}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <CardBrandAvatar
                          cardName={best.cardName}
                          color={best.card.color}
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-lg font-extrabold text-white truncate">
                            {best.cardName}
                          </h3>
                          <p className="text-xs text-zinc-400">
                            Fecha dia {best.closingDay} • Vence dia {best.dueDay}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-2xl liquid-glass-surface-subtle p-2.5">
                          <span className="text-[10px] text-zinc-400 block">
                            Até vencimento
                          </span>
                          <span className="text-base font-extrabold text-[#ccff00]">
                            {best.daysUntilDue}d
                          </span>
                        </div>
                        <div className="rounded-2xl liquid-glass-surface-subtle p-2.5">
                          <span className="text-[10px] text-zinc-400 block">
                            Até fechamento
                          </span>
                          <span className="text-base font-extrabold text-white">
                            {best.daysUntilClosing}d
                          </span>
                        </div>
                        <div className="rounded-2xl liquid-glass-surface-subtle p-2.5">
                          <span className="text-[10px] text-zinc-400 block">
                            Limite livre
                          </span>
                          <span
                            className={`text-sm font-extrabold text-white block truncate ${
                              isPrivacyHidden ? "balance-blur" : ""
                            }`}
                          >
                            {formatCompactBRL(best.availableLimit)}
                          </span>
                        </div>
                      </div>

                      {/* Limit Progress Bar */}
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-zinc-400">
                            Disponível:{" "}
                            <strong
                              className={`text-white ${
                                isPrivacyHidden ? "balance-blur" : ""
                              }`}
                            >
                              R$ {formatCurrency(best.availableLimit)}
                            </strong>
                          </span>
                          <span className="text-zinc-400">
                            {best.utilizationPct}% usado
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#ccff00] transition-all"
                            style={{
                              width: `${Math.max(4, 100 - best.utilizationPct)}%`,
                            }}
                          />
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-zinc-200 rounded-2xl liquid-glass-surface-subtle p-3">
                        {best.reason}
                      </p>
                    </div>
                  );
                })()}

                {/* Full Ordered Ranking */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h4 className="text-xs font-semibold text-zinc-300">
                      {cardRecommendation.ranking.length > 1
                        ? "Comparativo entre seus cartões"
                        : "Detalhes do cartão"}
                    </h4>
                    <span className="text-[11px] text-zinc-500">
                      {cardRecommendation.ranking.length}{" "}
                      {cardRecommendation.ranking.length === 1 ? "cartão" : "cartões"}
                    </span>
                  </div>

                  {cardRecommendation.ranking.map((item, idx) => (
                    <div
                      key={item.cardId}
                      className={`rounded-[24px] liquid-glass-card p-3.5 flex flex-col gap-2.5 ${
                        item.isRecommended ? "border border-[#ccff00]/25" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              item.isRecommended
                                ? "bg-[#ccff00] text-black"
                                : "bg-white/10 text-zinc-300"
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <CardBrandAvatar
                            cardName={item.cardName}
                            color={item.card.color}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">
                              {item.cardName}
                            </p>
                            <p className="text-[11px] text-zinc-400">
                              Fecha em {item.daysUntilClosing}d • Vence em{" "}
                              {item.daysUntilDue}d
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p
                            className={`text-xs font-bold text-white ${
                              isPrivacyHidden ? "balance-blur" : ""
                            }`}
                          >
                            R$ {formatCurrency(item.availableLimit)}
                          </p>
                          <p className="text-[10px] text-zinc-400">livres</p>
                        </div>
                      </div>

                      <p className="text-[11px] leading-relaxed text-zinc-400">
                        {item.reason}
                      </p>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </OverlayScreenShell>
  );
}
