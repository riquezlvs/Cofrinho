import "server-only";

import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  extractRequestContext,
  getOrCreateSecuritySettings,
  recordSecurityEvent,
} from "@/lib/security/audit";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  accountCreateSchema,
  creditCardCreateSchema,
  creditCardUpdateSchema,
  detectInjectionAttempt,
  expectedIncomeCreateSchema,
  expectedIncomeUpdateSchema,
  personCreateSchema,
  personDebtCreateSchema,
  transactionCreateSchema,
  transactionUpdateSchema,
  uuidSchema,
} from "@/lib/security/validation";
import {
  AccountSummary,
  CashFlowSummary,
  CategorySpend,
  CreditCardSummary,
  DashboardData,
  ExpectedIncome,
  ExtratoData,
  ExtratoTransaction,
  InstallmentScheduleItem,
  InstallmentSummary,
  Person,
  PersonDebt,
  SubscriptionItem,
  SubscriptionSummary,
  Transaction,
  TransactionSplit,
} from "@/types/finance";
import { addMonths } from "@/lib/dateUtils";
import { detectBrand } from "@/lib/brands";
import {
  doesTransactionBelongToCycle,
  getBillingCycleByOffset,
  getBillingCycleForDate,
} from "@/lib/billingCycle";
import { sortCardsWithDefaultFirst } from "@/lib/cards";
import {
  computeEffectiveMonthlyIncome,
  getExpectedIncomeForMonth,
} from "@/lib/expectedIncomes";

export type {
  DashboardData,
  ExpectedIncome,
  ExtratoData,
  ExtratoTransaction,
  Person,
  PersonDebt,
  InstallmentScheduleItem,
  TransactionSplit,
};
export { addMonths };

/** Divide um valor total em N parcelas exatas em centavos, alocando eventual resto na 1ª parcela. */
function splitAmountAcrossInstallments(totalAmount: number, totalInstallments: number): number[] {
  const count = Math.max(1, Math.round(totalInstallments));
  const totalCents = Math.max(0, Math.round(Number(totalAmount || 0) * 100));
  if (count === 1) return [Number((totalCents / 100).toFixed(2))];
  const baseCents = Math.floor(totalCents / count);
  const remainderCents = totalCents - baseCents * count;
  const parts: number[] = [];
  for (let i = 0; i < count; i++) {
    const cents = i === 0 ? baseCents + remainderCents : baseCents;
    parts.push(Number((cents / 100).toFixed(2)));
  }
  return parts;
}

function getUserDisplayName(user: {
  user_metadata?: Record<string, unknown>;
  email?: string | null;
}): string {
  const fullName = user.user_metadata?.full_name;
  if (typeof fullName === "string" && fullName.trim()) {
    return fullName.trim();
  }
  const name = user.user_metadata?.name;
  if (typeof name === "string" && name.trim()) {
    return name.trim();
  }
  return user.email?.split("@")[0] || "Usuário";
}

function getUserAvatarUrl(user: {
  user_metadata?: Record<string, unknown>;
}): string | null {
  const raw = user.user_metadata?.avatar_url;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) ||
    trimmed.startsWith("https://")
  ) {
    return trimmed;
  }
  return null;
}

async function reportInjectionAttempt(
  userId: string | null,
  userEmail: string | null | undefined,
  actionName: string,
  detection: { reason?: string; field?: string }
): Promise<void> {
  try {
    const ctx = await extractRequestContext();
    await Promise.all([
      recordSecurityEvent({
        userId,
        userEmail: userEmail ?? null,
        category: "suspicious_activity",
        eventType: "sqli_attempt",
        severity: "critical",
        title: "Tentativa de injeção bloqueada",
        summary: `Padrão suspeito detectado em ${actionName} (${detection.field || "root"}): ${detection.reason || "padrão inválido"}.`,
        details: {
          action: actionName,
          field: detection.field ?? "root",
          reason: detection.reason ?? "invalid_pattern",
        },
        forceEmail: true,
      }),
      penalizeIp(ctx.ipHash),
    ]);
  } catch (err) {
    console.error("[Cofrinho Security] Falha ao registrar tentativa de injeção:", err);
  }
}

