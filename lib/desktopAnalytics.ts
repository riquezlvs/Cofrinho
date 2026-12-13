import {
  DashboardData,
  ExpectedIncome,
  ExtratoCategory,
  ExtratoTransaction,
} from "@/types/finance";
import {
  computeEffectiveMonthlyIncome,
  getExpectedIncomeForMonth,
} from "@/lib/expectedIncomes";

export type DesktopPeriodKey = "month" | "3m" | "6m" | "12m";

export const DESKTOP_PERIOD_LABELS: Record<DesktopPeriodKey, string> = {
  month: "Este mês",
  "3m": "3 meses",
  "6m": "6 meses",
  "12m": "12 meses",
};

const MONTH_SHORTS = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

const WEEKDAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const FALLBACK_CATEGORY_COLORS = [
  "#ccff00",
  "#38bdf8",
  "#a78bfa",
  "#fb7185",
  "#34d399",
  "#fbbf24",
  "#f472b6",
  "#60a5fa",
  "#f97316",
  "#2dd4bf",
];

export function formatCurrencyBRL(value: number, showSign = false): string {
  const abs = Math.abs(Number(value || 0));
  const formatted = abs.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (showSign) {
    if (value > 0) return `+R$ ${formatted}`;
    if (value < 0) return `-R$ ${formatted}`;
  }
  return value < 0 ? `-R$ ${formatted}` : `R$ ${formatted}`;
}

export function formatCompactBRL(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${sign}R$ ${(abs / 1_000_000).toFixed(1).replace(".", ",")}M`;
  }
  if (abs >= 1_000) {
    return `${sign}R$ ${(abs / 1_000).toFixed(1).replace(".", ",")}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
}

function getTxDateStr(tx: ExtratoTransaction): string {
  return (tx.dateGroup || tx.transactionDate || "").split("T")[0];
}

