import {
  ExpectedIncome,
  ExpectedIncomeCategory,
  ExpectedIncomeRecurrence,
} from "@/types/finance";

export interface ExpectedIncomePreset {
  title: string;
  category: ExpectedIncomeCategory;
  recurrence: ExpectedIncomeRecurrence;
  dayOfMonth: number;
  monthOfYear?: number;
}

export const EXPECTED_INCOME_PRESETS: ExpectedIncomePreset[] = [
  { title: "Salário", category: "salary", recurrence: "monthly", dayOfMonth: 5 },
  { title: "Adiantamento / Vale", category: "advance", recurrence: "monthly", dayOfMonth: 20 },
  { title: "13º Salário", category: "bonus", recurrence: "yearly", dayOfMonth: 20, monthOfYear: 12 },
  { title: "PLR / Bônus", category: "bonus", recurrence: "yearly", dayOfMonth: 15, monthOfYear: 3 },
  { title: "Freelance / Extra", category: "freelance", recurrence: "once", dayOfMonth: 15 },
  { title: "Dividendos / Rendimentos", category: "investment", recurrence: "monthly", dayOfMonth: 15 },
];

export const EXPECTED_INCOME_CATEGORY_META: Record<
  ExpectedIncomeCategory,
  { label: string; color: string; badgeClass: string }
> = {
  salary: {
    label: "Salário",
    color: "#ccff00",
    badgeClass: "bg-[#ccff00]/15 text-[#ccff00] border-[#ccff00]/30",
  },
  advance: {
    label: "Adiantamento",
    color: "#38bdf8",
    badgeClass: "bg-sky-400/15 text-sky-300 border-sky-400/30",
  },
  bonus: {
    label: "Bônus / 13º",
    color: "#f59e0b",
    badgeClass: "bg-amber-400/15 text-amber-300 border-amber-400/30",
  },
  freelance: {
    label: "Freelance",
    color: "#a855f7",
    badgeClass: "bg-purple-400/15 text-purple-300 border-purple-400/30",
  },
  investment: {
    label: "Rendimentos",
    color: "#10b981",
    badgeClass: "bg-emerald-400/15 text-emerald-300 border-emerald-400/30",
  },
  other: {
    label: "Adicional",
    color: "#a1a1aa",
    badgeClass: "bg-white/10 text-zinc-200 border-white/20",
  },
};

export const MONTH_NAMES_PT = [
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

function roundMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Retorna se uma renda prevista ativa incide em um determinado mês (YYYY-MM).
 */
export function doesExpectedIncomeApplyToMonth(
  income: ExpectedIncome,
  monthKey: string
): boolean {
  if (!income.isActive || Number(income.amount || 0) <= 0) return false;
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return false;

  if (income.recurrence === "monthly") {
    return true;
  }

  if (income.recurrence === "once") {
    return income.targetMonth === monthKey;
  }

  if (income.recurrence === "yearly") {
    const monthNum = parseInt(monthKey.slice(5, 7), 10);
    return Number(income.monthOfYear) === monthNum;
  }

  return false;
}

/**
 * Soma todas as rendas previstas ativas que incidem em um mês (YYYY-MM).
 */
export function getExpectedIncomeForMonth(
  incomes: ExpectedIncome[] = [],
  monthKey: string
): { total: number; items: ExpectedIncome[] } {
  const items = incomes.filter((inc) => doesExpectedIncomeApplyToMonth(inc, monthKey));
  const total = roundMoney(items.reduce((sum, inc) => sum + Number(inc.amount || 0), 0));
  return { total, items };
}

/**
 * Calcula a renda efetiva do mês atual sem duplicar valores já recebidos na conta.
 */
export function computeEffectiveMonthlyIncome(
  realizedIncome: number,
  expectedIncome: number
): { effective: number; pendingExpected: number } {
  const realized = Math.max(0, roundMoney(realizedIncome));
  const expected = Math.max(0, roundMoney(expectedIncome));
  const effective = Math.max(realized, expected);
  const pendingExpected = roundMoney(Math.max(0, expected - realized));
  return { effective, pendingExpected };
}

export function formatExpectedIncomeRecurrence(income: ExpectedIncome): string {
  const day = Math.max(1, Math.min(31, Number(income.dayOfMonth || 5)));
  if (income.recurrence === "monthly") {
    return `Todo mês • dia ${day}`;
  }
  if (income.recurrence === "yearly") {
    const mIdx = Math.max(0, Math.min(11, Number(income.monthOfYear || 12) - 1));
    return `Anual • ${MONTH_NAMES_PT[mIdx]} (dia ${day})`;
  }
  if (income.targetMonth && /^\d{4}-\d{2}$/.test(income.targetMonth)) {
    const [y, m] = income.targetMonth.split("-");
    const mIdx = Math.max(0, Math.min(11, parseInt(m, 10) - 1));
    return `Pontual • ${MONTH_NAMES_PT[mIdx].slice(0, 3)}/${y.slice(-2)} (dia ${day})`;
  }
  return `Pontual • dia ${day}`;
}