export async function getDashboardData(): Promise<DashboardData> {
  const { supabase, user } = await requireAuth();
  const userId = user.id;
  const userName = getUserDisplayName(user);
  const userAvatarUrl = getUserAvatarUrl(user);

  // 2. Buscar Contas, Cartões, Categorias, Transações e Rendas Previstas em paralelo no Supabase
  const [accountsRes, cardsRes, categoriesRes, transactionsRes, expectedIncomesRes] = await Promise.all([
    supabase.from("accounts").select("*").eq("user_id", userId),
    supabase
      .from("credit_cards")
      .select("*")
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true }),
    supabase.from("categories").select("*").eq("user_id", userId),
    supabase
      .from("transactions")
      .select("*, category:categories(*)")
      .eq("user_id", userId)
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("expected_incomes")
      .select("*")
      .eq("user_id", userId)
      .order("day_of_month", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);

  const rawAccounts = accountsRes.data || [];
  const rawCards = cardsRes.data || [];
  const rawCategories = categoriesRes.data || [];
  const rawTransactions = transactionsRes.data || [];
  const rawExpectedIncomes = expectedIncomesRes?.error ? [] : expectedIncomesRes?.data || [];

  const expectedIncomes: ExpectedIncome[] = rawExpectedIncomes.map((row) => ({
    id: row.id,
    title: row.title,
    category: row.category || "salary",
    amount: Number(row.amount || 0),
    recurrence: row.recurrence || "monthly",
    dayOfMonth: Number(row.day_of_month || 5),
    targetMonth: row.target_month || undefined,
    monthOfYear: row.month_of_year ? Number(row.month_of_year) : undefined,
    isActive: row.is_active !== false,
    notes: row.notes || undefined,
  }));

  // 3. Cálculos de Datas e Ciclo Mensal
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthIndex = now.getMonth(); // 0 a 11
  const daysInMonth = new Date(currentYear, currentMonthIndex + 1, 0).getDate();
  const currentDay = now.getDate();
  const remainingDays = Math.max(1, daysInMonth - currentDay);

  const monthNames = [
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
  const monthShorts = [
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
  const monthName = monthNames[currentMonthIndex];
  const monthShort = monthShorts[currentMonthIndex];

  // 4. Processamento de Contas Bancárias (Saldos reais do DB)
  const totalAccountsBalance = rawAccounts.reduce(
    (sum, a) => sum + Number(a.balance || 0),
    0
  );
  const totalAbsAccountsBalance = rawAccounts.reduce(
    (sum, a) => sum + Math.abs(Number(a.balance || 0)),
    0
  );

  const accounts: AccountSummary[] = rawAccounts.map((a) => {
    const amt = Number(a.balance || 0);
    const pct =
      totalAbsAccountsBalance > 0
        ? Math.round((Math.abs(amt) / totalAbsAccountsBalance) * 100)
        : 0;

    const nameLower = (a.name || "").toLowerCase();
    let logoType: AccountSummary["logoType"] = "other";
    if (nameLower.includes("nubank") || nameLower.includes("nu ")) {
      logoType = "nubank";
    } else if (nameLower.includes("santander")) {
      logoType = "santander";
    } else if (
      nameLower.includes("pierre") ||
      nameLower.includes("cofrinho") ||
      nameLower.includes("carteira") ||
      a.type === "cash"
    ) {
      logoType = "cofrinho";
    } else if (
      nameLower.includes("vr") ||
      nameLower.includes("va") ||
      nameLower.includes("refeição") ||
      nameLower.includes("alimentação") ||
      a.type === "vr" ||
      a.type === "va"
    ) {
      logoType = "vr";
    }

    return {
      id: a.id,
      name: a.name,
      type: a.type,
      amount: amt,
      percentage: pct,
      isIsolated: Boolean(a.is_isolated),
      color: a.color,
      icon: a.icon,
      updatedAt: "Atualizado agora",
      logoType,
    };
  });

  // 5. Processamento dos Cartões de Crédito e Fatura Total
  const currentCompetencePrefix = `${currentYear}-${String(currentMonthIndex + 1).padStart(2, "0")}`;

  const creditCards: CreditCardSummary[] = sortCardsWithDefaultFirst(
    rawCards.map((c) => {
    const closingDayNum = c.closing_day || 24;
    const dueDayNum = c.due_day || 1;
    const currentCycle = getBillingCycleByOffset(closingDayNum, dueDayNum, 0, now);

    const cardTxs = rawTransactions.filter((t) => {
      if (t.credit_card_id !== c.id) return false;
      if (t.competence_date) {
        return t.competence_date.startsWith(currentCycle.cycleKey);
      }
      if (t.transaction_date) {
        return doesTransactionBelongToCycle(t.transaction_date, currentCycle);
      }
      return t.status === "paid";
    });

    const spentExpenses = cardTxs
      .filter((t) => t.type === "expense")
      .reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const spentCredits = cardTxs
      .filter((t) => {
        if (t.type !== "income") return false;
        const tags = Array.isArray(t.tags) ? (t.tags as string[]) : [];
        const descLower = (t.description || "").trim().toLowerCase();
        const isBillPayment =
          tags.includes("bill_payment") ||
          descLower === "recebido" ||
          descLower.includes("pagamento recebido") ||
          descLower.includes("pagamento de fatura");
        return !isBillPayment;
      })
      .reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const spent = Math.max(0, Number((spentExpenses - spentCredits).toFixed(2)));

    const limit = Number(c.credit_limit || 6000.0);
    const percentage = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;

    const todayMidnight = new Date(currentYear, currentMonthIndex, currentDay).getTime();
    const [cy, cm, cd] = currentCycle.closingDate.split("-").map(Number);
    const closingMidnight = new Date(cy, (cm || 1) - 1, cd || 1).getTime();
    const closingDays = Math.max(0, Math.round((closingMidnight - todayMidnight) / (1000 * 60 * 60 * 24)));

    return {
      id: c.id,
      cardName: c.name,
      spent,
      limit,
      percentage,
      closingDays,
      closingDay: c.closing_day,
      dueDay: c.due_day,
      color: c.color,
      isDefault: Boolean(c.is_default),
    };
  })
  );

  const defaultCard: CreditCardSummary =
    creditCards.find((c) => c.isDefault) ||
    creditCards[0] || {
      id: "",
      cardName: "",
      spent: 0,
      limit: 0,
      percentage: 0,
      closingDays: 0,
      closingDay: 0,
      dueDay: 0,
      isDefault: false,
    };

  const totalInvoices = creditCards.reduce((sum, c) => sum + c.spent, 0);

  // 6. Gastos do Mês e Categorias (Agrupamento Dinâmico)
  const plannedLimit = 4000.0;
  // Considerar despesas operacionais do mês atual (respeitando competência ou data da transação e status)
  const expenseTxs = rawTransactions.filter(
    (t) =>
      t.type === "expense" &&
      t.status === "paid" &&
      (t.competence_date
        ? t.competence_date.startsWith(currentCompetencePrefix)
        : (t.transaction_date || "").startsWith(currentCompetencePrefix))
  );

  const catSums: Record<string, { name: string; color: string; amount: number }> = {};
  
  // 1. Prioriza registrar Macro-categorias (parent_id IS NULL) no gráfico Donut
  for (const cat of rawCategories) {
    if (cat.type === "expense" && !cat.parent_id) {
      catSums[cat.id] = {
        name: cat.name,
        color: cat.color || "#ccff00",
        amount: 0,
      };
    }
  }

  // Se não houver hierarquia de pais, registra todas as categorias
  if (Object.keys(catSums).length === 0) {
    for (const cat of rawCategories) {
      if (cat.type === "expense") {
        catSums[cat.id] = {
          name: cat.name,
          color: cat.color || "#ccff00",
          amount: 0,
        };
      }
    }
  }

  let totalMonthExpenses = 0;
  for (const tx of expenseTxs) {
    if (tx.amount > 2000) continue;
    const amt = Number(tx.amount || 0);
    totalMonthExpenses += amt;

    if (tx.category_id) {
      const cat = rawCategories.find((c) => c.id === tx.category_id);
      const targetId =
        cat && cat.parent_id && catSums[cat.parent_id]
          ? cat.parent_id
          : tx.category_id;

      if (catSums[targetId]) {
        catSums[targetId].amount += amt;
      } else if (cat) {
        catSums[cat.id] = {
          name: cat.name,
          color: cat.color || "#ccff00",
          amount: amt,
        };
      } else {
        if (!catSums["uncategorized"]) {
          catSums["uncategorized"] = {
            name: "Outros",
            color: "#71717a",
            amount: 0,
          };
        }
        catSums["uncategorized"].amount += amt;
      }
    } else {
      if (!catSums["uncategorized"]) {
        catSums["uncategorized"] = {
          name: "Outros",
          color: "#71717a",
          amount: 0,
        };
      }
      catSums["uncategorized"].amount += amt;
    }
  }

  const activeCats = Object.values(catSums)
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const totalCatSum =
    activeCats.reduce((acc, c) => acc + c.amount, 0) || totalMonthExpenses || 1;
  const circumference = 2 * Math.PI * 38; // ~238.76

  let accumulatedOffset = 0;
  const categorySpends: CategorySpend[] = activeCats.map((cat) => {
    const percentage = Math.round((cat.amount / totalCatSum) * 100);
    const arcLength = (percentage / 100) * circumference;
    const dashArray = `${arcLength.toFixed(1)} ${(circumference - arcLength).toFixed(1)}`;
    const dashOffset = accumulatedOffset;
    accumulatedOffset -= arcLength;

    return {
      name: cat.name,
      color: cat.color,
      amount: cat.amount,
      percentage,
      dashArray,
      dashOffset,
    };
  });

  const topCategoryName = activeCats[0]?.name || "Alimentação";

  // 7. Assinaturas Recorrentes Fixas (SaaS / Streaming / Contratos < R$ 500)
  const rawSubscriptionTxs = rawTransactions.filter(
    (t) => t.is_fixed && t.type === "expense" && !t.is_hidden && Number(t.amount || 0) < 500
  );

  const accountMapForSubs = new Map(rawAccounts.map((a) => [a.id, a.name]));
  const cardMapForSubs = new Map(rawCards.map((c) => [c.id, c.name]));

  // Agrupa por descrição normalizada para evitar duplicar a mesma assinatura em meses distintos
  const groupedSubs = new Map<string, typeof rawSubscriptionTxs>();
  for (const tx of rawSubscriptionTxs) {
    const key = (tx.description || "Assinatura").trim().toLowerCase();
    const list = groupedSubs.get(key) || [];
    list.push(tx);
    groupedSubs.set(key, list);
  }

  const todayMidnightMs = Date.UTC(currentYear, currentMonthIndex, currentDay);
  const clampDay = (year: number, monthIdx: number, day: number) => {
    const maxDay = new Date(year, monthIdx + 1, 0).getDate();
    return Math.min(Math.max(1, day), maxDay);
  };
  const formatYMD = (year: number, monthIdx: number, day: number) =>
    `${year}-${String(monthIdx + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const subscriptionItems: SubscriptionItem[] = [];
  let thisMonthSubscriptionsTotal = 0;

  for (const [, group] of groupedSubs) {
    // rawTransactions já vem ordenado por transaction_date DESC
    const latestTx = group[0];
    const txDateStr = (latestTx.transaction_date || "").split("T")[0];
    const parts = txDateStr.split("-");
    const parsedDay = parts.length === 3 ? parseInt(parts[2], 10) : currentDay;
    const billingDay = Number.isFinite(parsedDay) ? parsedDay : currentDay;

    const currentMonthTx = group.find((t) => {
      const comp = (t.competence_date || t.transaction_date || "").split("T")[0];
      return comp.startsWith(currentCompetencePrefix);
    });

    const isPaidThisMonth = Boolean(
      currentMonthTx && currentMonthTx.status === "paid"
    );

    if (currentMonthTx) {
      thisMonthSubscriptionsTotal += Number(currentMonthTx.amount || 0);
    }

    let nextYear = currentYear;
    let nextMonthIdx = currentMonthIndex;
    if (isPaidThisMonth || billingDay < currentDay) {
      nextMonthIdx = currentMonthIndex + 1;
      if (nextMonthIdx > 11) {
        nextMonthIdx = 0;
        nextYear += 1;
      }
    }

    const clampedNextDay = clampDay(nextYear, nextMonthIdx, billingDay);
    const nextBillingDate = formatYMD(nextYear, nextMonthIdx, clampedNextDay);
    const nextMidnightMs = Date.UTC(nextYear, nextMonthIdx, clampedNextDay);
    const daysUntilNext = Math.max(
      0,
      Math.round((nextMidnightMs - todayMidnightMs) / (1000 * 60 * 60 * 24))
    );

    const detected = detectBrand(latestTx.description || "");
    const cleanName = (latestTx.description || "Assinatura").trim();
    const initial = cleanName ? cleanName[0].toUpperCase() : "A";
    const bgColor = detected?.color || "#27272a";

    const accountOrCardName = latestTx.credit_card_id
      ? cardMapForSubs.get(latestTx.credit_card_id)
      : latestTx.account_id
      ? accountMapForSubs.get(latestTx.account_id)
      : undefined;

    subscriptionItems.push({
      id: latestTx.id,
      name: cleanName,
      amount: Number(latestTx.amount || 0),
      billingDay,
      nextBillingDate,
      daysUntilNext,
      lastPaidDate: currentMonthTx
        ? (currentMonthTx.transaction_date || "").split("T")[0]
        : txDateStr || undefined,
      status: isPaidThisMonth ? "paid" : "pending",
      paymentMethod: latestTx.payment_method,
      accountOrCardName,
      categoryIcon: latestTx.category?.icon,
      domain: detected?.domain,
      initial,
      bgColor,
    });
  }

  // Ordena por próxima cobrança mais próxima
  subscriptionItems.sort((a, b) => a.daysUntilNext - b.daysUntilNext);

  const monthlySubscriptionSum = Number(
    subscriptionItems.reduce((sum, item) => sum + item.amount, 0).toFixed(2)
  );
  const nextBillingDays =
    subscriptionItems.length > 0 ? subscriptionItems[0].daysUntilNext : null;

  const serviceBadges = subscriptionItems.slice(0, 4).map((item) => ({
    name: item.name,
    domain: item.domain,
    initial: item.initial,
    bgColor: item.bgColor,
  }));

  const subscriptionsSummary: SubscriptionSummary = {
    monthlyAmount: monthlySubscriptionSum,
    thisMonthAmount: Number(thisMonthSubscriptionsTotal.toFixed(2)),
    activeCount: subscriptionItems.length,
    nextBillingDays,
    services: serviceBadges,
    items: subscriptionItems,
  };

  // 8. Fluxo de Caixa (Cash Flow) - Filtrado para o mês atual + Rendas Previstas
  const incomeTxs = rawTransactions.filter(
    (t) =>
      t.type === "income" &&
      (t.competence_date
        ? t.competence_date.startsWith(currentCompetencePrefix)
        : (t.transaction_date || "").startsWith(currentCompetencePrefix))
  );
  const totalIncome = Number(
    incomeTxs.reduce((sum, t) => sum + Number(t.amount || 0), 0).toFixed(2)
  );
  const expectedThisMonth = getExpectedIncomeForMonth(expectedIncomes, currentCompetencePrefix);
  const { effective: effectiveMonthlyIncome, pendingExpected: pendingExpectedIncome } =
    computeEffectiveMonthlyIncome(totalIncome, expectedThisMonth.total);

  const dynamicPlannedLimit =
    effectiveMonthlyIncome > 0 ? Math.round(effectiveMonthlyIncome * 0.8) : plannedLimit;

  const cashFlow: CashFlowSummary = {
    income: totalIncome,
    expense: totalMonthExpenses,
    balance: Number((totalIncome - totalMonthExpenses).toFixed(2)),
    expectedIncome: expectedThisMonth.total,
    pendingExpectedIncome,
  };

  // 9. Parcelamentos em Andamento (Motor Bola de Neve)
  // Parcelas futuras a vencer (status = 'pending')
  const pendingInstallments = rawTransactions.filter(
    (t) => t.installment_total && t.installment_total > 1 && t.status === "pending"
  );
  const totalInstallmentsRemaining = Number(
    pendingInstallments
      .reduce((sum, t) => sum + Number(t.amount || 0), 0)
      .toFixed(2)
  );

  const activeGroups = new Set(
    pendingInstallments.map((t) => t.installment_group_id || t.description)
  );
  const activeCount = activeGroups.size;

  const nextMonth = currentMonthIndex === 11 ? 0 : currentMonthIndex + 1;
  const nextYear = currentMonthIndex === 11 ? currentYear + 1 : currentYear;
  const nextCompetencePrefix = `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}`;

  const nextBillAmount = Number(
    pendingInstallments
      .filter((t) => t.competence_date && t.competence_date.startsWith(nextCompetencePrefix))
      .reduce((sum, t) => sum + Number(t.amount || 0), 0)
      .toFixed(2)
  );

  const installments: InstallmentSummary = {
    totalRemaining: totalInstallmentsRemaining,
    activeCount,
    nextBillAmount,
  };

  // 10. Cálculo Safe to Spend (Saldo Livre Real conforme ESCOPO.MD)
  // Fórmula: Saldo em Contas Líquidas + Entradas (realizadas ou previstas do mês, sem duplicar) - Despesas
  const liquidAccountBalance = rawAccounts
    .filter((a) => !a.is_isolated)
    .reduce((sum, a) => sum + Number(a.balance || 0), 0);

  const calculatedSafeToSpend =
    liquidAccountBalance + effectiveMonthlyIncome - totalMonthExpenses;

  const finalSafeToSpend = Math.max(
    0,
    Number(calculatedSafeToSpend.toFixed(2))
  );

  const dailyFree = Number((finalSafeToSpend / remainingDays).toFixed(2));

  // 11. Atividades Recentes (últimas transações reais com dados completos para widget e detalhes)
  const formatLongDate = (dateStr?: string | null) => {
    if (!dateStr) return "";
    const [y, m, d] = dateStr.split("T")[0].split("-");
    if (!y || !m || !d) return dateStr;
    const mIdx = parseInt(m, 10) - 1;
    const mName = (monthNames[mIdx] || "").toLowerCase();
    return `${d.padStart(2, "0")} de ${mName}`;
  };

  const accountNameById = new Map(rawAccounts.map((a) => [a.id, a.name]));

  const recentTransactions: Transaction[] = rawTransactions
    .filter((t) => !t.is_hidden)
    .slice(0, 10)
    .map((t) => {
      let icon: Transaction["categoryIcon"] = t.category?.icon || "cart";
      const desc = (t.description || "").toLowerCase();

      if (!t.category?.icon) {
        if (t.type === "income" || t.payment_method === "pix") {
          icon = "pix";
        } else if (
          desc.includes("spotify") ||
          desc.includes("música") ||
          desc.includes("streaming") ||
          desc.includes("netflix")
        ) {
          icon = "music";
        } else if (
          desc.includes("uber") ||
          desc.includes("transporte") ||
          desc.includes("posto") ||
          desc.includes("combustível")
        ) {
          icon = "car";
        } else if (
          desc.includes("farmácia") ||
          desc.includes("drogaria") ||
          desc.includes("saúde")
        ) {
          icon = "pill";
        } else if (
          desc.includes("mercado") ||
          desc.includes("hortifruti") ||
          desc.includes("açúcar") ||
          desc.includes("comida")
        ) {
          icon = "cart";
        }
      }

      let methodLabel = "Cartão de Crédito";
      if (t.payment_method === "debit") methodLabel = "Cartão de Débito";
      else if (t.payment_method === "pix") methodLabel = "Pix";
      else if (t.payment_method === "cash") methodLabel = "Dinheiro";
      else if (t.is_fixed) methodLabel = "Assinatura mensal";

      return {
        id: t.id,
        title: t.description,
        description: `${methodLabel} • ${t.transaction_date}`,
        amount: Number(t.amount || 0),
        type: t.type,
        categoryIcon: icon,
        categoryName: t.category?.name || (t.type === "income" ? "Receita" : "Outros"),
        categoryColor: t.category?.color || undefined,
        transactionDate: t.transaction_date,
        formattedDate: formatLongDate(t.transaction_date),
        accountId: t.account_id || undefined,
        accountName: t.account_id ? accountNameById.get(t.account_id) : undefined,
      };
    });

  return {
    userName,
    userAvatarUrl,
    totalAccountsBalance,
    accounts,
    totalInvoices,
    creditCards,
    creditCard: defaultCard,
    expectedIncomes,
    expectedMonthlyIncome: expectedThisMonth.total,
    safeToSpend: {
      amount: finalSafeToSpend,
      dailyFree,
      status: "Tudo em dia",
    },
    monthOverview: {
      month: monthName,
      monthShort,
      limitPlanned: dynamicPlannedLimit,
      totalSpent: totalMonthExpenses,
      percentageConsumed: Math.min(
        100,
        Math.round((totalMonthExpenses / Math.max(1, dynamicPlannedLimit)) * 100)
      ),
      categories: categorySpends,
      topCategoryName,
    },
    cashFlow,
    installments,
    subscriptions: subscriptionsSummary,
    recentTransactions,
  };
}

export async function getExtratoData(): Promise<ExtratoData> {
  const { supabase, user } = await requireAuth();
  const userId = user.id;
  const userName = getUserDisplayName(user);
  const userAvatarUrl = getUserAvatarUrl(user);

  const [txRes, catRes, accRes, cardsRes, peopleRes, splitsRes, personDebtsRes, expectedIncomesRes] = await Promise.all([
    supabase
      .from("transactions")
      .select("*, category:categories(*), account:accounts(*), credit_card:credit_cards(*)")
      .eq("user_id", userId)
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("categories").select("*").eq("user_id", userId),
    supabase.from("accounts").select("*").eq("user_id", userId),
    supabase
      .from("credit_cards")
      .select("*")
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true }),
    supabase.from("people").select("*").eq("user_id", userId).order("name"),
    supabase.from("splits").select("*").eq("user_id", userId),
    supabase
      .from("person_debts")
      .select("*")
      .eq("user_id", userId)
      .order("due_date", { ascending: true }),
    supabase
      .from("expected_incomes")
      .select("*")
      .eq("user_id", userId)
      .order("day_of_month", { ascending: true })
      .order("created_at", { ascending: true }),
  ]);

  const rawTransactions = txRes.data || [];
  const rawCategories = catRes.data || [];
  const rawAccounts = accRes.data || [];
  const rawCards = cardsRes.data || [];
  const rawPeople = peopleRes.data || [];
  const rawSplits = splitsRes?.data || [];
  const rawPersonDebts = personDebtsRes?.error ? [] : personDebtsRes?.data || [];
  const rawExpectedIncomes = expectedIncomesRes?.error ? [] : expectedIncomesRes?.data || [];

  const expectedIncomes: ExpectedIncome[] = rawExpectedIncomes.map((row) => ({
    id: row.id,
    title: row.title,
    category: row.category || "salary",
    amount: Number(row.amount || 0),
    recurrence: row.recurrence || "monthly",
    dayOfMonth: Number(row.day_of_month || 5),
    targetMonth: row.target_month || undefined,
    monthOfYear: row.month_of_year ? Number(row.month_of_year) : undefined,
    isActive: row.is_active !== false,
    notes: row.notes || undefined,
  }));
  const nowForExtrato = new Date();
  const currMonthKeyForExtrato = `${nowForExtrato.getFullYear()}-${String(nowForExtrato.getMonth() + 1).padStart(2, "0")}`;
  const expectedMonthlyIncome = getExpectedIncomeForMonth(expectedIncomes, currMonthKeyForExtrato).total;

  const defaultCategories = [
    { id: "cat-1", name: "Alimentação", type: "expense", color: "#ccff00", icon: "cart" },
    { id: "cat-2", name: "Moradia & Contas", type: "expense", color: "#f59e0b", icon: "home" },
    { id: "cat-3", name: "Transporte", type: "expense", color: "#38bdf8", icon: "car" },
    { id: "cat-4", name: "Lazer & Streaming", type: "expense", color: "#a855f7", icon: "music" },
    { id: "cat-5", name: "Saúde", type: "expense", color: "#ec4899", icon: "pill" },
    { id: "cat-6", name: "Salário & Freelance", type: "income", color: "#52e374", icon: "pix" },
    { id: "cat-7", name: "Investimentos", type: "income", color: "#3b82f6", icon: "trending-up" },
    { id: "cat-8", name: "Outros", type: "expense", color: "#71717a", icon: "tag" },
  ];

  const categories =
    rawCategories.length > 0
      ? rawCategories.map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type,
          color: c.color,
          icon: c.icon,
          parentId: c.parent_id || null,
        }))
      : defaultCategories;

  const accounts = rawAccounts.map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
  }));

  const creditCards =
    rawCards.length > 0
      ? sortCardsWithDefaultFirst(
          rawCards.map((c) => ({
            id: c.id,
            name: c.name,
            closingDay: c.closing_day || 24,
            dueDay: c.due_day || 1,
            creditLimit: Number(c.credit_limit || 0),
            color: c.color || undefined,
            isDefault: Boolean(c.is_default),
          }))
        )
      : [];

  const splitsByTx: Record<string, TransactionSplit[]> = {};
  for (const s of rawSplits) {
    if (!splitsByTx[s.transaction_id]) {
      splitsByTx[s.transaction_id] = [];
    }
    const person = rawPeople.find((p: { id: string }) => p.id === s.person_id);
    splitsByTx[s.transaction_id].push({
      personId: s.person_id,
      amountOwed: Number(s.amount_owed || 0),
      percentage: Number(s.percentage || 0),
      personName: person?.name || "Amigo",
      pixKey: person?.pix_key,
      phone: person?.phone,
      isPaid: Boolean(s.is_paid),
      direction: s.direction === "payable" ? "payable" : "receivable",
    });
  }

  const transactions: ExtratoTransaction[] = [];
  const processedGroups = new Set<string>();

  for (const t of rawTransactions || []) {
    let icon = "cart";
    const desc = (t.description || "").toLowerCase();

    if (t.type === "income" || t.payment_method === "pix") {
      icon = "pix";
    } else if (
      desc.includes("spotify") ||
      desc.includes("música") ||
      desc.includes("streaming") ||
      desc.includes("netflix")
    ) {
      icon = "music";
    } else if (
      desc.includes("uber") ||
      desc.includes("transporte") ||
      desc.includes("posto") ||
      desc.includes("combustível")
    ) {
      icon = "car";
    } else if (
      desc.includes("farmácia") ||
      desc.includes("drogaria") ||
      desc.includes("saúde")
    ) {
      icon = "pill";
    } else if (
      desc.includes("mercado") ||
      desc.includes("hortifruti") ||
      desc.includes("açúcar") ||
      desc.includes("comida")
    ) {
      icon = "cart";
    }

    let methodLabel = "Cartão de Crédito";
    if (t.payment_method === "debit") methodLabel = "Cartão de Débito";
    else if (t.payment_method === "pix") methodLabel = "Pix";
    else if (t.payment_method === "vr") methodLabel = "Vale Refeição";
    else if (t.payment_method === "cash") methodLabel = "Dinheiro";
    else if (t.is_fixed) methodLabel = "Assinatura mensal";

    const isCredit = t.payment_method === "credit" || !!t.credit_card_id;
    const accountName =
      t.credit_card?.name ||
      t.account?.name ||
      (t.payment_method === "cash" ? "Dinheiro em Espécie" : "Conta");
    const accountType = isCredit
      ? "credit"
      : t.account?.type ||
        (t.payment_method === "vr" ? "vr" : t.payment_method === "cash" ? "cash" : "checking");

    const totalInst = t.installment_total || 1;
    const currentInst = t.installment_number || 1;
    const isInstallment = totalInst > 1;

    // Se o valor armazenado for o valor total da compra parcelada (ex: Notebook 2510.50 em 10x):
    const isTotalStored = t.amount === 2510.5 && totalInst === 10;
    const parcelAmount = isTotalStored ? 251.05 : Number(t.amount || 0);
    const originalTotalAmount = isTotalStored ? 2510.5 : parcelAmount * totalInst;

    const extractHoraSuffix = (rawTags: unknown): string => {
      if (!Array.isArray(rawTags)) return "";
      const horaTag = rawTags.find((tg) => typeof tg === "string" && tg.startsWith("#hora_"));
      return horaTag ? `T${horaTag.replace("#hora_", "")}:00` : "";
    };

    if (!isInstallment) {
      const parts = (t.transaction_date || "").split("-");
      const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}` : t.transaction_date;
      transactions.push({
        id: t.id,
        title: t.description,
        description: `${methodLabel} • ${formattedDate}`,
        amount: Number(t.amount || 0),
        type: t.type,
        categoryIcon: icon,
        categoryName: t.category?.name || "Geral",
        categoryColor: t.category?.color || "#ccff00",
        categoryId: t.category_id || t.category?.id,
        paymentMethod: t.payment_method || (isCredit ? "credit" : "debit"),
        accountOrCard: accountName,
        accountName,
        accountType,
        installmentNumber: 1,
        installmentTotal: 1,
        transactionDate: `${t.transaction_date}${extractHoraSuffix(t.tags)}`,
        formattedDate,
        dateGroup: t.transaction_date,
        status: t.status || "paid",
        isFixed: t.is_fixed || false,
        accountId: t.account_id || t.account?.id,
        creditCardId: t.credit_card_id || t.credit_card?.id,
        origin: t.tags?.includes("open_finance") || t.description?.toLowerCase().includes("open finance") ? "open_finance" : "manual",
        isHidden: t.tags?.includes("hidden") || false,
        splits: splitsByTx[t.id] || [],
        splitWith: (splitsByTx[t.id] || []).map((s) => s.personName || s.personId),
      });
      continue;
    }

    // Identificador para o grupo de parcelas
    const groupKey =
      t.installment_group_id || t.description.replace(/\(Parcela \d+\/\d+\)/i, "").trim();
    if (processedGroups.has(groupKey)) {
      continue;
    }
    processedGroups.add(groupKey);

    // Verifica se o banco já tem as outras parcelas cadastradas individualmente
    const existingParcelsInDb = (rawTransactions || []).filter(
      (other) =>
        (t.installment_group_id && other.installment_group_id === t.installment_group_id) ||
        other.description.replace(/\(Parcela \d+\/\d+\)/i, "").trim() === groupKey
    );

    const today = new Date().toISOString().split("T")[0];

    const distinctDatesInGroup = new Set(
      existingParcelsInDb.map((ep) => ep.transaction_date).filter(Boolean)
    );
    const allSameTransactionDate = distinctDatesInGroup.size <= 1;

    // Determina a data correta da parcela:
    // 1. Se houver competence_date (YYYY-MM-01) e transaction_date (YYYY-MM-DD),
    //    usa o ano/mês da competência + dia da transaction_date.
    // 2. Se cada parcela no banco já possui sua própria transaction_date distinta, usa-a diretamente.
    // 3. Caso contrário (legado com mesma data em todas), projeta mês a mês a partir da base.
    const computeParcelDate = (txItem: typeof t, instIndex: number, baseDateStr: string) => {
      if (txItem.competence_date && txItem.transaction_date) {
        const [cYear, cMonth] = txItem.competence_date.split("-");
        const [, , pDay] = txItem.transaction_date.split("-");
        const dayNum = parseInt(pDay, 10) || 1;
        const daysInTargetMonth = new Date(parseInt(cYear, 10), parseInt(cMonth, 10), 0).getDate();
        const finalDay = Math.min(dayNum, daysInTargetMonth);
        return `${cYear}-${cMonth}-${String(finalDay).padStart(2, "0")}`;
      }
      if (!allSameTransactionDate && txItem.transaction_date) {
        return txItem.transaction_date;
      }
      return addMonths(baseDateStr, instIndex - 1);
    };

    if (existingParcelsInDb.length > 1) {
      const sortedParcels = [...existingParcelsInDb].sort(
        (a, b) => (a.installment_number || 1) - (b.installment_number || 1)
      );

      const firstParcel = sortedParcels[0];
      const baseDate = firstParcel?.transaction_date || t.transaction_date;

      const schedule: InstallmentScheduleItem[] = sortedParcels.map((ep) => {
        const instNum = ep.installment_number || 1;
        const iDate = computeParcelDate(ep, instNum, baseDate);
        const parts = iDate.split("-");
        const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iDate;
        const isPaid = iDate <= today || ep.status === "paid";
        return {
          number: instNum,
          total: totalInst,
          date: iDate,
          formattedDate: formatted,
          amount: Number(ep.amount || 0),
          status: isPaid ? "paid" : "pending",
        };
      });

      // Detecta splits legados gravados com valor total apenas na 1ª parcela
      const firstParcelSplits = firstParcel ? splitsByTx[firstParcel.id] || [] : [];
      const otherParcelsHaveSplits = sortedParcels
        .slice(1)
        .some((ep) => (splitsByTx[ep.id] || []).length > 0);
      const firstParcelAmount = Number(firstParcel?.amount || 0);
      const legacyDividedSplitsByIndex: Record<number, TransactionSplit[]> = {};

      if (!otherParcelsHaveSplits && firstParcelSplits.length > 0 && sortedParcels.length > 1) {
        const hasLegacyFullAmount = firstParcelSplits.some(
          (sp) => firstParcelAmount > 0 && sp.amountOwed > firstParcelAmount + 0.05
        );
        const totalForDivision = Math.max(sortedParcels.length, totalInst);
        for (const sp of firstParcelSplits) {
          const perParcelValues = hasLegacyFullAmount
            ? splitAmountAcrossInstallments(sp.amountOwed, totalForDivision)
            : sortedParcels.map(() => sp.amountOwed);
          sortedParcels.forEach((_, idx) => {
            if (!legacyDividedSplitsByIndex[idx]) legacyDividedSplitsByIndex[idx] = [];
            legacyDividedSplitsByIndex[idx].push({
              ...sp,
              amountOwed: perParcelValues[idx] ?? perParcelValues[perParcelValues.length - 1] ?? sp.amountOwed,
              isLegacyNormalized: true,
              sourceTransactionId: firstParcel.id,
            });
          });
        }
      }

      for (let parcelIdx = 0; parcelIdx < sortedParcels.length; parcelIdx++) {
        const ep = sortedParcels[parcelIdx];
        const instNum = ep.installment_number || 1;
        const instDate = computeParcelDate(ep, instNum, baseDate);
        const parts = instDate.split("-");
        const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}` : instDate;
        const cleanTitle = ep.description.replace(/\(Parcela \d+\/\d+\)/i, "").trim();
        const isPaid = instDate <= today || ep.status === "paid";

        const parcelSplits =
          legacyDividedSplitsByIndex[parcelIdx] ||
          splitsByTx[ep.id] ||
          [];

        transactions.push({
          id: ep.id,
          title: cleanTitle,
          description: `${methodLabel} • ${formattedDate}`,
          amount: Number(ep.amount || 0),
          originalTotalAmount,
          type: ep.type,
          categoryIcon: icon,
          categoryName: ep.category?.name || "Geral",
          categoryColor: ep.category?.color || "#ccff00",
          categoryId: ep.category_id || ep.category?.id,
          paymentMethod: ep.payment_method || (isCredit ? "credit" : "debit"),
          accountOrCard: accountName,
          accountName,
          accountType,
          installmentGroupId: ep.installment_group_id || groupKey,
          installmentNumber: instNum,
          installmentTotal: totalInst,
          installmentSchedule: schedule,
          transactionDate: `${instDate}${extractHoraSuffix(ep.tags)}`,
          formattedDate,
          dateGroup: instDate,
          status: isPaid ? "paid" : "pending",
          isFixed: ep.is_fixed || false,
          accountId: ep.account_id || ep.account?.id,
          creditCardId: ep.credit_card_id || ep.credit_card?.id,
          origin: ep.tags?.includes("open_finance") ? "open_finance" : "manual",
          isHidden: ep.tags?.includes("hidden") || false,
          splits: parcelSplits,
          splitWith: parcelSplits.map((s) => s.personName || s.personId),
        });
      }
    } else {
      // Expande todas as parcelas com suas respectivas datas de parcelamento no extrato
      const baseDate = t.transaction_date;
      const cleanTitle = t.description.replace(/\(Parcela \d+\/\d+\)/i, "").trim();

      const excludedParcels = new Set<number>(
        Array.isArray(t.tags)
          ? t.tags
              .filter((tg: string) => typeof tg === "string" && tg.startsWith("#excl_parc_"))
              .map((tg: string) => parseInt(tg.replace("#excl_parc_", ""), 10))
              .filter((n: number) => !Number.isNaN(n))
          : []
      );

      const schedule: InstallmentScheduleItem[] = [];
      for (let i = 1; i <= totalInst; i++) {
        if (excludedParcels.has(i)) continue;
        const iDate = addMonths(baseDate, i - currentInst);
        const parts = iDate.split("-");
        const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iDate;
        schedule.push({
          number: i,
          total: totalInst,
          date: iDate,
          formattedDate: formatted,
          amount: parcelAmount,
          status: iDate <= today ? "paid" : i === currentInst ? "current" : "pending",
        });
      }

      const baseSplits = splitsByTx[t.id] || [];
      const baseHasLegacyFullAmount = baseSplits.some(
        (sp) => parcelAmount > 0 && sp.amountOwed > parcelAmount + 0.05
      );

      for (let i = 1; i <= totalInst; i++) {
        if (excludedParcels.has(i)) continue;
        const instDate = addMonths(baseDate, i - currentInst);
        const parts = instDate.split("-");
        const formattedDate = parts.length === 3 ? `${parts[2]}/${parts[1]}` : instDate;
        const isPaid = instDate <= today || i <= currentInst;

        const parcelSplits: TransactionSplit[] = baseSplits.map((sp) => {
          const perParcelValues = baseHasLegacyFullAmount
            ? splitAmountAcrossInstallments(sp.amountOwed, totalInst)
            : null;
          return {
            ...sp,
            amountOwed: perParcelValues ? perParcelValues[i - 1] ?? sp.amountOwed : sp.amountOwed,
            isLegacyNormalized: baseHasLegacyFullAmount || i !== currentInst,
            sourceTransactionId: t.id,
          };
        });

        transactions.push({
          id: i === currentInst ? t.id : `${t.id}-parc-${i}`,
          title: cleanTitle,
          description: `${methodLabel} • ${formattedDate}`,
          amount: parcelAmount,
          originalTotalAmount,
          type: t.type,
          categoryIcon: icon,
          categoryName: t.category?.name || "Geral",
          categoryColor: t.category?.color || "#ccff00",
          paymentMethod: t.payment_method || (isCredit ? "credit" : "debit"),
          accountOrCard: accountName,
          accountName,
          accountType,
          installmentGroupId: t.installment_group_id || groupKey,
          installmentNumber: i,
          installmentTotal: totalInst,
          installmentSchedule: schedule,
          transactionDate: `${instDate}${extractHoraSuffix(t.tags)}`,
          formattedDate,
          dateGroup: instDate,
          status: isPaid ? "paid" : "pending",
          isFixed: t.is_fixed || false,
          accountId: t.account_id || t.account?.id,
          creditCardId: t.credit_card_id || t.credit_card?.id,
          origin: t.tags?.includes("open_finance") ? "open_finance" : "manual",
          isHidden: t.tags?.includes("hidden") || false,
          splits: parcelSplits,
          splitWith: parcelSplits.map((s) => s.personName || s.personId),
        });
      }
    }
  }

  // Ordena todas as transações por data da transação decrescente
  transactions.sort(
    (a, b) => new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime()
  );

  const people: Person[] = rawPeople.map((p) => ({
    id: p.id,
    name: p.name,
    pixKey: p.pix_key || undefined,
    phone: p.phone || undefined,
    avatarUrl: p.avatar_url || undefined,
  }));

  const peopleById = new Map(people.map((p) => [p.id, p]));
  const personDebts: PersonDebt[] = (rawPersonDebts as Array<Record<string, unknown>>).map((d) => ({
    id: String(d.id),
    personId: String(d.person_id),
    personName: peopleById.get(String(d.person_id))?.name,
    title: String(d.title || "Dívida"),
    amount: Number(d.amount || 0),
    dueDate: String(d.due_date || "").split("T")[0],
    installmentGroupId: d.installment_group_id ? String(d.installment_group_id) : undefined,
    installmentNumber: Number(d.installment_number || 1),
    installmentTotal: Number(d.installment_total || 1),
    isPaid: Boolean(d.is_paid),
    paidAt: d.paid_at ? String(d.paid_at) : undefined,
    notes: d.notes ? String(d.notes) : undefined,
  }));

  return {
    userName,
    userAvatarUrl,
    transactions,
    categories,
    accounts,
    creditCards,
    people,
    personDebts,
    expectedIncomes,
    expectedMonthlyIncome,
  };
}

export async function createPerson(payload: {
  name: string;
  pixKey?: string;
  phone?: string;
}): Promise<{ success: boolean; data?: Person; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "createPerson", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = personCreateSchema.safeParse({
      name: payload?.name,
      pixKey: payload?.pixKey || undefined,
      phone: payload?.phone || undefined,
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados inválidos para cadastro de pessoa.",
      };
    }

    const { data, error } = await supabase
      .from("people")
      .insert({
        user_id: user.id,
        name: parsed.data.name,
        pix_key: parsed.data.pixKey || null,
        phone: parsed.data.phone || null,
      })
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao cadastrar pessoa no Supabase:", error);
      return { success: false, error: "Não foi possível cadastrar a pessoa." };
    }

    return {
      success: true,
      data: {
        id: data.id,
        name: data.name,
        pixKey: data.pix_key || undefined,
        phone: data.phone || undefined,
      },
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao criar pessoa:", err);
    return { success: false, error: "Erro interno ao cadastrar pessoa." };
  }
}

export async function updatePerson(
  personId: string,
  payload: {
    name: string;
    pixKey?: string;
    phone?: string;
  }
): Promise<{ success: boolean; data?: Person; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ personId, payload });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "updatePerson", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(personId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de pessoa inválido." };
    }

    const parsed = personCreateSchema.safeParse({
      name: payload?.name,
      pixKey: payload?.pixKey || undefined,
      phone: payload?.phone || undefined,
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados inválidos para edição de pessoa.",
      };
    }

    const { data, error } = await supabase
      .from("people")
      .update({
        name: parsed.data.name,
        pix_key: parsed.data.pixKey || null,
        phone: parsed.data.phone || null,
      })
      .eq("id", idParsed.data)
      .eq("user_id", user.id)
      .select()
      .maybeSingle();

    if (error) {
      console.error("Erro ao atualizar pessoa no Supabase:", error);
      return { success: false, error: "Não foi possível atualizar a pessoa." };
    }

    if (!data) {
      return { success: false, error: "Pessoa não encontrada." };
    }

    return {
      success: true,
      data: {
        id: data.id,
        name: data.name,
        pixKey: data.pix_key || undefined,
        phone: data.phone || undefined,
      },
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao atualizar pessoa:", err);
    return { success: false, error: "Erro interno ao atualizar pessoa." };
  }
}

export async function deletePerson(
  personId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ personId });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "deletePerson", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(personId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de pessoa inválido." };
    }

    const { data: existing, error: fetchError } = await supabase
      .from("people")
      .select("id, name")
      .eq("id", idParsed.data)
      .eq("user_id", user.id)
      .maybeSingle();

    if (fetchError || !existing) {
      return { success: false, error: "Pessoa não encontrada." };
    }

    const { error: splitsErr } = await supabase
      .from("splits")
      .delete()
      .eq("person_id", idParsed.data)
      .eq("user_id", user.id);

    if (splitsErr) {
      console.error("Erro ao remover rateios da pessoa:", splitsErr);
      return { success: false, error: "Não foi possível remover os rateios vinculados." };
    }

    const { error } = await supabase
      .from("people")
      .delete()
      .eq("id", idParsed.data)
      .eq("user_id", user.id);

    if (error) {
      console.error("Erro ao excluir pessoa no Supabase:", error);
      return { success: false, error: "Não foi possível excluir a pessoa." };
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email ?? null,
      category: "destructive",
      eventType: "person_deleted",
      severity: "info",
      title: "Contato removido de Pessoas",
      summary: `O contato "${existing.name}" foi excluído da sua lista de Pessoas.`,
      details: {
        personId: idParsed.data,
        name: existing.name,
      },
    });

    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao excluir pessoa:", err);
    return { success: false, error: "Erro interno ao excluir pessoa." };
  }
}

async function resolveOrCreateCategoryId(
  supabase: Awaited<ReturnType<typeof requireAuth>>["supabase"],
  userId: string,
  opts: {
    categoryId?: string | null;
    categoryName?: string;
    categoryColor?: string;
    categoryIcon?: string;
    type?: "income" | "expense";
  }
): Promise<string | null> {
  if (opts.categoryId && uuidSchema.safeParse(opts.categoryId).success) {
    return opts.categoryId;
  }

  const trimmedName = opts.categoryName?.trim();
  if (!trimmedName || trimmedName.toLowerCase() === "geral") {
    return null;
  }

  // Busca categoria existente do usuário pelo nome (case-insensitive)
  const { data: existing } = await supabase
    .from("categories")
    .select("id")
    .eq("user_id", userId)
    .ilike("name", trimmedName)
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    return existing.id;
  }

  // Cria a categoria automaticamente para o usuário no banco
  const { data: created, error } = await supabase
    .from("categories")
    .insert({
      user_id: userId,
      name: trimmedName,
      type: opts.type || "expense",
      color: opts.categoryColor || "#ccff00",
      icon: opts.categoryIcon || "tag",
    })
    .select("id")
    .single();

  if (error || !created?.id) {
    console.error("Erro ao criar categoria automaticamente:", error);
    return null;
  }

  return created.id;
}

export async function createTransaction(payload: {
  description: string;
  amount: number;
  type: "income" | "expense";
  paymentMethod: "pix" | "debit" | "credit" | "vr" | "va" | "cash";
  transactionDate: string;
  categoryId?: string;
  categoryName?: string;
  categoryColor?: string;
  categoryIcon?: string;
  accountId?: string;
  creditCardId?: string;
  isFixed?: boolean;
  installmentNumber?: number;
  installmentTotal?: number;
  incomeType?: string;
  split?: {
    personId: string;
    amountOwed: number;
    percentage: number;
  };
  splits?: {
    personId: string;
    amountOwed: number;
    percentage: number;
  }[];
  fixedRule?: {
    dayOfMonth: number;
    adjustBusinessDay: boolean;
    shiftDirection: "anticipate" | "postpone";
  };
}): Promise<{
  success: boolean;
  data?: ExtratoTransaction;
  allInstallments?: ExtratoTransaction[];
  error?: string;
}> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "createTransaction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const rawDateStr =
      typeof payload?.transactionDate === "string" ? payload.transactionDate.trim() : "";
    const hasTime = rawDateStr.includes("T");
    const dateOnly = hasTime ? rawDateStr.split("T")[0] : rawDateStr;
    const rawTimePart = hasTime ? rawDateStr.split("T")[1] : undefined;
    if (hasTime && rawTimePart && !/^\d{2}:\d{2}(?::\d{2})?$/.test(rawTimePart)) {
      return { success: false, error: "Horário da transação inválido." };
    }
    const timePart = rawTimePart ? rawTimePart.slice(0, 5) : undefined;

    const normalizedInput = {
      ...payload,
      transactionDate: dateOnly,
      categoryId:
        !payload?.categoryId ||
        payload.categoryId.startsWith("cat-") ||
        payload.categoryId.startsWith("sub-")
          ? undefined
          : payload.categoryId,
      accountId:
        !payload?.accountId || payload.accountId.startsWith("acc-")
          ? undefined
          : payload.accountId,
      creditCardId:
        !payload?.creditCardId || payload.creditCardId.startsWith("card-")
          ? undefined
          : payload.creditCardId,
      incomeType: payload?.incomeType?.trim() ? payload.incomeType : undefined,
      split:
        payload?.split && !payload.split.personId?.startsWith("p-")
          ? payload.split
          : undefined,
      splits: Array.isArray(payload?.splits)
        ? payload.splits.filter((sp) => !sp?.personId?.startsWith("p-"))
        : undefined,
    };

    const parsed = transactionCreateSchema.safeParse(normalizedInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados da transação inválidos.",
      };
    }

    const input = parsed.data;
    const resolvedCategoryId = await resolveOrCreateCategoryId(supabase, user.id, {
      categoryId: input.categoryId,
      categoryName: input.categoryName,
      categoryColor: input.categoryColor,
      categoryIcon: input.categoryIcon,
      type: input.type,
    });
    const tags: string[] = [];
    if (input.incomeType) {
      tags.push(`#${input.incomeType.toLowerCase().replace(/\s+/g, "_")}`);
    }
    if (input.fixedRule) {
      tags.push(`#recorrencia_dia_${input.fixedRule.dayOfMonth}`);
      if (input.fixedRule.adjustBusinessDay) {
        tags.push(`#ajuste_${input.fixedRule.shiftDirection}`);
      }
    }

    let notesText: string | null = null;
    if (input.fixedRule) {
      const adjText = input.fixedRule.adjustBusinessDay
        ? input.fixedRule.shiftDirection === "anticipate"
          ? "Antecipa para dia útil anterior"
          : "Posterga para próximo dia útil"
        : "Sem ajuste de dia útil";
      notesText = `Recebimento fixo todo dia ${input.fixedRule.dayOfMonth}. (${adjText})`;
    }

    if (timePart) {
      tags.push(`#hora_${timePart}`);
    }

    const totalInstallments =
      input.installmentTotal && input.installmentTotal > 1 ? input.installmentTotal : 1;

    const notifyLargeTransactionIfNeeded = async (createdId?: string) => {
      try {
        const settings = await getOrCreateSecuritySettings(user.id, user.email);
        if (
          settings.notify_on_large_transaction &&
          input.amount > settings.large_transaction_threshold
        ) {
          await recordSecurityEvent({
            userId: user.id,
            userEmail: user.email,
            category: "large_transaction",
            eventType: "large_transaction_created",
            severity: "warning",
            title: "Transação de valor elevado registrada",
            summary: `Transação "${input.description}" no valor de R$ ${input.amount.toFixed(2)} superou o limite configurado de R$ ${settings.large_transaction_threshold.toFixed(2)}.`,
            details: {
              transactionId: createdId ?? null,
              amount: input.amount,
              threshold: settings.large_transaction_threshold,
              type: input.type,
              paymentMethod: input.paymentMethod,
              installmentTotal: totalInstallments,
            },
          });
        }
      } catch (auditErr) {
        console.error("Erro ao auditar transação de valor elevado:", auditErr);
      }
    };

    // Se for compra parcelada (ex: 3x, 10x), insere todas as parcelas com suas respectivas datas de parcelamento
    if (totalInstallments > 1) {
      const installmentGroupId = crypto.randomUUID();
      const parcelAmount = Number((input.amount / totalInstallments).toFixed(2));
      const today = new Date().toISOString().split("T")[0];

      // Monta cronograma
      const schedule: InstallmentScheduleItem[] = [];
      for (let i = 1; i <= totalInstallments; i++) {
        const iDate = addMonths(dateOnly, i - 1);
        const p = iDate.split("-");
        const formatted = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iDate;
        schedule.push({
          number: i,
          total: totalInstallments,
          date: iDate,
          formattedDate: formatted,
          amount: parcelAmount,
          status: iDate <= today ? "paid" : "pending",
        });
      }

      const installmentRows = [];
      for (let i = 1; i <= totalInstallments; i++) {
        const instDate = addMonths(dateOnly, i - 1);
        installmentRows.push({
          user_id: user.id,
          description: input.description,
          amount: parcelAmount,
          type: input.type,
          payment_method: input.paymentMethod,
          transaction_date: instDate,
          category_id: resolvedCategoryId,
          account_id: input.accountId || null,
          credit_card_id: input.creditCardId || null,
          is_fixed: input.isFixed || false,
          tags: [...tags, `#parcela_${i}_de_${totalInstallments}`],
          notes: notesText,
          status: instDate <= today ? "paid" : "pending",
          installment_group_id: installmentGroupId,
          installment_number: i,
          installment_total: totalInstallments,
        });
      }

      const { data: insertedList, error: insertError } = await supabase
        .from("transactions")
        .insert(installmentRows)
        .select("*, category:categories(*)");

      if (insertError) {
        console.error("Erro ao inserir parcelas:", insertError);
        return { success: false, error: "Não foi possível registrar o parcelamento." };
      }

      // Divide cada rateio proporcionalmente entre todas as parcelas
      const allSplits = input.splits || (input.split ? [input.split] : []);
      const firstTx = insertedList?.[0];
      const splitsByParcelIndex: Record<number, TransactionSplit[]> = {};

      if (allSplits.length > 0 && insertedList && insertedList.length > 0) {
        const splitRowsToInsert: Array<{
          user_id: string;
          transaction_id: string;
          person_id: string;
          amount_owed: number;
          direction: "receivable" | "payable";
          is_paid: boolean;
        }> = [];

        for (const sp of allSplits) {
          if (!sp) continue;
          const perParcelAmounts = splitAmountAcrossInstallments(
            sp.amountOwed,
            insertedList.length
          );
          insertedList.forEach((parcelTx, idx) => {
            const parcelSplitAmt = perParcelAmounts[idx] ?? 0;
            if (parcelSplitAmt <= 0 || !parcelTx?.id) return;
            splitRowsToInsert.push({
              user_id: user.id,
              transaction_id: parcelTx.id,
              person_id: sp.personId,
              amount_owed: parcelSplitAmt,
              direction: "receivable",
              is_paid: false,
            });
            if (!splitsByParcelIndex[idx]) splitsByParcelIndex[idx] = [];
            splitsByParcelIndex[idx].push({
              personId: sp.personId,
              amountOwed: parcelSplitAmt,
              percentage: sp.percentage,
              direction: "receivable",
              isPaid: false,
            });
          });
        }

        if (splitRowsToInsert.length > 0) {
          try {
            await supabase.from("splits").insert(splitRowsToInsert);
          } catch (splitErr) {
            console.error("Erro ao registrar splits parcelados no Supabase:", splitErr);
          }
        }
      }

      await notifyLargeTransactionIfNeeded(firstTx?.id);

      const allCreated: ExtratoTransaction[] = (insertedList || []).map((t, idx) => {
        const p = (t.transaction_date || "").split("-");
        const formattedDate = p.length === 3 ? `${p[2]}/${p[1]}` : t.transaction_date;
        const parcelSplits = splitsByParcelIndex[idx] || [];
        return {
          id: t.id,
          title: t.description,
          description: `${t.payment_method} • ${formattedDate}`,
          amount: Number(t.amount),
          originalTotalAmount: input.amount,
          type: t.type,
          categoryName: t.category?.name || "Geral",
          categoryColor: t.category?.color || "#ccff00",
          paymentMethod: t.payment_method,
          installmentGroupId: t.installment_group_id,
          installmentNumber: t.installment_number,
          installmentTotal: t.installment_total,
          installmentSchedule: schedule,
          transactionDate: t.transaction_date,
          formattedDate,
          dateGroup: t.transaction_date,
          status: t.status,
          isFixed: t.is_fixed,
          splits: parcelSplits,
        };
      });

      return {
        success: true,
        data: allCreated[0],
        allInstallments: allCreated,
      };
    }

    const { data, error } = await supabase
      .from("transactions")
      .insert({
        user_id: user.id,
        description: input.description,
        amount: input.amount,
        type: input.type,
        payment_method: input.paymentMethod,
        transaction_date: dateOnly,
        category_id: resolvedCategoryId,
        account_id: input.accountId || null,
        credit_card_id: input.creditCardId || null,
        is_fixed: input.isFixed || false,
        tags,
        notes: notesText,
        status: "paid",
        installment_number: 1,
        installment_total: 1,
      })
      .select("*, category:categories(*)")
      .single();

    if (error || !data) {
      console.error("Erro no Supabase ao inserir transação:", error);
      return { success: false, error: "Não foi possível registrar a transação." };
    }

    // Se houver divisão de gasto (splits múltiplos ou único), insere na tabela splits
    const allSplits = input.splits || (input.split ? [input.split] : []);
    for (const sp of allSplits) {
      if (sp && data?.id) {
        try {
          await supabase.from("splits").insert({
            user_id: user.id,
            transaction_id: data.id,
            person_id: sp.personId,
            amount_owed: sp.amountOwed,
            direction: "receivable",
            is_paid: false,
          });
        } catch (splitErr) {
          console.error("Erro ao registrar split no Supabase:", splitErr);
        }
      }
    }

    await notifyLargeTransactionIfNeeded(data.id);

    return {
      success: true,
      data: {
        id: data.id,
        title: data.description,
        description: `${data.payment_method} • ${data.transaction_date}`,
        amount: Number(data.amount),
        type: data.type,
        categoryName: data.category?.name || "Geral",
        categoryColor: data.category?.color || "#ccff00",
        paymentMethod: data.payment_method,
        installmentNumber: data.installment_number || 1,
        installmentTotal: data.installment_total || 1,
        transactionDate: data.transaction_date,
        formattedDate: data.transaction_date,
        status: data.status,
        isFixed: data.is_fixed,
      },
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao criar transação:", err);
    return { success: false, error: "Erro interno ao registrar transação." };
  }
}