function parseIsoDate(iso: string): Date | null {
  if (!iso || iso.length < 10) return null;
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function getMonthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

function getPeriodRange(
  period: DesktopPeriodKey,
  now: Date
): { start: Date; end: Date; prevStart: Date; prevEnd: Date; monthCount: number } {
  const year = now.getFullYear();
  const month = now.getMonth();
  const end = new Date(year, month + 1, 0, 23, 59, 59, 999);
  const monthCount =
    period === "month" ? 1 : period === "3m" ? 3 : period === "6m" ? 6 : 12;

  const start = new Date(year, month - (monthCount - 1), 1, 0, 0, 0, 0);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(
    prevEnd.getFullYear(),
    prevEnd.getMonth() - (monthCount - 1),
    1,
    0,
    0,
    0,
    0
  );

  return { start, end, prevStart, prevEnd, monthCount };
}

export function filterTransactionsByPeriod(
  transactions: ExtratoTransaction[],
  period: DesktopPeriodKey,
  now = new Date()
): ExtratoTransaction[] {
  const { start, end } = getPeriodRange(period, now);
  return transactions.filter((tx) => {
    if (tx.isHidden) return false;
    const d = parseIsoDate(getTxDateStr(tx));
    if (!d) return false;
    return d >= start && d <= end;
  });
}

export interface DesktopKpiSummary {
  totalBalance: number;
  liquidBalance: number;
  isolatedBalance: number;
  accountsCount: number;
  periodIncome: number;
  realizedPeriodIncome: number;
  expectedPeriodIncome: number;
  periodExpense: number;
  periodNet: number;
  incomeDeltaPct: number | null;
  expenseDeltaPct: number | null;
  savingsRatePct: number;
  totalInvoices: number;
  totalCardLimit: number;
  cardLimitUsedPct: number;
  safeToSpend: number;
  dailyFree: number;
  safeToSpendStatus: string;
  limitPlanned: number;
  monthBudgetUsedPct: number;
  pendingExpectedIncome: number;
}

export function computeDesktopKpis(
  dashboardData: DashboardData,
  allTransactions: ExtratoTransaction[],
  period: DesktopPeriodKey,
  expectedIncomes: ExpectedIncome[] = dashboardData.expectedIncomes || [],
  now = new Date()
): DesktopKpiSummary {
  const { start, end, prevStart, prevEnd, monthCount } = getPeriodRange(period, now);

  const incomeByMonth = new Map<string, number>();
  const prevIncomeByMonth = new Map<string, number>();
  let realizedPeriodIncome = 0;
  let periodExpense = 0;
  let prevRealizedIncome = 0;
  let prevExpense = 0;

  for (const tx of allTransactions) {
    if (tx.isHidden) continue;
    const ds = getTxDateStr(tx);
    const d = parseIsoDate(ds);
    if (!d) continue;
    const amount = Number(tx.amount || 0);
    const mKey = ds.slice(0, 7);

    if (d >= start && d <= end) {
      if (tx.type === "income") {
        realizedPeriodIncome += amount;
        incomeByMonth.set(mKey, (incomeByMonth.get(mKey) || 0) + amount);
      } else {
        periodExpense += amount;
      }
    } else if (d >= prevStart && d <= prevEnd) {
      if (tx.type === "income") {
        prevRealizedIncome += amount;
        prevIncomeByMonth.set(mKey, (prevIncomeByMonth.get(mKey) || 0) + amount);
      } else {
        prevExpense += amount;
      }
    }
  }

  // Fallback para o mês atual se não houver transações filtradas mas o dashboard já trouxe agregados
  if (period === "month") {
    const currKey = getMonthKey(now.getFullYear(), now.getMonth());
    if (realizedPeriodIncome === 0 && Number(dashboardData.cashFlow?.income || 0) > 0) {
      realizedPeriodIncome = Number(dashboardData.cashFlow.income);
      incomeByMonth.set(currKey, realizedPeriodIncome);
    }
    if (periodExpense === 0 && Number(dashboardData.monthOverview?.totalSpent || 0) > 0) {
      periodExpense = Number(dashboardData.monthOverview.totalSpent);
    }
  }

  // Aplica rendas previstas mês a mês no período atual e anterior (sem duplicar o que já foi recebido)
  let periodIncome = 0;
  let expectedPeriodIncome = 0;
  let pendingExpectedIncome = 0;
  for (let i = 0; i < monthCount; i++) {
    const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mKey = getMonthKey(dt.getFullYear(), dt.getMonth());
    const realizedMonth = incomeByMonth.get(mKey) || 0;
    const expectedMonth = getExpectedIncomeForMonth(expectedIncomes, mKey).total;
    const { effective, pendingExpected } = computeEffectiveMonthlyIncome(
      realizedMonth,
      expectedMonth
    );
    periodIncome += effective;
    expectedPeriodIncome += expectedMonth;
    pendingExpectedIncome += pendingExpected;
  }

  let prevIncome = 0;
  for (let i = 0; i < monthCount; i++) {
    const dt = new Date(prevEnd.getFullYear(), prevEnd.getMonth() - i, 1);
    const mKey = getMonthKey(dt.getFullYear(), dt.getMonth());
    const realizedMonth = prevIncomeByMonth.get(mKey) || 0;
    const expectedMonth = getExpectedIncomeForMonth(expectedIncomes, mKey).total;
    prevIncome += computeEffectiveMonthlyIncome(realizedMonth, expectedMonth).effective;
  }
  if (prevIncome === 0) prevIncome = prevRealizedIncome;

  const periodNet = periodIncome - periodExpense;
  const incomeDeltaPct =
    prevIncome > 0 ? Math.round(((periodIncome - prevIncome) / prevIncome) * 100) : null;
  const expenseDeltaPct =
    prevExpense > 0 ? Math.round(((periodExpense - prevExpense) / prevExpense) * 100) : null;
  const savingsRatePct =
    periodIncome > 0 ? Math.round(((periodIncome - periodExpense) / periodIncome) * 100) : 0;

  const accounts = dashboardData.accounts || [];
  const totalBalance = accounts.reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const isolatedBalance = accounts
    .filter((a) => a.isIsolated)
    .reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const liquidBalance = totalBalance - isolatedBalance;

  const cards = dashboardData.creditCards || [];
  const totalInvoices = cards.reduce((sum, c) => sum + Number(c.spent || 0), 0);
  const totalCardLimit = cards.reduce((sum, c) => sum + Number(c.limit || 0), 0);
  const cardLimitUsedPct =
    totalCardLimit > 0 ? Math.min(100, Math.round((totalInvoices / totalCardLimit) * 100)) : 0;

  const currMonthKey = getMonthKey(now.getFullYear(), now.getMonth());
  const currMonthRealized = incomeByMonth.get(currMonthKey) || Number(dashboardData.cashFlow?.income || 0);
  const currMonthExpected = getExpectedIncomeForMonth(expectedIncomes, currMonthKey).total;
  const currMonthEffective = computeEffectiveMonthlyIncome(currMonthRealized, currMonthExpected).effective;

  const basePlanned = Number(dashboardData.monthOverview?.limitPlanned || 0);
  const limitPlanned =
    currMonthEffective > 0 ? Math.max(basePlanned, Math.round(currMonthEffective * 0.8)) : basePlanned;
  const monthSpent = Number(dashboardData.monthOverview?.totalSpent || 0);
  const monthBudgetUsedPct =
    limitPlanned > 0 ? Math.round((monthSpent / limitPlanned) * 100) : 0;

  return {
    totalBalance,
    liquidBalance,
    isolatedBalance,
    accountsCount: accounts.length,
    periodIncome: Number(periodIncome.toFixed(2)),
    realizedPeriodIncome: Number(realizedPeriodIncome.toFixed(2)),
    expectedPeriodIncome: Number(expectedPeriodIncome.toFixed(2)),
    periodExpense: Number(periodExpense.toFixed(2)),
    periodNet: Number(periodNet.toFixed(2)),
    incomeDeltaPct,
    expenseDeltaPct,
    savingsRatePct,
    totalInvoices,
    totalCardLimit,
    cardLimitUsedPct,
    safeToSpend: Number(dashboardData.safeToSpend?.amount || 0),
    dailyFree: Number(dashboardData.safeToSpend?.dailyFree || 0),
    safeToSpendStatus: dashboardData.safeToSpend?.status || "Estável",
    limitPlanned,
    monthBudgetUsedPct,
    pendingExpectedIncome: Number(pendingExpectedIncome.toFixed(2)),
  };
}

export interface IncomeExpensePoint {
  key: string;
  label: string;
  fullLabel: string;
  income: number;
  expectedIncome: number;
  totalIncome: number;
  expense: number;
  net: number;
  cumulativeNet: number;
}

export function computeIncomeVsExpenseSeries(
  allTransactions: ExtratoTransaction[],
  period: DesktopPeriodKey,
  expectedIncomes: ExpectedIncome[] = [],
  now = new Date()
): IncomeExpensePoint[] {
  const year = now.getFullYear();
  const month = now.getMonth();

  if (period === "month") {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prefix = getMonthKey(year, month);
    const buckets: IncomeExpensePoint[] = [];

    const dailyIncome = new Array<number>(daysInMonth).fill(0);
    const dailyExpected = new Array<number>(daysInMonth).fill(0);
    const dailyExpense = new Array<number>(daysInMonth).fill(0);

    let totalRealizedMonth = 0;
    for (const tx of allTransactions) {
      if (tx.isHidden) continue;
      const ds = getTxDateStr(tx);
      if (!ds.startsWith(prefix)) continue;
      const day = parseInt(ds.slice(8, 10), 10);
      if (Number.isNaN(day) || day < 1 || day > daysInMonth) continue;
      if (tx.type === "income") {
        dailyIncome[day - 1] += Number(tx.amount || 0);
        totalRealizedMonth += Number(tx.amount || 0);
      } else {
        dailyExpense[day - 1] += Number(tx.amount || 0);
      }
    }

    // Distribui rendas previstas pendentes do mês atual nos respectivos dias (sem duplicar o já recebido)
    const monthExpected = getExpectedIncomeForMonth(expectedIncomes, prefix);
    const { pendingExpected } = computeEffectiveMonthlyIncome(
      totalRealizedMonth,
      monthExpected.total
    );
    if (pendingExpected > 0 && monthExpected.items.length > 0) {
      const sortedItems = [...monthExpected.items].sort(
        (a, b) => Number(b.dayOfMonth || 5) - Number(a.dayOfMonth || 5)
      );
      let remaining = pendingExpected;
      for (const item of sortedItems) {
        if (remaining <= 0) break;
        const alloc = Math.min(remaining, Number(item.amount || 0));
        const day = Math.max(1, Math.min(daysInMonth, Number(item.dayOfMonth || 5)));
        dailyExpected[day - 1] += alloc;
        remaining -= alloc;
      }
    }

    let running = 0;
    const limitDay = Math.max(
      now.getDate(),
      ...dailyExpense.map((v, i) => (v > 0 ? i + 1 : 0)),
      ...dailyIncome.map((v, i) => (v > 0 ? i + 1 : 0)),
      ...dailyExpected.map((v, i) => (v > 0 ? i + 1 : 0))
    );
    const maxDay = Math.min(daysInMonth, Math.max(7, limitDay));

    for (let d = 1; d <= maxDay; d++) {
      const inc = Number(dailyIncome[d - 1].toFixed(2));
      const expInc = Number(dailyExpected[d - 1].toFixed(2));
      const totalInc = Number((inc + expInc).toFixed(2));
      const exp = Number(dailyExpense[d - 1].toFixed(2));
      const net = Number((totalInc - exp).toFixed(2));
      running = Number((running + net).toFixed(2));
      buckets.push({
        key: `${prefix}-${String(d).padStart(2, "0")}`,
        label: String(d).padStart(2, "0"),
        fullLabel: `${String(d).padStart(2, "0")} de ${MONTH_SHORTS[month]}`,
        income: inc,
        expectedIncome: expInc,
        totalIncome: totalInc,
        expense: exp,
        net,
        cumulativeNet: running,
      });
    }
    return buckets;
  }

  const monthCount = period === "3m" ? 3 : period === "6m" ? 6 : 12;
  const map = new Map<string, { income: number; expense: number; label: string; fullLabel: string }>();
  const orderedKeys: string[] = [];

  for (let i = monthCount - 1; i >= 0; i--) {
    const dt = new Date(year, month - i, 1);
    const key = getMonthKey(dt.getFullYear(), dt.getMonth());
    orderedKeys.push(key);
    map.set(key, {
      income: 0,
      expense: 0,
      label: `${MONTH_SHORTS[dt.getMonth()]}/${String(dt.getFullYear()).slice(2)}`,
      fullLabel: `${MONTH_SHORTS[dt.getMonth()]} de ${dt.getFullYear()}`,
    });
  }

  for (const tx of allTransactions) {
    if (tx.isHidden) continue;
    const ds = getTxDateStr(tx);
    if (ds.length < 7) continue;
    const key = ds.slice(0, 7);
    const entry = map.get(key);
    if (!entry) continue;
    if (tx.type === "income") entry.income += Number(tx.amount || 0);
    else entry.expense += Number(tx.amount || 0);
  }

  let running = 0;
  return orderedKeys.map((key) => {
    const item = map.get(key)!;
    const inc = Number(item.income.toFixed(2));
    const expectedTotal = getExpectedIncomeForMonth(expectedIncomes, key).total;
    const { effective, pendingExpected } = computeEffectiveMonthlyIncome(inc, expectedTotal);
    const exp = Number(item.expense.toFixed(2));
    const net = Number((effective - exp).toFixed(2));
    running = Number((running + net).toFixed(2));
    return {
      key,
      label: item.label,
      fullLabel: item.fullLabel,
      income: inc,
      expectedIncome: pendingExpected,
      totalIncome: effective,
      expense: exp,
      net,
      cumulativeNet: running,
    };
  });
}

export function computeWeeklyIncomeVsExpenseSeries(
  allTransactions: ExtratoTransaction[],
  expectedIncomes: ExpectedIncome[] = [],
  now = new Date()
): IncomeExpensePoint[] {
  const daily = computeIncomeVsExpenseSeries(allTransactions, "month", expectedIncomes, now);
  if (daily.length === 0) return [];

  const monthShort = MONTH_SHORTS[now.getMonth()];
  const weeks: Array<{
    startDay: number;
    endDay: number;
    income: number;
    expectedIncome: number;
    expense: number;
  }> = [];

  for (let i = 0; i < daily.length; i++) {
    const dayNum = i + 1;
    const weekIdx = Math.floor((dayNum - 1) / 7);
    if (!weeks[weekIdx]) {
      weeks[weekIdx] = {
        startDay: dayNum,
        endDay: dayNum,
        income: 0,
        expectedIncome: 0,
        expense: 0,
      };
    }
    weeks[weekIdx].endDay = dayNum;
    weeks[weekIdx].income += daily[i].income;
    weeks[weekIdx].expectedIncome += daily[i].expectedIncome;
    weeks[weekIdx].expense += daily[i].expense;
  }

  let running = 0;
  return weeks.map((w, idx) => {
    const inc = Number(w.income.toFixed(2));
    const expInc = Number(w.expectedIncome.toFixed(2));
    const totalInc = Number((inc + expInc).toFixed(2));
    const exp = Number(w.expense.toFixed(2));
    const net = Number((totalInc - exp).toFixed(2));
    running = Number((running + net).toFixed(2));
    const startPad = String(w.startDay).padStart(2, "0");
    const endPad = String(w.endDay).padStart(2, "0");
    return {
      key: `week-${idx + 1}`,
      label: `Sem ${idx + 1}`,
      fullLabel: `Semana ${idx + 1} (${startPad}–${endPad} ${monthShort})`,
      income: inc,
      expectedIncome: expInc,
      totalIncome: totalInc,
      expense: exp,
      net,
      cumulativeNet: running,
    };
  });
}

export interface MonthlyBurnPoint {
  day: number;
  label: string;
  actual: number | null;
  ideal: number;
  projected: number | null;
}

export function computeMonthlyBurnSeries(
  allTransactions: ExtratoTransaction[],
  limitPlanned: number,
  fallbackTotalSpent = 0,
  now = new Date()
): {
  points: MonthlyBurnPoint[];
  projectedMonthEnd: number;
  dailyAverage: number;
  budgetTarget: number;
  spentToday: number;
  idealToday: number;
  deltaTodayVsIdeal: number;
} {
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const currentDay = Math.min(daysInMonth, Math.max(1, now.getDate()));
  const prefix = getMonthKey(year, month);

  const daily = new Array<number>(daysInMonth).fill(0);
  let totalSoFar = 0;

  for (const tx of allTransactions) {
    if (tx.isHidden || tx.type !== "expense") continue;
    const ds = getTxDateStr(tx);
    if (!ds.startsWith(prefix)) continue;
    const day = parseInt(ds.slice(8, 10), 10);
    if (Number.isNaN(day) || day < 1 || day > daysInMonth) continue;
    const amt = Number(tx.amount || 0);
    daily[day - 1] += amt;
    if (day <= currentDay) totalSoFar += amt;
  }

  if (totalSoFar === 0 && fallbackTotalSpent > 0) {
    totalSoFar = fallbackTotalSpent;
    daily[currentDay - 1] = fallbackTotalSpent;
  }

  const dailyAverage = totalSoFar / currentDay;
  const projectedMonthEnd = Number((dailyAverage * daysInMonth).toFixed(2));
  const budgetTarget =
    limitPlanned > 0 ? limitPlanned : Math.max(projectedMonthEnd * 1.1, totalSoFar * 1.15, 1000);

  const points: MonthlyBurnPoint[] = [];
  let cumulative = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const ideal = Number(((budgetTarget / daysInMonth) * d).toFixed(2));
    if (d <= currentDay) {
      cumulative += daily[d - 1];
      points.push({
        day: d,
        label: `Dia ${d}`,
        actual: Number(cumulative.toFixed(2)),
        ideal,
        projected: d === currentDay ? Number(cumulative.toFixed(2)) : null,
      });
    } else {
      const proj = Number((cumulative + dailyAverage * (d - currentDay)).toFixed(2));
      points.push({
        day: d,
        label: `Dia ${d}`,
        actual: null,
        ideal,
        projected: proj,
      });
    }
  }

  const idealToday = Number(((budgetTarget / daysInMonth) * currentDay).toFixed(2));
  const spentToday = Number(totalSoFar.toFixed(2));
  const deltaTodayVsIdeal = Number((spentToday - idealToday).toFixed(2));

  return {
    points,
    projectedMonthEnd,
    dailyAverage: Number(dailyAverage.toFixed(2)),
    budgetTarget: Number(budgetTarget.toFixed(2)),
    spentToday,
    idealToday,
    deltaTodayVsIdeal,
  };
}

