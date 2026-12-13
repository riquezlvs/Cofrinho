import {
  CreditCardSummary,
  ExtratoCreditCard,
  ExtratoTransaction,
  Person,
  PersonDebt,
} from "@/types/finance";
import {
  BillingCycleWindow,
  formatDayMonthNumeric,
  getBillingCycleByOffset,
  toIsoDate,
} from "@/lib/billingCycle";

export type SplitBillingBucket = "overdue" | "current_invoice" | "future";
export type PayableUrgency = "overdue" | "due_soon" | "upcoming" | "paid";

export interface PersonSplitItem {
  transactionId: string;
  title: string;
  transactionDate: string;
  formattedDate: string;
  amountOwed: number;
  direction: "receivable" | "payable";
  isPaid: boolean;
  installmentNumber?: number;
  installmentTotal?: number;
  installmentGroupId?: string;
  billingBucket: SplitBillingBucket;
  invoiceLabel?: string;
  invoiceDueDate?: string;
  isCreditCard?: boolean;
  isLegacyNormalized?: boolean;
}

export interface PersonPayableItem {
  id: string;
  personId: string;
  title: string;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  formattedDueDate: string; // DD/MM
  daysUntilDue: number;
  urgency: PayableUrgency;
  installmentGroupId?: string;
  installmentNumber: number;
  installmentTotal: number;
  isPaid: boolean;
  paidAt?: string;
  notes?: string;
}

export interface PersonAutoPixMatch {
  transactionId: string;
  title: string;
  transactionDate: string;
  formattedDate: string;
  amount: number;
  direction: "received" | "sent";
  origin?: "open_finance" | "manual";
}

export interface PersonDebtSummary {
  person: Person;
  /** Valor líquido cobrável agora (fatura atual + vencidas, após abatimento Pix Open Finance). */
  totalOwed: number;
  /** Valor bruto das parcelas vencidas + fatura atual (antes do abatimento Pix Open Finance). */
  receivableDueNow: number;
  /** Valor abatido automaticamente por Pix recebidos do Open Finance. */
  pixReceivedAbatement: number;
  /** Valor restante a cobrar agora após abatimento Pix Open Finance. */
  receivableRemainingAfterPix: number;
  /** Valor de parcelas futuras (ainda não cobráveis na fatura atual). */
  receivableFuture: number;
  /** Total restante a receber incluindo parcelas futuras (receivableRemainingAfterPix + receivableFuture). */
  receivableTotal: number;
  /** Total bruto que você deve para esta pessoa. */
  payableTotal: number;
  /** Valor abatido automaticamente por Pix enviados no Open Finance. */
  pixSentAbatement: number;
  /** Valor restante que você deve para esta pessoa após abatimento Pix Open Finance. */
  payableRemainingAfterPix: number;
  /** Quantidade de dívidas "Eu devo" pendentes. */
  payablePendingCount: number;
  /** Quantidade de dívidas "Eu devo" atrasadas. */
  payableOverdueCount: number;
  /** Data limite (YYYY-MM-DD) mais próxima entre as dívidas pendentes que você deve. */
  nextPayableDueDate?: string;
  /** Dias até o próximo vencimento (negativo = atrasado). */
  nextPayableDaysUntil?: number;
  /** Saldo líquido informativo (receivableRemainingAfterPix - payableRemainingAfterPix). */
  netBalance: number;
  /** Total já quitado em rateios com esta pessoa. */
  totalPaid: number;
  /** Quantidade de pendências cobráveis agora (fatura atual + vencidas). */
  pendingCount: number;
  /** Quantidade de parcelas futuras pendentes. */
  futurePendingCount: number;
  /** Todos os splits (mantido para compatibilidade). */
  splits: PersonSplitItem[];
  /** Splits pendentes cobráveis agora (vencidos + fatura atual). */
  dueNowSplits: PersonSplitItem[];
  /** Splits pendentes de faturas futuras. */
  futureSplits: PersonSplitItem[];
  /** Splits já quitados. */
  paidSplits: PersonSplitItem[];
  /** Dívidas "Eu devo" para esta pessoa. */
  payableItems: PersonPayableItem[];
  /** Pix do Open Finance conciliados automaticamente (recebidos e enviados). */
  autoMatchedPixItems: PersonAutoPixMatch[];
}