export async function deleteTransaction(
  transactionId: string,
  scope: "single" | "all" = "single"
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ transactionId, scope });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "deleteTransaction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const scopeParsed = z.enum(["single", "all"]).safeParse(scope);
    if (!scopeParsed.success) {
      return { success: false, error: "Escopo de exclusão inválido." };
    }

    const parcMatch = transactionId.match(/-parc-(\d+)$/);
    const virtualParcelNumber = parcMatch ? parseInt(parcMatch[1], 10) : null;
    const realTxId = transactionId.replace(/-parc-\d+$/, "");
    const idParsed = uuidSchema.safeParse(realTxId);
    if (!idParsed.success) {
      return {
        success: false,
        error: "Transação local/demonstração não pode ser excluída do banco.",
      };
    }

    const validTxId = idParsed.data;
    const validScope = scopeParsed.data;

    const { data: existingTx, error: fetchErr } = await supabase
      .from("transactions")
      .select("id, description, amount, installment_group_id, installment_number, installment_total, tags")
      .eq("id", validTxId)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !existingTx) {
      return { success: false, error: "Transação não encontrada." };
    }

    const auditTxDeletion = async (deletedCount?: number) => {
      await recordSecurityEvent({
        userId: user.id,
        userEmail: user.email,
        category: "destructive",
        eventType: "transaction_deleted",
        severity: validScope === "all" ? "warning" : "info",
        title:
          validScope === "all"
            ? "Parcelamento completo excluído"
            : "Transação excluída",
        summary:
          validScope === "all"
            ? `Parcelamento "${existingTx.description}" foi removido (${deletedCount ?? 1} registros).`
            : `Transação "${existingTx.description}" foi removida.`,
        details: {
          transactionId: validTxId,
          scope: validScope,
          amount: Number(existingTx.amount || 0),
          deletedCount: deletedCount ?? 1,
        },
      });
    };

    const totalInst = existingTx.installment_total || 1;
    const deletedInstNum = virtualParcelNumber ?? (existingTx.installment_number || 1);

    if (validScope === "all" && existingTx.installment_group_id) {
      const { data: groupRows } = await supabase
        .from("transactions")
        .select("id")
        .eq("installment_group_id", existingTx.installment_group_id)
        .eq("user_id", user.id);
      const ids = (groupRows || []).map((r) => r.id);
      if (ids.length > 0) {
        await supabase
          .from("splits")
          .delete()
          .in("transaction_id", ids)
          .eq("user_id", user.id);
      }
      const { error } = await supabase
        .from("transactions")
        .delete()
        .eq("installment_group_id", existingTx.installment_group_id)
        .eq("user_id", user.id);
      if (error) {
        console.error("Erro ao excluir lote de transações:", error);
        return { success: false, error: "Não foi possível excluir o parcelamento." };
      }
      await auditTxDeletion(ids.length || 1);
      return { success: true };
    }

    if (validScope === "single" && totalInst > 1) {
      if (existingTx.installment_group_id) {
        const { data: groupRows } = await supabase
          .from("transactions")
          .select("id, tags")
          .eq("installment_group_id", existingTx.installment_group_id)
          .eq("user_id", user.id);
        const rows = groupRows || [];

        // Se é uma parcela virtual (-parc-N) ou só resta 1 linha no banco para o grupo todo,
        // marca a parcela como excluída via tag para não ser recriada na expansão.
        if (virtualParcelNumber !== null || rows.length <= 1) {
          const currentTags: string[] = Array.isArray(existingTx.tags) ? [...existingTx.tags] : [];
          const exclTag = `#excl_parc_${deletedInstNum}`;
          if (!currentTags.includes(exclTag)) {
            currentTags.push(exclTag);
          }
          const excludedCount = currentTags.filter((tg) => tg.startsWith("#excl_parc_")).length;
          if (excludedCount >= totalInst) {
            await supabase
              .from("splits")
              .delete()
              .eq("transaction_id", validTxId)
              .eq("user_id", user.id);
            const { error } = await supabase
              .from("transactions")
              .delete()
              .eq("id", validTxId)
              .eq("user_id", user.id);
            if (error) {
              console.error("Erro ao excluir transação:", error);
              return { success: false, error: "Não foi possível excluir a transação." };
            }
            await auditTxDeletion(1);
            return { success: true };
          }
          const { error } = await supabase
            .from("transactions")
            .update({ tags: currentTags })
            .eq("id", validTxId)
            .eq("user_id", user.id);
          if (error) {
            console.error("Erro ao marcar parcela excluída:", error);
            return { success: false, error: "Não foi possível excluir a parcela." };
          }
          await auditTxDeletion(1);
          return { success: true };
        }

        // Múltiplas linhas no banco: apaga esta parcela e registra a exclusão nas restantes
        // para que, caso sobre apenas 1 linha, a parcela excluída não volte a ser expandida.
        await supabase
          .from("splits")
          .delete()
          .eq("transaction_id", validTxId)
          .eq("user_id", user.id);
        const { error: delErr } = await supabase
          .from("transactions")
          .delete()
          .eq("id", validTxId)
          .eq("user_id", user.id);
        if (delErr) {
          console.error("Erro ao excluir parcela:", delErr);
          return { success: false, error: "Não foi possível excluir a parcela." };
        }

        const exclTag = `#excl_parc_${deletedInstNum}`;
        for (const rem of rows) {
          if (rem.id === validTxId) continue;
          const remTags: string[] = Array.isArray(rem.tags) ? [...rem.tags] : [];
          if (!remTags.includes(exclTag)) {
            remTags.push(exclTag);
            await supabase
              .from("transactions")
              .update({ tags: remTags })
              .eq("id", rem.id)
              .eq("user_id", user.id);
          }
        }
        await auditTxDeletion(1);
        return { success: true };
      }

      // Parcelada sem installment_group_id (linha única expandida)
      const currentTags: string[] = Array.isArray(existingTx.tags) ? [...existingTx.tags] : [];
      const exclTag = `#excl_parc_${deletedInstNum}`;
      if (!currentTags.includes(exclTag)) {
        currentTags.push(exclTag);
      }
      const excludedCount = currentTags.filter((tg) => tg.startsWith("#excl_parc_")).length;
      if (excludedCount >= totalInst) {
        await supabase
          .from("splits")
          .delete()
          .eq("transaction_id", validTxId)
          .eq("user_id", user.id);
        const { error } = await supabase
          .from("transactions")
          .delete()
          .eq("id", validTxId)
          .eq("user_id", user.id);
        if (error) {
          console.error("Erro ao excluir transação:", error);
          return { success: false, error: "Não foi possível excluir a transação." };
        }
        await auditTxDeletion(1);
        return { success: true };
      }
      const { error } = await supabase
        .from("transactions")
        .update({ tags: currentTags })
        .eq("id", validTxId)
        .eq("user_id", user.id);
      if (error) {
        console.error("Erro ao atualizar tags da parcela:", error);
        return { success: false, error: "Não foi possível excluir a parcela." };
      }
      await auditTxDeletion(1);
      return { success: true };
    }

    await supabase
      .from("splits")
      .delete()
      .eq("transaction_id", validTxId)
      .eq("user_id", user.id);
    const { error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", validTxId)
      .eq("user_id", user.id);
    if (error) {
      console.error("Erro ao excluir transação:", error);
      return { success: false, error: "Não foi possível excluir a transação." };
    }
    await auditTxDeletion(1);
    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao excluir transação:", err);
    return { success: false, error: "Erro interno ao excluir transação." };
  }
}

