"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { CreditCardSummary, SubscriptionSummary } from "@/types/finance";
import { Portal } from "@/components/ui/Portal";
import {
  TwelveMonthProjectionInput,
  TwelveMonthProjectionResult,
  WhatIfScenario,
  evaluatePurchaseAffordability,
} from "@/lib/timeMachine";

export interface ManagedScenario {
  id: string;
  enabled: boolean;
  scenario: WhatIfScenario;
}

type ScenarioType = WhatIfScenario["type"];

interface SimulatorWhatIfTabProps {
  projection: TwelveMonthProjectionResult;
  baseProjectionInput: TwelveMonthProjectionInput;
  cards: CreditCardSummary[];
  subscriptions: SubscriptionSummary;
  managedScenarios: ManagedScenario[];
  onAddScenario: (scenario: WhatIfScenario) => void;
  onToggleScenario: (id: string) => void;
  onRemoveScenario: (id: string) => void;
  isPrivacyHidden: boolean;
}

const SCENARIO_TABS: { value: ScenarioType; label: string; presetLabel: string }[] = [
  { value: "new_installment_purchase", label: "Parcelar", presetLabel: "Parcelar compra" },
  { value: "cancel_subscription", label: "Cancelar", presetLabel: "Cancelar assinatura" },
  { value: "extra_income", label: "Extra", presetLabel: "Renda extra" },
  { value: "monthly_cut", label: "Corte", presetLabel: "Corte mensal" },
];

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseAmountInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", ".");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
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

