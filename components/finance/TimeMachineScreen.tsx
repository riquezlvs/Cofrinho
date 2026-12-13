"use client";

import React, { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  AccountSummary,
  CreditCardSummary,
  ExpectedIncome,
  ExtratoTransaction,
  PersonDebt,
  SubscriptionSummary,
} from "@/types/finance";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { SegmentedControl, SegmentedOption } from "@/components/ui/SegmentedControl";
import {
  ProjectionHorizon,
  TwelveMonthProjectionInput,
  VariableSpendMode,
  WhatIfScenario,
  buildTwelveMonthProjection,
} from "@/lib/timeMachine";
import {
  ChartMetric,
  SimulatorProjectionTab,
} from "@/components/finance/simulator/SimulatorProjectionTab";
import { SimulatorIncomesTab } from "@/components/finance/simulator/SimulatorIncomesTab";
import {
  ManagedScenario,
  SimulatorWhatIfTab,
} from "@/components/finance/simulator/SimulatorWhatIfTab";
import { SimulatorBestCardTab } from "@/components/finance/simulator/SimulatorBestCardTab";
import { DesktopTimeMachineView } from "@/components/finance/desktop/DesktopTimeMachineView";

export interface TimeMachineScreenProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: AccountSummary[];
  cards: CreditCardSummary[];
  subscriptions: SubscriptionSummary;
  allTransactions: ExtratoTransaction[];
  personDebts?: PersonDebt[];
  expectedIncomes?: ExpectedIncome[];
  onExpectedIncomesChange?: (nextIncomes: ExpectedIncome[]) => void;
  totalAccountsBalance: number;
  monthlyIncome?: number;
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  inline?: boolean;
}

type TimeMachineTab = "projection" | "incomes" | "what_if" | "best_card";

const TAB_OPTIONS: SegmentedOption<TimeMachineTab>[] = [
  { value: "projection", label: "Projeção" },
  { value: "incomes", label: "Rendas" },
  { value: "what_if", label: "E se..." },
  { value: "best_card", label: "Cartão" },
];

const STORAGE_SCENARIOS_KEY = "cofrinho_sim_scenarios_v2";
const STORAGE_PREFS_KEY = "cofrinho_sim_prefs_v2";

interface SimulatorPrefs {
  horizonMonths: ProjectionHorizon;
  variableSpendMode: VariableSpendMode;
  customVariableText: string;
  minReserveText: string;
  includePersonDebts: boolean;
}

const DEFAULT_PREFS: SimulatorPrefs = {
  horizonMonths: 12,
  variableSpendMode: "realistic",
  customVariableText: "",
  minReserveText: "",
  includePersonDebts: true,
};

function parseAmountInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", ".");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function loadSavedScenarios(): ManagedScenario[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_SCENARIOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedPrefs(): SimulatorPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<SimulatorPrefs>;
    const validHorizon =
      parsed.horizonMonths === 3 ||
      parsed.horizonMonths === 6 ||
      parsed.horizonMonths === 12 ||
      parsed.horizonMonths === 24
        ? parsed.horizonMonths
        : 12;
    const validMode =
      parsed.variableSpendMode === "realistic" ||
      parsed.variableSpendMode === "lean" ||
      parsed.variableSpendMode === "custom" ||
      parsed.variableSpendMode === "none"
        ? parsed.variableSpendMode
        : "realistic";
    return {
      horizonMonths: validHorizon,
      variableSpendMode: validMode,
      customVariableText: typeof parsed.customVariableText === "string" ? parsed.customVariableText : "",
      minReserveText: typeof parsed.minReserveText === "string" ? parsed.minReserveText : "",
      includePersonDebts: parsed.includePersonDebts !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function TimeMachineScreen({
  isOpen,
  onClose,
  accounts,
  cards,
  subscriptions,
  allTransactions,
  personDebts = [],
  expectedIncomes = [],
  onExpectedIncomesChange,
  totalAccountsBalance,
  monthlyIncome,
  isPrivacyHidden,
  onTogglePrivacy,
  inline = false,
}: TimeMachineScreenProps) {
  const [activeTab, setActiveTab] = useState<TimeMachineTab>("projection");
  const [selectedMonthIndex, setSelectedMonthIndex] = useState<number>(0);
  const [chartMetric, setChartMetric] = useState<ChartMetric>("safeToSpend");

  const [managedScenarios, setManagedScenarios] = useState<ManagedScenario[]>(() =>
    loadSavedScenarios()
  );
  const [prefs, setPrefs] = useState<SimulatorPrefs>(() => loadSavedPrefs());

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SCENARIOS_KEY, JSON.stringify(managedScenarios));
    } catch {
      // localStorage indisponível
    }
  }, [managedScenarios]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // localStorage indisponível
    }
  }, [prefs]);

  const scenariosForProjection = useMemo<WhatIfScenario[]>(
    () =>
      managedScenarios.map((item) => ({
        ...item.scenario,
        id: item.id,
        enabled: item.enabled,
      })),
    [managedScenarios]
  );

  const customVariableMonthly = useMemo(
    () => parseAmountInput(prefs.customVariableText),
    [prefs.customVariableText]
  );
  const minReserveTarget = useMemo(
    () => parseAmountInput(prefs.minReserveText),
    [prefs.minReserveText]
  );

  const baseProjectionInput = useMemo<TwelveMonthProjectionInput>(
    () => ({
      accounts,
      cards,
      subscriptions,
      allTransactions,
      personDebts,
      expectedIncomes,
      totalAccountsBalance,
      monthlyIncome,
      horizonMonths: prefs.horizonMonths,
      variableSpendMode: prefs.variableSpendMode,
      customVariableMonthly:
        prefs.variableSpendMode === "custom" ? customVariableMonthly : undefined,
      includePersonDebts: prefs.includePersonDebts,
      minReserveTarget,
      scenarios: scenariosForProjection,
    }),
    [
      accounts,
      cards,
      subscriptions,
      allTransactions,
      personDebts,
      expectedIncomes,
      totalAccountsBalance,
      monthlyIncome,
      prefs.horizonMonths,
      prefs.variableSpendMode,
      prefs.includePersonDebts,
      customVariableMonthly,
      minReserveTarget,
      scenariosForProjection,
    ]
  );

  const projection = useMemo(
    () => buildTwelveMonthProjection(baseProjectionInput),
    [baseProjectionInput]
  );

  const handleAddScenario = (scenario: WhatIfScenario) => {
    const id = `sc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setManagedScenarios((prev) => [...prev, { id, enabled: true, scenario }]);
  };

  const handleToggleScenario = (id: string) => {
    setManagedScenarios((prev) =>
      prev.map((item) => (item.id === id ? { ...item, enabled: !item.enabled } : item))
    );
  };

  const handleRemoveScenario = (id: string) => {
    setManagedScenarios((prev) => prev.filter((item) => item.id !== id));
  };

  if (inline) {
    return (
      <DesktopTimeMachineView
        activeTab={activeTab}
        onTabChange={setActiveTab}
        projection={projection}
        baseProjectionInput={baseProjectionInput}
        horizonMonths={prefs.horizonMonths}
        onHorizonChange={(horizonMonths) => {
          setPrefs((p) => ({ ...p, horizonMonths }));
          setSelectedMonthIndex((idx) => Math.min(idx, horizonMonths - 1));
        }}
        variableSpendMode={prefs.variableSpendMode}
        onVariableSpendModeChange={(variableSpendMode) =>
          setPrefs((p) => ({ ...p, variableSpendMode }))
        }
        customVariableText={prefs.customVariableText}
        onCustomVariableTextChange={(customVariableText) =>
          setPrefs((p) => ({ ...p, customVariableText }))
        }
        minReserveText={prefs.minReserveText}
        onMinReserveTextChange={(minReserveText) =>
          setPrefs((p) => ({ ...p, minReserveText }))
        }
        includePersonDebts={prefs.includePersonDebts}
        onIncludePersonDebtsChange={(includePersonDebts) =>
          setPrefs((p) => ({ ...p, includePersonDebts }))
        }
        selectedMonthIndex={selectedMonthIndex}
        onSelectMonthIndex={setSelectedMonthIndex}
        chartMetric={chartMetric}
        onChartMetricChange={setChartMetric}
        cards={cards}
        subscriptions={subscriptions}
        expectedIncomes={expectedIncomes}
        onExpectedIncomesChange={(next) => onExpectedIncomesChange?.(next)}
        managedScenarios={managedScenarios}
        onAddScenario={handleAddScenario}
        onToggleScenario={handleToggleScenario}
        onRemoveScenario={handleRemoveScenario}
        onClearScenarios={() => setManagedScenarios([])}
        isPrivacyHidden={isPrivacyHidden}
      />
    );
  }

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      inline={inline}
      ariaLabel="Simulador Financeiro"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="none"
      centerSlot={
        <span className="text-sm font-semibold text-white tracking-tight truncate">
          Simulador
        </span>
      }
      rightSlot={
        managedScenarios.length > 0 ? (
          <button
            type="button"
            onClick={() => setManagedScenarios([])}
            aria-label="Limpar simulações"
            title="Limpar simulações"
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        ) : undefined
      }
    >
      {/* Tabs */}
      <div className="px-4 sm:px-5 pb-3 shrink-0 bg-black">
        <SegmentedControl
          options={TAB_OPTIONS}
          value={activeTab}
          onChange={setActiveTab}
          variant="solid"
        />
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto no-scrollbar bg-black px-5 pb-10">
        {activeTab === "projection" && (
          <SimulatorProjectionTab
            projection={projection}
            horizonMonths={prefs.horizonMonths}
            onHorizonChange={(horizonMonths) => {
              setPrefs((p) => ({ ...p, horizonMonths }));
              setSelectedMonthIndex((idx) => Math.min(idx, horizonMonths - 1));
            }}
            variableSpendMode={prefs.variableSpendMode}
            onVariableSpendModeChange={(variableSpendMode) =>
              setPrefs((p) => ({ ...p, variableSpendMode }))
            }
            customVariableText={prefs.customVariableText}
            onCustomVariableTextChange={(customVariableText) =>
              setPrefs((p) => ({ ...p, customVariableText }))
            }
            minReserveText={prefs.minReserveText}
            onMinReserveTextChange={(minReserveText) =>
              setPrefs((p) => ({ ...p, minReserveText }))
            }
            includePersonDebts={prefs.includePersonDebts}
            onIncludePersonDebtsChange={(includePersonDebts) =>
              setPrefs((p) => ({ ...p, includePersonDebts }))
            }
            selectedMonthIndex={selectedMonthIndex}
            onSelectMonthIndex={setSelectedMonthIndex}
            chartMetric={chartMetric}
            onChartMetricChange={setChartMetric}
            isPrivacyHidden={isPrivacyHidden}
            onOpenIncomesTab={() => setActiveTab("incomes")}
            onOpenWhatIfTab={() => setActiveTab("what_if")}
          />
        )}

        {activeTab === "incomes" && (
          <SimulatorIncomesTab
            expectedIncomes={expectedIncomes}
            onIncomesChange={(next) => onExpectedIncomesChange?.(next)}
            isPrivacyHidden={isPrivacyHidden}
          />
        )}

        {activeTab === "what_if" && (
          <SimulatorWhatIfTab
            projection={projection}
            baseProjectionInput={baseProjectionInput}
            cards={cards}
            subscriptions={subscriptions}
            managedScenarios={managedScenarios}
            onAddScenario={handleAddScenario}
            onToggleScenario={handleToggleScenario}
            onRemoveScenario={handleRemoveScenario}
            isPrivacyHidden={isPrivacyHidden}
          />
        )}

        {activeTab === "best_card" && (
          <SimulatorBestCardTab cards={cards} isPrivacyHidden={isPrivacyHidden} />
        )}
      </div>
    </OverlayScreenShell>
  );
}