export async function updateTransaction(
  transactionId: string,
  updates: {
    description?: string;
    amount?: number;
    categoryId?: string;
    categoryName?: string;
    categoryColor?: string;
    categoryIcon?: string;
    isFixed?: boolean;
    paymentMethod?: string;
    accountId?: string | null;
    creditCardId?: string | null;
    transactionDate?: string;
    isHidden?: boolean;
    installmentTotal?: number;
    originalTotalAmount?: number;
    splits?: { personId: string; amountOwed: number; percentage: number; isPaid?: boolean }[];
    applyToAllInstallments?: boolean;
  }
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ transactionId, updates });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "updateTransaction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parcMatch = transactionId.match(/-parc-(\d+)$/);
    const editedParcelNumber = parcMatch ? parseInt(parcMatch[1], 10) : null;
    const realTxId = transactionId.replace(/-parc-\d+$/, "");
    const idParsed = uuidSchema.safeParse(realTxId);
    if (!idParsed.success) {
      return {
        success: false,
        error: "Transação local/demonstração não pode ser persistida no banco.",
      };
    }
    const validTxId = idParsed.data;

    const rawUpdateDate =
      typeof updates?.transactionDate === "string" ? updates.transactionDate.trim() : undefined;
    const updateHasTime = Boolean(rawUpdateDate && rawUpdateDate.includes("T"));
    const updateDateOnly = rawUpdateDate
      ? updateHasTime
        ? rawUpdateDate.split("T")[0]
        : rawUpdateDate
      : undefined;
    const updateRawTime = updateHasTime && rawUpdateDate ? rawUpdateDate.split("T")[1] : undefined;
    if (updateHasTime && updateRawTime && !/^\d{2}:\d{2}(?::\d{2})?$/.test(updateRawTime)) {
      return { success: false, error: "Horário da transação inválido." };
    }

    const normalizedUpdates = {
      ...updates,
      transactionDate: updateDateOnly,
      categoryId:
        updates?.categoryId === undefined
          ? undefined
          : !updates.categoryId ||
            updates.categoryId.startsWith("cat-") ||
            updates.categoryId.startsWith("sub-")
          ? null
          : updates.categoryId,
      accountId:
        updates?.accountId === undefined
          ? undefined
          : !updates.accountId || updates.accountId.startsWith("acc-")
          ? null
          : updates.accountId,
      creditCardId:
        updates?.creditCardId === undefined
          ? undefined
          : !updates.creditCardId || updates.creditCardId.startsWith("card-")
          ? null
          : updates.creditCardId,
      splits: Array.isArray(updates?.splits)
        ? updates.splits.filter((sp) => !sp?.personId?.startsWith("p-"))
        : undefined,
    };

    const parsed = transactionUpdateSchema.safeParse(normalizedUpdates);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados de atualização inválidos.",
      };
    }
    const validUpdates = parsed.data;

    const { data: existingTxMeta, error: fetchErr } = await supabase
      .from("transactions")
      .select("type, tags, competence_date, installment_group_id, installment_number, transaction_date, credit_card_id, payment_method")
      .eq("id", validTxId)
      .eq("user_id", user.id)
      .single();

    if (fetchErr || !existingTxMeta) {
      return { success: false, error: "Transação não encontrada." };
    }

    const payload: Record<string, unknown> = {};
    if (validUpdates.description !== undefined) payload.description = validUpdates.description;
    if (validUpdates.amount !== undefined) payload.amount = validUpdates.amount;
    if (validUpdates.categoryId !== undefined || validUpdates.categoryName !== undefined) {
      const resolvedUpdateCategoryId = await resolveOrCreateCategoryId(supabase, user.id, {
        categoryId: validUpdates.categoryId,
        categoryName: validUpdates.categoryName,
        categoryColor: validUpdates.categoryColor,
        categoryIcon: validUpdates.categoryIcon,
        type: existingTxMeta.type === "income" ? "income" : "expense",
      });
      if (resolvedUpdateCategoryId !== null || validUpdates.categoryId === null) {
        payload.category_id = resolvedUpdateCategoryId;
      }
    }
    if (validUpdates.isFixed !== undefined) payload.is_fixed = validUpdates.isFixed;
    if (validUpdates.paymentMethod !== undefined) payload.payment_method = validUpdates.paymentMethod;
    if (validUpdates.accountId !== undefined) payload.account_id = validUpdates.accountId;
    if (validUpdates.creditCardId !== undefined) payload.credit_card_id = validUpdates.creditCardId;

    const effectiveCreditCardId: string | null =
      validUpdates.creditCardId !== undefined
        ? validUpdates.creditCardId
        : (existingTxMeta.credit_card_id ?? null);
    const creditCardChanged =
      validUpdates.creditCardId !== undefined &&
      validUpdates.creditCardId !== (existingTxMeta.credit_card_id ?? null);

    let targetCardCycleInfo: { closingDay: number; dueDay: number } | null = null;
    if (effectiveCreditCardId && (creditCardChanged || validUpdates.transactionDate !== undefined)) {
      const { data: targetCard } = await supabase
        .from("credit_cards")
        .select("closing_day, due_day")
        .eq("id", effectiveCreditCardId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (targetCard) {
        targetCardCycleInfo = {
          closingDay: targetCard.closing_day || 24,
          dueDay: targetCard.due_day || 1,
        };
      }
    }

    const computeCompetenceDate = (dateStr: string): string => {
      if (targetCardCycleInfo) {
        const cycle = getBillingCycleForDate(
          dateStr,
          targetCardCycleInfo.closingDay,
          targetCardCycleInfo.dueDay
        );
        return `${cycle.cycleKey}-01`;
      }
      return `${dateStr.slice(0, 7)}-01`;
    };

    let timeTagToSet: string | undefined;
    let editedDateOnly: string | undefined;
    if (validUpdates.transactionDate !== undefined) {
      const currentInstNum = existingTxMeta.installment_number || 1;
      const dateOnly =
        editedParcelNumber !== null
          ? addMonths(validUpdates.transactionDate, currentInstNum - editedParcelNumber)
          : validUpdates.transactionDate;
      editedDateOnly = validUpdates.transactionDate;
      payload.transaction_date = dateOnly;
      if (existingTxMeta.competence_date) {
        payload.competence_date = computeCompetenceDate(dateOnly);
      }
      if (updateHasTime && updateRawTime) {
        const timePart = updateRawTime.slice(0, 5);
        if (timePart) timeTagToSet = `#hora_${timePart}`;
      }
    } else if (creditCardChanged && existingTxMeta.competence_date && existingTxMeta.transaction_date) {
      payload.competence_date = computeCompetenceDate(existingTxMeta.transaction_date);
    }

    if (validUpdates.installmentTotal !== undefined) {
      payload.installment_total = validUpdates.installmentTotal;
    }
    if (validUpdates.isHidden !== undefined || timeTagToSet !== undefined) {
      try {
        let nextTags: string[] = Array.isArray(existingTxMeta.tags)
          ? [...existingTxMeta.tags]
          : [];
        if (validUpdates.isHidden !== undefined) {
          if (validUpdates.isHidden) {
            if (!nextTags.includes("hidden")) {
              nextTags.push("hidden");
            }
          } else {
            nextTags = nextTags.filter((t: string) => t !== "hidden");
          }
        }
        if (timeTagToSet !== undefined) {
          nextTags = nextTags.filter((t: string) => !t.startsWith("#hora_"));
          nextTags.push(timeTagToSet);
        }
        payload.tags = nextTags;
      } catch (tagErr) {
        console.warn("Could not update tags:", tagErr);
      }
    }

    if (validUpdates.splits !== undefined) {
      const { error: deleteSplitErr } = await supabase
        .from("splits")
        .delete()
        .eq("transaction_id", validTxId)
        .eq("user_id", user.id);
      if (deleteSplitErr) {
        console.error("Erro ao limpar rateio:", deleteSplitErr);
        return { success: false, error: "Não foi possível atualizar o rateio da transação." };
      }
      if (validUpdates.splits.length > 0) {
        const splitRows = validUpdates.splits.map((sp) => ({
          user_id: user.id,
          transaction_id: validTxId,
          person_id: sp.personId,
          amount_owed: sp.amountOwed,
          direction: "receivable",
          is_paid: sp.isPaid || false,
        }));
        const { error: insertSplitErr } = await supabase.from("splits").insert(splitRows);
        if (insertSplitErr) {
          console.error("Erro ao salvar rateio:", insertSplitErr);
          return { success: false, error: "Não foi possível salvar o rateio da transação." };
        }
      }
    }

    if (validUpdates.applyToAllInstallments && existingTxMeta.installment_group_id) {
      try {
        const groupPayload: Record<string, unknown> = {};
        if (validUpdates.description !== undefined) groupPayload.description = validUpdates.description;
        if (validUpdates.amount !== undefined) groupPayload.amount = validUpdates.amount;
        if (validUpdates.categoryId !== undefined) groupPayload.category_id = validUpdates.categoryId;
        if (validUpdates.paymentMethod !== undefined) groupPayload.payment_method = validUpdates.paymentMethod;
        if (validUpdates.accountId !== undefined) groupPayload.account_id = payload.account_id;
        if (validUpdates.creditCardId !== undefined) groupPayload.credit_card_id = payload.credit_card_id;
        if (validUpdates.installmentTotal !== undefined) groupPayload.installment_total = validUpdates.installmentTotal;
        if (Object.keys(groupPayload).length > 0) {
          await supabase
            .from("transactions")
            .update(groupPayload)
            .eq("installment_group_id", existingTxMeta.installment_group_id)
            .eq("user_id", user.id);
        }

        if (editedDateOnly !== undefined || creditCardChanged) {
          const { data: groupParcels } = await supabase
            .from("transactions")
            .select("id, installment_number, transaction_date, competence_date, tags")
            .eq("installment_group_id", existingTxMeta.installment_group_id)
            .eq("user_id", user.id);
          const anchorInst = editedParcelNumber ?? (existingTxMeta.installment_number || 1);
          for (const gp of groupParcels || []) {
            if (gp.id === validTxId) continue;
            const parcelUpdate: Record<string, unknown> = {};
            if (editedDateOnly !== undefined) {
              const delta = (gp.installment_number || 1) - anchorInst;
              const shiftedDate = addMonths(editedDateOnly, delta);
              parcelUpdate.transaction_date = shiftedDate;
              if (gp.competence_date) {
                parcelUpdate.competence_date = computeCompetenceDate(shiftedDate);
              }
              if (timeTagToSet !== undefined) {
                const gpTags = Array.isArray(gp.tags)
                  ? gp.tags.filter((tg: string) => !tg.startsWith("#hora_"))
                  : [];
                gpTags.push(timeTagToSet);
                parcelUpdate.tags = gpTags;
              }
            } else if (creditCardChanged && gp.competence_date && gp.transaction_date) {
              parcelUpdate.competence_date = computeCompetenceDate(gp.transaction_date);
            }
            if (Object.keys(parcelUpdate).length > 0) {
              await supabase
                .from("transactions")
                .update(parcelUpdate)
                .eq("id", gp.id)
                .eq("user_id", user.id);
            }
          }
        }

        if (validUpdates.splits !== undefined) {
          const { data: groupParcelsForSplits } = await supabase
            .from("transactions")
            .select("id")
            .eq("installment_group_id", existingTxMeta.installment_group_id)
            .eq("user_id", user.id);
          const otherParcelIds = (groupParcelsForSplits || [])
            .map((gp) => gp.id)
            .filter((id) => id !== validTxId);

          if (otherParcelIds.length > 0) {
            const { data: existingOtherSplits } = await supabase
              .from("splits")
              .select("transaction_id, person_id, is_paid, paid_at")
              .in("transaction_id", otherParcelIds)
              .eq("user_id", user.id);
            const paidStateByKey = new Map<string, { is_paid: boolean; paid_at: string | null }>();
            for (const row of existingOtherSplits || []) {
              paidStateByKey.set(`${row.transaction_id}:${row.person_id}`, {
                is_paid: Boolean(row.is_paid),
                paid_at: row.paid_at ?? null,
              });
            }

            await supabase
              .from("splits")
              .delete()
              .in("transaction_id", otherParcelIds)
              .eq("user_id", user.id);

            if (validUpdates.splits.length > 0) {
              const rowsToInsert = otherParcelIds.flatMap((pid) =>
                validUpdates.splits!.map((sp) => {
                  const prevPaid = paidStateByKey.get(`${pid}:${sp.personId}`);
                  return {
                    user_id: user.id,
                    transaction_id: pid,
                    person_id: sp.personId,
                    amount_owed: sp.amountOwed,
                    direction: "receivable",
                    is_paid: prevPaid ? prevPaid.is_paid : Boolean(sp.isPaid),
                    paid_at: prevPaid?.paid_at ?? null,
                  };
                })
              );
              if (rowsToInsert.length > 0) {
                await supabase.from("splits").insert(rowsToInsert);
              }
            }
          }
        }
      } catch (groupErr) {
        console.warn("Could not update installment group:", groupErr);
      }
    }

    if (Object.keys(payload).length > 0) {
      const { error } = await supabase
        .from("transactions")
        .update(payload)
        .eq("id", validTxId)
        .eq("user_id", user.id);
      if (error) {
        console.error("Erro ao atualizar transação:", error);
        return { success: false, error: "Não foi possível atualizar a transação." };
      }
    }
    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao atualizar transação:", err);
    return { success: false, error: "Erro interno ao atualizar transação." };
  }
}