export interface ComputePeopleDebtOptions {
  creditCards?: Array<CreditCardSummary | ExtratoCreditCard>;
  personDebts?: PersonDebt[];
  refDate?: Date;
  autoApplyOpenFinancePix?: boolean;
  ignoredPixTxIds?: string[];
}

const AVATAR_PALETTE = [
  "#6366f1",
  "#ec4899",
  "#10b981",
  "#f59e0b",
  "#38bdf8",
  "#a855f7",
  "#f43f5e",
  "#14b8a6",
];

/** Retorna uma cor determinística da paleta com base no nome da pessoa. */
export function getPersonAvatarColor(name: string): string {
  const normalized = (name || "").trim();
  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = normalized.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

/** Retorna até 2 iniciais maiúsculas a partir do nome da pessoa. */
export function getPersonInitials(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function normalizeText(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDigits(value: string): string {
  return (value || "").replace(/\D/g, "");
}

function extractDateOnly(dateStr?: string): string {
  if (!dateStr) return "";
  return dateStr.includes("T") ? dateStr.split("T")[0] : dateStr.slice(0, 10);
}

function diffDaysIso(targetIso: string, refIso: string): number {
  const [ty, tm, td] = targetIso.split("-").map(Number);
  const [ry, rm, rd] = refIso.split("-").map(Number);
  if (!ty || !tm || !td || !ry || !rm || !rd) return 0;
  const targetMs = Date.UTC(ty, tm - 1, td);
  const refMs = Date.UTC(ry, rm - 1, rd);
  return Math.round((targetMs - refMs) / (24 * 60 * 60 * 1000));
}

function roundMoney(value: number): number {
  return Number((Number(value) || 0).toFixed(2));
}

function resolveCardForTransaction(
  tx: ExtratoTransaction,
  cards: Array<CreditCardSummary | ExtratoCreditCard>
): { closingDay: number; dueDay: number } {
  if (cards.length > 0) {
    if (tx.creditCardId) {
      const byId = cards.find((c) => c.id === tx.creditCardId);
      if (byId) {
        return {
          closingDay: byId.closingDay || 24,
          dueDay: byId.dueDay || 1,
        };
      }
    }
    const cardLabel = (tx.accountOrCard || tx.accountName || "").toLowerCase();
    if (cardLabel) {
      const byName = cards.find((c) => {
        const name = ("cardName" in c ? c.cardName : c.name) || "";
        return name.toLowerCase() === cardLabel;
      });
      if (byName) {
        return {
          closingDay: byName.closingDay || 24,
          dueDay: byName.dueDay || 1,
        };
      }
    }
    const defaultCard = cards.find((c) => c.isDefault) || cards[0];
    if (defaultCard) {
      return {
        closingDay: defaultCard.closingDay || 24,
        dueDay: defaultCard.dueDay || 1,
      };
    }
  }
  return { closingDay: 24, dueDay: 1 };
}

function findCycleForDate(
  txDateOnly: string,
  closingDay: number,
  dueDay: number,
  refDate: Date
): { bucket: SplitBillingBucket; cycle: BillingCycleWindow } {
  const currentCycle = getBillingCycleByOffset(closingDay, dueDay, 0, refDate);
  if (!txDateOnly) {
    return { bucket: "current_invoice", cycle: currentCycle };
  }
  if (txDateOnly < currentCycle.startDate) {
    // Procura em até 12 faturas anteriores para rotular corretamente
    for (let offset = -1; offset >= -12; offset--) {
      const c = getBillingCycleByOffset(closingDay, dueDay, offset, refDate);
      if (txDateOnly >= c.startDate && txDateOnly <= c.endDate) {
        return { bucket: "overdue", cycle: c };
      }
    }
    return { bucket: "overdue", cycle: currentCycle };
  }
  if (txDateOnly <= currentCycle.endDate) {
    return { bucket: "current_invoice", cycle: currentCycle };
  }
  // Fatura futura: procura em até 24 meses à frente
  for (let offset = 1; offset <= 24; offset++) {
    const c = getBillingCycleByOffset(closingDay, dueDay, offset, refDate);
    if (txDateOnly >= c.startDate && txDateOnly <= c.endDate) {
      return { bucket: "future", cycle: c };
    }
  }
  return { bucket: "future", cycle: getBillingCycleByOffset(closingDay, dueDay, 1, refDate) };
}

function isPixTransaction(tx: ExtratoTransaction): boolean {
  const methodNorm = normalizeText(tx.paymentMethod || "");
  if (methodNorm === "pix") return true;
  const textNorm = normalizeText(`${tx.title || ""} ${tx.description || ""}`);
  if (textNorm.includes("pix")) return true;
  return false;
}

function matchesPersonPix(
  person: Person,
  tx: ExtratoTransaction,
  candidateAmounts: number[]
): boolean {
  const txTextNorm = normalizeText(`${tx.title || ""} ${tx.description || ""}`);
  if (!txTextNorm) return false;

  // 1) Match pela chave Pix (quando cadastrada e presente no texto/dígitos)
  if (person.pixKey) {
    const cleanKey = normalizeText(person.pixKey);
    if (cleanKey.length >= 5 && txTextNorm.includes(cleanKey)) {
      return true;
    }
    const keyDigits = normalizeDigits(person.pixKey);
    const txDigits = normalizeDigits(`${tx.title || ""} ${tx.description || ""}`);
    if (keyDigits.length >= 8 && txDigits.includes(keyDigits)) {
      return true;
    }
  }

  const personNorm = normalizeText(person.name);
  if (!personNorm) return false;

  // 2) Match pelo nome completo
  if (txTextNorm.includes(personNorm)) {
    return true;
  }

  const personParts = personNorm.split(" ").filter((p) => p.length >= 2);
  if (personParts.length === 0) return false;

  const txTokens = new Set(txTextNorm.split(" ").filter((t) => t.length >= 2));
  const matchingParts = personParts.filter((part) => txTokens.has(part));

  // 3) Match por pelo menos 2 palavras do nome (ex: primeiro + sobrenome)
  if (personParts.length >= 2 && matchingParts.length >= 2) {
    return true;
  }

  // 4) Match assistido: primeiro nome (>= 3 letras) + valor compatível com alguma pendência
  const firstName = personParts[0];
  if (firstName.length >= 3 && txTokens.has(firstName)) {
    const txAmt = roundMoney(tx.amount);
    if (candidateAmounts.some((amt) => amt > 0 && Math.abs(txAmt - amt) <= 0.05)) {
      return true;
    }
  }

  return false;
}

/**
 * Consolida o quanto cada pessoa cadastrada está devendo (separando fatura atual/vencidas
 * de parcelas futuras), o quanto você deve para cada pessoa (com data limite) e o abatimento
 * automático não-destrutivo por Pix recebidos/enviados via Open Finance.
 */
export function computePeopleDebtSummary(
  people: Person[],
  transactions: ExtratoTransaction[] = [],
  options: ComputePeopleDebtOptions = {}
): {
  summaries: PersonDebtSummary[];
  /** Total a receber agora (fatura atual + vencidas, após abatimento Pix Open Finance). */
  totalOwed: number;
  /** Total a receber em parcelas futuras. */
  totalReceivableFuture: number;
  /** Total que você deve para pessoas (após abatimento Pix Open Finance). */
  totalPayable: number;
  /** Total abatido automaticamente por Pix recebidos do Open Finance. */
  totalPixAbatedReceived: number;
  /** Total abatido automaticamente por Pix enviados do Open Finance. */
  totalPixAbatedSent: number;
  debtorsCount: number;
  creditorsCount: number;
  nextGlobalPayableDueDate?: string;
} {
  const refDate = options.refDate || new Date();
  const todayIso = toIsoDate(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const creditCards = options.creditCards || [];
  const personDebts = options.personDebts || [];
  const autoApplyOpenFinancePix = options.autoApplyOpenFinancePix !== false;
  const ignoredPixSet = new Set(options.ignoredPixTxIds || []);

  const map = new Map<string, PersonDebtSummary>();

  const ensureEntry = (person: Person): PersonDebtSummary => {
    let entry = map.get(person.id);
    if (!entry) {
      entry = {
        person,
        totalOwed: 0,
        receivableDueNow: 0,
        pixReceivedAbatement: 0,
        receivableRemainingAfterPix: 0,
        receivableFuture: 0,
        receivableTotal: 0,
        payableTotal: 0,
        pixSentAbatement: 0,
        payableRemainingAfterPix: 0,
        payablePendingCount: 0,
        payableOverdueCount: 0,
        netBalance: 0,
        totalPaid: 0,
        pendingCount: 0,
        futurePendingCount: 0,
        splits: [],
        dueNowSplits: [],
        futureSplits: [],
        paidSplits: [],
        payableItems: [],
        autoMatchedPixItems: [],
      };
      map.set(person.id, entry);
    }
    return entry;
  };

  for (const person of people) {
    ensureEntry(person);
  }

  // 1) Processa rateios (splits) das transações respeitando ciclo de fatura do cartão
  for (const tx of transactions) {
    if (tx.isHidden || !tx.splits || tx.splits.length === 0) continue;

    const txDateOnly = extractDateOnly(tx.transactionDate);
    const isCreditCard =
      tx.paymentMethod === "credit" || tx.accountType === "credit" || Boolean(tx.creditCardId);

    let billingBucket: SplitBillingBucket = "current_invoice";
    let invoiceLabel: string | undefined;
    let invoiceDueDate: string | undefined;

    if (isCreditCard) {
      const cardCfg = resolveCardForTransaction(tx, creditCards);
      const cycleInfo = findCycleForDate(txDateOnly, cardCfg.closingDay, cardCfg.dueDay, refDate);
      billingBucket = cycleInfo.bucket;
      invoiceLabel = cycleInfo.cycle.label;
      invoiceDueDate = cycleInfo.cycle.dueDate;
    } else if (txDateOnly && txDateOnly > todayIso) {
      billingBucket = "future";
    }

    for (const sp of tx.splits) {
      const entry = ensureEntry({
        id: sp.personId,
        name: sp.personName || "Amigo",
        pixKey: sp.pixKey || sp.personPixKey,
        phone: sp.phone,
      });

      const direction = sp.direction === "payable" ? "payable" : "receivable";
      const isPaid = Boolean(sp.isPaid);
      const amount = roundMoney(sp.amountOwed);

      const item: PersonSplitItem = {
        transactionId: tx.id,
        title: tx.title,
        transactionDate: tx.transactionDate,
        formattedDate: tx.formattedDate || formatDayMonthNumeric(txDateOnly) || txDateOnly,
        amountOwed: amount,
        direction,
        isPaid,
        installmentNumber: tx.installmentNumber,
        installmentTotal: tx.installmentTotal,
        installmentGroupId: tx.installmentGroupId,
        billingBucket,
        invoiceLabel,
        invoiceDueDate,
        isCreditCard,
        isLegacyNormalized: sp.isLegacyNormalized,
      };

      entry.splits.push(item);

      if (isPaid) {
        entry.totalPaid += amount;
        entry.paidSplits.push(item);
      } else if (direction === "receivable") {
        if (billingBucket === "future") {
          entry.receivableFuture += amount;
          entry.futurePendingCount += 1;
          entry.futureSplits.push(item);
        } else {
          entry.receivableDueNow += amount;
          entry.pendingCount += 1;
          entry.dueNowSplits.push(item);
        }
      } else {
        // Split payable legado em transação (raro, mas suportado)
        entry.payableTotal += amount;
        entry.payablePendingCount += 1;
      }
    }
  }

  // 2) Processa dívidas "Eu devo" (person_debts) com data limite
  for (const debt of personDebts) {
    const entry = ensureEntry({
      id: debt.personId,
      name: debt.personName || "Pessoa",
    });

    const dueDate = extractDateOnly(debt.dueDate);
    const daysUntilDue = dueDate ? diffDaysIso(dueDate, todayIso) : 0;
    const isPaid = Boolean(debt.isPaid);
    const urgency: PayableUrgency = isPaid
      ? "paid"
      : daysUntilDue < 0
      ? "overdue"
      : daysUntilDue <= 5
      ? "due_soon"
      : "upcoming";

    const payableItem: PersonPayableItem = {
      id: debt.id,
      personId: debt.personId,
      title: debt.title,
      amount: roundMoney(debt.amount),
      dueDate,
      formattedDueDate: formatDayMonthNumeric(dueDate) || dueDate,
      daysUntilDue,
      urgency,
      installmentGroupId: debt.installmentGroupId,
      installmentNumber: debt.installmentNumber || 1,
      installmentTotal: debt.installmentTotal || 1,
      isPaid,
      paidAt: debt.paidAt,
      notes: debt.notes,
    };

    entry.payableItems.push(payableItem);

    if (!isPaid) {
      entry.payableTotal += payableItem.amount;
      entry.payablePendingCount += 1;
      if (daysUntilDue < 0) {
        entry.payableOverdueCount += 1;
      }
      if (!entry.nextPayableDueDate || (dueDate && dueDate < entry.nextPayableDueDate)) {
        entry.nextPayableDueDate = dueDate;
        entry.nextPayableDaysUntil = daysUntilDue;
      }
    }
  }

  // 3) Abatimento automático por Pix do Open Finance (recebidos e enviados — apenas para controle)
  if (autoApplyOpenFinancePix) {
    const eligiblePixTxs = transactions.filter((tx) => {
      if (tx.isHidden) return false;
      if (ignoredPixSet.has(tx.id)) return false;
      // Não usar transações que já têm splits próprios como pagamento de outro split
      if (tx.splits && tx.splits.length > 0) return false;
      if (!isPixTransaction(tx)) return false;
      const d = extractDateOnly(tx.transactionDate);
      if (!d) return false;
      const ageDays = diffDaysIso(todayIso, d);
      // Janela máxima de 60 dias para evitar abater dívidas atuais com Pix muito antigos
      return ageDays >= -1 && ageDays <= 60;
    });

    const usedPixTxIds = new Set<string>();

    for (const entry of map.values()) {
      const hasReceivableDue = entry.receivableDueNow > 0.009;
      const hasPayablePending = entry.payableTotal > 0.009;
      if (!hasReceivableDue && !hasPayablePending) continue;

      // Determina data mínima segura para Pix recebido (a partir da pendência mais antiga ou 45 dias atrás)
      const dueNowDates = entry.dueNowSplits
        .map((sp) => extractDateOnly(sp.transactionDate))
        .filter(Boolean)
        .sort();
      const earliestDueNowDate = dueNowDates[0];

      const receivableCandidates = [
        roundMoney(entry.receivableDueNow),
        ...entry.dueNowSplits.map((sp) => sp.amountOwed),
      ];
      const payableCandidates = [
        roundMoney(entry.payableTotal),
        ...entry.payableItems.filter((p) => !p.isPaid).map((p) => p.amount),
      ];

      for (const tx of eligiblePixTxs) {
        if (usedPixTxIds.has(tx.id)) continue;
        const txDateOnly = extractDateOnly(tx.transactionDate);

        if (tx.type === "income" && hasReceivableDue) {
          // Só abate se o Pix recebido for >= data da pendência mais antiga (com 1 dia de tolerância)
          if (earliestDueNowDate && diffDaysIso(txDateOnly, earliestDueNowDate) < -1) {
            continue;
          }
          if (!matchesPersonPix(entry.person, tx, receivableCandidates)) continue;

          const amt = roundMoney(tx.amount);
          if (amt <= 0) continue;

          usedPixTxIds.add(tx.id);
          entry.pixReceivedAbatement += amt;
          entry.autoMatchedPixItems.push({
            transactionId: tx.id,
            title: tx.title,
            transactionDate: tx.transactionDate,
            formattedDate: tx.formattedDate || formatDayMonthNumeric(txDateOnly) || txDateOnly,
            amount: amt,
            direction: "received",
            origin: tx.origin,
          });
        } else if (tx.type === "expense" && hasPayablePending) {
          if (!matchesPersonPix(entry.person, tx, payableCandidates)) continue;

          const amt = roundMoney(tx.amount);
          if (amt <= 0) continue;

          usedPixTxIds.add(tx.id);
          entry.pixSentAbatement += amt;
          entry.autoMatchedPixItems.push({
            transactionId: tx.id,
            title: tx.title,
            transactionDate: tx.transactionDate,
            formattedDate: tx.formattedDate || formatDayMonthNumeric(txDateOnly) || txDateOnly,
            amount: amt,
            direction: "sent",
            origin: tx.origin,
          });
        }
      }
    }
  }

  // 4) Finalização e ordenação
  const summaries = Array.from(map.values())
    .map((entry) => {
      const receivableDueNow = roundMoney(entry.receivableDueNow);
      const pixReceivedAbatement = roundMoney(
        Math.min(receivableDueNow, entry.pixReceivedAbatement)
      );
      const receivableRemainingAfterPix = roundMoney(
        Math.max(0, receivableDueNow - pixReceivedAbatement)
      );
      const receivableFuture = roundMoney(entry.receivableFuture);
      const receivableTotal = roundMoney(receivableRemainingAfterPix + receivableFuture);

      const payableTotal = roundMoney(entry.payableTotal);
      const pixSentAbatement = roundMoney(Math.min(payableTotal, entry.pixSentAbatement));
      const payableRemainingAfterPix = roundMoney(Math.max(0, payableTotal - pixSentAbatement));

      const netBalance = roundMoney(receivableRemainingAfterPix - payableRemainingAfterPix);

      // Ordena splits e dívidas de forma previsível
      const dueNowSplits = [...entry.dueNowSplits].sort((a, b) =>
        extractDateOnly(a.transactionDate).localeCompare(extractDateOnly(b.transactionDate))
      );
      const futureSplits = [...entry.futureSplits].sort((a, b) =>
        extractDateOnly(a.transactionDate).localeCompare(extractDateOnly(b.transactionDate))
      );
      const payableItems = [...entry.payableItems].sort((a, b) => {
        if (a.isPaid !== b.isPaid) return a.isPaid ? 1 : -1;
        return a.dueDate.localeCompare(b.dueDate);
      });

      return {
        ...entry,
        totalOwed: receivableRemainingAfterPix,
        receivableDueNow,
        pixReceivedAbatement,
        receivableRemainingAfterPix,
        receivableFuture,
        receivableTotal,
        payableTotal,
        pixSentAbatement,
        payableRemainingAfterPix,
        netBalance,
        totalPaid: roundMoney(entry.totalPaid),
        dueNowSplits,
        futureSplits,
        payableItems,
      };
    })
    .sort((a, b) => {
      // Prioriza quem tem pendência ativa (a receber agora ou a pagar agora), depois parcelas futuras, depois nome
      const aActive = a.receivableRemainingAfterPix + a.payableRemainingAfterPix;
      const bActive = b.receivableRemainingAfterPix + b.payableRemainingAfterPix;
      if (bActive !== aActive) return bActive - aActive;
      if (b.receivableFuture !== a.receivableFuture) return b.receivableFuture - a.receivableFuture;
      return a.person.name.localeCompare(b.person.name, "pt-BR");
    });

  const totalOwed = roundMoney(
    summaries.reduce((sum, s) => sum + Math.max(0, s.receivableRemainingAfterPix), 0)
  );
  const totalReceivableFuture = roundMoney(
    summaries.reduce((sum, s) => sum + Math.max(0, s.receivableFuture), 0)
  );
  const totalPayable = roundMoney(
    summaries.reduce((sum, s) => sum + Math.max(0, s.payableRemainingAfterPix), 0)
  );
  const totalPixAbatedReceived = roundMoney(
    summaries.reduce((sum, s) => sum + s.pixReceivedAbatement, 0)
  );
  const totalPixAbatedSent = roundMoney(
    summaries.reduce((sum, s) => sum + s.pixSentAbatement, 0)
  );
  const debtorsCount = summaries.filter((s) => s.receivableRemainingAfterPix > 0).length;
  const creditorsCount = summaries.filter((s) => s.payableRemainingAfterPix > 0).length;

  const upcomingPayableDates = summaries
    .filter((s) => s.payableRemainingAfterPix > 0 && s.nextPayableDueDate)
    .map((s) => s.nextPayableDueDate!)
    .sort();
  const nextGlobalPayableDueDate = upcomingPayableDates[0];

  return {
    summaries,
    totalOwed,
    totalReceivableFuture,
    totalPayable,
    totalPixAbatedReceived,
    totalPixAbatedSent,
    debtorsCount,
    creditorsCount,
    nextGlobalPayableDueDate,
  };
}
