import {
  AccountSummary,
  CreditCardSummary,
  DashboardData,
  ExtratoTransaction,
  Person,
  PersonDebt,
} from "@/types/finance";
import { getBillingCycleByOffset } from "@/lib/billingCycle";
import { computePeopleDebtSummary } from "@/lib/peopleSummary";

export interface WrappedMerchantVillain {
  name: string;
  amount: number;
  count: number;
  categoryName: string;
  categoryColor: string;
  sharePercent: number;
}

export interface WrappedTagStat {
  tag: string;
  amount: number;
  count: number;
  isExplicitTag: boolean;
}

export interface WrappedVrVaStats {
  hasVrVa: boolean;
  balance: number;
  spentThisMonth: number;
  remainingBusinessDays: number;
  dailyAllowance: number;
  statusLabel: string;
}

export interface WrappedCreditUsage {
  totalInvoices: number;
  totalLimit: number;
  utilizationPercent: number;
  cardsCount: number;
  highestCardName: string | null;
  highestCardPercent: number;
  nextClosingDays: number | null;
}

export type ScoreTier = "Excelente" | "Saudável" | "Em Equilíbrio" | "Alerta" | "Crítico";

export interface WrappedFinancialScore {
  score: number;
  tier: ScoreTier;
  recommendation: string;
  nextMonthSpendingGoal: number;
  nextMonthSavingsGoal: number;
  pillars: {
    label: string;
    score: number;
    maxScore: number;
  }[];
}

export interface MonthlyWrappedData {
  monthName: string;
  monthShort: string;
  previousMonthName: string;
  year: number;
  currentMonthSpent: number;
  previousMonthSpent: number;
  spentDiffAmount: number;
  spentDiffPercent: number;
  monthlyIncome: number;
  totalSaved: number;
  savingsRate: number;
  cofrinhoBalance: number;
  totalAccountsBalance: number;
  safeToSpendAmount: number;
  safeToSpendDaily: number;
  fixedExpenses: number;
  variableExpenses: number;
  transactionCount: number;
  dailyAverageSpent: number;
  topVillains: WrappedMerchantVillain[];
  topTags: WrappedTagStat[];
  vrVa: WrappedVrVaStats;
  creditUsage: WrappedCreditUsage;
  score: WrappedFinancialScore;
}

export type AlertSeverity = "high" | "medium" | "info";
export type AlertCategory = "budget" | "card" | "subscription" | "split" | "wrapped";