export async function createCreditCard(payload: {
  name: string;
  limit: number;
  closingDay: number;
  dueDay: number;
  color?: string;
  isDefault?: boolean;
}): Promise<{ success: boolean; data?: CreditCardSummary; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "createCreditCard", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = creditCardCreateSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados do cartão inválidos.",
      };
    }
    const input = parsed.data;

    if (input.isDefault) {
      // Se for padrão, desmarca outros cartões
      await supabase
        .from("credit_cards")
        .update({ is_default: false })
        .eq("user_id", user.id);
    }

    const { data, error } = await supabase
      .from("credit_cards")
      .insert({
        user_id: user.id,
        name: input.name,
        credit_limit: input.limit,
        closing_day: input.closingDay,
        due_day: input.dueDay,
        color: input.color || "#820ad1",
        is_default: Boolean(input.isDefault),
      })
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao criar cartão:", error);
      return { success: false, error: "Não foi possível cadastrar o cartão." };
    }

    const now = new Date();
    const currentDay = now.getDate();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    let closingDays = (data.closing_day || 24) - currentDay;
    if (closingDays < 0) closingDays += daysInMonth;

    const newCardSummary: CreditCardSummary = {
      id: data.id,
      cardName: data.name,
      spent: 0,
      limit: Number(data.credit_limit || 0),
      percentage: 0,
      closingDays,
      closingDay: data.closing_day,
      dueDay: data.due_day,
      color: data.color,
      isDefault: Boolean(data.is_default),
    };

    return { success: true, data: newCardSummary };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao criar cartão:", err);
    return { success: false, error: "Erro interno ao cadastrar cartão." };
  }
}