export interface CategoryBreakdownItem {
  id: string;
  name: string;
  color: string;
  amount: number;
  percentage: number;
  count: number;
}

export function computeCategoryBreakdown(
  allTransactions: ExtratoTransaction[],
  categories: ExtratoCategory[] = [],
  period: DesktopPeriodKey,
  now = new Date()
): CategoryBreakdownItem[] {
  const filtered = filterTransactionsByPeriod(allTransactions, period, now).filter(
    (tx) => tx.type === "expense"
  );

  const colorByName = new Map<string, string>();
  for (const cat of categories) {
    if (cat.color) colorByName.set(cat.name.toLowerCase(), cat.color);
    for (const sub of cat.subcategories || []) {
      if (sub.color) colorByName.set(sub.name.toLowerCase(), sub.color);
    }
  }

  const grouped = new Map<
    string,
    { id: string; name: string; color?: string; amount: number; count: number }
  >();

  let total = 0;
  for (const tx of filtered) {
    const name = tx.categoryName?.trim() || "Outros";
    const key = name.toLowerCase();
    const amount = Number(tx.amount || 0);
    total += amount;

    const existing = grouped.get(key);
    if (existing) {
      existing.amount += amount;
      existing.count += 1;
    } else {
      grouped.set(key, {
        id: tx.categoryId || key,
        name,
        color: tx.categoryColor || colorByName.get(key),
        amount,
        count: 1,
      });
    }
  }

  const sorted = Array.from(grouped.values()).sort((a, b) => b.amount - a.amount);

  return sorted.map((item, idx) => ({
    id: item.id,
    name: item.name,
    color: item.color || FALLBACK_CATEGORY_COLORS[idx % FALLBACK_CATEGORY_COLORS.length],
    amount: Number(item.amount.toFixed(2)),
    percentage: total > 0 ? Math.round((item.amount / total) * 1000) / 10 : 0,
    count: item.count,
  }));
}