export interface PredictiveAlert {
  id: string;
  title: string;
  description: string;
  severity: AlertSeverity;
  category: AlertCategory;
  amount?: number;
  actionLabel?: string;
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

function formatBRLCompact(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function getTxMonthPrefix(tx: ExtratoTransaction): string {
  const raw = (tx.competenceDate || tx.transactionDate || "").split("T")[0];
  return raw.slice(0, 7);
}

function countRemainingBusinessDaysInMonth(refDate: Date): number {
  const year = refDate.getFullYear();
  const month = refDate.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  const startDay = refDate.getDate();

  let businessDays = 0;
  for (let day = startDay; day <= lastDay; day++) {
    const dow = new Date(year, month, day).getDay();
    if (dow !== 0 && dow !== 6) {
      businessDays += 1;
    }
  }
  return Math.max(1, businessDays);
}

function isVrVaAccount(acc: AccountSummary): boolean {
  if (acc.type === "vr" || acc.type === "va" || acc.logoType === "vr") {
    return true;
  }
  return /\b(vr|va|refei[çc][ãa]o|alimenta[çc][ãa]o)\b/i.test(acc.name || "");
}

function isVrVaTransaction(tx: ExtratoTransaction): boolean {
  const method = (tx.paymentMethod || "").toLowerCase();
  const accType = (tx.accountType || "").toLowerCase();
  const accName = (tx.accountOrCard || tx.accountName || "").toLowerCase();
  return (
    method === "vr" ||
    method === "va" ||
    accType === "vr" ||
    accType === "va" ||
    /\b(vr|va|refei[çc][ãa]o|alimenta[çc][ãa]o)\b/i.test(accName)
  );
}

function normalizeMerchantName(title: string): string {
  return (title || "Outros")
    .replace(/\(Parcela \d+\/\d+\)/gi, "")
    .replace(/#[\p{L}\p{N}_-]+/gu, "")
    .trim();
}

function extractExplicitTags(tx: ExtratoTransaction): string[] {
  const source = `${tx.title || ""} ${tx.description || ""}`;
  const matches = source.match(/#[\p{L}\p{N}_-]+/gu) || [];
  return matches
    .filter((tag) => !tag.toLowerCase().startsWith("#hora_"))
    .map((tag) => tag.toLowerCase());
}

/**
 * Consolida o Cofrinho Wrapped Mensal com comparativo mês a mês,
 * top vilões/#tags, eficiência VR/VA, uso de cartão e Score de Saúde Financeira.
 */
export function computeMonthlyWrapped(
  dashboardData: DashboardData,
  allTransactions: ExtratoTransaction[],
  refDate: Date = new Date()
): MonthlyWrappedData {
  const currentYear = refDate.getFullYear();
  const currentMonthIdx = refDate.getMonth();
  const currentDay = Math.max(1, refDate.getDate());
  const currentPrefix = `${currentYear}-${String(currentMonthIdx + 1).padStart(2, "0")}`;

  const prevMonthDate = new Date(currentYear, currentMonthIdx - 1, 1);
  const prevPrefix = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, "0")}`;

  const monthName = dashboardData.monthOverview?.month || MONTH_NAMES_PT[currentMonthIdx] || "Mês";
  const monthShort = dashboardData.monthOverview?.monthShort || MONTH_SHORTS_PT[currentMonthIdx] || "MÊS";
  const previousMonthName = MONTH_NAMES_PT[prevMonthDate.getMonth()] || "Mês anterior";

  const visibleTxs = (allTransactions || []).filter((tx) => !tx.isHidden);

  const currentMonthExpenses = visibleTxs.filter(
    (tx) =>
      tx.type === "expense" &&
      tx.status !== "pending" &&
      getTxMonthPrefix(tx) === currentPrefix
  );

  const previousMonthExpenses = visibleTxs.filter(
    (tx) =>
      tx.type === "expense" &&
      tx.status !== "pending" &&
      getTxMonthPrefix(tx) === prevPrefix
  );

  const currentMonthIncomes = visibleTxs.filter(
    (tx) =>
      tx.type === "income" &&
      tx.status !== "pending" &&
      getTxMonthPrefix(tx) === currentPrefix
  );

  const summedCurrentExpenses = Number(
    currentMonthExpenses.reduce((sum, tx) => sum + Number(tx.amount || 0), 0).toFixed(2)
  );
  const currentMonthSpent =
    summedCurrentExpenses > 0
      ? summedCurrentExpenses
      : Number(dashboardData.monthOverview?.totalSpent || dashboardData.cashFlow?.expense || 0);

  const previousMonthSpent = Number(
    previousMonthExpenses.reduce((sum, tx) => sum + Number(tx.amount || 0), 0).toFixed(2)
  );

  const spentDiffAmount = Number((currentMonthSpent - previousMonthSpent).toFixed(2));
  const spentDiffPercent =
    previousMonthSpent > 0
      ? Number((((currentMonthSpent - previousMonthSpent) / previousMonthSpent) * 100).toFixed(1))
      : 0;

  const summedIncome = Number(
    currentMonthIncomes.reduce((sum, tx) => sum + Number(tx.amount || 0), 0).toFixed(2)
  );
  const realizedOrCashFlowIncome =
    summedIncome > 0 ? summedIncome : Number(dashboardData.cashFlow?.income || 0);
  const expectedMonthlyIncome = Number(
    dashboardData.cashFlow?.expectedIncome || dashboardData.expectedMonthlyIncome || 0
  );
  const monthlyIncome = Math.max(realizedOrCashFlowIncome, expectedMonthlyIncome);

  const totalSaved = Number((monthlyIncome - currentMonthSpent).toFixed(2));
  const savingsRate =
    monthlyIncome > 0
      ? Number(Math.max(-100, Math.min(100, (totalSaved / monthlyIncome) * 100)).toFixed(1))
      : 0;

  const accounts = dashboardData.accounts || [];
  const cofrinhoBalance = Number(
    accounts
      .filter((a) => a.isIsolated || a.type === "savings" || a.logoType === "cofrinho")
      .reduce((sum, a) => sum + Number(a.amount || 0), 0)
      .toFixed(2)
  );

  // Top 3 estabelecimentos vilões do mês
  const merchantMap = new Map<
    string,
    { name: string; amount: number; count: number; categoryName: string; categoryColor: string }
  >();
  const tagMap = new Map<string, { tag: string; amount: number; count: number; isExplicitTag: boolean }>();

  let fixedExpenses = 0;
  let variableExpenses = 0;

  for (const tx of currentMonthExpenses) {
    const amt = Number(tx.amount || 0);
    if (tx.isFixed) {
      fixedExpenses += amt;
    } else {
      variableExpenses += amt;
    }

    const cleanName = normalizeMerchantName(tx.title || "Despesa") || "Despesa";
    const key = cleanName.toLowerCase();
    const existing = merchantMap.get(key);
    if (existing) {
      existing.amount += amt;
      existing.count += 1;
    } else {
      merchantMap.set(key, {
        name: cleanName,
        amount: amt,
        count: 1,
        categoryName: tx.categoryName || "Geral",
        categoryColor: tx.categoryColor || "#ccff00",
      });
    }

    const explicitTags = extractExplicitTags(tx);
    if (explicitTags.length > 0) {
      for (const tg of explicitTags) {
        const tagEntry = tagMap.get(tg);
        if (tagEntry) {
          tagEntry.amount += amt;
          tagEntry.count += 1;
        } else {
          tagMap.set(tg, { tag: tg, amount: amt, count: 1, isExplicitTag: true });
        }
      }
    } else if (tx.categoryName) {
      const syntheticTag = `#${tx.categoryName
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "")}`;
      if (syntheticTag.length > 1) {
        const tagEntry = tagMap.get(syntheticTag);
        if (tagEntry) {
          tagEntry.amount += amt;
          tagEntry.count += 1;
        } else {
          tagMap.set(syntheticTag, {
            tag: syntheticTag,
            amount: amt,
            count: 1,
            isExplicitTag: false,
          });
        }
      }
    }
  }

  // Fallback para categorias do dashboard caso não haja transações detalhadas
  if (merchantMap.size === 0 && dashboardData.monthOverview?.categories?.length) {
    for (const cat of dashboardData.monthOverview.categories.slice(0, 3)) {
      merchantMap.set(cat.name.toLowerCase(), {
        name: cat.name,
        amount: Number(cat.amount || 0),
        count: 1,
        categoryName: cat.name,
        categoryColor: cat.color || "#ccff00",
      });
      const syntheticTag = `#${cat.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "")}`;
      if (syntheticTag.length > 1) {
        tagMap.set(syntheticTag, {
          tag: syntheticTag,
          amount: Number(cat.amount || 0),
          count: 1,
          isExplicitTag: false,
        });
      }
    }
  }

  const totalForShare = currentMonthSpent > 0 ? currentMonthSpent : 1;
  const topVillains: WrappedMerchantVillain[] = Array.from(merchantMap.values())
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)
    .map((m) => ({
      ...m,
      amount: Number(m.amount.toFixed(2)),
      sharePercent: Math.min(100, Math.round((m.amount / totalForShare) * 100)),
    }));

  const topTags: WrappedTagStat[] = Array.from(tagMap.values())
    .sort((a, b) => {
      if (a.isExplicitTag !== b.isExplicitTag) {
        return a.isExplicitTag ? -1 : 1;
      }
      return b.amount - a.amount;
    })
    .slice(0, 4)
    .map((t) => ({
      ...t,
      amount: Number(t.amount.toFixed(2)),
    }));

  // Eficiência VR/VA
  const vrVaAccounts = accounts.filter(isVrVaAccount);
  const vrVaBalance = Number(
    vrVaAccounts.reduce((sum, a) => sum + Number(a.amount || 0), 0).toFixed(2)
  );
  const vrVaSpentThisMonth = Number(
    currentMonthExpenses
      .filter(isVrVaTransaction)
      .reduce((sum, tx) => sum + Number(tx.amount || 0), 0)
      .toFixed(2)
  );
  const remainingBusinessDays = countRemainingBusinessDaysInMonth(refDate);
  const dailyAllowance = Number((Math.max(0, vrVaBalance) / remainingBusinessDays).toFixed(2));

  let vrVaStatusLabel = "Sem saldo VR/VA";
  if (vrVaAccounts.length > 0) {
    if (dailyAllowance >= 45) vrVaStatusLabel = "Fôlego confortável";
    else if (dailyAllowance >= 25) vrVaStatusLabel = "Ritmo equilibrado";
    else if (dailyAllowance > 0) vrVaStatusLabel = "Modo economia";
    else vrVaStatusLabel = "Saldo zerado";
  }

  // Uso de cartão de crédito
  const cards: CreditCardSummary[] =
    dashboardData.creditCards && dashboardData.creditCards.length > 0
      ? dashboardData.creditCards
      : dashboardData.creditCard
      ? [dashboardData.creditCard]
      : [];

  const totalCardInvoices = Number(
    (
      dashboardData.totalInvoices ||
      cards.reduce((sum, c) => sum + Number(c.spent || 0), 0)
    ).toFixed(2)
  );
  const totalCardLimit = Number(
    cards.reduce((sum, c) => sum + Number(c.limit || 0), 0).toFixed(2)
  );
  const utilizationPercent =
    totalCardLimit > 0 ? Math.min(100, Math.round((totalCardInvoices / totalCardLimit) * 100)) : 0;

  const sortedByUsage = [...cards].sort((a, b) => (b.percentage || 0) - (a.percentage || 0));
  const highestCard = sortedByUsage[0] || null;
  const nextClosingDays =
    cards.length > 0
      ? Math.min(...cards.map((c) => (typeof c.closingDays === "number" ? c.closingDays : 30)))
      : null;

  // Score de Saúde Financeira (0 a 100)
  // Pilar 1: Taxa de economia / Saldo do mês (0-30)
  let savingsScore = 15;
  if (monthlyIncome > 0) {
    if (savingsRate >= 25) savingsScore = 30;
    else if (savingsRate >= 15) savingsScore = 25;
    else if (savingsRate >= 5) savingsScore = 18;
    else if (savingsRate >= 0) savingsScore = 12;
    else savingsScore = Math.max(0, Math.round(10 + savingsRate / 10));
  } else if (totalSaved >= 0) {
    savingsScore = 16;
  }

  // Pilar 2: Adesão ao orçamento mensal (0-25)
  const limitPlanned = Number(dashboardData.monthOverview?.limitPlanned || 0);
  let budgetScore = 18;
  if (limitPlanned > 0) {
    const budgetRatio = currentMonthSpent / limitPlanned;
    if (budgetRatio <= 0.75) budgetScore = 25;
    else if (budgetRatio <= 0.95) budgetScore = 20;
    else if (budgetRatio <= 1.05) budgetScore = 14;
    else if (budgetRatio <= 1.25) budgetScore = 8;
    else budgetScore = 3;
  }

  // Pilar 3: Saúde do Cartão de Crédito (0-25)
  let cardScore = 22;
  if (totalCardLimit > 0) {
    if (utilizationPercent <= 25) cardScore = 25;
    else if (utilizationPercent <= 45) cardScore = 20;
    else if (utilizationPercent <= 70) cardScore = 13;
    else if (utilizationPercent <= 90) cardScore = 7;
    else cardScore = 2;
  }

  // Pilar 4: Liquidez, Cofrinho & Safe to Spend (0-20)
  let reserveScore = 8;
  const safeAmount = Number(dashboardData.safeToSpend?.amount || 0);
  if (cofrinhoBalance > 0 && safeAmount > 0) {
    reserveScore = 20;
  } else if (cofrinhoBalance > 0 || safeAmount > 1000) {
    reserveScore = 15;
  } else if (safeAmount > 0) {
    reserveScore = 10;
  } else {
    reserveScore = 4;
  }

  const finalScore = Math.max(
    0,
    Math.min(100, Math.round(savingsScore + budgetScore + cardScore + reserveScore))
  );

  let tier: ScoreTier = "Em Equilíbrio";
  if (finalScore >= 85) tier = "Excelente";
  else if (finalScore >= 70) tier = "Saudável";
  else if (finalScore >= 50) tier = "Em Equilíbrio";
  else if (finalScore >= 30) tier = "Alerta";
  else tier = "Crítico";

  let recommendation =
    "Mantenha o acompanhamento semanal das categorias líderes e direcione o saldo livre para o Cofrinho.";
  if (utilizationPercent > 60) {
    recommendation = `Seus cartões atingiram ${utilizationPercent}% do limite total. Priorize pagamentos no débito/Pix até o próximo fechamento.`;
  } else if (monthlyIncome > 0 && totalSaved < 0) {
    recommendation = `Os gastos superaram as entradas em ${formatBRLCompact(Math.abs(totalSaved))}. Reduza despesas em ${topVillains[0]?.name || "vilões do mês"} para reequilibrar o ciclo.`;
  } else if (limitPlanned > 0 && currentMonthSpent > limitPlanned) {
    recommendation = `Você ultrapassou a meta mensal em ${formatBRLCompact(currentMonthSpent - limitPlanned)}. Defina um teto diário menor na próxima virada.`;
  } else if (finalScore >= 80) {
    recommendation = `Excelente controle! Você preservou ${savingsRate > 0 ? `${savingsRate}%` : "parte"} da sua renda — ótimo momento para turbinar sua reserva no Cofrinho.`;
  }

  const baseTarget = limitPlanned > 0 ? limitPlanned : currentMonthSpent || 3000;
  const nextMonthSpendingGoal = Number(
    (finalScore < 65 ? baseTarget * 0.9 : baseTarget * 0.95).toFixed(2)
  );
  const nextMonthSavingsGoal = Number(
    Math.max(
      monthlyIncome > 0 ? monthlyIncome * 0.2 : 500,
      totalSaved > 0 ? totalSaved * 1.1 : 500
    ).toFixed(2)
  );

  return {
    monthName,
    monthShort,
    previousMonthName,
    year: currentYear,
    currentMonthSpent,
    previousMonthSpent,
    spentDiffAmount,
    spentDiffPercent,
    monthlyIncome,
    totalSaved,
    savingsRate,
    cofrinhoBalance,
    totalAccountsBalance: Number(dashboardData.totalAccountsBalance || 0),
    safeToSpendAmount: Number(dashboardData.safeToSpend?.amount || 0),
    safeToSpendDaily: Number(dashboardData.safeToSpend?.dailyFree || 0),
    fixedExpenses: Number(fixedExpenses.toFixed(2)),
    variableExpenses: Number(variableExpenses.toFixed(2)),
    transactionCount: currentMonthExpenses.length,
    dailyAverageSpent: Number((currentMonthSpent / currentDay).toFixed(2)),
    topVillains,
    topTags,
    vrVa: {
      hasVrVa: vrVaAccounts.length > 0 || vrVaSpentThisMonth > 0,
      balance: vrVaBalance,
      spentThisMonth: vrVaSpentThisMonth,
      remainingBusinessDays,
      dailyAllowance,
      statusLabel: vrVaStatusLabel,
    },
    creditUsage: {
      totalInvoices: totalCardInvoices,
      totalLimit: totalCardLimit,
      utilizationPercent,
      cardsCount: cards.length,
      highestCardName: highestCard?.cardName || null,
      highestCardPercent: highestCard?.percentage || 0,
      nextClosingDays,
    },
    score: {
      score: finalScore,
      tier,
      recommendation,
      nextMonthSpendingGoal,
      nextMonthSavingsGoal,
      pillars: [
        { label: "Economia", score: savingsScore, maxScore: 30 },
        { label: "Orçamento", score: budgetScore, maxScore: 25 },
        { label: "Cartões", score: cardScore, maxScore: 25 },
        { label: "Reserva", score: reserveScore, maxScore: 20 },
      ],
    },
  };
}