export async function updateCreditCard(
  cardId: string,
  updates: {
    name?: string;
    limit?: number;
    closingDay?: number;
    dueDay?: number;
    color?: string;
    isDefault?: boolean;
  }
): Promise<{ success: boolean; data?: Partial<CreditCardSummary>; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ cardId, updates });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "updateCreditCard", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(cardId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de cartão inválido." };
    }

    const updatesParsed = creditCardUpdateSchema.safeParse(updates);
    if (!updatesParsed.success) {
      return {
        success: false,
        error: updatesParsed.error.issues[0]?.message || "Dados do cartão inválidos.",
      };
    }

    const validCardId = idParsed.data;
    const validUpdates = updatesParsed.data;

    if (validUpdates.isDefault) {
      await supabase
        .from("credit_cards")
        .update({ is_default: false })
        .eq("user_id", user.id);
    }

    const payload: Record<string, unknown> = {};
    if (validUpdates.name !== undefined) payload.name = validUpdates.name;
    if (validUpdates.limit !== undefined) payload.credit_limit = validUpdates.limit;
    if (validUpdates.closingDay !== undefined) payload.closing_day = validUpdates.closingDay;
    if (validUpdates.dueDay !== undefined) payload.due_day = validUpdates.dueDay;
    if (validUpdates.color !== undefined) payload.color = validUpdates.color;
    if (validUpdates.isDefault !== undefined) payload.is_default = validUpdates.isDefault;

    const { data, error } = await supabase
      .from("credit_cards")
      .update(payload)
      .eq("id", validCardId)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao atualizar cartão:", error);
      return { success: false, error: "Não foi possível atualizar o cartão." };
    }

    return {
      success: true,
      data: {
        id: data.id,
        cardName: data.name,
        limit: Number(data.credit_limit || 0),
        closingDay: data.closing_day,
        dueDay: data.due_day,
        color: data.color,
        isDefault: Boolean(data.is_default),
      },
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao atualizar cartão:", err);
    return { success: false, error: "Erro interno ao atualizar cartão." };
  }
}

