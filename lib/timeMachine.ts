import {
  AccountSummary,
  CreditCardSummary,
  ExpectedIncome,
  ExtratoTransaction,
  PersonDebt,
  SubscriptionSummary,
} from "@/types/finance";
import { getBillingCycleByOffset } from "@/lib/billingCycle";
import { addMonths } from "@/lib/dateUtils";
import { getExpectedIncomeForMonth } from "@/lib/expectedIncomes";

export type ProjectionHorizon = 3 | 6 | 12 | 24;
export type VariableSpendMode = "realistic" | "lean" | "custom" | "none";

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
  expectedIncomes?: ExpectedIncome[];
  personDebts?: PersonDebt[];
  horizonMonths?: ProjectionHorizon;
  variableSpendMode?: VariableSpendMode;
  customVariableMonthly?: number;
  includePersonDebts?: boolean;
  minReserveTarget?: number;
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
  incomeItems: { title: string; amount: number; category: string }[];
  cardBills: number;
  simulatedCardBills: number;
  installmentsAmount: number;
  simulatedInstallmentsAmount: number;
  fixedCosts: number;
  simulatedFixedCosts: number;
  variableCosts: number;
  simulatedVariableCosts: number;
  personDebtsDue: number;
  monthlyCutSavings: number;
  safeToSpend: number;
  simulatedSafeToSpend: number;
  netBalance: number;
  simulatedNetBalance: number;
  deltaSafeToSpend: number;
  deltaNetBalance: number;
  belowReserveFloor: boolean;
  simulatedBelowReserveFloor: boolean;
}