export interface WeekdaySpendPoint {
  dayIndex: number;
  label: string;
  total: number;
  count: number;
  average: number;
}

export function computeWeekdaySpendingSeries(
  allTransactions: ExtratoTransaction[],
  period: DesktopPeriodKey,
  now = new Date()
): WeekdaySpendPoint[] {
  const filtered = filterTransactionsByPeriod(allTransactions, period, now).filter(
    (tx) => tx.type === "expense"
  );

  const sums = new Array<number>(7).fill(0);
  const counts = new Array<number>(7).fill(0);

  for (const tx of filtered) {
    const d = parseIsoDate(getTxDateStr(tx));
    if (!d) continue;
    const dow = d.getDay();
    sums[dow] += Number(tx.amount || 0);
    counts[dow] += 1;
  }

  return WEEKDAY_LABELS.map((label, dayIndex) => ({
    dayIndex,
    label,
    total: Number(sums[dayIndex].toFixed(2)),
    count: counts[dayIndex],
    average: counts[dayIndex] > 0 ? Number((sums[dayIndex] / counts[dayIndex]).toFixed(2)) : 0,
  }));
}

export interface TopMerchantItem {
  name: string;
  total: number;
  count: number;
  categoryName: string;
  categoryColor: string;
}

export function computeTopMerchants(
  allTransactions: ExtratoTransaction[],
  period: DesktopPeriodKey,
  limit = 6,
  now = new Date()
): TopMerchantItem[] {
  const filtered = filterTransactionsByPeriod(allTransactions, period, now).filter(
    (tx) => tx.type === "expense"
  );

  const map = new Map<string, TopMerchantItem>();
  for (const tx of filtered) {
    const rawName = (tx.title || tx.description || "Sem descrição").trim();
    const key = rawName.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.total += Number(tx.amount || 0);
      existing.count += 1;
    } else {
      map.set(key, {
        name: rawName,
        total: Number(tx.amount || 0),
        count: 1,
        categoryName: tx.categoryName || "Outros",
        categoryColor: tx.categoryColor || "#a1a1aa",
      });
    }
  }

  return Array.from(map.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, limit)
    .map((m) => ({ ...m, total: Number(m.total.toFixed(2)) }));
}

