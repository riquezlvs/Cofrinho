"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ExtratoTransaction } from "@/types/finance";
import { TransactionIcon } from "@/components/finance/TransactionIcon";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { DesktopChartTooltip } from "@/components/finance/desktop/DesktopChartCard";
import { formatCompactBRL } from "@/lib/desktopAnalytics";

interface MonthlySpendingDetailsScreenProps {
  isOpen: boolean;
  onClose: () => void;
  allTransactions?: ExtratoTransaction[];
  fallbackTotalSpent?: number;
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  onOpenCategorySpending?: () => void;
}

type PeriodKey = "1s" | "1m" | "6m" | "1a";

const MONTH_SHORTS = [
  "JAN",
  "FEV",
  "MAR",
  "ABR",
  "MAI",
  "JUN",
  "JUL",
  "AGO",
  "SET",
  "OUT",
  "NOV",
  "DEZ",
];

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function MonthlySpendingDetailsScreen({
  isOpen,
  onClose,
  allTransactions = [],
  fallbackTotalSpent = 0,
  isPrivacyHidden,
  onTogglePrivacy,
  onOpenCategorySpending,
}: MonthlySpendingDetailsScreenProps) {
  const [period, setPeriod] = useState<PeriodKey>("1m");

  const {
    periodLabel,
    periodTotal,
    series,
    topEstablishments,
    topCategories,
  } = useMemo(() => {
    const now = new Date();
    const todayEnd = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      23,
      59,
      59
    );

    const expenses = allTransactions.filter(
      (tx) => tx.type === "expense" && !tx.isHidden
    );

    let startDate: Date;
    let label = "Gastos nos últimos 12 meses";

    if (period === "1s") {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      label = "Gastos nos últimos 7 dias";
    } else if (period === "1m") {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      label = "Gastos neste mês";
    } else if (period === "6m") {
      startDate = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      label = "Gastos nos últimos 6 meses";
    } else {
      startDate = new Date(now.getFullYear(), now.getMonth() - 11, 1);
      label = "Gastos nos últimos 12 meses";
    }

    const filtered = expenses.filter((tx) => {
      const dateStr = (tx.dateGroup || tx.transactionDate || "").split("T")[0];
      if (!dateStr) return false;
      const [y, m, d] = dateStr.split("-").map((n) => parseInt(n, 10));
      if (!y || !m || !d) return false;
      const dt = new Date(y, m - 1, d);
      return dt >= startDate && dt <= todayEnd;
    });

    const total = Number(
      filtered.reduce((sum, tx) => sum + Number(tx.amount || 0), 0).toFixed(2)
    );

    // Série do gráfico
    const chartPoints: { label: string; value: number; showAxis: boolean }[] = [];

    if (period === "1s") {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(d.getDate()).padStart(2, "0")}`;
        const val = filtered
          .filter((tx) => (tx.dateGroup || tx.transactionDate || "").startsWith(prefix))
          .reduce((s, tx) => s + Number(tx.amount || 0), 0);
        chartPoints.push({
          label: `${String(d.getDate()).padStart(2, "0")}/${String(
            d.getMonth() + 1
          ).padStart(2, "0")}`,
          value: Number(val.toFixed(2)),
          showAxis: i === 6 || i === 3 || i === 0,
        });
      }
    } else if (period === "1m") {
      const daysInMonthSoFar = Math.max(1, now.getDate());
      const prefixMonth = `${now.getFullYear()}-${String(
        now.getMonth() + 1
      ).padStart(2, "0")}`;
      for (let day = 1; day <= daysInMonthSoFar; day++) {
        const prefix = `${prefixMonth}-${String(day).padStart(2, "0")}`;
        const val = filtered
          .filter((tx) => (tx.dateGroup || tx.transactionDate || "").startsWith(prefix))
          .reduce((s, tx) => s + Number(tx.amount || 0), 0);
        chartPoints.push({
          label: `${String(day).padStart(2, "0")} ${MONTH_SHORTS[now.getMonth()]}`,
          value: Number(val.toFixed(2)),
          showAxis:
            day === 1 ||
            day === Math.ceil(daysInMonthSoFar / 2) ||
            day === daysInMonthSoFar,
        });
      }
    } else {
      const monthCount = period === "6m" ? 6 : 12;
      for (let i = monthCount - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        const val = filtered
          .filter((tx) => (tx.dateGroup || tx.transactionDate || "").startsWith(prefix))
          .reduce((s, tx) => s + Number(tx.amount || 0), 0);
        const showAxis =
          period === "6m"
            ? i === 5 || i === 3 || i === 1 || i === 0
            : i === 11 || i === 8 || i === 5 || i === 2 || i === 0;
        chartPoints.push({
          label: MONTH_SHORTS[d.getMonth()],
          value: Number(val.toFixed(2)),
          showAxis,
        });
      }
    }

    // Principais estabelecimentos
    const estMap = new Map<
      string,
      {
        key: string;
        title: string;
        amount: number;
        count: number;
        categoryIcon?: string;
      }
    >();

    for (const tx of filtered) {
      const title = (tx.title || tx.description || "Despesa").trim();
      const key = title.toLowerCase();
      const existing = estMap.get(key);
      if (existing) {
        existing.amount = Number((existing.amount + Number(tx.amount || 0)).toFixed(2));
        existing.count += 1;
      } else {
        estMap.set(key, {
          key,
          title,
          amount: Number(Number(tx.amount || 0).toFixed(2)),
          count: 1,
          categoryIcon: tx.categoryIcon,
        });
      }
    }

    const sortedEst = Array.from(estMap.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10);

    // Principais gastos por categoria
    const catMap = new Map<
      string,
      {
        name: string;
        amount: number;
        color: string;
        icon?: string;
      }
    >();

    for (const tx of filtered) {
      const catName = tx.categoryName || "Outros";
      const existing = catMap.get(catName);
      if (existing) {
        existing.amount = Number((existing.amount + Number(tx.amount || 0)).toFixed(2));
      } else {
        catMap.set(catName, {
          name: catName,
          amount: Number(Number(tx.amount || 0).toFixed(2)),
          color: tx.categoryColor || "#ff6b00",
          icon: tx.categoryIcon,
        });
      }
    }

    const effectiveTotal = total > 0 ? total : fallbackTotalSpent;
    const sortedCats = Array.from(catMap.values())
      .sort((a, b) => b.amount - a.amount)
      .map((c) => ({
        ...c,
        percentage: effectiveTotal > 0 ? (c.amount / effectiveTotal) * 100 : 0,
      }));

    return {
      periodLabel: label,
      periodTotal: total > 0 ? total : period === "1m" ? fallbackTotalSpent : total,
      series: chartPoints,
      topEstablishments: sortedEst,
      topCategories: sortedCats,
    };
  }, [allTransactions, period, fallbackTotalSpent]);

  const chartData = useMemo(
    () =>
      series.map((s) => ({
        label: s.label,
        value: Number(s.value.toFixed(2)),
      })),
    [series]
  );

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Gastos do mês e histórico"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="none"
    >
          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-10 flex flex-col gap-5">
            {/* Resumo */}
            <div>
              <p className="text-sm font-medium text-zinc-400">{periodLabel}</p>
              <p
                className={`text-3xl sm:text-[34px] font-extrabold tracking-tight text-white mt-0.5 ${
                  isPrivacyHidden ? "balance-blur" : ""
                }`}
              >
                R$ {formatCurrency(periodTotal)}
              </p>
            </div>

            {/* Gráfico de Área/Linha Recharts Verde Neon com Tooltip por toque */}
            <div className="w-full h-[185px] pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chartData}
                  margin={{ top: 10, right: 8, left: -18, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="trendAreaGradRecharts" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#a3e635" stopOpacity={0.32} />
                      <stop offset="100%" stopColor="#a3e635" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(255,255,255,0.06)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "#a1a1aa", fontSize: 10 }}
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
                    cursor={{ stroke: "rgba(204,255,0,0.35)", strokeDasharray: "3 3" }}
                  />
                  <Area
                    type="monotone"
                    dataKey="value"
                    name="Gastos"
                    stroke="#ccff00"
                    strokeWidth={2.4}
                    fill="url(#trendAreaGradRecharts)"
                    dot={false}
                    activeDot={{ r: 5, fill: "#ccff00", stroke: "#000", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Seletor de Período: 1s | 1m | 6m | 1a */}
            <SegmentedControl
              options={[
                { value: "1s", label: "1s" },
                { value: "1m", label: "1m" },
                { value: "6m", label: "6m" },
                { value: "1a", label: "1a" },
              ]}
              value={period}
              onChange={(key) => setPeriod(key)}
              variant="solid"
            />

            {/* Principais estabelecimentos (fundo transparente) */}
            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-medium text-zinc-400">
                Principais estabelecimentos
              </h3>

              {topEstablishments.length > 0 ? (
                <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1 no-scrollbar">
                  {topEstablishments.map((est) => (
                    <div
                      key={est.key}
                      className="min-w-[132px] max-w-[144px] rounded-2xl bg-[#16161a] border border-white/[0.08] p-3.5 flex flex-col items-center text-center gap-2 shrink-0"
                    >
                      <TransactionIcon
                        title={est.title}
                        categoryIcon={est.categoryIcon}
                        type="expense"
                        size={40}
                      />
                      <span className="text-[11px] font-medium text-zinc-400 truncate w-full uppercase">
                        {est.title}
                      </span>
                      <span
                        className={`text-sm font-bold text-white ${
                          isPrivacyHidden ? "balance-blur" : ""
                        }`}
                      >
                        R$ {formatCurrency(est.amount)}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {est.count} {est.count === 1 ? "vez" : "vezes"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 py-2">
                  Nenhum estabelecimento registrado neste período.
                </p>
              )}
            </div>

            {/* Principais gastos por categoria (fundo transparente) */}
            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-medium text-zinc-400">
                Principais gastos por categoria
              </h3>

              {topCategories.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {topCategories.map((cat) => (
                    <div
                      key={cat.name}
                      className="flex items-center justify-between py-1"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <TransactionIcon
                          title={cat.name}
                          categoryIcon={cat.icon || cat.name}
                          type="expense"
                          size={40}
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-semibold text-white truncate">
                            {cat.name}
                          </span>
                          <span className="text-xs text-zinc-400">
                            {cat.percentage.toFixed(1)}% do período
                          </span>
                        </div>
                      </div>

                      <span
                        className={`text-sm font-semibold text-white shrink-0 ml-3 ${
                          isPrivacyHidden ? "balance-blur" : ""
                        }`}
                      >
                        R$ {formatCurrency(cat.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-zinc-500 py-2">
                  Nenhuma categoria registrada neste período.
                </p>
              )}
            </div>

            {/* Botão inferior: Ver gastos por categoria */}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCategorySpending?.();
              }}
              className="w-full py-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 transition-colors text-sm font-semibold text-white cursor-pointer"
            >
              Ver gastos por categoria
            </button>
          </div>
    </OverlayScreenShell>
  );
}