export interface TwelveMonthProjectionResult {
  months: ProjectionMonthPoint[];
  horizonMonths: ProjectionHorizon;
  estimatedMonthlyIncome: number;
  incomeSource: "expected_incomes" | "explicit" | "transactions" | "fallback";
  historicalVariableMonthly: number;
  appliedVariableMonthly: number;
  variableSpendMode: VariableSpendMode;
  minReserveTarget: number;
  startingBalance: number;
  baselineSubscriptionsMonthly: number;
  peakInvoiceMonth: ProjectionMonthPoint;
  simulatedPeakInvoiceMonth: ProjectionMonthPoint;
  worstSafeToSpendMonth: ProjectionMonthPoint;
  simulatedWorstSafeToSpendMonth: ProjectionMonthPoint;
  lowestBalanceMonth: ProjectionMonthPoint;
  simulatedLowestBalanceMonth: ProjectionMonthPoint;
  monthsBelowReserveCount: number;
  simulatedMonthsBelowReserveCount: number;
  healthScore: number;
  simulatedHealthScore: number;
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
  fitsPurchase: boolean;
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

export type AffordabilityVerdict = "comfortable" | "caution" | "tight" | "deficit";

export interface PurchaseAffordabilityResult {
  verdict: AffordabilityVerdict;
  label: string;
  explanation: string;
  parcelAmount: number;
  worstMonthLabel: string;
  worstMonthSafeAfter: number;
  lowestBalanceAfter: number;
  recommendedCard: CardRecommendationItem | null;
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

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function estimateFallbackMonthlyIncome(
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

/**
 * Estima gastos variáveis mensais (despesas do dia a dia não-fixas e não-parceladas)
 * usando a mediana dos últimos 3 meses fechados/ativos para evitar distorção por picos.
 */
export function estimateMonthlyVariableSpending(
  allTransactions: ExtratoTransaction[],
  currentMonthKey: string
): number {
  const byMonth = new Map<string, number>();

  for (const tx of allTransactions) {
    if (tx.type !== "expense" || tx.isHidden) continue;
    if (tx.isFixed) continue;
    if ((tx.installmentTotal || 1) > 1) continue;
    const amt = Number(tx.amount || 0);
    if (amt <= 0 || amt > 8000) continue; // ignora outliers pontuais muito altos
    const key = extractMonthKey(tx);
    if (!key || key > currentMonthKey) continue;
    byMonth.set(key, round2((byMonth.get(key) || 0) + amt));
  }

  const sortedKeys = Array.from(byMonth.keys())
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 3);

  if (sortedKeys.length === 0) return 0;
  const vals = sortedKeys.map((k) => byMonth.get(k) || 0);
  return round2(median(vals));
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

function collectPersonDebtsByMonth(personDebts: PersonDebt[] = []): Map<string, number> {
  const byMonth = new Map<string, number>();
  for (const debt of personDebts) {
    if (debt.isPaid) continue;
    const due = (debt.dueDate || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(due)) continue;
    byMonth.set(due, round2((byMonth.get(due) || 0) + Math.max(0, Number(debt.amount || 0))));
  }
  return byMonth;
}

function computeHealthScore(
  months: ProjectionMonthPoint[],
  useSimulated: boolean,
  minReserveTarget: number
): number {
  if (months.length === 0) return 50;
  let positiveMonths = 0;
  let aboveReserveMonths = 0;
  let totalSavingsRate = 0;

  for (const m of months) {
    const safe = useSimulated ? m.simulatedSafeToSpend : m.safeToSpend;
    const bal = useSimulated ? m.simulatedNetBalance : m.netBalance;
    const inc = useSimulated ? m.simulatedIncome : m.income;

    if (safe >= 0) positiveMonths += 1;
    if (bal >= minReserveTarget) aboveReserveMonths += 1;
    if (inc > 0) {
      totalSavingsRate += Math.max(-0.5, Math.min(0.5, safe / inc));
    }
  }

  const positiveScore = (positiveMonths / months.length) * 45;
  const reserveScore = (aboveReserveMonths / months.length) * 35;
  const avgRate = totalSavingsRate / months.length;
  const savingsScore = Math.max(0, Math.min(20, ((avgRate + 0.1) / 0.35) * 20));
  return Math.max(0, Math.min(100, Math.round(positiveScore + reserveScore + savingsScore)));
}

/**
 * Constrói a projeção financeira dinâmica (3m, 6m, 12m ou 24m) cruzando saldo inicial,
 * rendas previstas (salário + adicionais), assinaturas, parcelas futuras, gastos variáveis
 * configuráveis, dívidas com pessoas, reserva mínima e cenários "E se...".
 */
export function buildTwelveMonthProjection(
  input: TwelveMonthProjectionInput
): TwelveMonthProjectionResult {
  const refDate = input.referenceDate ?? new Date();
  const baseYear = refDate.getFullYear();
  const baseMonth = refDate.getMonth();
  const currentMonthKey = `${baseYear}-${String(baseMonth + 1).padStart(2, "0")}`;

  const horizonMonths: ProjectionHorizon = input.horizonMonths ?? 12;
  const variableSpendMode: VariableSpendMode = input.variableSpendMode ?? "realistic";
  const minReserveTarget = Math.max(0, round2(Number(input.minReserveTarget || 0)));
  const includePersonDebts = input.includePersonDebts !== false;

  const startingBalance = computeStartingBalance(
    input.accounts || [],
    input.totalAccountsBalance
  );

  const activeExpectedIncomes = (input.expectedIncomes || []).filter((i) => i.isActive);
  const hasExpectedIncomes = activeExpectedIncomes.length > 0;

  const fallbackIncome = estimateFallbackMonthlyIncome(
    input.allTransactions || [],
    input.monthlyIncome,
    currentMonthKey
  );

  const currentMonthRealizedIncome = round2(
    (input.allTransactions || [])
      .filter(
        (tx) =>
          tx.type === "income" &&
          !tx.isHidden &&
          extractMonthKey(tx) === currentMonthKey
      )
      .reduce((sum, tx) => sum + Math.max(0, Number(tx.amount || 0)), 0)
  );

  const currentMonthExpected = getExpectedIncomeForMonth(
    activeExpectedIncomes,
    currentMonthKey
  );

  const incomeSource: TwelveMonthProjectionResult["incomeSource"] = hasExpectedIncomes
    ? "expected_incomes"
    : fallbackIncome.source;

  const estimatedMonthlyIncome = hasExpectedIncomes
    ? round2(
        Math.max(
          currentMonthExpected.total,
          activeExpectedIncomes
            .filter((i) => i.recurrence === "monthly")
            .reduce((sum, i) => sum + Number(i.amount || 0), 0)
        )
      )
    : fallbackIncome.amount;

  const historicalVariableMonthly = estimateMonthlyVariableSpending(
    input.allTransactions || [],
    currentMonthKey
  );

  const appliedVariableMonthly =
    variableSpendMode === "none"
      ? 0
      : variableSpendMode === "lean"
      ? round2(historicalVariableMonthly * 0.8)
      : variableSpendMode === "custom"
      ? Math.max(0, round2(Number(input.customVariableMonthly ?? historicalVariableMonthly)))
      : historicalVariableMonthly;

  const subItems = input.subscriptions?.items || [];
  const subsMonthly =
    subItems.length > 0
      ? subItems.reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0)), 0)
      : Math.max(0, Number(input.subscriptions?.monthlyAmount || 0));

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
  const personDebtsByMonth = includePersonDebts
    ? collectPersonDebtsByMonth(input.personDebts || [])
    : new Map<string, number>();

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