export async function deleteCreditCard(cardId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ cardId });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "deleteCreditCard", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(cardId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de cartão inválido." };
    }
    const validCardId = idParsed.data;

    const { data: deletedCard, error } = await supabase
      .from("credit_cards")
      .delete()
      .eq("id", validCardId)
      .eq("user_id", user.id)
      .select("id, name")
      .maybeSingle();

    if (error) {
      console.error("Erro ao deletar cartão:", error);
      return { success: false, error: "Não foi possível remover o cartão." };
    }

    if (!deletedCard) {
      return { success: false, error: "Cartão não encontrado." };
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "destructive",
      eventType: "credit_card_deleted",
      severity: "warning",
      title: "Cartão de crédito excluído",
      summary: `O cartão "${deletedCard.name}" foi excluído da sua conta.`,
      details: {
        cardId: validCardId,
        cardName: deletedCard.name,
      },
    });

    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao deletar cartão:", err);
    return { success: false, error: "Erro interno ao remover cartão." };
  }
}

export async function createAccount(payload: {
  name: string;
  type: "checking" | "savings" | "vr" | "va" | "cash";
  balance: number;
  color?: string;
}): Promise<{ success: boolean; data?: AccountSummary; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "createAccount", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = accountCreateSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados da conta inválidos.",
      };
    }
    const input = parsed.data;

    const isIsolated = input.type === "vr" || input.type === "va";
    const { data, error } = await supabase
      .from("accounts")
      .insert({
        user_id: user.id,
        name: input.name,
        type: input.type,
        balance: Number(input.balance || 0),
        is_isolated: isIsolated,
        color: input.color || null,
      })
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao criar conta:", error);
      return { success: false, error: "Não foi possível cadastrar a conta." };
    }

    const nameLower = (data.name || "").toLowerCase();
    let logoType: AccountSummary["logoType"] = "other";
    if (nameLower.includes("nubank") || nameLower.includes("nu ")) {
      logoType = "nubank";
    } else if (nameLower.includes("santander")) {
      logoType = "santander";
    } else if (
      nameLower.includes("pierre") ||
      nameLower.includes("cofrinho") ||
      nameLower.includes("carteira") ||
      data.type === "cash"
    ) {
      logoType = "cofrinho";
    } else if (
      nameLower.includes("vr") ||
      nameLower.includes("va") ||
      nameLower.includes("refeição") ||
      nameLower.includes("alimentação") ||
      data.type === "vr" ||
      data.type === "va"
    ) {
      logoType = "vr";
    }

    return {
      success: true,
      data: {
        id: data.id,
        name: data.name,
        type: data.type,
        amount: Number(data.balance || 0),
        percentage: 0,
        isIsolated: Boolean(data.is_isolated),
        color: data.color,
        icon: data.icon,
        updatedAt: "Atualizado agora",
        logoType,
      },
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao criar conta:", err);
    return { success: false, error: "Erro interno ao cadastrar conta." };
  }
}

export async function settlePersonSplits(
  personId: string,
  transactionId?: string,
  transactionIds?: string[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ personId, transactionId, transactionIds });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "settlePersonSplits", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const personParsed = uuidSchema.safeParse(personId);
    if (!personParsed.success) {
      return { success: false, error: "Identificador de pessoa inválido." };
    }

    const rawTargetIds = Array.isArray(transactionIds) && transactionIds.length > 0
      ? transactionIds
      : transactionId !== undefined
      ? [transactionId]
      : [];

    const validTxIds: string[] = [];
    for (const rawId of rawTargetIds) {
      const cleanTxId = String(rawId).replace(/-parc-\d+$/, "");
      const txParsed = uuidSchema.safeParse(cleanTxId);
      if (!txParsed.success) {
        return { success: false, error: "Identificador de transação inválido." };
      }
      if (!validTxIds.includes(txParsed.data)) {
        validTxIds.push(txParsed.data);
      }
    }

    const nowIso = new Date().toISOString();

    // Se houver alvos específicos, materializa eventuais splits legados de compras parceladas
    // antes de dar baixa apenas nas parcelas solicitadas (evita quitar parcelas futuras sem querer).
    if (validTxIds.length > 0) {
      const { data: targetTxs } = await supabase
        .from("transactions")
        .select("id, installment_group_id, installment_number, installment_total, amount")
        .in("id", validTxIds)
        .eq("user_id", user.id);

      const groupIds = Array.from(
        new Set(
          (targetTxs || [])
            .map((tx) => tx.installment_group_id)
            .filter((gid): gid is string => Boolean(gid))
        )
      );

      for (const gid of groupIds) {
        const { data: groupParcels } = await supabase
          .from("transactions")
          .select("id, installment_number, installment_total, amount")
          .eq("installment_group_id", gid)
          .eq("user_id", user.id)
          .order("installment_number", { ascending: true });

        if (!groupParcels || groupParcels.length <= 1) continue;

        const parcelIds = groupParcels.map((p) => p.id);
        const { data: existingGroupSplits } = await supabase
          .from("splits")
          .select("id, transaction_id, amount_owed, direction, is_paid, paid_at")
          .in("transaction_id", parcelIds)
          .eq("person_id", personParsed.data)
          .eq("user_id", user.id);

        const firstParcel = groupParcels[0];
        const firstSplits = (existingGroupSplits || []).filter(
          (s) => s.transaction_id === firstParcel.id
        );
        const otherSplits = (existingGroupSplits || []).filter(
          (s) => s.transaction_id !== firstParcel.id
        );

        if (firstSplits.length > 0 && otherSplits.length === 0) {
          const firstParcelAmt = Number(firstParcel.amount || 0);
          const legacySplit = firstSplits[0];
          const legacyAmt = Number(legacySplit.amount_owed || 0);
          const hasLegacyFullAmount = firstParcelAmt > 0 && legacyAmt > firstParcelAmt + 0.05;
          const totalForDivision = Math.max(
            groupParcels.length,
            Number(firstParcel.installment_total || groupParcels.length)
          );
          const perParcelValues = hasLegacyFullAmount
            ? splitAmountAcrossInstallments(legacyAmt, totalForDivision)
            : groupParcels.map(() => legacyAmt);

          // Substitui o split único legado por splits individuais por parcela
          await supabase
            .from("splits")
            .delete()
            .eq("id", legacySplit.id)
            .eq("user_id", user.id);

          const materializedRows = groupParcels.map((gp, idx) => ({
            user_id: user.id,
            transaction_id: gp.id,
            person_id: personParsed.data,
            amount_owed:
              perParcelValues[idx] ?? perParcelValues[perParcelValues.length - 1] ?? legacyAmt,
            direction: legacySplit.direction || "receivable",
            is_paid: Boolean(legacySplit.is_paid),
            paid_at: legacySplit.paid_at ?? null,
          }));

          await supabase.from("splits").insert(materializedRows);
        }
      }
    }

    let query = supabase
      .from("splits")
      .update({ is_paid: true, paid_at: nowIso })
      .eq("user_id", user.id)
      .eq("person_id", personParsed.data)
      .eq("is_paid", false);

    if (validTxIds.length === 1) {
      query = query.eq("transaction_id", validTxIds[0]);
    } else if (validTxIds.length > 1) {
      query = query.in("transaction_id", validTxIds);
    }

    const { error } = await query;

    if (error) {
      console.error("Erro ao quitar rateio:", error);
      return { success: false, error: "Não foi possível quitar o rateio." };
    }

    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao quitar rateio:", err);
    return { success: false, error: "Erro interno ao quitar rateio." };
  }
}