function escapeCsvCell(value: string): string {
  const cleaned = value.replace(/\r?\n/g, " ");
  if (cleaned.includes(";") || cleaned.includes('"') || cleaned.includes(",")) {
    return `"${cleaned.replace(/"/g, '""')}"`;
  }
  return cleaned;
}

export function buildExtratoCsv(transactions: ExtratoTransaction[]): string {
  const headers = [
    "Data",
    "Descrição",
    "Categoria",
    "Tipo",
    "Método",
    "Conta / Cartão",
    "Parcela",
    "Status",
    "Valor (R$)",
  ];

  const rows = transactions.map((tx) => {
    const dateIso = getTxDateStr(tx);
    const [y, m, d] = dateIso.split("-");
    const dateBr = y && m && d ? `${d}/${m}/${y}` : dateIso;
    const signedValue = tx.type === "expense" ? -Math.abs(tx.amount) : Math.abs(tx.amount);
    const valueStr = signedValue.toFixed(2).replace(".", ",");
    const installmentStr =
      tx.installmentTotal && tx.installmentTotal > 1
        ? `${tx.installmentNumber || 1}/${tx.installmentTotal}`
        : "";

    return [
      dateBr,
      tx.title || tx.description || "",
      tx.categoryName || "Sem categoria",
      tx.type === "income" ? "Receita" : "Despesa",
      tx.paymentMethod || "",
      tx.accountOrCard || tx.accountName || "",
      installmentStr,
      tx.status === "pending" ? "Pendente" : "Pago",
      valueStr,
    ]
      .map(escapeCsvCell)
      .join(";");
  });

  return "\uFEFF" + [headers.join(";"), ...rows].join("\n");
}