  // No mês 0, parte dos gastos variáveis já ocorreu no cartão/conta; usamos apenas o restante estimado
  const daysInCurrMonth = new Date(baseYear, baseMonth + 1, 0).getDate();
  const remainingMonthFraction = Math.max(
    0,
    Math.min(1, (daysInCurrMonth - refDate.getDate()) / daysInCurrMonth)
  );

  const activeScenarios = (input.scenarios || []).filter(
    (s) => s.enabled !== false
  );

  const months: ProjectionMonthPoint[] = [];
  let runningBaselineNet = startingBalance;
  let runningSimulatedNet = startingBalance;

  for (let offset = 0; offset < horizonMonths; offset++) {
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

    const monthExpected = getExpectedIncomeForMonth(activeExpectedIncomes, monthKey);
    const baselineMonthIncome = hasExpectedIncomes
      ? offset === 0
        ? round2(Math.max(currentMonthRealizedIncome, monthExpected.total))
        : monthExpected.total
      : fallbackIncome.amount;

    const incomeItems = hasExpectedIncomes
      ? monthExpected.items.map((item) => ({
          title: item.title,
          amount: Number(item.amount || 0),
          category: item.category,
        }))
      : [
          {
            title:
              fallbackIncome.source === "fallback"
                ? "Renda padrão estimada"
                : "Média de entradas",
            amount: fallbackIncome.amount,
            category: "salary",
          },
        ];

    const monthInstallments = round2(installmentsByMonth.get(monthKey) || 0);
    const baselineCardBills =
      offset === 0
        ? round2(Math.max(cardsOpenSpent, monthInstallments + month0OneOffCardSpend))
        : monthInstallments;

    const monthVariableCosts =
      offset === 0
        ? round2(appliedVariableMonthly * remainingMonthFraction)
        : appliedVariableMonthly;

    const personDebtsDue = round2(personDebtsByMonth.get(monthKey) || 0);

    let simIncome = baselineMonthIncome;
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
    const simVariableCosts = round2(Math.max(0, monthVariableCosts - monthlyCutSavings));
    const leftoverCutSavings = round2(Math.max(0, monthlyCutSavings - monthVariableCosts));

    const baselineSafeToSpend = round2(
      baselineMonthIncome -
        baselineCardBills -
        baselineFixedCosts -
        monthVariableCosts -
        personDebtsDue
    );
    const simulatedSafeToSpend = round2(
      simIncome -
        simCardBills -
        simFixedCosts -
        simVariableCosts -
        personDebtsDue +
        leftoverCutSavings
    );

    runningBaselineNet = round2(runningBaselineNet + baselineSafeToSpend);
    runningSimulatedNet = round2(runningSimulatedNet + simulatedSafeToSpend);

    months.push({
      monthIndex: offset,
      monthKey,
      monthLabel,
      shortLabel,
      fullLabel,
      income: baselineMonthIncome,
      simulatedIncome: simIncome,
      incomeItems,
      cardBills: baselineCardBills,
      simulatedCardBills: simCardBills,
      installmentsAmount: monthInstallments,
      simulatedInstallmentsAmount: simInstallments,
      fixedCosts: baselineFixedCosts,
      simulatedFixedCosts: simFixedCosts,
      variableCosts: monthVariableCosts,
      simulatedVariableCosts: simVariableCosts,
      personDebtsDue,
      monthlyCutSavings,
      safeToSpend: baselineSafeToSpend,
      simulatedSafeToSpend,
      netBalance: runningBaselineNet,
      simulatedNetBalance: runningSimulatedNet,
      deltaSafeToSpend: round2(simulatedSafeToSpend - baselineSafeToSpend),
      deltaNetBalance: round2(runningSimulatedNet - runningBaselineNet),
      belowReserveFloor: runningBaselineNet < minReserveTarget,
      simulatedBelowReserveFloor: runningSimulatedNet < minReserveTarget,
    });
  }

