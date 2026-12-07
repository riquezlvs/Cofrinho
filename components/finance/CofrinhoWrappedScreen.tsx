"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CreditCard,
  Flame,
  Hash,
  PiggyBank,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Utensils,
  Wallet,
  X,
} from "lucide-react";
import { Portal } from "@/components/ui/Portal";
import { DashboardData, ExtratoTransaction } from "@/types/finance";
import { computeMonthlyWrapped, MonthlyWrappedData } from "@/lib/wrappedAndAlerts";

export interface CofrinhoWrappedScreenProps {
  isOpen: boolean;
  onClose: () => void;
  dashboardData: DashboardData;
  allTransactions: ExtratoTransaction[];
  isPrivacyHidden: boolean;
}

const TOTAL_SLIDES = 5;

const SLIDE_META = [
  {
    badge: "Resumo do Mês",
    auroraTopLeft: "from-lime-400/35 via-emerald-500/25 to-teal-500/20",
    auroraBottomRight: "from-emerald-600/30 via-lime-500/15 to-transparent",
  },
  {
    badge: "Maiores Vilões & #Tags",
    auroraTopLeft: "from-rose-500/40 via-orange-500/25 to-amber-500/20",
    auroraBottomRight: "from-pink-600/30 via-rose-500/15 to-transparent",
  },
  {
    badge: "Sobrevivência VR/VA & Cartões",
    auroraTopLeft: "from-sky-500/35 via-indigo-500/25 to-cyan-500/20",
    auroraBottomRight: "from-blue-600/30 via-indigo-500/15 to-transparent",
  },
  {
    badge: "Cofrinho & Fluxo do Ciclo",
    auroraTopLeft: "from-purple-500/35 via-fuchsia-500/25 to-indigo-500/20",
    auroraBottomRight: "from-emerald-500/25 via-purple-600/15 to-transparent",
  },
  {
    badge: "Score Financeiro & Meta",
    auroraTopLeft: "from-[#ccff00]/35 via-lime-400/20 to-emerald-500/20",
    auroraBottomRight: "from-indigo-500/30 via-lime-500/15 to-transparent",
  },
];

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function getScoreRingColor(score: number): string {
  if (score >= 80) return "#ccff00";
  if (score >= 60) return "#52e374";
  if (score >= 40) return "#f59e0b";
  return "#f2545b";
}

