import { DashboardData, ExtratoData } from "@/types/finance";

export const fallbackDashboardData: DashboardData = {
  userName: "",
  totalAccountsBalance: 0,
  accounts: [],
  totalInvoices: 0,
  creditCards: [],
  creditCard: {
    id: "",
    cardName: "",
    spent: 0,
    limit: 0,
    percentage: 0,
    closingDays: 0,
    closingDay: 0,
    dueDay: 0,
    isDefault: false,
  },
  safeToSpend: {
    amount: 0,
    dailyFree: 0,
    status: "Tudo em dia",
  },
  monthOverview: {
    month: "",
    monthShort: "",
    limitPlanned: 0,
    totalSpent: 0,
    percentageConsumed: 0,
    topCategoryName: "",
    categories: [],
  },
  cashFlow: {
    income: 0,
    expense: 0,
    balance: 0,
  },
  installments: {
    totalRemaining: 0,
    activeCount: 0,
    nextBillAmount: 0,
  },
  subscriptions: {
    monthlyAmount: 0,
    thisMonthAmount: 0,
    activeCount: 0,
    nextBillingDays: null,
    services: [],
    items: [],
  },
  recentTransactions: [],
};

export const fallbackExtratoData: ExtratoData = {
  userName: "",
  transactions: [],
  categories: [],
  accounts: [],
  creditCards: [],
  people: [],
};