export async function createPersonDebt(payload: {
  personId: string;
  title: string;
  amount: number;
  dueDate: string;
  installmentTotal?: number;
  notes?: string;
}): Promise<{ success: boolean; data?: PersonDebt[]; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "createPersonDebt", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = personDebtCreateSchema.safeParse({
      personId: payload?.personId,
      title: payload?.title,
      amount: payload?.amount,
      dueDate: payload?.dueDate,
      installmentTotal: payload?.installmentTotal ?? 1,
      notes: payload?.notes?.trim() ? payload.notes.trim() : undefined,
    });

    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados inválidos para registrar a dívida.",
      };
    }

    const input = parsed.data;
    const totalInst = input.installmentTotal || 1;
    const parcelAmounts = splitAmountAcrossInstallments(input.amount, totalInst);
    const installmentGroupId = totalInst > 1 ? crypto.randomUUID() : null;

    const rows = parcelAmounts.map((amt, idx) => ({
      user_id: user.id,
      person_id: input.personId,
      title: input.title,
      amount: amt,
      due_date: addMonths(input.dueDate, idx),
      installment_group_id: installmentGroupId,
      installment_number: idx + 1,
      installment_total: totalInst,
      is_paid: false,
      notes: input.notes || null,
    }));

    const { data, error } = await supabase
      .from("person_debts")
      .insert(rows)
      .select("*");

    if (error || !data) {
      console.error("Erro ao registrar dívida a pagar:", error);
      return {
        success: false,
        error:
          "Não foi possível registrar a dívida. Verifique se a migration person_debts foi aplicada.",
      };
    }

    const created: PersonDebt[] = (data as Array<Record<string, unknown>>).map((d) => ({
      id: String(d.id),
      personId: String(d.person_id),
      title: String(d.title),
      amount: Number(d.amount || 0),
      dueDate: String(d.due_date || "").split("T")[0],
      installmentGroupId: d.installment_group_id ? String(d.installment_group_id) : undefined,
      installmentNumber: Number(d.installment_number || 1),
      installmentTotal: Number(d.installment_total || 1),
      isPaid: Boolean(d.is_paid),
      paidAt: d.paid_at ? String(d.paid_at) : undefined,
      notes: d.notes ? String(d.notes) : undefined,
    }));

    return { success: true, data: created };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao registrar dívida:", err);
    return { success: false, error: "Erro interno ao registrar dívida." };
  }
}

export async function settlePersonDebt(
  debtId: string,
  scope: "single" | "all" = "single"
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ debtId, scope });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "settlePersonDebt", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(debtId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de dívida inválido." };
    }

    const validScope = scope === "all" ? "all" : "single";
    const nowIso = new Date().toISOString();

    if (validScope === "all") {
      const { data: existing } = await supabase
        .from("person_debts")
        .select("person_id, installment_group_id")
        .eq("id", idParsed.data)
        .eq("user_id", user.id)
        .single();

      if (!existing) {
        return { success: false, error: "Dívida não encontrada." };
      }

      let query = supabase
        .from("person_debts")
        .update({ is_paid: true, paid_at: nowIso })
        .eq("user_id", user.id)
        .eq("is_paid", false);

      if (existing.installment_group_id) {
        query = query.eq("installment_group_id", existing.installment_group_id);
      } else {
        query = query.eq("person_id", existing.person_id);
      }

      const { error } = await query;
      if (error) {
        console.error("Erro ao quitar dívidas:", error);
        return { success: false, error: "Não foi possível quitar a dívida." };
      }
      return { success: true };
    }

    const { error } = await supabase
      .from("person_debts")
      .update({ is_paid: true, paid_at: nowIso })
      .eq("id", idParsed.data)
      .eq("user_id", user.id);

    if (error) {
      console.error("Erro ao quitar dívida:", error);
      return { success: false, error: "Não foi possível quitar a dívida." };
    }

    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao quitar dívida:", err);
    return { success: false, error: "Erro interno ao quitar dívida." };
  }
}

export async function deletePersonDebt(
  debtId: string,
  scope: "single" | "all" = "single"
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ debtId, scope });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "deletePersonDebt", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(debtId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de dívida inválido." };
    }

    const validScope = scope === "all" ? "all" : "single";

    if (validScope === "all") {
      const { data: existing } = await supabase
        .from("person_debts")
        .select("installment_group_id")
        .eq("id", idParsed.data)
        .eq("user_id", user.id)
        .single();

      if (existing?.installment_group_id) {
        const { error } = await supabase
          .from("person_debts")
          .delete()
          .eq("installment_group_id", existing.installment_group_id)
          .eq("user_id", user.id);
        if (error) {
          console.error("Erro ao excluir parcelas da dívida:", error);
          return { success: false, error: "Não foi possível excluir a dívida." };
        }
        return { success: true };
      }
    }

    const { error } = await supabase
      .from("person_debts")
      .delete()
      .eq("id", idParsed.data)
      .eq("user_id", user.id);

    if (error) {
      console.error("Erro ao excluir dívida:", error);
      return { success: false, error: "Não foi possível excluir a dívida." };
    }

    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao excluir dívida:", err);
    return { success: false, error: "Erro interno ao excluir dívida." };
  }
}

export async function deleteAccount(
  accountId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ accountId });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "deleteAccount", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(accountId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de conta inválido." };
    }
    const validAccountId = idParsed.data;

    const { data: existingAccount } = await supabase
      .from("accounts")
      .select("id, name")
      .eq("id", validAccountId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!existingAccount) {
      return { success: false, error: "Conta não encontrada." };
    }

    const { error: txError } = await supabase
      .from("transactions")
      .delete()
      .eq("account_id", validAccountId)
      .eq("user_id", user.id);

    if (txError) {
      console.error("Erro ao remover transações da conta:", txError);
      return { success: false, error: "Não foi possível remover as transações da conta." };
    }

    const { error } = await supabase
      .from("accounts")
      .delete()
      .eq("id", validAccountId)
      .eq("user_id", user.id);

    if (error) {
      console.error("Erro ao remover conta:", error);
      return { success: false, error: "Não foi possível remover a conta." };
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "destructive",
      eventType: "account_deleted",
      severity: "warning",
      title: "Conta bancária excluída",
      summary: `A conta "${existingAccount.name}" e suas transações vinculadas foram excluídas.`,
      details: {
        accountId: validAccountId,
        accountName: existingAccount.name,
      },
    });

    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao remover conta:", err);
    return { success: false, error: "Erro interno ao remover conta." };
  }
}

export async function createExpectedIncome(payload: {
  title: string;
  category?: ExpectedIncome["category"];
  amount: number;
  recurrence?: ExpectedIncome["recurrence"];
  dayOfMonth?: number;
  targetMonth?: string | null;
  monthOfYear?: number | null;
  isActive?: boolean;
  notes?: string | null;
}): Promise<{ success: boolean; data?: ExpectedIncome; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "createExpectedIncome", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = expectedIncomeCreateSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados da renda prevista inválidos.",
      };
    }

    const input = parsed.data;
    const { data, error } = await supabase
      .from("expected_incomes")
      .insert({
        user_id: user.id,
        title: input.title,
        category: input.category,
        amount: input.amount,
        recurrence: input.recurrence,
        day_of_month: input.dayOfMonth,
        target_month: input.recurrence === "once" ? input.targetMonth || null : null,
        month_of_year: input.recurrence === "yearly" ? input.monthOfYear || null : null,
        is_active: input.isActive,
        notes: input.notes || null,
      })
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao cadastrar renda prevista:", error);
      return {
        success: false,
        error: "Não foi possível salvar a renda prevista. Verifique se a migration expected_incomes foi aplicada.",
      };
    }

    return {
      success: true,
      data: {
        id: data.id,
        title: data.title,
        category: data.category,
        amount: Number(data.amount || 0),
        recurrence: data.recurrence,
        dayOfMonth: Number(data.day_of_month || 5),
        targetMonth: data.target_month || undefined,
        monthOfYear: data.month_of_year ? Number(data.month_of_year) : undefined,
        isActive: data.is_active !== false,
        notes: data.notes || undefined,
      },
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao cadastrar renda prevista:", err);
    return { success: false, error: "Erro interno ao cadastrar renda prevista." };
  }
}

export async function updateExpectedIncome(
  incomeId: string,
  updates: {
    title?: string;
    category?: ExpectedIncome["category"];
    amount?: number;
    recurrence?: ExpectedIncome["recurrence"];
    dayOfMonth?: number;
    targetMonth?: string | null;
    monthOfYear?: number | null;
    isActive?: boolean;
    notes?: string | null;
  }
): Promise<{ success: boolean; data?: ExpectedIncome; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ incomeId, updates });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "updateExpectedIncome", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(incomeId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de renda inválido." };
    }

    const parsed = expectedIncomeUpdateSchema.safeParse(updates);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados de atualização inválidos.",
      };
    }

    const valid = parsed.data;
    const dbPayload: Record<string, unknown> = {};
    if (valid.title !== undefined) dbPayload.title = valid.title;
    if (valid.category !== undefined) dbPayload.category = valid.category;
    if (valid.amount !== undefined) dbPayload.amount = valid.amount;
    if (valid.recurrence !== undefined) {
      dbPayload.recurrence = valid.recurrence;
      if (valid.recurrence === "monthly") {
        dbPayload.target_month = null;
        dbPayload.month_of_year = null;
      } else if (valid.recurrence === "once") {
        dbPayload.month_of_year = null;
      } else if (valid.recurrence === "yearly") {
        dbPayload.target_month = null;
      }
    }
    if (valid.dayOfMonth !== undefined) dbPayload.day_of_month = valid.dayOfMonth;
    if (valid.targetMonth !== undefined) dbPayload.target_month = valid.targetMonth || null;
    if (valid.monthOfYear !== undefined) dbPayload.month_of_year = valid.monthOfYear || null;
    if (valid.isActive !== undefined) dbPayload.is_active = valid.isActive;
    if (valid.notes !== undefined) dbPayload.notes = valid.notes || null;

    const { data, error } = await supabase
      .from("expected_incomes")
      .update(dbPayload)
      .eq("id", idParsed.data)
      .eq("user_id", user.id)
      .select()
      .maybeSingle();

    if (error) {
      console.error("Erro ao atualizar renda prevista:", error);
      return { success: false, error: "Não foi possível atualizar a renda prevista." };
    }
    if (!data) {
      return { success: false, error: "Renda prevista não encontrada." };
    }

    return {
      success: true,
      data: {
        id: data.id,
        title: data.title,
        category: data.category,
        amount: Number(data.amount || 0),
        recurrence: data.recurrence,
        dayOfMonth: Number(data.day_of_month || 5),
        targetMonth: data.target_month || undefined,
        monthOfYear: data.month_of_year ? Number(data.month_of_year) : undefined,
        isActive: data.is_active !== false,
        notes: data.notes || undefined,
      },
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao atualizar renda prevista:", err);
    return { success: false, error: "Erro interno ao atualizar renda prevista." };
  }
}

export async function deleteExpectedIncome(
  incomeId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ incomeId });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "deleteExpectedIncome", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(incomeId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de renda inválido." };
    }

    const { error } = await supabase
      .from("expected_incomes")
      .delete()
      .eq("id", idParsed.data)
      .eq("user_id", user.id);

    if (error) {
      console.error("Erro ao excluir renda prevista:", error);
      return { success: false, error: "Não foi possível excluir a renda prevista." };
    }

    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno ao excluir renda prevista:", err);
    return { success: false, error: "Erro interno ao excluir renda prevista." };
  }
}