export function CofrinhoWrappedScreen({
  isOpen,
  onClose,
  dashboardData,
  allTransactions,
  isPrivacyHidden,
}: CofrinhoWrappedScreenProps) {
  const [currentSlide, setCurrentSlide] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const wrapped: MonthlyWrappedData = useMemo(
    () => computeMonthlyWrapped(dashboardData, allTransactions),
    [dashboardData, allTransactions]
  );

  const handleClose = useCallback(() => {
    setCurrentSlide(0);
    onClose();
  }, [onClose]);

  const goNext = useCallback(() => {
    setCurrentSlide((prev) => (prev < TOTAL_SLIDES - 1 ? prev + 1 : prev));
  }, []);

  const goPrev = useCallback(() => {
    setCurrentSlide((prev) => (prev > 0 ? prev - 1 : prev));
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [isOpen, handleClose, goNext, goPrev]);

  if (!isOpen) return null;

  const blurClass = isPrivacyHidden ? "balance-blur" : "";
  const activeMeta = SLIDE_META[currentSlide] || SLIDE_META[0];

  const handleContainerTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, [data-no-story-tap='true']")) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relativeX = e.clientX - rect.left;
    if (relativeX < rect.width * 0.35) {
      goPrev();
    } else {
      if (currentSlide === TOTAL_SLIDES - 1) {
        handleClose();
      } else {
        goNext();
      }
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    touchStartY.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const endY = e.changedTouches[0]?.clientY ?? touchStartY.current;
    const dx = endX - touchStartX.current;
    const dy = endY - touchStartY.current;

    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) {
        goNext();
      } else {
        goPrev();
      }
    }

    touchStartX.current = null;
    touchStartY.current = null;
  };

  const spentDown = wrapped.spentDiffAmount <= 0;
  const maxMonthCompare = Math.max(wrapped.currentMonthSpent, wrapped.previousMonthSpent, 1);

  const scoreValue = wrapped.score.score;
  const ringRadius = 52;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (scoreValue / 100) * ringCircumference;
  const scoreRingColor = getScoreRingColor(scoreValue);

  const totalFlow = Math.max(1, wrapped.monthlyIncome + wrapped.currentMonthSpent);
  const incomePct = Math.round((wrapped.monthlyIncome / totalFlow) * 100);
  const expensePct = Math.max(0, 100 - incomePct);

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[115] bg-black flex justify-center items-center animate-in fade-in duration-200 select-none"
        role="dialog"
        aria-modal="true"
        aria-label="Cofrinho Wrapped Mensal"
      >
        <div
          onClick={handleContainerTap}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative w-full h-full sm:max-w-[460px] sm:h-[calc(100vh-2.5rem)] sm:rounded-[40px] sm:border sm:border-white/15 bg-black text-white flex flex-col overflow-hidden shadow-2xl"
        >
          {/* Dynamic Aurora Glow */}
          <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
            <div
              className={`absolute -top-[120px] -left-[90px] w-[340px] h-[340px] bg-gradient-to-br ${activeMeta.auroraTopLeft} rounded-full blur-[95px] transition-all duration-700`}
            />
            <div
              className={`absolute -bottom-[100px] -right-[80px] w-[320px] h-[320px] bg-gradient-to-tl ${activeMeta.auroraBottomRight} rounded-full blur-[95px] transition-all duration-700`}
            />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[260px] h-[260px] bg-[#ccff00]/[0.04] rounded-full blur-[90px]" />
          </div>

          {/* Top Stories Header + Segmented Progress Bars */}
          <div className="relative z-20 px-4 sm:px-5 pt-4 pb-2 shrink-0">
            <div className="grid grid-cols-5 gap-1.5 mb-3.5" role="tablist" aria-label="Slides do Wrapped">
              {Array.from({ length: TOTAL_SLIDES }).map((_, idx) => {
                const isCompleted = idx < currentSlide;
                const isActive = idx === currentSlide;
                return (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Slide ${idx + 1} de ${TOTAL_SLIDES}`}
                    onClick={() => setCurrentSlide(idx)}
                    className="h-1.5 rounded-full overflow-hidden bg-white/20 cursor-pointer transition-all"
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isActive
                          ? "w-full bg-[#ccff00] shadow-[0_0_10px_rgba(204,255,0,0.7)]"
                          : isCompleted
                          ? "w-full bg-white/85"
                          : "w-0 bg-transparent"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full liquid-glass-pill">
                <Sparkles className="w-3.5 h-3.5 text-[#ccff00]" />
                <span className="text-[11px] font-bold tracking-wide text-white uppercase">
                  Wrapped • {wrapped.monthShort}/{String(wrapped.year).slice(-2)}
                </span>
              </div>

              <button
                type="button"
                onClick={handleClose}
                aria-label="Fechar Cofrinho Wrapped"
                className="w-9 h-9 rounded-full liquid-glass-btn flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Slide Content */}
          <div className="relative z-10 flex-1 flex flex-col justify-between px-5 pt-2 pb-5 overflow-y-auto no-scrollbar">
            {/* SLIDE 1: Resumo do Mês & Comparativo de Economia */}
            {currentSlide === 0 && (
              <div className="space-y-4 my-auto py-2 animate-in fade-in duration-300">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-widest text-[#ccff00]">
                    01 • {activeMeta.badge}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white mt-1 leading-tight">
                    Seu mês de {wrapped.monthName} em números
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    {wrapped.transactionCount > 0
                      ? `${wrapped.transactionCount} despesas registradas até aqui.`
                      : "Consolidado do seu ciclo financeiro atual."}
                  </p>
                </div>

                <div className="liquid-glass-card rounded-[28px] p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-zinc-400 font-medium">Total gasto no mês</p>
                      <p className={`text-3xl sm:text-4xl font-black tracking-tight text-white mt-1 ${blurClass}`}>
                        {formatBRL(wrapped.currentMonthSpent)}
                      </p>
                    </div>
                    <div
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                        spentDown
                          ? "bg-emerald-500/15 text-[#52e374] border border-emerald-400/30"
                          : "bg-rose-500/15 text-[#f2545b] border border-rose-400/30"
                      }`}
                    >
                      {spentDown ? (
                        <TrendingDown className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingUp className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {wrapped.previousMonthSpent > 0
                          ? `${wrapped.spentDiffPercent > 0 ? "+" : ""}${wrapped.spentDiffPercent}%`
                          : "Base atual"}
                      </span>
                    </div>
                  </div>

                  {/* Comparativo mês atual vs anterior */}
                  <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-zinc-300 font-medium">{wrapped.monthName}</span>
                        <span className={`font-bold text-white ${blurClass}`}>
                          {formatBRL(wrapped.currentMonthSpent)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#ccff00] transition-all duration-500"
                          style={{
                            width: `${Math.max(8, Math.round((wrapped.currentMonthSpent / maxMonthCompare) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-zinc-400">{wrapped.previousMonthName}</span>
                        <span className={`font-semibold text-zinc-300 ${blurClass}`}>
                          {formatBRL(wrapped.previousMonthSpent)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-zinc-400/70 transition-all duration-500"
                          style={{
                            width: `${wrapped.previousMonthSpent > 0 ? Math.max(8, Math.round((wrapped.previousMonthSpent / maxMonthCompare) * 100)) : 0}%`,
                          }}
                        />
                      </div>
                    </div>

                    <p className="text-xs text-zinc-400 pt-1">
                      {wrapped.previousMonthSpent > 0 ? (
                        <>
                          Diferença de{" "}
                          <span className={`font-bold text-white ${blurClass}`}>
                            {wrapped.spentDiffAmount > 0 ? "+" : ""}
                            {formatBRL(wrapped.spentDiffAmount)}
                          </span>{" "}
                          frente a {wrapped.previousMonthName.toLowerCase()}.
                        </>
                      ) : (
                        `Média diária atual de ${formatBRL(wrapped.dailyAverageSpent)}/dia.`
                      )}
                    </p>
                  </div>
                </div>

                {/* Card de Economia */}
                <div className="liquid-glass-card rounded-[28px] p-5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-zinc-400 font-medium">Resultado / Economia do Mês</p>
                    <p
                      className={`text-2xl font-black mt-1 ${
                        wrapped.totalSaved >= 0 ? "text-[#ccff00]" : "text-[#f2545b]"
                      } ${blurClass}`}
                    >
                      {wrapped.totalSaved >= 0 ? "+" : ""}
                      {formatBRL(wrapped.totalSaved)}
                    </p>
                    <p className="text-xs text-zinc-400 mt-1">
                      Taxa de economia:{" "}
                      <span className="font-bold text-white">{wrapped.savingsRate}%</span> da renda
                    </p>
                  </div>
                  <div className="w-12 h-12 rounded-2xl bg-[#ccff00]/15 border border-[#ccff00]/30 flex items-center justify-center shrink-0">
                    <Wallet className="w-6 h-6 text-[#ccff00]" />
                  </div>
                </div>
              </div>
            )}

            {/* SLIDE 2: Maiores Vilões & #Tags */}
            {currentSlide === 1 && (
              <div className="space-y-4 my-auto py-2 animate-in fade-in duration-300">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-widest text-rose-400">
                    02 • {activeMeta.badge}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white mt-1 leading-tight">
                    Onde seu dinheiro mais escapou
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Top 3 estabelecimentos vilões e #tags dominantes de {wrapped.monthName}.
                  </p>
                </div>

                <div className="liquid-glass-card rounded-[28px] p-5 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Flame className="w-4 h-4 text-rose-400" />
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                        Pódio dos Vilões
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-400">% do mês</span>
                  </div>

                  {wrapped.topVillains.length > 0 ? (
                    <div className="space-y-3">
                      {wrapped.topVillains.map((villain, idx) => (
                        <div
                          key={`${villain.name}-${idx}`}
                          className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                                  idx === 0
                                    ? "bg-[#ccff00] text-black"
                                    : "bg-white/10 text-white"
                                }`}
                              >
                                #{idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-white truncate">
                                  {villain.name}
                                </p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {villain.categoryName} • {villain.count}{" "}
                                  {villain.count === 1 ? "vez" : "vezes"}
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <p className={`text-sm font-black text-white ${blurClass}`}>
                                {formatBRL(villain.amount)}
                              </p>
                              <p className="text-[11px] text-zinc-400">{villain.sharePercent}%</p>
                            </div>
                          </div>

                          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{
                                width: `${Math.max(8, villain.sharePercent)}%`,
                                backgroundColor: idx === 0 ? "#ccff00" : villain.categoryColor || "#fb7185",
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400 py-4 text-center">
                      Nenhum gasto relevante registrado neste mês ainda.
                    </p>
                  )}
                </div>

                <div className="liquid-glass-card rounded-[28px] p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Hash className="w-4 h-4 text-[#ccff00]" />
                    <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                      #Tags em destaque
                    </span>
                  </div>

                  {wrapped.topTags.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {wrapped.topTags.map((tg) => (
                        <div
                          key={tg.tag}
                          className="px-3 py-2 rounded-2xl liquid-glass-pill flex items-center gap-2"
                        >
                          <span className="text-xs font-bold text-[#ccff00]">{tg.tag}</span>
                          <span className={`text-xs font-semibold text-white ${blurClass}`}>
                            {formatBRL(tg.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400">
                      Adicione #tags nas descrições das transações para rastrear hábitos específicos.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* SLIDE 3: Sobrevivência VR/VA & Cartões */}
            {currentSlide === 2 && (
              <div className="space-y-4 my-auto py-2 animate-in fade-in duration-300">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-widest text-sky-400">
                    03 • {activeMeta.badge}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white mt-1 leading-tight">
                    Fôlego do mês & Limites
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Eficiência do seu VR/VA por dia útil e pressão nos cartões de crédito.
                  </p>
                </div>

                {/* VR/VA Card */}
                <div className="liquid-glass-card rounded-[28px] p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
                        <Utensils className="w-5 h-5 text-sky-300" />
                      </div>
                      <div>
                        <p className="text-xs text-zinc-400">Eficiência VR / VA</p>
                        <p className="text-sm font-bold text-white">{wrapped.vrVa.statusLabel}</p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full liquid-glass-pill text-[11px] font-semibold text-zinc-200">
                      {wrapped.vrVa.remainingBusinessDays} dias úteis
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                      <p className="text-[11px] text-zinc-400">Disponível / dia útil</p>
                      <p className={`text-xl font-black text-[#ccff00] mt-0.5 ${blurClass}`}>
                        {formatBRL(wrapped.vrVa.dailyAllowance)}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                      <p className="text-[11px] text-zinc-400">Saldo VR/VA atual</p>
                      <p className={`text-xl font-black text-white mt-0.5 ${blurClass}`}>
                        {formatBRL(wrapped.vrVa.balance)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Cartões de Crédito */}
                <div className="liquid-glass-card rounded-[28px] p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center">
                        <CreditCard className="w-5 h-5 text-indigo-300" />
                      </div>
                      <div>
                        <p className="text-xs text-zinc-400">Uso de Cartão de Crédito</p>
                        <p className="text-sm font-bold text-white">
                          {wrapped.creditUsage.utilizationPercent}% do limite comprometido
                        </p>
                      </div>
                    </div>
                    {wrapped.creditUsage.nextClosingDays !== null && (
                      <span className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-semibold text-zinc-200">
                        Fecha em {wrapped.creditUsage.nextClosingDays}d
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="text-zinc-400">Faturas em aberto</span>
                      <span className={`font-bold text-white ${blurClass}`}>
                        {formatBRL(wrapped.creditUsage.totalInvoices)} /{" "}
                        {formatBRL(wrapped.creditUsage.totalLimit)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          wrapped.creditUsage.utilizationPercent >= 75
                            ? "bg-[#f2545b]"
                            : wrapped.creditUsage.utilizationPercent >= 45
                            ? "bg-amber-400"
                            : "bg-[#ccff00]"
                        }`}
                        style={{
                          width: `${Math.max(4, wrapped.creditUsage.utilizationPercent)}%`,
                        }}
                      />
                    </div>
                  </div>

                  {wrapped.creditUsage.highestCardName && (
                    <p className="text-xs text-zinc-400">
                      Maior concentração no cartão{" "}
                      <span className="font-semibold text-white">
                        {wrapped.creditUsage.highestCardName}
                      </span>{" "}
                      ({wrapped.creditUsage.highestCardPercent}% usado).
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* SLIDE 4: Cofrinho & Fluxo do Ciclo */}
            {currentSlide === 3 && (
              <div className="space-y-4 my-auto py-2 animate-in fade-in duration-300">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-widest text-purple-400">
                    04 • {activeMeta.badge}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white mt-1 leading-tight">
                    Reservas & Fluxo do Ciclo
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Equilíbrio entre entradas, gastos fixos/variáveis e seu Cofrinho.
                  </p>
                </div>

                {/* Cofrinho + Safe to Spend */}
                <div className="liquid-glass-card rounded-[28px] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-zinc-400">Saldo em Cofrinho / Reservas</p>
                      <p className={`text-3xl font-black text-[#ccff00] mt-1 ${blurClass}`}>
                        {formatBRL(wrapped.cofrinhoBalance)}
                      </p>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-[#ccff00]/15 border border-[#ccff00]/30 flex items-center justify-center">
                      <PiggyBank className="w-6 h-6 text-[#ccff00]" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.08]">
                    <div>
                      <p className="text-[11px] text-zinc-400">Saldo total em contas</p>
                      <p className={`text-base font-bold text-white mt-0.5 ${blurClass}`}>
                        {formatBRL(wrapped.totalAccountsBalance)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-zinc-400">Livre p/ gastar</p>
                      <p className={`text-base font-bold text-[#52e374] mt-0.5 ${blurClass}`}>
                        {formatBRL(wrapped.safeToSpendAmount)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Fluxo Entradas vs Saídas */}
                <div className="liquid-glass-card rounded-[28px] p-5 space-y-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                    Fluxo Entradas × Saídas
                  </p>

                  <div className="h-3 rounded-full bg-white/10 overflow-hidden flex">
                    <div
                      className="h-full bg-[#52e374] transition-all duration-500"
                      style={{ width: `${incomePct}%` }}
                    />
                    <div
                      className="h-full bg-[#f2545b] transition-all duration-500"
                      style={{ width: `${expensePct}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                      <p className="text-[11px] text-zinc-400">Entradas</p>
                      <p className={`text-base font-black text-[#52e374] mt-0.5 ${blurClass}`}>
                        {formatBRL(wrapped.monthlyIncome)}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/[0.08]">
                      <p className="text-[11px] text-zinc-400">Saídas</p>
                      <p className={`text-base font-black text-[#f2545b] mt-0.5 ${blurClass}`}>
                        {formatBRL(wrapped.currentMonthSpent)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-zinc-400 pt-1">
                    <span>
                      Fixos:{" "}
                      <strong className={`text-zinc-200 ${blurClass}`}>
                        {formatBRL(wrapped.fixedExpenses)}
                      </strong>
                    </span>
                    <span>
                      Variáveis:{" "}
                      <strong className={`text-zinc-200 ${blurClass}`}>
                        {formatBRL(wrapped.variableExpenses)}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* SLIDE 5: Score Financeiro & Meta do Próximo Mês */}
            {currentSlide === 4 && (
              <div className="space-y-4 my-auto py-2 animate-in fade-in duration-300">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-widest text-[#ccff00]">
                    05 • {activeMeta.badge}
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white mt-1 leading-tight">
                    Seu Score Cofrinho
                  </h2>
                </div>

                {/* Gauge de Score */}
                <div className="liquid-glass-card rounded-[28px] p-5 flex items-center gap-4">
                  <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
                    <svg className="w-28 h-28 -rotate-90" viewBox="0 0 120 120">
                      <circle
                        cx="60"
                        cy="60"
                        r={ringRadius}
                        fill="none"
                        stroke="rgba(255,255,255,0.1)"
                        strokeWidth="10"
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r={ringRadius}
                        fill="none"
                        stroke={scoreRingColor}
                        strokeWidth="10"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                        className="transition-all duration-700"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-3xl font-black text-white leading-none">
                        {scoreValue}
                      </span>
                      <span className="text-[10px] text-zinc-400 font-semibold mt-0.5">
                        / 100
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 space-y-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ccff00]/15 border border-[#ccff00]/30 text-xs font-bold text-[#ccff00]">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {wrapped.score.tier}
                    </span>

                    <div className="grid grid-cols-2 gap-1.5">
                      {wrapped.score.pillars.map((pillar) => (
                        <div
                          key={pillar.label}
                          className="text-[11px] text-zinc-300 flex items-center justify-between bg-white/[0.04] px-2 py-1 rounded-lg"
                        >
                          <span className="text-zinc-400">{pillar.label}</span>
                          <span className="font-bold text-white">
                            {pillar.score}/{pillar.maxScore}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Recomendação Personalizada */}
                <div className="liquid-glass-card rounded-[28px] p-4 space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                    Recomendação Personalizada
                  </p>
                  <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                    {wrapped.score.recommendation}
                  </p>
                </div>

                {/* Meta do Próximo Mês */}
                <div className="liquid-glass-card rounded-[28px] p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-[#ccff00]/15 border border-[#ccff00]/30 flex items-center justify-center shrink-0">
                      <Target className="w-5 h-5 text-[#ccff00]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-zinc-400">Meta sugerida para o próximo mês</p>
                      <p className={`text-sm font-black text-white truncate ${blurClass}`}>
                        Teto {formatBRL(wrapped.score.nextMonthSpendingGoal)} • Poupar{" "}
                        {formatBRL(wrapped.score.nextMonthSavingsGoal)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Bottom Controls */}
            <div className="pt-3 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={goPrev}
                disabled={currentSlide === 0}
                className={`px-4 py-2.5 rounded-full liquid-glass-btn text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  currentSlide === 0 ? "opacity-35 pointer-events-none" : "text-white"
                }`}
              >
                <ArrowLeft className="w-4 h-4" />
                Anterior
              </button>

              <span className="text-[11px] font-semibold text-zinc-400">
                {currentSlide + 1} / {TOTAL_SLIDES}
              </span>

              {currentSlide < TOTAL_SLIDES - 1 ? (
                <button
                  type="button"
                  onClick={goNext}
                  className="px-4 py-2.5 rounded-full liquid-glass-btn-accent text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  Próximo
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-5 py-2.5 rounded-full liquid-glass-btn-accent text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  Concluir
                  <Sparkles className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
