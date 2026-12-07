import {
  AccountSummary,
  CreditCardSummary,
  ExtratoTransaction,
  SubscriptionSummary,
} from "@/types/finance";
import { getBillingCycleByOffset } from "@/lib/billingCycle";
import { addMonths } from "@/lib/dateUtils";

export type WhatIfScenario =
  | {
      id?: string;
      enabled?: boolean;
      type: "new_installment_purchase";
      title: string;
      totalAmount: number;
      installments: number;
      startMonthOffset: number;
    }
  | {
      id?: string;
      enabled?: boolean;
      type: "cancel_subscription";
      subscriptionId?: string;
      title: string;
      monthlyAmount: number;
    }
  | {
      id?: string;
      enabled?: boolean;
      type: "extra_income";
      title: string;
      amount: number;
      monthlyRecurring?: boolean;
      startMonthOffset?: number;
    }
  | {
      id?: string;
      enabled?: boolean;
      type: "monthly_cut";
      title: string;
      monthlyAmount: number;
    };

export interface TwelveMonthProjectionInput {
  accounts: AccountSummary[];
  cards?: CreditCardSummary[];
  subscriptions: SubscriptionSummary;
  allTransactions: ExtratoTransaction[];
  totalAccountsBalance?: number;
  monthlyIncome?: number;
  scenarios?: WhatIfScenario[];
  referenceDate?: Date;
}

export interface ProjectionMonthPoint {
  monthIndex: number;
  monthKey: string;
  monthLabel: string;
  shortLabel: string;
  fullLabel: string;
  income: number;
  simulatedIncome: number;
  cardBills: number;
  simulatedCardBills: number;
  installmentsAmount: number;
  simulatedInstallmentsAmount: number;
  fixedCosts: number;
  simulatedFixedCosts: number;
  monthlyCutSavings: number;
  safeToSpend: number;
  simulatedSafeToSpend: number;
  netBalance: number;
  simulatedNetBalance: number;
  deltaSafeToSpend: number;
  deltaNetBalance: number;
}

export interface TwelveMonthProjectionResult {
  months: ProjectionMonthPoint[];
  estimatedMonthlyIncome: number;
  incomeSource: "explicit" | "transactions" | "fallback";
  startingBalance: number;
  baselineSubscriptionsMonthly: number;
  peakInvoiceMonth: ProjectionMonthPoint;
  simulatedPeakInvoiceMonth: ProjectionMonthPoint;
  worstSafeToSpendMonth: ProjectionMonthPoint;
  simulatedWorstSafeToSpendMonth: ProjectionMonthPoint;
  accumulatedMonthlyImpact: number;
  averageMonthlyImpact: number;
  totalTwelveMonthDelta: number;
  activeScenarioCount: number;
}

export interface CardRecommendationItem {
  card: CreditCardSummary;
  cardId: string;
  cardName: string;
  closingDay: number;
  dueDay: number;
  closingDate: string;
  dueDate: string;
  daysUntilClosing: number;
  daysUntilDue: number;
  availableLimit: number;
  limit: number;
  spent: number;
  utilizationPct: number;
  score: number;
  isRecommended: boolean;
  badge: string;
  reason: string;
}

export interface CardRecommendationResult {
  bestCard: CardRecommendationItem | null;
  ranking: CardRecommendationItem[];
  summaryReason: string;
}