  let peakInvoiceMonth = months[0];
  let simulatedPeakInvoiceMonth = months[0];
  let worstSafeToSpendMonth = months[0];
  let simulatedWorstSafeToSpendMonth = months[0];
  let lowestBalanceMonth = months[0];
  let simulatedLowestBalanceMonth = months[0];
  let monthsBelowReserveCount = 0;
  let simulatedMonthsBelowReserveCount = 0;

  for (const pt of months) {
    if (pt.cardBills > peakInvoiceMonth.cardBills) peakInvoiceMonth = pt;
    if (pt.simulatedCardBills > simulatedPeakInvoiceMonth.simulatedCardBills) {
      simulatedPeakInvoiceMonth = pt;
    }
    if (pt.safeToSpend < worstSafeToSpendMonth.safeToSpend) worstSafeToSpendMonth = pt;
    if (pt.simulatedSafeToSpend < simulatedWorstSafeToSpendMonth.simulatedSafeToSpend) {
      simulatedWorstSafeToSpendMonth = pt;
    }
    if (pt.netBalance < lowestBalanceMonth.netBalance) lowestBalanceMonth = pt;
    if (pt.simulatedNetBalance < simulatedLowestBalanceMonth.simulatedNetBalance) {
      simulatedLowestBalanceMonth = pt;
    }
    if (pt.belowReserveFloor) monthsBelowReserveCount += 1;
    if (pt.simulatedBelowReserveFloor) simulatedMonthsBelowReserveCount += 1;
  }

  const accumulatedMonthlyImpact = round2(
    months.reduce((sum, pt) => sum + pt.deltaSafeToSpend, 0)
  );
  const averageMonthlyImpact = round2(
    accumulatedMonthlyImpact / Math.max(1, months.length)
  );
  const lastMonth = months[months.length - 1];
  const totalTwelveMonthDelta = lastMonth ? lastMonth.deltaNetBalance : 0;

  const healthScore = computeHealthScore(months, false, minReserveTarget);
  const simulatedHealthScore = computeHealthScore(months, true, minReserveTarget);

  return {
    months,
    horizonMonths,
    estimatedMonthlyIncome,
    incomeSource,
    historicalVariableMonthly,
    appliedVariableMonthly,
    variableSpendMode,
    minReserveTarget,
    startingBalance,
    baselineSubscriptionsMonthly: round2(subsMonthly),
    peakInvoiceMonth,
    simulatedPeakInvoiceMonth,
    worstSafeToSpendMonth,
    simulatedWorstSafeToSpendMonth,
    lowestBalanceMonth,
    simulatedLowestBalanceMonth,
    monthsBelowReserveCount,
    simulatedMonthsBelowReserveCount,
    healthScore,
    simulatedHealthScore,
    accumulatedMonthlyImpact,
    averageMonthlyImpact,
    totalTwelveMonthDelta,
    activeScenarioCount: activeScenarios.length,
  };
}

/**
 * Avalia se uma nova compra (à vista ou parcelada) cabe no orçamento considerando
 * a projeção atual, reserva mínima e o melhor cartão disponível para o valor.
 */