export function SimulatorWhatIfTab({
  projection,
  baseProjectionInput,
  cards,
  subscriptions,
  managedScenarios,
  onAddScenario,
  onToggleScenario,
  onRemoveScenario,
  isPrivacyHidden,
}: SimulatorWhatIfTabProps) {
  // Verificador rápido "Cabe no bolso hoje?"
  const [probeTitle, setProbeTitle] = useState("");
  const [probeAmount, setProbeAmount] = useState("");
  const [probeInstallments, setProbeInstallments] = useState("1");

  // Modal full-screen "Novo cenário E se..." (igual Nova Transação)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [scenarioType, setScenarioType] = useState<ScenarioType>("new_installment_purchase");
  const [centsAmount, setCentsAmount] = useState<number>(0);
  const [formTitle, setFormTitle] = useState("");
  const [formInstallments, setFormInstallments] = useState("6");
  const [formStartOffset, setFormStartOffset] = useState("0");
  const [formRecurring, setFormRecurring] = useState(true);

  const parsedProbeAmount = parseAmountInput(probeAmount);
  const parsedProbeInst = Math.max(1, Math.min(36, parseInt(probeInstallments, 10) || 1));

  const affordability = useMemo(() => {
    if (parsedProbeAmount <= 0) return null;
    return evaluatePurchaseAffordability({
      totalAmount: parsedProbeAmount,
      installments: parsedProbeInst,
      startMonthOffset: 0,
      baseInput: baseProjectionInput,
      cards,
    });
  }, [parsedProbeAmount, parsedProbeInst, baseProjectionInput, cards]);

  const formattedInputAmount = useMemo(() => {
    return `R$ ${(centsAmount / 100).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }, [centsAmount]);

  const handleAmountInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    const num = parseInt(digits || "0", 10);
    if (!isNaN(num) && num <= 999999999) {
      setCentsAmount(num);
    }
  };

  const openNewScenarioModal = (type: ScenarioType = "new_installment_purchase") => {
    setScenarioType(type);
    setCentsAmount(0);
    setFormTitle("");
    setFormInstallments("6");
    setFormStartOffset("0");
    setFormRecurring(true);
    setIsModalOpen(true);
  };

  const handleAddProbeToSimulation = () => {
    if (parsedProbeAmount <= 0) return;
    onAddScenario({
      type: "new_installment_purchase",
      title: probeTitle.trim() || "Compra simulada",
      totalAmount: parsedProbeAmount,
      installments: parsedProbeInst,
      startMonthOffset: 0,
    });
    setProbeTitle("");
    setProbeAmount("");
    setProbeInstallments("1");
  };

  const canSubmitScenario = centsAmount > 0;

  const handleSaveScenario = () => {
    if (!canSubmitScenario) return;
    const parsedAmount = Number((centsAmount / 100).toFixed(2));
    const startOffset = Math.max(
      0,
      Math.min(projection.months.length - 1, parseInt(formStartOffset, 10) || 0)
    );

    if (scenarioType === "new_installment_purchase") {
      const inst = Math.max(1, Math.min(36, parseInt(formInstallments, 10) || 6));
      onAddScenario({
        type: "new_installment_purchase",
        title: formTitle.trim() || "Nova compra parcelada",
        totalAmount: parsedAmount,
        installments: inst,
        startMonthOffset: startOffset,
      });
    } else if (scenarioType === "cancel_subscription") {
      onAddScenario({
        type: "cancel_subscription",
        title: formTitle.trim() || "Assinatura",
        monthlyAmount: parsedAmount,
      });
    } else if (scenarioType === "extra_income") {
      onAddScenario({
        type: "extra_income",
        title: formTitle.trim() || "Renda extra simulada",
        amount: parsedAmount,
        monthlyRecurring: formRecurring,
        startMonthOffset: startOffset,
      });
    } else {
      onAddScenario({
        type: "monthly_cut",
        title: formTitle.trim() || "Corte mensal",
        monthlyAmount: parsedAmount,
      });
    }

    setIsModalOpen(false);
  };

  const verdictStyles = affordability
    ? affordability.verdict === "comfortable"
      ? { text: "text-emerald-400", Icon: CheckCircle2 }
      : affordability.verdict === "caution"
      ? { text: "text-sky-400", Icon: Sparkles }
      : affordability.verdict === "tight"
      ? { text: "text-amber-400", Icon: AlertTriangle }
      : { text: "text-rose-400", Icon: ShieldAlert }
    : null;

  return (
    <div className="flex flex-col divide-y divide-zinc-900">
      {/* BLOCO 1: CALCULADORA DIÁRIA "CABE NO BOLSO HOJE?" */}
      <div className="py-4 flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-bold text-white">Cabe no bolso hoje?</h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Teste uma compra em segundos antes de passar o cartão.
          </p>
        </div>

        <div className="grid grid-cols-12 gap-2">
          <input
            type="text"
            value={probeTitle}
            onChange={(e) => setProbeTitle(e.target.value)}
            placeholder="O que quer comprar? (opcional)"
            className="col-span-12 h-10 px-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
          />
          <div className="col-span-7 relative">
            <span className="absolute left-3 top-2.5 text-xs font-semibold text-zinc-500">R$</span>
            <input
              type="text"
              inputMode="decimal"
              value={probeAmount}
              onChange={(e) => setProbeAmount(e.target.value)}
              placeholder="Valor total"
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-bold text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600"
            />
          </div>
          <select
            value={probeInstallments}
            onChange={(e) => setProbeInstallments(e.target.value)}
            className="col-span-5 h-10 px-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-bold text-white focus:outline-none focus:border-zinc-600"
          >
            <option value="1">À vista (1x)</option>
            {[2, 3, 4, 5, 6, 8, 10, 12, 18].map((n) => (
              <option key={n} value={n}>
                {n}x
              </option>
            ))}
          </select>
        </div>

        {affordability && verdictStyles && (
          <div className="pt-2 border-t border-zinc-900 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className={`flex items-center gap-1.5 text-xs font-bold ${verdictStyles.text}`}>
                <verdictStyles.Icon className="w-4 h-4 shrink-0" />
                <span>{affordability.label}</span>
              </div>
              <span className="text-xs font-bold text-white tabular-nums">
                {parsedProbeInst}x de R$ {formatCurrency(affordability.parcelAmount)}
              </span>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">{affordability.explanation}</p>

            {affordability.recommendedCard && (
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <CreditCard className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span className="truncate">
                  {affordability.recommendedCard.fitsPurchase
                    ? `Melhor cartão: ${affordability.recommendedCard.cardName} (${affordability.recommendedCard.daysUntilDue}d até vencer)`
                    : "Atenção: nenhum cartão tem limite livre suficiente para este valor."}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleAddProbeToSimulation}
              className="mt-1 w-full h-10 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black font-bold text-xs transition-colors cursor-pointer"
            >
              Adicionar à simulação ativa
            </button>
          </div>
        )}
      </div>

      {/* BLOCO 2: CENÁRIOS "E SE..." */}
      <div className="py-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Cenários &quot;E se...&quot;</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Combine hipóteses para ver o impacto na projeção.
            </p>
          </div>

          <button
            type="button"
            onClick={() => openNewScenarioModal("new_installment_purchase")}
            className="px-4 py-2 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Novo cenário</span>
          </button>
        </div>

        {/* Atalhos rápidos por tipo */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
          {SCENARIO_TABS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => openNewScenarioModal(opt.value)}
              className="px-3 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[11px] font-semibold text-zinc-200 shrink-0 cursor-pointer transition-colors"
            >
              + {opt.presetLabel}
            </button>
          ))}
        </div>
      </div>

      {/* BLOCO 3: CENÁRIOS SALVOS */}
      {managedScenarios.length === 0 ? (
        <div className="py-10 text-center flex flex-col items-center gap-2">
          <Sparkles className="w-5 h-5 text-zinc-600" />
          <p className="text-sm font-semibold text-white">Nenhum cenário ativo</p>
          <p className="text-xs text-zinc-500 max-w-[260px]">
            Simule uma compra parcelada, cancelamento de assinatura, renda extra ou corte mensal.
          </p>
        </div>
      ) : (
        <div className="py-4 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Cenários salvos ({projection.activeScenarioCount} ativos)
            </span>
            <span
              className={`text-xs font-bold tabular-nums ${
                projection.totalTwelveMonthDelta >= 0 ? "text-emerald-400" : "text-rose-400"
              } ${isPrivacyHidden ? "balance-blur" : ""}`}
            >
              Impacto {projection.horizonMonths}m:{" "}
              {projection.totalTwelveMonthDelta >= 0 ? "+" : "-"}R${" "}
              {formatCurrency(Math.abs(projection.totalTwelveMonthDelta))}
            </span>
          </div>

          <ul className="divide-y divide-zinc-900">
            {managedScenarios.map((item) => {
              const chip = describeScenarioChip(item.scenario);
              return (
                <li
                  key={item.id}
                  className={`py-3 flex items-center justify-between gap-2 transition-opacity ${
                    item.enabled ? "opacity-100" : "opacity-45"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{chip.title}</p>
                    <p
                      className={`text-[11px] font-medium ${
                        chip.tone === "positive" ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {chip.subtitle}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleScenario(item.id)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border cursor-pointer ${
                        item.enabled
                          ? "bg-zinc-900 border-white/15 text-zinc-200"
                          : "bg-zinc-950 border-zinc-800 text-zinc-500"
                      }`}
                    >
                      {item.enabled ? "Ativo" : "Pausado"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveScenario(item.id)}
                      aria-label="Remover cenário"
                      className="w-7 h-7 rounded-full bg-zinc-900 hover:bg-rose-950 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* TELA DE NOVO CENÁRIO "E SE..." (Idêntica à tela de Nova Transação) */}
      {isModalOpen && (
        <Portal>
          <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex justify-center overflow-hidden select-none">
            <div className="w-full max-w-full sm:max-w-[460px] h-[100dvh] max-h-[100dvh] bg-black text-white flex flex-col animate-in slide-in-from-bottom duration-300 overflow-hidden sm:border-x sm:border-white/10 sm:shadow-2xl relative">
              {/* Header fixo */}
              <div className="shrink-0 px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08] relative flex items-center justify-center bg-black z-10">
                <h2 className="text-base sm:text-[17px] font-bold text-white tracking-tight">
                  Novo cenário
                </h2>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  aria-label="Fechar"
                  className="absolute right-5 sm:right-6 w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Corpo do formulário */}
              <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 flex flex-col gap-4 no-scrollbar">
                {/* Segmented Pill: Parcelar | Cancelar | Extra | Corte */}
                <div className="w-full bg-[#141418] p-1 rounded-full flex items-center border border-white/[0.08]">
                  {SCENARIO_TABS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setScenarioType(opt.value)}
                      className={`flex-1 py-2.5 rounded-full text-xs font-semibold flex items-center justify-center transition-all cursor-pointer ${
                        scenarioType === opt.value
                          ? "bg-[#25252c] text-white shadow-md border border-white/10"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Valor Grande: R$ 0,00 */}
                <div className="py-2">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formattedInputAmount}
                      onChange={handleAmountInputChange}
                      placeholder="R$ 0,00"
                      autoFocus
                      className="w-full text-4xl sm:text-[46px] font-black text-white bg-transparent tracking-tight focus:outline-none font-mono py-1 select-all"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-1">
                    {scenarioType === "new_installment_purchase"
                      ? "Valor total da compra"
                      : scenarioType === "extra_income"
                      ? formRecurring
                        ? "Valor recebido por mês"
                        : "Valor recebido uma vez"
                      : "Valor economizado por mês"}
                  </p>
                  <div className="w-full border-b border-white/[0.08] mt-3" />
                </div>

                {/* Atalhos de assinaturas reais quando Cancelar */}
                {scenarioType === "cancel_subscription" &&
                  subscriptions.items &&
                  subscriptions.items.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {subscriptions.items.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => {
                            setFormTitle(sub.name);
                            setCentsAmount(Math.round(Number(sub.amount || 0) * 100));
                          }}
                          className="px-3 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[11px] font-semibold text-zinc-200 shrink-0 cursor-pointer transition-colors"
                        >
                          {sub.name} (R$ {formatCurrency(sub.amount)})
                        </button>
                      ))}
                    </div>
                  )}

                {/* Linhas de Campos (igual Nova Transação) */}
                <div className="flex flex-col divide-y divide-white/[0.06] text-sm">
                  {/* Descrição */}
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Descrição</span>
                    <input
                      type="text"
                      value={formTitle}
                      onChange={(e) => setFormTitle(e.target.value)}
                      placeholder={
                        scenarioType === "new_installment_purchase"
                          ? "Ex: Geladeira, Viagem..."
                          : scenarioType === "cancel_subscription"
                          ? "Nome da assinatura"
                          : scenarioType === "extra_income"
                          ? "Ex: Projeto extra, Venda..."
                          : "Ex: Reduzir delivery / Uber"
                      }
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>

                  {/* Parcelas (quando Parcelar) */}
                  {scenarioType === "new_installment_purchase" && (
                    <div className="py-3.5 flex items-center justify-between gap-4 relative">
                      <span className="text-zinc-400 font-normal shrink-0">Parcelamento</span>
                      <div className="flex items-center gap-1.5 text-zinc-200 relative">
                        <select
                          value={formInstallments}
                          onChange={(e) => setFormInstallments(e.target.value)}
                          className="appearance-none bg-transparent text-right font-medium pr-5 focus:outline-none cursor-pointer text-white"
                        >
                          {[1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24].map((n) => {
                            const parcelText =
                              centsAmount > 0
                                ? ` de R$ ${formatCurrency(centsAmount / 100 / n)}`
                                : "";
                            return (
                              <option key={n} value={n} className="bg-[#1c1c22]">
                                {n === 1 ? "À vista (1x)" : `${n}x${parcelText}`}
                              </option>
                            );
                          })}
                        </select>
                        <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-0" />
                      </div>
                    </div>
                  )}

                  {/* Frequência (quando Extra) */}
                  {scenarioType === "extra_income" && (
                    <div className="py-3.5 flex items-center justify-between gap-4 relative">
                      <span className="text-zinc-400 font-normal shrink-0">Frequência</span>
                      <div className="flex items-center gap-1.5 text-zinc-200 relative">
                        <select
                          value={formRecurring ? "monthly" : "once"}
                          onChange={(e) => setFormRecurring(e.target.value === "monthly")}
                          className="appearance-none bg-transparent text-right font-medium pr-5 focus:outline-none cursor-pointer text-white"
                        >
                          <option value="monthly" className="bg-[#1c1c22]">
                            Todo mês
                          </option>
                          <option value="once" className="bg-[#1c1c22]">
                            Apenas 1 vez
                          </option>
                        </select>
                        <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-0" />
                      </div>
                    </div>
                  )}

                  {/* Começar em (quando Parcelar ou Extra) */}
                  {(scenarioType === "new_installment_purchase" ||
                    scenarioType === "extra_income") && (
                    <div className="py-3.5 flex items-center justify-between gap-4 relative">
                      <span className="text-zinc-400 font-normal shrink-0">Começar em</span>
                      <div className="flex items-center gap-1.5 text-zinc-200 relative">
                        <select
                          value={formStartOffset}
                          onChange={(e) => setFormStartOffset(e.target.value)}
                          className="appearance-none bg-transparent text-right font-medium pr-5 focus:outline-none cursor-pointer text-white"
                        >
                          {projection.months.map((m) => (
                            <option key={m.monthKey} value={m.monthIndex} className="bg-[#1c1c22]">
                              {m.fullLabel}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-0" />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Botão inferior fixo */}
              <div className="shrink-0 p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black border-t border-white/[0.08] z-20 shadow-[0_-8px_20px_rgba(0,0,0,0.8)]">
                <button
                  type="button"
                  onClick={handleSaveScenario}
                  disabled={!canSubmitScenario}
                  className={`w-full py-4 rounded-full font-bold text-base transition-all active:scale-[0.98] flex items-center justify-center gap-2 ${
                    canSubmitScenario
                      ? "bg-[#ccff00] hover:bg-[#b8e600] text-black cursor-pointer shadow-xl"
                      : "bg-[#27272a] text-zinc-500 cursor-not-allowed"
                  }`}
                >
                  <span>Adicionar cenário</span>
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