const MONTH_NAMES_PT = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const MONTH_SHORTS_PT = [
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

const DEFAULT_INCOME_FALLBACK = 5000;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatBRLAmount(value: number): string {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDayMonthPt(isoDate: string): string {
  const parts = isoDate.split("T")[0].split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function extractMonthKey(tx: ExtratoTransaction): string | null {
  const raw = (tx.competenceDate || tx.dateGroup || tx.transactionDate || "").split("T")[0];
  if (!raw || raw.length < 7) return null;
  const key = raw.slice(0, 7);
  return /^\d{4}-\d{2}$/.test(key) ? key : null;
}

function estimateMonthlyIncome(
  allTransactions: ExtratoTransaction[],
  explicitIncome: number | undefined,
  currentMonthKey: string
): { amount: number; source: "explicit" | "transactions" | "fallback" } {
  if (
    typeof explicitIncome === "number" &&
    Number.isFinite(explicitIncome) &&
    explicitIncome > 0
  ) {
    return { amount: round2(explicitIncome), source: "explicit" };
  }

  const incomeByMonth = new Map<string, number>();
  for (const tx of allTransactions) {
    if (tx.type !== "income" || tx.isHidden) continue;
    const key = extractMonthKey(tx);
    if (!key) continue;
    const amt = Number(tx.amount || 0);
    if (amt <= 0) continue;
    incomeByMonth.set(key, (incomeByMonth.get(key) || 0) + amt);
  }

  if (incomeByMonth.size > 0) {
    const allSortedKeys = Array.from(incomeByMonth.keys()).sort((a, b) =>
      b.localeCompare(a)
    );
    const pastOrCurrentKeys = allSortedKeys.filter((k) => k <= currentMonthKey);
    const candidateKeys = (
      pastOrCurrentKeys.length > 0 ? pastOrCurrentKeys : allSortedKeys
    ).slice(0, 3);

    const total = candidateKeys.reduce(
      (sum, k) => sum + (incomeByMonth.get(k) || 0),
      0
    );
    if (total > 0 && candidateKeys.length > 0) {
      return {
        amount: round2(total / candidateKeys.length),
        source: "transactions",
      };
    }
  }

  return { amount: DEFAULT_INCOME_FALLBACK, source: "fallback" };
}

function computeStartingBalance(
  accounts: AccountSummary[],
  totalAccountsBalance?: number
): number {
  if (accounts.length > 0) {
    const hasLiquid = accounts.some((a) => !a.isIsolated);
    if (hasLiquid) {
      return round2(
        accounts
          .filter((a) => !a.isIsolated)
          .reduce((sum, a) => sum + Number(a.amount || 0), 0)
      );
    }
    return round2(
      accounts.reduce((sum, a) => sum + Number(a.amount || 0), 0)
    );
  }
  return round2(Number(totalAccountsBalance || 0));
}

function collectInstallmentsByMonth(
  allTransactions: ExtratoTransaction[]
): Map<string, number> {
  const byMonth = new Map<string, number>();
  const groups = new Map<string, ExtratoTransaction[]>();

  for (const tx of allTransactions) {
    if (tx.type !== "expense" || tx.isHidden) continue;
    const totalInst = Number(tx.installmentTotal || 1);
    if (totalInst <= 1) continue;

    const cleanTitle = (tx.title || "")
      .replace(/\(Parcela \d+\/\d+\)/i, "")
      .trim()
      .toLowerCase();
    const groupKey = tx.installmentGroupId || `${cleanTitle}::${totalInst}`;
    const list = groups.get(groupKey) || [];
    list.push(tx);
    groups.set(groupKey, list);
  }

  for (const [, group] of groups) {
    if (group.length > 1) {
      // Parcelas já expandidas individualmente no extrato
      for (const parcel of group) {
        const key = extractMonthKey(parcel);
        if (!key) continue;
        byMonth.set(
          key,
          round2((byMonth.get(key) || 0) + Math.max(0, Number(parcel.amount || 0)))
        );
      }
    } else {
      const tx = group[0];
      const totalInst = Math.max(1, Number(tx.installmentTotal || 1));
      const currInst = Math.max(1, Number(tx.installmentNumber || 1));

      if (tx.installmentSchedule && tx.installmentSchedule.length > 1) {
        for (const item of tx.installmentSchedule) {
          const itemKey = (item.date || "").split("T")[0].slice(0, 7);
          if (!/^\d{4}-\d{2}$/.test(itemKey)) continue;
          byMonth.set(
            itemKey,
            round2((byMonth.get(itemKey) || 0) + Math.max(0, Number(item.amount || tx.amount || 0)))
          );
        }
      } else {
        const baseDate = (tx.dateGroup || tx.transactionDate || tx.competenceDate || "").split("T")[0];
        if (!baseDate) continue;
        const parcelAmount = Math.max(0, Number(tx.amount || 0));
        for (let i = currInst; i <= totalInst; i++) {
          const instDate = addMonths(baseDate, i - currInst);
          const itemKey = instDate.slice(0, 7);
          if (!/^\d{4}-\d{2}$/.test(itemKey)) continue;
          byMonth.set(itemKey, round2((byMonth.get(itemKey) || 0) + parcelAmount));
        }
      }
    }
  }

  return byMonth;
}

/**
 * Constrói a projeção financeira de 12 meses cruzando saldo inicial, renda estimada,
 * assinaturas recorrentes, parcelas futuras e cenários "E se...".
 */
export function buildTwelveMonthProjection(
  input: TwelveMonthProjectionInput
): TwelveMonthProjectionResult {
  const refDate = input.referenceDate ?? new Date();
  const baseYear = refDate.getFullYear();
  const baseMonth = refDate.getMonth();
  const currentMonthKey = `${baseYear}-${String(baseMonth + 1).padStart(2, "0")}`;

  const startingBalance = computeStartingBalance(
    input.accounts || [],
    input.totalAccountsBalance
  );

  const { amount: estimatedMonthlyIncome, source: incomeSource } =
    estimateMonthlyIncome(
      input.allTransactions || [],
      input.monthlyIncome,
      currentMonthKey
    );

  const subItems = input.subscriptions?.items || [];
  const subsMonthly =
    subItems.length > 0
      ? subItems.reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0)), 0)
      : Math.max(0, Number(input.subscriptions?.monthlyAmount || 0));

  // Despesas fixas maiores (>= R$ 500) não contabilizadas em assinaturas
  const subTitlesNormalized = new Set(
    subItems.map((s) => (s.name || "").trim().toLowerCase())
  );
  const largeFixedMap = new Map<string, number>();
  for (const tx of input.allTransactions || []) {
    if (!tx.isFixed || tx.type !== "expense" || tx.isHidden) continue;
    const amt = Math.max(0, Number(tx.amount || 0));
    if (amt < 500) continue;
    const normTitle = (tx.title || "").trim().toLowerCase();
    if (!normTitle || subTitlesNormalized.has(normTitle)) continue;
    if (!largeFixedMap.has(normTitle)) {
      largeFixedMap.set(normTitle, amt);
    }
  }
  const largeFixedMonthly = Array.from(largeFixedMap.values()).reduce(
    (sum, v) => sum + v,
    0
  );
  const baselineFixedCosts = round2(subsMonthly + largeFixedMonthly);

  const installmentsByMonth = collectInstallmentsByMonth(
    input.allTransactions || []
  );

  // Para o mês atual (offset 0), considera faturas em aberto dos cartões + lançamentos à vista no crédito
  const cardsOpenSpent = round2(
    (input.cards || []).reduce(
      (sum, c) => sum + Math.max(0, Number(c.spent || 0)),
      0
    )
  );
  const month0OneOffCardSpend = round2(
    (input.allTransactions || [])
      .filter((tx) => {
        if (tx.type !== "expense" || tx.isHidden) return false;
        if ((tx.installmentTotal || 1) > 1) return false;
        if (tx.paymentMethod !== "credit" && !tx.creditCardId) return false;
        return extractMonthKey(tx) === currentMonthKey;
      })
      .reduce((sum, tx) => sum + Math.max(0, Number(tx.amount || 0)), 0)
  );

  const activeScenarios = (input.scenarios || []).filter(
    (s) => s.enabled !== false
  );

  const months: ProjectionMonthPoint[] = [];
  let runningBaselineNet = startingBalance;
  let runningSimulatedNet = startingBalance;

  for (let offset = 0; offset < 12; offset++) {
    const dt = new Date(baseYear, baseMonth + offset, 1);
    const y = dt.getFullYear();
    const m0 = dt.getMonth();
    const monthKey = `${y}-${String(m0 + 1).padStart(2, "0")}`;
    const shortLabel =
      y === baseYear
        ? MONTH_SHORTS_PT[m0]
        : `${MONTH_SHORTS_PT[m0]}/${String(y).slice(-2)}`;
    const monthLabel = `${MONTH_NAMES_PT[m0].slice(0, 3)}/${String(y).slice(-2)}`;
    const fullLabel = `${MONTH_NAMES_PT[m0]} ${y}`;

    const monthInstallments = round2(installmentsByMonth.get(monthKey) || 0);
    const baselineCardBills =
      offset === 0
        ? round2(Math.max(cardsOpenSpent, monthInstallments + month0OneOffCardSpend))
        : monthInstallments;

    let simIncome = estimatedMonthlyIncome;
    let simCardBills = baselineCardBills;
    let simInstallments = monthInstallments;
    let cancelledSubsTotal = 0;
    let cutSavingsTotal = 0;

    for (const scenario of activeScenarios) {
      if (scenario.type === "new_installment_purchase") {
        const total = Math.max(0, Number(scenario.totalAmount || 0));
        const count = Math.max(1, Math.round(Number(scenario.installments || 1)));
        const start = Math.max(0, Math.round(Number(scenario.startMonthOffset || 0)));
        if (offset >= start && offset < start + count) {
          const parcel = total / count;
          simCardBills += parcel;
          simInstallments += parcel;
        }
      } else if (scenario.type === "cancel_subscription") {
        cancelledSubsTotal += Math.max(0, Number(scenario.monthlyAmount || 0));
      } else if (scenario.type === "extra_income") {
        const amt = Math.max(0, Number(scenario.amount || 0));
        const start = Math.max(0, Math.round(Number(scenario.startMonthOffset ?? 0)));
        if (scenario.monthlyRecurring) {
          if (offset >= start) {
            simIncome += amt;
          }
        } else if (offset === start) {
          simIncome += amt;
        }
      } else if (scenario.type === "monthly_cut") {
        cutSavingsTotal += Math.max(0, Number(scenario.monthlyAmount || 0));
      }
    }

    simIncome = round2(simIncome);
    simCardBills = round2(simCardBills);
    simInstallments = round2(simInstallments);
    const simFixedCosts = round2(Math.max(0, baselineFixedCosts - cancelledSubsTotal));
    const monthlyCutSavings = round2(cutSavingsTotal);

    const baselineSafeToSpend = round2(
      estimatedMonthlyIncome - baselineCardBills - baselineFixedCosts
    );
    const simulatedSafeToSpend = round2(
      simIncome - simCardBills - simFixedCosts + monthlyCutSavings
    );

    runningBaselineNet = round2(runningBaselineNet + baselineSafeToSpend);
    runningSimulatedNet = round2(runningSimulatedNet + simulatedSafeToSpend);

    months.push({
      monthIndex: offset,
      monthKey,
      monthLabel,
      shortLabel,
      fullLabel,
      income: estimatedMonthlyIncome,
      simulatedIncome: simIncome,
      cardBills: baselineCardBills,
      simulatedCardBills: simCardBills,
      installmentsAmount: monthInstallments,
      simulatedInstallmentsAmount: simInstallments,
      fixedCosts: baselineFixedCosts,
      simulatedFixedCosts: simFixedCosts,
      monthlyCutSavings,
      safeToSpend: baselineSafeToSpend,
      simulatedSafeToSpend,
      netBalance: runningBaselineNet,
      simulatedNetBalance: runningSimulatedNet,
      deltaSafeToSpend: round2(simulatedSafeToSpend - baselineSafeToSpend),
      deltaNetBalance: round2(runningSimulatedNet - runningBaselineNet),
    });
  }

  let peakInvoiceMonth = months[0];
  let simulatedPeakInvoiceMonth = months[0];
  let worstSafeToSpendMonth = months[0];
  let simulatedWorstSafeToSpendMonth = months[0];

  for (const pt of months) {
    if (pt.cardBills > peakInvoiceMonth.cardBills) {
      peakInvoiceMonth = pt;
    }
    if (pt.simulatedCardBills > simulatedPeakInvoiceMonth.simulatedCardBills) {
      simulatedPeakInvoiceMonth = pt;
    }
    if (pt.safeToSpend < worstSafeToSpendMonth.safeToSpend) {
      worstSafeToSpendMonth = pt;
    }
    if (pt.simulatedSafeToSpend < simulatedWorstSafeToSpendMonth.simulatedSafeToSpend) {
      simulatedWorstSafeToSpendMonth = pt;
    }
  }

  const accumulatedMonthlyImpact = round2(
    months.reduce((sum, pt) => sum + pt.deltaSafeToSpend, 0)
  );
  const averageMonthlyImpact = round2(accumulatedMonthlyImpact / 12);
  const lastMonth = months[months.length - 1];
  const totalTwelveMonthDelta = lastMonth ? lastMonth.deltaNetBalance : 0;

  return {
    months,
    estimatedMonthlyIncome,
    incomeSource,
    startingBalance,
    baselineSubscriptionsMonthly: round2(subsMonthly),
    peakInvoiceMonth,
    simulatedPeakInvoiceMonth,
    worstSafeToSpendMonth,
    simulatedWorstSafeToSpendMonth,
    accumulatedMonthlyImpact,
    averageMonthlyImpact,
    totalTwelveMonthDelta,
    activeScenarioCount: activeScenarios.length,
  };
}