export function evaluatePurchaseAffordability(params: {
  totalAmount: number;
  installments: number;
  startMonthOffset: number;
  baseInput: TwelveMonthProjectionInput;
  cards?: CreditCardSummary[];
}): PurchaseAffordabilityResult {
  const safeAmount = Math.max(0, round2(params.totalAmount));
  const safeInst = Math.max(1, Math.min(36, Math.round(params.installments || 1)));
  const parcelAmount = round2(safeAmount / safeInst);

  const testScenario: WhatIfScenario = {
    id: "__affordability_probe__",
    enabled: true,
    type: "new_installment_purchase",
    title: "Compra simulada",
    totalAmount: safeAmount,
    installments: safeInst,
    startMonthOffset: Math.max(0, Math.round(params.startMonthOffset || 0)),
  };

  const sim = buildTwelveMonthProjection({
    ...params.baseInput,
    scenarios: [...(params.baseInput.scenarios || []), testScenario],
  });

  const worstMonth = sim.simulatedWorstSafeToSpendMonth;
  const lowestBalance = sim.simulatedLowestBalanceMonth;
  const reserve = sim.minReserveTarget;

  const cardRec = recommendBestCardToday(params.cards || [], params.baseInput.referenceDate, safeAmount);

  let verdict: AffordabilityVerdict = "comfortable";
  let label = "Cabe com folga";
  let explanation = `Parcela de R$ ${formatBRLAmount(parcelAmount)} mantém todos os meses no azul e acima da reserva mínima.`;

  if (lowestBalance.simulatedNetBalance < 0 || worstMonth.simulatedSafeToSpend < -250) {
    verdict = "deficit";
    label = "Vai faltar saldo";
    explanation = `Em ${worstMonth.fullLabel}, sua sobra cairia para R$ ${formatBRLAmount(worstMonth.simulatedSafeToSpend)} e o menor saldo acumulado seria R$ ${formatBRLAmount(lowestBalance.simulatedNetBalance)}.`;
  } else if (
    (reserve > 0 && lowestBalance.simulatedNetBalance < reserve) ||
    worstMonth.simulatedSafeToSpend < 0
  ) {
    verdict = "tight";
    label = "Fica apertado";
    explanation =
      reserve > 0 && lowestBalance.simulatedNetBalance < reserve
        ? `Rompe sua reserva mínima de R$ ${formatBRLAmount(reserve)} em ${lowestBalance.fullLabel} (saldo de R$ ${formatBRLAmount(lowestBalance.simulatedNetBalance)}).`
        : `Em ${worstMonth.fullLabel}, a sobra mensal fica negativa (R$ ${formatBRLAmount(worstMonth.simulatedSafeToSpend)}), exigindo uso do saldo em conta.`;
  } else if (
    worstMonth.simulatedIncome > 0 &&
    worstMonth.simulatedSafeToSpend / worstMonth.simulatedIncome < 0.12
  ) {
    verdict = "caution";
    label = "Cabe com atenção";
    explanation = `Cabe no orçamento, mas deixa margem menor que 12% em ${worstMonth.fullLabel} (sobra de R$ ${formatBRLAmount(worstMonth.simulatedSafeToSpend)}).`;
  }

  return {
    verdict,
    label,
    explanation,
    parcelAmount,
    worstMonthLabel: worstMonth.fullLabel,
    worstMonthSafeAfter: worstMonth.simulatedSafeToSpend,
    lowestBalanceAfter: lowestBalance.simulatedNetBalance,
    recommendedCard: cardRec.bestCard,
  };
}

/**
 * Avalia os cartões de crédito e recomenda qual passar hoje com base nos dias
 * até o fechamento/vencimento da fatura e no limite disponível (opcionalmente validando um valor de compra).
 */
export function recommendBestCardToday(
  cards: CreditCardSummary[],
  referenceDate: Date = new Date(),
  purchaseAmount?: number
): CardRecommendationResult {
  if (!cards || cards.length === 0) {
    return {
      bestCard: null,
      ranking: [],
      summaryReason: "Nenhum cartão cadastrado para comparar no momento.",
    };
  }

  const targetPurchase =
    typeof purchaseAmount === "number" && Number.isFinite(purchaseAmount) && purchaseAmount > 0
      ? round2(purchaseAmount)
      : 0;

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
    const fitsPurchase = targetPurchase > 0 ? availableLimit >= targetPurchase : availableLimit > 0;

    const score = !fitsPurchase
      ? -1000 + daysUntilDue + Math.min(availableLimit / 1000, 10)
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
      fitsPurchase,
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
    const isTop = idx === 0 && item.fitsPurchase;
    const dueDaysLabel = item.daysUntilDue === 1 ? "1 dia" : `${item.daysUntilDue} dias`;
    const closingDaysLabel =
      item.daysUntilClosing === 1 ? "1 dia" : `${item.daysUntilClosing} dias`;

    let badge = `#${idx + 1}`;
    let reason = "";

    if (!item.fitsPurchase) {
      badge = targetPurchase > 0 ? "Limite insuficiente" : "Sem limite";
      reason =
        targetPurchase > 0
          ? `Limite livre de R$ ${formatBRLAmount(item.availableLimit)} não cobre R$ ${formatBRLAmount(targetPurchase)}.`
          : `Limite comprometido neste ciclo (fecha em ${closingFormatted}).`;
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
    ? bestCard.fitsPurchase
      ? `Passe no ${bestCard.cardName}: ${bestCard.reason}`
      : targetPurchase > 0
      ? `Nenhum cartão possui R$ ${formatBRLAmount(targetPurchase)} de limite disponível neste ciclo.`
      : "Todos os cartões estão com o limite comprometido no ciclo atual."
    : "Nenhum cartão disponível.";

  return {
    bestCard,
    ranking,
    summaryReason,
  };
}