/**
 * Gera lista priorizada de alertas preditivos a partir do ritmo de gastos,
 * fechamento/vencimento de cartões, assinaturas próximas e rateios em aberto.
 */
export function computePredictiveAlerts(
  dashboardData: DashboardData,
  allTransactions: ExtratoTransaction[],
  people: Person[],
  refDate: Date = new Date(),
  personDebts: PersonDebt[] = []
): PredictiveAlert[] {
  const alerts: PredictiveAlert[] = [];

  const year = refDate.getFullYear();
  const monthIdx = refDate.getMonth();
  const currentDay = Math.max(1, refDate.getDate());
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const currentPrefix = `${year}-${String(monthIdx + 1).padStart(2, "0")}`;
  const todayMidnightMs = new Date(year, monthIdx, refDate.getDate()).getTime();

  // (a) Alerta de ritmo de gastos (burn rate)
  const visibleTxs = (allTransactions || []).filter((tx) => !tx.isHidden);
  const currentMonthSpentFromTxs = visibleTxs
    .filter(
      (tx) =>
        tx.type === "expense" &&
        tx.status !== "pending" &&
        getTxMonthPrefix(tx) === currentPrefix
    )
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

  const currentMonthSpent =
    currentMonthSpentFromTxs > 0
      ? currentMonthSpentFromTxs
      : Number(dashboardData.monthOverview?.totalSpent || dashboardData.cashFlow?.expense || 0);

  const monthlyIncome = Math.max(
    Number(dashboardData.cashFlow?.income || 0),
    Number(dashboardData.cashFlow?.expectedIncome || dashboardData.expectedMonthlyIncome || 0)
  );
  const limitPlanned = Number(dashboardData.monthOverview?.limitPlanned || 0);
  const ceiling =
    limitPlanned > 0 && monthlyIncome > 0
      ? Math.min(limitPlanned, monthlyIncome)
      : limitPlanned > 0
      ? limitPlanned
      : monthlyIncome;

  if (currentMonthSpent > 0 && ceiling > 0) {
    const dailyRate = currentMonthSpent / currentDay;
    const projectedTotal = Number((dailyRate * daysInMonth).toFixed(2));

    if (projectedTotal > ceiling) {
      const excess = Number((projectedTotal - ceiling).toFixed(2));
      const excessRatio = projectedTotal / ceiling;
      const targetLabel =
        monthlyIncome > 0 && ceiling === monthlyIncome ? "sua renda mensal" : "a meta do mês";

      alerts.push({
        id: "budget-burn-rate",
        title: "Ritmo de gastos acima do previsto",
        description: `No ritmo atual (${formatBRLCompact(dailyRate)}/dia), a projeção de fechamento é ${formatBRLCompact(projectedTotal)} — ${formatBRLCompact(excess)} acima de ${targetLabel}.`,
        severity: excessRatio >= 1.15 ? "high" : "medium",
        category: "budget",
        amount: projectedTotal,
        actionLabel: "Revisar orçamento",
      });
    }
  }

  // (b) Cartões fechando em até 3 dias ou vencendo em até 3 dias
  const cards: CreditCardSummary[] =
    dashboardData.creditCards && dashboardData.creditCards.length > 0
      ? dashboardData.creditCards
      : dashboardData.creditCard
      ? [dashboardData.creditCard]
      : [];

  for (const card of cards) {
    const cardKey = card.id || card.cardName;
    if (typeof card.closingDays === "number" && card.closingDays >= 0 && card.closingDays <= 3) {
      alerts.push({
        id: `card-closing-${cardKey}`,
        title:
          card.closingDays === 0
            ? `Fatura ${card.cardName} fecha hoje`
            : `Fatura ${card.cardName} fecha em ${card.closingDays} ${card.closingDays === 1 ? "dia" : "dias"}`,
        description: `Fatura atual em ${formatBRLCompact(card.spent)} (${card.percentage}% do limite). Compras a partir do fechamento entram no próximo ciclo.`,
        severity: card.closingDays <= 1 ? "high" : "medium",
        category: "card",
        amount: card.spent,
        actionLabel: "Ver fatura",
      });
    }

    if (card.dueDay) {
      const cyclesToCheck = [
        getBillingCycleByOffset(card.closingDay || 24, card.dueDay, -1, refDate),
        getBillingCycleByOffset(card.closingDay || 24, card.dueDay, 0, refDate),
      ];

      for (const cycle of cyclesToCheck) {
        const [dy, dm, dd] = cycle.dueDate.split("-").map(Number);
        const dueMidnightMs = new Date(dy, (dm || 1) - 1, dd || 1).getTime();
        const daysUntilDue = Math.round((dueMidnightMs - todayMidnightMs) / (1000 * 60 * 60 * 24));

        if (daysUntilDue >= 0 && daysUntilDue <= 3) {
          alerts.push({
            id: `card-due-${cardKey}-${cycle.cycleKey}`,
            title:
              daysUntilDue === 0
                ? `Vencimento ${card.cardName} hoje`
                : `Vencimento ${card.cardName} em ${daysUntilDue} ${daysUntilDue === 1 ? "dia" : "dias"}`,
            description: `Prepare o pagamento da fatura de ${card.cardName} (${formatBRLCompact(card.spent)}) para evitar juros e encargos.`,
            severity: "high",
            category: "card",
            amount: card.spent,
            actionLabel: "Pagar fatura",
          });
          break;
        }
      }
    }
  }

  // (c) Assinaturas previstas nos próximos 5 dias com valor somado
  const upcomingSubscriptions = (dashboardData.subscriptions?.items || []).filter(
    (item) => item.status === "pending" && item.daysUntilNext >= 0 && item.daysUntilNext <= 5
  );

  if (upcomingSubscriptions.length > 0) {
    const totalUpcoming = Number(
      upcomingSubscriptions.reduce((sum, s) => sum + Number(s.amount || 0), 0).toFixed(2)
    );
    const previewNames = upcomingSubscriptions
      .slice(0, 3)
      .map((s) => s.name)
      .join(", ");
    const extraCount = upcomingSubscriptions.length - 3;
    const namesSummary =
      extraCount > 0 ? `${previewNames} e mais ${extraCount}` : previewNames;

    alerts.push({
      id: "subscriptions-upcoming-5d",
      title: `${upcomingSubscriptions.length} ${upcomingSubscriptions.length === 1 ? "assinatura prevista" : "assinaturas previstas"} em até 5 dias`,
      description: `Cobranças de ${namesSummary} somam ${formatBRLCompact(totalUpcoming)} nos próximos dias.`,
      severity:
        totalUpcoming >= 150 || upcomingSubscriptions.some((s) => s.daysUntilNext <= 1)
          ? "medium"
          : "info",
      category: "subscription",
      amount: totalUpcoming,
      actionLabel: "Ver assinaturas",
    });
  }

  // (d) Pendências de amigos (splits da fatura atual/vencidas + dívidas "Eu devo")
  const debtSummary = computePeopleDebtSummary(people || [], allTransactions || [], {
    creditCards: dashboardData.creditCards || [],
    personDebts,
    refDate,
  });
  if (debtSummary.totalOwed > 0) {
    const debtorsLabel =
      debtSummary.debtorsCount === 1
        ? "1 amigo com parcela em aberto na fatura"
        : `${debtSummary.debtorsCount} amigos com parcelas em aberto na fatura`;

    alerts.push({
      id: "splits-pending-receivables",
      title: `Pendências de amigos na fatura`,
      description: `${debtorsLabel}, totalizando ${formatBRLCompact(debtSummary.totalOwed)} para receber via Pix.`,
      severity: debtSummary.totalOwed >= 250 ? "medium" : "info",
      category: "split",
      amount: debtSummary.totalOwed,
      actionLabel: "Cobrar amigos",
    });
  }

  // (d2) Dívidas "Eu devo" atrasadas ou vencendo em até 5 dias
  const urgentPayables = debtSummary.summaries.filter(
    (s) =>
      s.payableRemainingAfterPix > 0 &&
      s.nextPayableDaysUntil !== undefined &&
      s.nextPayableDaysUntil <= 5
  );
  if (urgentPayables.length > 0) {
    const hasOverdue = urgentPayables.some((s) => (s.nextPayableDaysUntil ?? 0) < 0);
    const urgentTotal = urgentPayables.reduce((sum, s) => sum + s.payableRemainingAfterPix, 0);
    const first = urgentPayables[0];
    const deadlineText =
      (first.nextPayableDaysUntil ?? 0) < 0
        ? `atrasada há ${Math.abs(first.nextPayableDaysUntil ?? 0)} dia(s)`
        : first.nextPayableDaysUntil === 0
        ? "vence hoje"
        : `vence em ${first.nextPayableDaysUntil} dia(s)`;

    alerts.push({
      id: "person-debts-payable-urgent",
      title: hasOverdue ? "Você tem dívida atrasada com amigo" : "Prazo próximo para pagar amigo",
      description:
        urgentPayables.length === 1
          ? `Você deve ${formatBRLCompact(first.payableRemainingAfterPix)} para ${first.person.name} (${deadlineText}).`
          : `Você tem ${urgentPayables.length} pessoas para pagar em breve, totalizando ${formatBRLCompact(urgentTotal)}.`,
      severity: hasOverdue ? "high" : "medium",
      category: "split",
      amount: urgentTotal,
      actionLabel: "Ver pessoas",
    });
  }

  // (e) Convite contextual para o Cofrinho Wrapped
  alerts.push({
    id: `wrapped-monthly-${currentPrefix}`,
    title: `Seu Cofrinho Wrapped de ${dashboardData.monthOverview?.month || MONTH_NAMES_PT[monthIdx]}`,
    description: "Confira o resumo estilo Stories com seus maiores vilões, fôlego de VR/VA e Score financeiro.",
    severity: "info",
    category: "wrapped",
    actionLabel: "Abrir Wrapped",
  });

  const severityRank: Record<AlertSeverity, number> = {
    high: 0,
    medium: 1,
    info: 2,
  };
  const categoryRank: Record<AlertCategory, number> = {
    card: 0,
    budget: 1,
    subscription: 2,
    split: 3,
    wrapped: 4,
  };

  return alerts.sort((a, b) => {
    const sDiff = severityRank[a.severity] - severityRank[b.severity];
    if (sDiff !== 0) return sDiff;
    return categoryRank[a.category] - categoryRank[b.category];
  });
}