/**
 * Avalia os cartões de crédito e recomenda qual passar hoje com base nos dias
 * até o fechamento/vencimento da fatura e no limite disponível.
 */
export function recommendBestCardToday(
  cards: CreditCardSummary[],
  referenceDate: Date = new Date()
): CardRecommendationResult {
  if (!cards || cards.length === 0) {
    return {
      bestCard: null,
      ranking: [],
      summaryReason: "Nenhum cartão cadastrado para comparar no momento.",
    };
  }

  const todayUtc = Date.UTC(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const msPerDay = 1000 * 60 * 60 * 24;

  const evaluated: CardRecommendationItem[] = cards.map((card, index) => {
    const closingDay = Math.max(1, Math.min(31, Math.round(card.closingDay || 24)));
    const dueDay = Math.max(1, Math.min(31, Math.round(card.dueDay || 1)));
    const cycle = getBillingCycleByOffset(closingDay, dueDay, 0, referenceDate);

    const [cy, cm, cd] = cycle.closingDate.split("-").map(Number);
    const closingUtc = Date.UTC(cy, (cm || 1) - 1, cd || 1);
    const daysUntilClosing = Math.max(
      0,
      Math.round((closingUtc - todayUtc) / msPerDay)
    );

    const [dy, dm, dd] = cycle.dueDate.split("-").map(Number);
    const dueUtc = Date.UTC(dy, (dm || 1) - 1, dd || 1);
    const daysUntilDue = Math.max(
      0,
      Math.round((dueUtc - todayUtc) / msPerDay)
    );

    const limit = Math.max(0, Number(card.limit || 0));
    const spent = Math.max(0, Number(card.spent || 0));
    const availableLimit = Math.max(0, round2(limit - spent));
    const utilizationPct =
      limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 100;

    // Prioriza maior prazo até o vencimento e fechamento, desde que haja limite livre
    const score =
      availableLimit <= 0
        ? -1000 + daysUntilDue
        : round2(
            daysUntilDue * 10 +
              daysUntilClosing * 2 +
              (100 - utilizationPct) * 0.15 +
              Math.min(availableLimit / 1000, 10) * 0.1
          );

    return {
      card,
      cardId: card.id || `${card.cardName}-${index}`,
      cardName: card.cardName,
      closingDay,
      dueDay,
      closingDate: cycle.closingDate,
      dueDate: cycle.dueDate,
      daysUntilClosing,
      daysUntilDue,
      availableLimit,
      limit,
      spent,
      utilizationPct,
      score,
      isRecommended: false,
      badge: "",
      reason: "",
    };
  });

  evaluated.sort((a, b) => b.score - a.score);

  const ranking = evaluated.map((item, idx) => {
    const dueFormatted = formatDayMonthPt(item.dueDate);
    const closingFormatted = formatDayMonthPt(item.closingDate);
    const isTop = idx === 0 && item.availableLimit > 0;
    const dueDaysLabel = item.daysUntilDue === 1 ? "1 dia" : `${item.daysUntilDue} dias`;
    const closingDaysLabel =
      item.daysUntilClosing === 1 ? "1 dia" : `${item.daysUntilClosing} dias`;

    let badge = `#${idx + 1}`;
    let reason = "";

    if (item.availableLimit <= 0) {
      badge = "Sem limite";
      reason = `Limite comprometido neste ciclo (fecha em ${closingFormatted}).`;
    } else if (isTop) {
      badge =
        item.daysUntilClosing >= 22
          ? "Fatura recém-fechada"
          : "Melhor prazo hoje";
      reason =
        item.daysUntilClosing >= 22
          ? `Fatura acabou de fechar: compras hoje vencem só em ${dueFormatted} (${dueDaysLabel} de prazo) e há R$ ${formatBRLAmount(item.availableLimit)} livres.`
          : `Maior fôlego hoje: vence em ${dueDaysLabel} (${dueFormatted}), fecha em ${closingDaysLabel} (${closingFormatted}) e possui R$ ${formatBRLAmount(item.availableLimit)} disponíveis.`;
    } else {
      badge = item.daysUntilClosing <= 5 ? "Fecha em breve" : `Vence em ${dueDaysLabel}`;
      reason = `Fecha em ${closingDaysLabel} (${closingFormatted}) e vence em ${dueDaysLabel} (${dueFormatted}), com R$ ${formatBRLAmount(item.availableLimit)} de limite livre.`;
    }

    return {
      ...item,
      isRecommended: isTop,
      badge,
      reason,
    };
  });

  const bestCard = ranking.find((r) => r.isRecommended) || ranking[0] || null;
  const summaryReason = bestCard
    ? bestCard.availableLimit > 0
      ? `Passe no ${bestCard.cardName}: ${bestCard.reason}`
      : "Todos os cartões estão com o limite comprometido no ciclo atual."
    : "Nenhum cartão disponível.";

  return {
    bestCard,
    ranking,
    summaryReason,
  };
}
