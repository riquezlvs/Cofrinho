"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Check,
  ChevronDown,
  Copy,
  EyeOff,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  CreditCardSummary,
  ExtratoTransaction,
  Person,
  PersonDebt,
} from "@/types/finance";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { Portal } from "@/components/ui/Portal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  createPersonAction,
  createPersonDebtAction,
  deletePersonAction,
  deletePersonDebtAction,
  settlePersonDebtAction,
  settlePersonSplitsAction,
  updatePersonAction,
} from "@/app/actions/transactions";
import {
  computePeopleDebtSummary,
  getPersonAvatarColor,
  getPersonInitials,
  PersonDebtSummary,
  PersonPayableItem,
  PersonSplitItem,
} from "@/lib/peopleSummary";
import { buildWhatsAppChargeUrl, generatePixBrCode } from "@/lib/pixBrCode";
import { formatDayMonthNumeric, toIsoDate } from "@/lib/billingCycle";

const RECEIVER_PIX_STORAGE_KEY = "cofrinho_receiver_pix_key";
const AUTO_PIX_STORAGE_KEY = "cofrinho_auto_pix_abatement";
const IGNORED_PIX_STORAGE_KEY = "cofrinho_ignored_pix_abatements";

export interface PeopleDetailsScreenProps {
  isOpen: boolean;
  onClose: () => void;
  people: Person[];
  allTransactions?: ExtratoTransaction[];
  creditCards?: CreditCardSummary[];
  personDebts?: PersonDebt[];
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  onSelectTransaction?: (txId: string) => void;
  onPersonAdded?: (person: Person) => void;
  onPersonUpdated?: (person: Person) => void;
  onPersonDeleted?: (personId: string) => void;
  onSplitsSettled?: (
    personId: string,
    transactionId?: string,
    transactionIds?: string[]
  ) => void;
  onPersonDebtAdded?: (debts: PersonDebt[]) => void;
  onPersonDebtSettled?: (debtId: string, scope: "single" | "all") => void;
  onPersonDebtDeleted?: (debtId: string, scope: "single" | "all") => void;
  inline?: boolean;
}

type PeopleFilter = "all" | "owing" | "i_owe" | "settled";

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getDefaultDueDateIso(daysAhead = 7): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysAhead);
  return toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function formatDueBadgeText(daysUntil?: number, dueDate?: string): string {
  if (daysUntil === undefined || !dueDate) return "";
  if (daysUntil < -1) return `Atrasada há ${Math.abs(daysUntil)}d`;
  if (daysUntil === -1) return "Atrasada há 1d";
  if (daysUntil === 0) return "Vence hoje";
  if (daysUntil === 1) return "Vence amanhã";
  if (daysUntil <= 5) return `Vence em ${daysUntil}d`;
  return `Até ${formatDayMonthNumeric(dueDate)}`;
}

export function PeopleDetailsScreen({
  isOpen,
  onClose,
  people,
  allTransactions = [],
  creditCards = [],
  personDebts = [],
  isPrivacyHidden,
  onTogglePrivacy,
  onSelectTransaction,
  onPersonAdded,
  onPersonUpdated,
  onPersonDeleted,
  onSplitsSettled,
  onPersonDebtAdded,
  onPersonDebtSettled,
  onPersonDebtDeleted,
  inline = false,
}: PeopleDetailsScreenProps) {
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedPersonId, setExpandedPersonId] = useState<string | null>(null);
  const [expandedFutureByPerson, setExpandedFutureByPerson] = useState<Record<string, boolean>>({});
  const [copiedPersonId, setCopiedPersonId] = useState<string | null>(null);
  const [settlingKey, setSettlingKey] = useState<string | null>(null);
  const [confirmDeletePersonId, setConfirmDeletePersonId] = useState<string | null>(null);
  const [deletingPersonId, setDeletingPersonId] = useState<string | null>(null);

  const [autoApplyOpenFinancePix, setAutoApplyOpenFinancePix] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem(AUTO_PIX_STORAGE_KEY) !== "false";
    } catch {
      return true;
    }
  });
  const [ignoredPixTxIds, setIgnoredPixTxIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const savedIgnored = window.localStorage.getItem(IGNORED_PIX_STORAGE_KEY);
      if (!savedIgnored) return [];
      const parsed = JSON.parse(savedIgnored);
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === "string")
        : [];
    } catch {
      return [];
    }
  });

  // Estado do formulário de cadastro/edição de pessoa
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<Person | null>(null);
  const [newName, setNewName] = useState("");
  const [newPixKey, setNewPixKey] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [isSavingPerson, setIsSavingPerson] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Estado do formulário "Eu devo" (dívida a pagar)
  const [isAddDebtOpen, setIsAddDebtOpen] = useState(false);
  const [debtPersonId, setDebtPersonId] = useState("");
  const [debtTitle, setDebtTitle] = useState("");
  const [debtCentsAmount, setDebtCentsAmount] = useState<number>(0);
  const [debtDueDate, setDebtDueDate] = useState(getDefaultDueDateIso(7));
  const [debtInstallments, setDebtInstallments] = useState(1);
  const [debtNotes, setDebtNotes] = useState("");
  const [isSavingDebt, setIsSavingDebt] = useState(false);

  // Estado do modal de cobrança via Pix BR Code
  const [chargingPersonId, setChargingPersonId] = useState<string | null>(null);
  const [receiverPixKey, setReceiverPixKey] = useState("");
  const [copiedBrCode, setCopiedBrCode] = useState(false);

  const {
    summaries,
    totalOwed,
    totalReceivableFuture,
    totalPayable,
    totalPixAbatedReceived,
    totalPixAbatedSent,
    debtorsCount,
    creditorsCount,
    nextGlobalPayableDueDate,
  } = useMemo(
    () =>
      computePeopleDebtSummary(people, allTransactions, {
        creditCards,
        personDebts,
        autoApplyOpenFinancePix,
        ignoredPixTxIds,
      }),
    [people, allTransactions, creditCards, personDebts, autoApplyOpenFinancePix, ignoredPixTxIds]
  );

  const settledCount = useMemo(
    () =>
      summaries.filter(
        (s) => s.receivableRemainingAfterPix <= 0 && s.payableRemainingAfterPix <= 0
      ).length,
    [summaries]
  );

  const filteredSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summaries.filter((item) => {
      if (filter === "owing" && item.receivableRemainingAfterPix <= 0) return false;
      if (filter === "i_owe" && item.payableRemainingAfterPix <= 0) return false;
      if (
        filter === "settled" &&
        (item.receivableRemainingAfterPix > 0 || item.payableRemainingAfterPix > 0)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.person.name.toLowerCase().includes(q) ||
        (item.person.pixKey || "").toLowerCase().includes(q) ||
        (item.person.phone || "").toLowerCase().includes(q)
      );
    });
  }, [summaries, filter, searchQuery]);

  const chargingEntry = useMemo(() => {
    if (!chargingPersonId) return null;
    return summaries.find((item) => item.person.id === chargingPersonId) ?? null;
  }, [summaries, chargingPersonId]);

  const generatedPixBrCode = useMemo(() => {
    const cleanKey = receiverPixKey.trim();
    if (!chargingEntry || !cleanKey || chargingEntry.receivableRemainingAfterPix <= 0) return "";
    try {
      const cleanTxId = `COF${chargingEntry.person.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}`;
      return generatePixBrCode({
        pixKey: cleanKey,
        merchantName: "Cofrinho",
        merchantCity: "SAO PAULO",
        amount: chargingEntry.receivableRemainingAfterPix,
        txId: cleanTxId,
        description: `Fatura ${chargingEntry.person.name}`,
      });
    } catch {
      return "";
    }
  }, [chargingEntry, receiverPixKey]);

  const whatsAppChargeUrl = useMemo(() => {
    if (!chargingEntry || !generatedPixBrCode) return "";
    return buildWhatsAppChargeUrl({
      personName: chargingEntry.person.name,
      amount: chargingEntry.receivableRemainingAfterPix,
      splits: chargingEntry.dueNowSplits,
      pixBrCode: generatedPixBrCode,
    });
  }, [chargingEntry, generatedPixBrCode]);

  const formattedDebtInputAmount = useMemo(
    () =>
      `R$ ${(debtCentsAmount / 100).toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
    [debtCentsAmount]
  );

  if (!isOpen) return null;

  const handleDebtAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    const num = parseInt(digits || "0", 10);
    if (!isNaN(num) && num <= 999999999) {
      setDebtCentsAmount(num);
    }
  };

  const handleToggleAutoPix = () => {
    const next = !autoApplyOpenFinancePix;
    setAutoApplyOpenFinancePix(next);
    try {
      window.localStorage.setItem(AUTO_PIX_STORAGE_KEY, String(next));
    } catch {
      // localStorage indisponível
    }
  };

  const handleIgnorePixTx = (txId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setIgnoredPixTxIds((prev) => {
      if (prev.includes(txId)) return prev;
      const next = [...prev, txId];
      try {
        window.localStorage.setItem(IGNORED_PIX_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // localStorage indisponível
      }
      return next;
    });
  };

  const handleResetIgnoredPix = () => {
    setIgnoredPixTxIds([]);
    try {
      window.localStorage.removeItem(IGNORED_PIX_STORAGE_KEY);
    } catch {
      // localStorage indisponível
    }
  };

  const handleReceiverPixChange = (value: string) => {
    setReceiverPixKey(value);
    setCopiedBrCode(false);
    try {
      const trimmed = value.trim();
      if (trimmed) {
        window.localStorage.setItem(RECEIVER_PIX_STORAGE_KEY, trimmed);
      } else {
        window.localStorage.removeItem(RECEIVER_PIX_STORAGE_KEY);
      }
    } catch {
      // localStorage indisponível
    }
  };

  const handleOpenPixCharge = (personId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCopiedBrCode(false);
    try {
      const savedKey = window.localStorage.getItem(RECEIVER_PIX_STORAGE_KEY);
      if (savedKey) {
        setReceiverPixKey(savedKey);
      }
    } catch {
      // localStorage indisponível
    }
    setChargingPersonId(personId);
  };

  const handleOpenAddDebt = (preselectedPersonId?: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setErrorMsg(null);
    setDebtPersonId(preselectedPersonId || people[0]?.id || "");
    setDebtTitle("");
    setDebtCentsAmount(0);
    setDebtDueDate(getDefaultDueDateIso(7));
    setDebtInstallments(1);
    setDebtNotes("");
    setIsAddDebtOpen(true);
  };

  const handleCopyBrCode = async () => {
    if (!generatedPixBrCode) return;
    try {
      await navigator.clipboard.writeText(generatedPixBrCode);
      setCopiedBrCode(true);
      setTimeout(() => {
        setCopiedBrCode(false);
      }, 2200);
    } catch {
      // Clipboard indisponível
    }
  };

  const handleSendWhatsApp = () => {
    if (!whatsAppChargeUrl) return;
    window.open(whatsAppChargeUrl, "_blank", "noopener,noreferrer");
  };

  const handleCopyPix = async (person: Person, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!person.pixKey) return;
    try {
      await navigator.clipboard.writeText(person.pixKey);
      setCopiedPersonId(person.id);
      setTimeout(() => {
        setCopiedPersonId((curr) => (curr === person.id ? null : curr));
      }, 2000);
    } catch {
      // Clipboard indisponível
    }
  };

  const openCreatePersonModal = () => {
    setEditingPerson(null);
    setNewName("");
    setNewPixKey("");
    setNewPhone("");
    setErrorMsg(null);
    setIsAddOpen(true);
  };

  const openEditPersonModal = (person: Person, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingPerson(person);
    setNewName(person.name || "");
    setNewPixKey(person.pixKey || "");
    setNewPhone(person.phone || "");
    setErrorMsg(null);
    setIsAddOpen(true);
  };

  const handleSavePerson = async () => {
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setErrorMsg("Informe o nome da pessoa.");
      return;
    }

    setIsSavingPerson(true);
    setErrorMsg(null);
    try {
      const payload = {
        name: trimmedName,
        pixKey: newPixKey.trim() || undefined,
        phone: newPhone.trim() || undefined,
      };

      if (editingPerson) {
        const res = await updatePersonAction(editingPerson.id, payload);
        if (!res.success || !res.data) {
          setErrorMsg(res.error || "Não foi possível atualizar a pessoa.");
          return;
        }
        onPersonUpdated?.(res.data);
      } else {
        const res = await createPersonAction(payload);
        if (!res.success || !res.data) {
          setErrorMsg(res.error || "Não foi possível cadastrar a pessoa.");
          return;
        }
        onPersonAdded?.(res.data);
      }

      setEditingPerson(null);
      setNewName("");
      setNewPixKey("");
      setNewPhone("");
      setIsAddOpen(false);
    } catch (err) {
      console.error("Erro ao salvar pessoa:", err);
      setErrorMsg(
        editingPerson
          ? "Erro inesperado ao atualizar pessoa."
          : "Erro inesperado ao cadastrar pessoa."
      );
    } finally {
      setIsSavingPerson(false);
    }
  };

  const handleCreatePersonDebt = async () => {
    const parsedDebtAmount = Number((debtCentsAmount / 100).toFixed(2));
    if (!debtPersonId) {
      setErrorMsg("Selecione para quem você deve.");
      return;
    }
    if (!debtTitle.trim()) {
      setErrorMsg("Informe a descrição da dívida.");
      return;
    }
    if (parsedDebtAmount <= 0) {
      setErrorMsg("Informe um valor maior que zero.");
      return;
    }
    if (!debtDueDate) {
      setErrorMsg("Informe até quando você precisa pagar.");
      return;
    }

    setIsSavingDebt(true);
    setErrorMsg(null);
    try {
      const res = await createPersonDebtAction({
        personId: debtPersonId,
        title: debtTitle.trim(),
        amount: parsedDebtAmount,
        dueDate: debtDueDate,
        installmentTotal: debtInstallments,
        notes: debtNotes.trim() || undefined,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error || "Não foi possível registrar a dívida.");
        return;
      }

      const targetPerson = people.find((p) => p.id === debtPersonId);
      const enriched = res.data.map((d) => ({
        ...d,
        personName: targetPerson?.name,
      }));
      onPersonDebtAdded?.(enriched);
      setExpandedPersonId(debtPersonId);
      setIsAddDebtOpen(false);
    } catch (err) {
      console.error("Erro ao registrar dívida:", err);
      setErrorMsg("Erro inesperado ao registrar dívida.");
    } finally {
      setIsSavingDebt(false);
    }
  };

  const handleSettleSplits = async (
    personId: string,
    transactionId?: string,
    transactionIds?: string[],
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    const key = transactionId
      ? `${personId}:${transactionId}`
      : transactionIds && transactionIds.length > 0
      ? `${personId}:INVOICE`
      : personId;
    setSettlingKey(key);
    setErrorMsg(null);

    try {
      const res = await settlePersonSplitsAction(personId, transactionId, transactionIds);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível dar baixa no rateio.");
        return;
      }
      onSplitsSettled?.(personId, transactionId, transactionIds);
    } catch (err) {
      console.error("Erro ao quitar rateio:", err);
      setErrorMsg("Erro inesperado ao quitar rateio.");
    } finally {
      setSettlingKey(null);
    }
  };

  const handleSettlePayable = async (
    debtId: string,
    scope: "single" | "all" = "single",
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    const key = `debt:${debtId}:${scope}`;
    setSettlingKey(key);
    setErrorMsg(null);

    try {
      const res = await settlePersonDebtAction(debtId, scope);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível marcar a dívida como paga.");
        return;
      }
      onPersonDebtSettled?.(debtId, scope);
    } catch (err) {
      console.error("Erro ao quitar dívida:", err);
      setErrorMsg("Erro inesperado ao quitar dívida.");
    } finally {
      setSettlingKey(null);
    }
  };

  const handleDeletePayable = async (
    debtId: string,
    scope: "single" | "all" = "single",
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    const key = `del-debt:${debtId}`;
    setSettlingKey(key);
    setErrorMsg(null);

    try {
      const res = await deletePersonDebtAction(debtId, scope);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível excluir a dívida.");
        return;
      }
      onPersonDebtDeleted?.(debtId, scope);
    } catch (err) {
      console.error("Erro ao excluir dívida:", err);
      setErrorMsg("Erro inesperado ao excluir dívida.");
    } finally {
      setSettlingKey(null);
    }
  };

  const handleDeletePerson = async (personId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingPersonId(personId);
    setErrorMsg(null);

    try {
      const res = await deletePersonAction(personId);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível excluir a pessoa.");
        return;
      }

      setConfirmDeletePersonId((curr) => (curr === personId ? null : curr));
      setExpandedPersonId((curr) => (curr === personId ? null : curr));
      onPersonDeleted?.(personId);
    } catch (err) {
      console.error("Erro ao excluir pessoa:", err);
      setErrorMsg("Erro inesperado ao excluir pessoa.");
    } finally {
      setDeletingPersonId(null);
    }
  };

  const renderSplitRow = (
    personId: string,
    sp: PersonSplitItem,
    isSettlingBatch: boolean,
    isFuture = false
  ) => {
    const itemKey = `${personId}:${sp.transactionId}`;
    const isSettlingItem = settlingKey === itemKey;
    const hasInstallment = Boolean(sp.installmentTotal && sp.installmentTotal > 1);

    return (
      <div
        key={`${sp.transactionId}-${sp.installmentNumber ?? 1}`}
        onClick={() => onSelectTransaction?.(sp.transactionId)}
        role={onSelectTransaction ? "button" : undefined}
        tabIndex={onSelectTransaction ? 0 : undefined}
        onKeyDown={(e) => {
          if (onSelectTransaction && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onSelectTransaction(sp.transactionId);
          }
        }}
        className={`flex items-center justify-between gap-2 py-2.5 transition-colors ${
          onSelectTransaction ? "hover:bg-white/[0.02] cursor-pointer" : ""
        } ${isFuture ? "opacity-75" : ""}`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-xs font-semibold text-white truncate">{sp.title}</p>
            {hasInstallment && (
              <span className="text-[10px] font-medium text-zinc-500 shrink-0">
                {sp.installmentNumber}/{sp.installmentTotal}
              </span>
            )}
            {sp.billingBucket === "overdue" && !sp.isPaid && (
              <span className="text-[10px] font-semibold text-rose-400 shrink-0">
                • Fatura anterior
              </span>
            )}
          </div>
          <p className="text-[11px] text-zinc-500 truncate mt-0.5">
            {sp.invoiceLabel ? `${sp.invoiceLabel} • ` : ""}
            {sp.formattedDate} • {sp.isPaid ? "Quitado" : isFuture ? "Fatura futura" : "Na fatura"}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-xs font-bold tabular-nums ${
              sp.isPaid
                ? "text-zinc-600 line-through"
                : isFuture
                ? "text-zinc-400"
                : "text-white"
            } ${isPrivacyHidden ? "balance-blur" : ""}`}
          >
            R$ {formatCurrency(sp.amountOwed)}
          </span>

          {!sp.isPaid && (
            <button
              type="button"
              disabled={isSettlingItem || isSettlingBatch}
              onClick={(e) => {
                e.stopPropagation();
                void handleSettleSplits(personId, sp.transactionId, undefined, e);
              }}
              className="px-3 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-white text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSettlingItem ? "..." : isFuture ? "Antecipar" : "Quitar"}
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderPayableRow = (item: PersonPayableItem) => {
    const isBusy =
      settlingKey === `debt:${item.id}:single` || settlingKey === `del-debt:${item.id}`;
    const hasInstallment = item.installmentTotal > 1;
    const dueLabel = formatDueBadgeText(item.daysUntilDue, item.dueDate);

    const dueColor =
      item.urgency === "overdue"
        ? "text-rose-400"
        : item.urgency === "due_soon"
        ? "text-amber-400"
        : "text-zinc-500";

    return (
      <div key={item.id} className="flex items-center justify-between gap-2 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p
              className={`text-xs font-semibold truncate ${
                item.isPaid ? "text-zinc-600 line-through" : "text-white"
              }`}
            >
              {item.title}
            </p>
            {hasInstallment && (
              <span className="text-[10px] font-medium text-zinc-500 shrink-0">
                {item.installmentNumber}/{item.installmentTotal}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
            {item.isPaid ? (
              <span className="text-[11px] text-zinc-500 font-medium">Pago</span>
            ) : (
              <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${dueColor}`}>
                <CalendarClock className="w-3 h-3" />
                {dueLabel}
              </span>
            )}
            {item.notes && (
              <span className="text-[11px] text-zinc-600 truncate max-w-[140px]">
                • {item.notes}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`text-xs font-bold tabular-nums ${
              item.isPaid ? "text-zinc-600 line-through" : "text-amber-400"
            } ${isPrivacyHidden ? "balance-blur" : ""}`}
          >
            R$ {formatCurrency(item.amount)}
          </span>

          {!item.isPaid && (
            <button
              type="button"
              disabled={isBusy}
              onClick={(e) => void handleSettlePayable(item.id, "single", e)}
              className="px-3 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-white text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {settlingKey === `debt:${item.id}:single` ? "..." : "Paguei"}
            </button>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => void handleDeletePayable(item.id, "single", e)}
            title="Excluir dívida"
            className="w-7 h-7 rounded-full bg-zinc-900 hover:bg-rose-950 border border-white/10 flex items-center justify-center text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  const renderPersonRow = (entry: PersonDebtSummary) => {
    const {
      person,
      receivableDueNow,
      pixReceivedAbatement,
      receivableRemainingAfterPix,
      receivableFuture,
      payableTotal,
      pixSentAbatement,
      payableRemainingAfterPix,
      nextPayableDueDate,
      nextPayableDaysUntil,
      payableOverdueCount,
      netBalance,
      totalPaid,
      pendingCount,
      dueNowSplits,
      futureSplits,
      paidSplits,
      payableItems,
      autoMatchedPixItems,
    } = entry;

    const isExpanded = expandedPersonId === person.id;
    const isFutureExpanded = Boolean(expandedFutureByPerson[person.id]);
    const avatarBg = getPersonAvatarColor(person.name);
    const initials = getPersonInitials(person.name);

    const hasReceivableNow = receivableRemainingAfterPix > 0;
    const hasReceivableAbatedFully =
      receivableDueNow > 0 && receivableRemainingAfterPix <= 0 && pixReceivedAbatement > 0;
    const hasPayableNow = payableRemainingAfterPix > 0;
    const hasPayableAbatedFully =
      payableTotal > 0 && payableRemainingAfterPix <= 0 && pixSentAbatement > 0;
    const isBothDirections = hasReceivableNow && hasPayableNow;
    const isSettlingInvoice = settlingKey === `${person.id}:INVOICE`;

    const dueBadgeText = formatDueBadgeText(nextPayableDaysUntil, nextPayableDueDate);
    const pendingPayables = payableItems.filter((p) => !p.isPaid);
    const paidPayables = payableItems.filter((p) => p.isPaid);

    return (
      <li
        key={person.id}
        className={
          inline
            ? "desktop-glass-panel rounded-2xl p-4 flex flex-col gap-3 hover:border-white/20 transition-colors"
            : "py-4 flex flex-col gap-3"
        }
      >
        {/* Linha principal clicável */}
        <div
          onClick={() => setExpandedPersonId(isExpanded ? null : person.id)}
          className="flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ backgroundColor: avatarBg }}
              className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0"
            >
              {initials}
            </div>

            <div className="min-w-0 flex flex-col gap-0.5">
              <span className="text-sm font-semibold text-white truncate">{person.name}</span>
              <div className="flex items-center gap-2 text-xs text-zinc-500 min-w-0">
                {person.pixKey ? (
                  <button
                    type="button"
                    onClick={(e) => handleCopyPix(person, e)}
                    className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-200 transition-colors truncate cursor-pointer"
                    title="Copiar chave Pix"
                  >
                    <span className="truncate">Pix: {person.pixKey}</span>
                    {copiedPersonId === person.id ? (
                      <Check className="w-3 h-3 text-white shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 shrink-0 opacity-70" />
                    )}
                  </button>
                ) : person.phone ? (
                  <span className="truncate">{person.phone}</span>
                ) : (
                  <span>Sem Pix ou telefone</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right space-y-0.5">
              {hasReceivableNow && (
                <div>
                  <span
                    className={`block text-sm font-bold text-white tracking-tight tabular-nums ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    +R$ {formatCurrency(receivableRemainingAfterPix)}
                  </span>
                  <span className="block text-[11px] text-zinc-500">
                    Te deve ({pendingCount} na fatura)
                  </span>
                </div>
              )}

              {hasPayableNow && (
                <div>
                  <span
                    className={`block text-xs font-bold tracking-tight tabular-nums ${
                      payableOverdueCount > 0 ? "text-rose-400" : "text-amber-400"
                    } ${isPrivacyHidden ? "balance-blur" : ""}`}
                  >
                    Você deve R$ {formatCurrency(payableRemainingAfterPix)}
                  </span>
                  {dueBadgeText && (
                    <span
                      className={`block text-[10px] font-medium ${
                        payableOverdueCount > 0 ? "text-rose-400" : "text-zinc-500"
                      }`}
                    >
                      {dueBadgeText}
                    </span>
                  )}
                </div>
              )}

              {receivableFuture > 0 && (
                <span
                  className={`block text-[10px] text-zinc-500 tabular-nums ${
                    isPrivacyHidden ? "balance-blur" : ""
                  }`}
                >
                  +R$ {formatCurrency(receivableFuture)} futuro
                </span>
              )}

              {!hasReceivableNow && !hasPayableNow && (
                <span className="text-xs font-medium text-zinc-500">
                  {hasReceivableAbatedFully || hasPayableAbatedFully
                    ? "Abatido via Pix"
                    : receivableFuture > 0
                    ? "Fatura em dia"
                    : "Quitado"}
                </span>
              )}
            </div>

            <ChevronDown
              className={`w-4 h-4 text-zinc-500 transition-transform duration-200 ${
                isExpanded ? "rotate-180 text-white" : ""
              }`}
            />
          </div>
        </div>

        {/* Metadados de abatimento Pix / saldo líquido (texto limpo) */}
        {(pixReceivedAbatement > 0 || pixSentAbatement > 0 || isBothDirections) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400 pl-[52px]">
            {pixReceivedAbatement > 0 && (
              <span className="inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-zinc-500" />
                Pix recebido abatido: -R$ {formatCurrency(pixReceivedAbatement)}
              </span>
            )}
            {pixSentAbatement > 0 && (
              <span className="inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-zinc-500" />
                Pix enviado abatido: -R$ {formatCurrency(pixSentAbatement)}
              </span>
            )}
            {isBothDirections && (
              <span>
                Saldo líquido:{" "}
                {netBalance >= 0
                  ? `+R$ ${formatCurrency(netBalance)} a receber`
                  : `R$ ${formatCurrency(Math.abs(netBalance))} a pagar`}
              </span>
            )}
          </div>
        )}

        {/* Ações rápidas pílula */}
        <div className="flex items-center gap-2 pl-[52px]">
          {hasReceivableNow && (
            <button
              type="button"
              onClick={(e) => handleOpenPixCharge(person.id, e)}
              className="flex-1 h-9 px-4 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              Cobrar via Pix
            </button>
          )}
          <button
            type="button"
            onClick={(e) => handleOpenAddDebt(person.id, e)}
            className={`${
              hasReceivableNow ? "px-4" : "flex-1 px-4"
            } h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer`}
          >
            <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400" />
            Eu devo
          </button>
        </div>

        {/* Área expandida */}
        {isExpanded && (
          <div className="pt-3 mt-1 border-t border-zinc-900 space-y-5">
            {/* 1. Pix Open Finance abatidos */}
            {autoMatchedPixItems.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Pix Open Finance abatidos ({autoMatchedPixItems.length})
                  </span>
                  <span className="text-[10px] text-zinc-600">Apenas controle</span>
                </div>
                <div className="divide-y divide-zinc-900">
                  {autoMatchedPixItems.map((pix) => (
                    <div
                      key={pix.transactionId}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {pix.direction === "received" ? "Pix recebido" : "Pix enviado"} •{" "}
                          {pix.title}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {pix.formattedDate}
                          {pix.origin === "open_finance" ? " • Open Finance" : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold text-white tabular-nums ${
                            isPrivacyHidden ? "balance-blur" : ""
                          }`}
                        >
                          -R$ {formatCurrency(pix.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleIgnorePixTx(pix.transactionId, e)}
                          title="Ignorar este Pix no abatimento"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[10px] font-semibold text-zinc-300 cursor-pointer"
                        >
                          <EyeOff className="w-2.5 h-2.5" />
                          Ignorar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 2. O que a pessoa te deve */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <ArrowDownLeft className="w-3.5 h-3.5 text-zinc-500" />
                  O que {person.name.split(" ")[0]} te deve
                </span>
                {receivableDueNow > 0 && (
                  <span
                    className={`text-xs font-bold text-white tabular-nums ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    Fatura: R$ {formatCurrency(receivableRemainingAfterPix)}
                  </span>
                )}
              </div>

              {dueNowSplits.length === 0 && futureSplits.length === 0 && paidSplits.length === 0 ? (
                <p className="text-xs text-zinc-500 py-1">
                  Nenhum rateio registrado com {person.name} ainda.
                </p>
              ) : (
                <>
                  {dueNowSplits.length > 0 ? (
                    <div className="divide-y divide-zinc-900">
                      {dueNowSplits.map((sp) =>
                        renderSplitRow(person.id, sp, isSettlingInvoice, false)
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500 py-1">
                      Nenhuma parcela pendente na fatura atual.
                    </p>
                  )}

                  {futureSplits.length > 0 && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedFutureByPerson((prev) => ({
                            ...prev,
                            [person.id]: !prev[person.id],
                          }));
                        }}
                        className="w-full py-2 flex items-center justify-between text-xs text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <span className="font-medium">
                          Parcelas futuras ({futureSplits.length}) • R${" "}
                          {formatCurrency(receivableFuture)}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${
                            isFutureExpanded ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {isFutureExpanded && (
                        <div className="divide-y divide-zinc-900 pl-2">
                          {futureSplits.map((sp) =>
                            renderSplitRow(person.id, sp, isSettlingInvoice, true)
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2">
                    <span className="text-[11px] text-zinc-500">
                      Já quitado: R$ {formatCurrency(totalPaid)}
                    </span>

                    {dueNowSplits.length > 0 && (
                      <button
                        type="button"
                        disabled={isSettlingInvoice}
                        onClick={(e) =>
                          void handleSettleSplits(
                            person.id,
                            undefined,
                            dueNowSplits.map((sp) => sp.transactionId),
                            e
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isSettlingInvoice ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        Quitar fatura atual
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* 3. O que você deve para a pessoa */}
            <div className="pt-4 border-t border-zinc-900 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500" />
                  O que você deve para {person.name.split(" ")[0]}
                </span>
                {payableTotal > 0 && (
                  <span
                    className={`text-xs font-bold text-amber-400 tabular-nums ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R$ {formatCurrency(payableRemainingAfterPix)}
                  </span>
                )}
              </div>

              {pendingPayables.length === 0 && paidPayables.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Você não registrou nenhuma dívida para {person.name}.
                </p>
              ) : (
                <div className="divide-y divide-zinc-900">
                  {pendingPayables.map(renderPayableRow)}
                  {paidPayables.slice(0, 3).map(renderPayableRow)}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2">
                {person.pixKey ? (
                  <button
                    type="button"
                    onClick={(e) => handleCopyPix(person, e)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white cursor-pointer transition-colors"
                  >
                    {copiedPersonId === person.id ? (
                      <>
                        <Check className="w-3 h-3" />
                        Pix copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copiar Pix
                      </>
                    )}
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="button"
                  onClick={(e) => handleOpenAddDebt(person.id, e)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Registrar dívida
                </button>
              </div>
            </div>

            {/* 4. Editar / Excluir pessoa */}
            <div className="pt-3 border-t border-zinc-900 flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={(e) => openEditPersonModal(person, e)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                Editar dados
              </button>

              <div className="flex items-center gap-2 ml-auto">
                {confirmDeletePersonId === person.id ? (
                  <>
                    <button
                      type="button"
                      disabled={deletingPersonId === person.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeletePersonId(null);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-zinc-300 cursor-pointer disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={deletingPersonId === person.id}
                      onClick={(e) => void handleDeletePerson(person.id, e)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {deletingPersonId === person.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      Confirmar exclusão
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeletePersonId(person.id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-900 hover:bg-rose-950 border border-white/10 text-xs font-semibold text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </li>
    );
  };

  const totalPixAbated = Number((totalPixAbatedReceived + totalPixAbatedSent).toFixed(2));
  const canSubmitDebt = Boolean(debtPersonId && debtTitle.trim() && debtCentsAmount > 0 && debtDueDate && !isSavingDebt);

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      inline={inline}
      ariaLabel="Pessoas e rateios"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="none"
      centerSlot={
        <span className="text-sm font-semibold text-white tracking-tight">Pessoas</span>
      }
      rightSlot={
        <div className="flex items-center gap-2">
          {people.length > 0 && (
            <button
              type="button"
              onClick={() => handleOpenAddDebt()}
              className="h-9 px-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400" />
              Eu devo
            </button>
          )}
          <button
            type="button"
            onClick={openCreatePersonModal}
            className="h-9 px-3.5 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            Pessoa
          </button>
        </div>
      }
    >
      <div
        className={
          inline
            ? "flex-1 space-y-5 pb-10"
            : "flex-1 overflow-y-auto no-scrollbar bg-black px-5 pb-10"
        }
      >
        {/* Resumo Superior */}
        <div
          className={
            inline
              ? "grid grid-cols-2 lg:grid-cols-4 gap-4"
              : "pt-2 pb-5 border-b border-zinc-900 grid grid-cols-2 gap-3"
          }
        >
          <div
            className={
              inline
                ? "desktop-glass-panel rounded-2xl p-4 flex flex-col gap-1"
                : "rounded-2xl bg-zinc-950 border border-white/[0.08] p-4 flex flex-col items-center text-center gap-1"
            }
          >
            <span className="text-xs font-medium text-zinc-400 inline-flex items-center gap-1.5">
              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-400" />
              A receber (fatura)
            </span>
            <p
              className={`text-xl sm:text-2xl font-extrabold tracking-tight text-emerald-400 tabular-nums mt-0.5 ${
                isPrivacyHidden ? "balance-blur" : ""
              }`}
            >
              R$ {formatCurrency(totalOwed)}
            </p>
            <p className="text-[11px] text-zinc-400 truncate max-w-full">
              {totalReceivableFuture > 0
                ? `+ R$ ${formatCurrency(totalReceivableFuture)} futuro`
                : debtorsCount > 0
                ? `${debtorsCount} ${debtorsCount === 1 ? "pessoa devendo" : "pessoas devendo"}`
                : "Tudo em dia"}
            </p>
          </div>

          <div
            className={
              inline
                ? "desktop-glass-panel rounded-2xl p-4 flex flex-col gap-1"
                : "rounded-2xl bg-zinc-950 border border-white/[0.08] p-4 flex flex-col items-center text-center gap-1"
            }
          >
            <span className="text-xs font-medium text-zinc-400 inline-flex items-center gap-1.5">
              <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
              Você deve
            </span>
            <p
              className={`text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums mt-0.5 ${
                totalPayable > 0 ? "text-amber-400" : "text-white"
              } ${isPrivacyHidden ? "balance-blur" : ""}`}
            >
              R$ {formatCurrency(totalPayable)}
            </p>
            <p className="text-[11px] text-zinc-400 truncate max-w-full">
              {totalPayable > 0 && nextGlobalPayableDueDate
                ? `Próximo: ${formatDayMonthNumeric(nextGlobalPayableDueDate)}`
                : creditorsCount > 0
                ? `${creditorsCount} ${creditorsCount === 1 ? "pendência" : "pendências"}`
                : "Nenhuma dívida"}
            </p>
          </div>

          {inline && (
            <div className="desktop-glass-panel rounded-2xl p-4 flex flex-col gap-1">
              <span className="text-xs font-medium text-zinc-400">Saldo Líquido</span>
              <p
                className={`text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums mt-0.5 ${
                  totalOwed - totalPayable >= 0 ? "text-[#ccff00]" : "text-rose-400"
                } ${isPrivacyHidden ? "balance-blur" : ""}`}
              >
                {totalOwed - totalPayable >= 0 ? "+" : "-"}R${" "}
                {formatCurrency(Math.abs(totalOwed - totalPayable))}
              </p>
              <p className="text-[11px] text-zinc-400">
                {summaries.length} {summaries.length === 1 ? "pessoa cadastrada" : "pessoas cadastradas"}
              </p>
            </div>
          )}

          {inline && (
            <div className="desktop-glass-panel rounded-2xl p-4 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5 truncate">
                  <Sparkles className="w-3.5 h-3.5 text-[#ccff00] shrink-0" />
                  Abater Pix
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoApplyOpenFinancePix}
                  onClick={handleToggleAutoPix}
                  className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer shrink-0 ${
                    autoApplyOpenFinancePix ? "bg-[#ccff00]" : "bg-zinc-800"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full transition-transform ${
                      autoApplyOpenFinancePix
                        ? "translate-x-5 bg-black"
                        : "translate-x-0 bg-zinc-400"
                    }`}
                  />
                </button>
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug">
                {autoApplyOpenFinancePix
                  ? totalPixAbated > 0
                    ? `R$ ${formatCurrency(totalPixAbated)} abatido via Open Finance`
                    : "Monitorando Pix recebidos e enviados"
                  : "Abatimento automático desativado"}
              </p>
            </div>
          )}
        </div>

        {/* Toggle Abater Pix do Open Finance (apenas mobile, no desktop já está no KPI grid) */}
        {!inline && (
          <div className="py-4 border-b border-zinc-900 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="text-xs font-semibold text-white truncate">
                  Abater Pix do Open Finance
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                {autoApplyOpenFinancePix
                  ? totalPixAbated > 0
                    ? `R$ ${formatCurrency(totalPixAbated)} abatido automaticamente`
                    : "Monitorando Pix recebidos e enviados"
                  : "Abatimento automático desativado"}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {ignoredPixTxIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetIgnoredPix}
                  title="Restaurar Pix ignorados"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-[10px] font-semibold text-zinc-300 cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  {ignoredPixTxIds.length}
                </button>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={autoApplyOpenFinancePix}
                onClick={handleToggleAutoPix}
                className={`relative w-10 h-6 rounded-full transition-colors cursor-pointer ${
                  autoApplyOpenFinancePix ? "bg-[#ccff00]" : "bg-zinc-800"
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform ${
                    autoApplyOpenFinancePix
                      ? "translate-x-4 bg-black"
                      : "translate-x-0 bg-zinc-400"
                  }`}
                />
              </button>
            </div>
          </div>
        )}

        {errorMsg && !isAddOpen && !isAddDebtOpen && (
          <div className="py-3 border-b border-zinc-900 text-xs text-rose-400 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Filtros e Busca */}
        <div
          className={
            inline
              ? "desktop-glass-panel rounded-2xl p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
              : "py-4 border-b border-zinc-900 space-y-3"
          }
        >
          <div className={inline ? "lg:max-w-md w-full" : "w-full"}>
            <SegmentedControl
              size="sm"
              variant="solid"
              options={[
                { value: "all", label: `Todas (${summaries.length})` },
                { value: "owing", label: `Te devem (${debtorsCount})` },
                { value: "i_owe", label: `Eu devo (${creditorsCount})` },
                { value: "settled", label: `Em dia (${settledCount})` },
              ]}
              value={filter}
              onChange={(val) => setFilter(val as PeopleFilter)}
            />
          </div>

          <div className={inline ? "relative w-full lg:w-80" : "relative"}>
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar por nome, Pix ou telefone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-10 pl-10 pr-4 rounded-xl bg-white/[0.04] border border-white/[0.1] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#ccff00]/50"
            />
          </div>
        </div>

        {/* Lista / Grid de Pessoas */}
        {filteredSummaries.length === 0 ? (
          <div className="py-16 text-center flex flex-col items-center gap-2 desktop-glass-panel rounded-2xl">
            <Users className="w-6 h-6 text-zinc-600" />
            <p className="text-sm font-semibold text-white">
              {people.length === 0 ? "Nenhuma pessoa cadastrada" : "Nenhum resultado encontrado"}
            </p>
            <p className="text-xs text-zinc-500 max-w-[260px]">
              {people.length === 0
                ? "Cadastre amigos ou familiares para dividir despesas e acompanhar o que você deve ou tem a receber."
                : "Tente ajustar o filtro ou a busca."}
            </p>
          </div>
        ) : (
          <ul
            className={
              inline
                ? "grid grid-cols-1 lg:grid-cols-2 gap-4 items-start"
                : "divide-y divide-zinc-900"
            }
          >
            {filteredSummaries.map(renderPersonRow)}
          </ul>
        )}
      </div>

      {/* MODAL DE NOVA / EDITAR PESSOA (Centralizado no Desktop, Full-Screen no Mobile) */}
      {isAddOpen && (
        <Portal>
          <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex justify-center md:items-center md:p-6 overflow-hidden select-none">
            <div className="w-full max-w-full sm:max-w-[460px] md:max-w-lg h-[100dvh] md:h-auto md:max-h-[85vh] max-h-[100dvh] bg-[#0c0c10] text-white flex flex-col animate-in slide-in-from-bottom duration-300 overflow-hidden sm:border-x md:border md:border-white/15 md:rounded-2xl sm:shadow-2xl relative">
              <div className="shrink-0 px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08] relative flex items-center justify-center bg-black z-10">
                <h2 className="text-base sm:text-[17px] font-bold text-white tracking-tight">
                  {editingPerson ? "Editar pessoa" : "Nova pessoa"}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddOpen(false);
                    setEditingPerson(null);
                  }}
                  aria-label="Fechar"
                  className="absolute right-5 sm:right-6 w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 flex flex-col gap-4 no-scrollbar">
                <div className="flex flex-col divide-y divide-white/[0.06] text-sm">
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Nome completo</span>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Ex: Maria Silva"
                      autoFocus
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Chave Pix</span>
                    <input
                      type="text"
                      value={newPixKey}
                      onChange={(e) => setNewPixKey(e.target.value)}
                      placeholder="Opcional"
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Telefone</span>
                    <input
                      type="tel"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="Opcional"
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  Dica: preencher o nome completo (como aparece no banco) e a chave Pix ajuda o Open Finance a reconhecer e abater transferências automaticamente.
                </p>

                {errorMsg && (
                  <p className="text-xs font-semibold text-rose-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {errorMsg}
                  </p>
                )}
              </div>

              <div className="shrink-0 p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black border-t border-white/[0.08] z-20">
                <button
                  type="button"
                  disabled={isSavingPerson || !newName.trim()}
                  onClick={() => void handleSavePerson()}
                  className={`w-full py-4 rounded-full font-bold text-base transition-all active:scale-[0.98] flex items-center justify-center gap-2 ${
                    newName.trim() && !isSavingPerson
                      ? "bg-[#ccff00] hover:bg-[#b8e600] text-black cursor-pointer"
                      : "bg-[#27272a] text-zinc-500 cursor-not-allowed"
                  }`}
                >
                  {isSavingPerson && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingPerson ? "Salvar alterações" : "Salvar pessoa"}</span>
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* MODAL FULL-SCREEN "REGISTRAR O QUE EU DEVO" (Padrão Nova Transação) */}
      {isAddDebtOpen && (
        <Portal>
          <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex justify-center md:items-center md:p-6 overflow-hidden select-none">
            <div className="w-full max-w-full sm:max-w-[460px] md:max-w-lg h-[100dvh] md:h-auto md:max-h-[88vh] max-h-[100dvh] bg-[#0c0c10] text-white flex flex-col animate-in slide-in-from-bottom duration-300 overflow-hidden sm:border-x md:border md:border-white/15 md:rounded-2xl sm:shadow-2xl relative">
              <div className="shrink-0 px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08] relative flex items-center justify-center bg-black z-10">
                <h2 className="text-base sm:text-[17px] font-bold text-white tracking-tight">
                  Registrar o que eu devo
                </h2>
                <button
                  type="button"
                  onClick={() => setIsAddDebtOpen(false)}
                  aria-label="Fechar"
                  className="absolute right-5 sm:right-6 w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 flex flex-col gap-4 no-scrollbar">
                {/* Valor Grande R$ 0,00 */}
                <div className="py-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formattedDebtInputAmount}
                    onChange={handleDebtAmountChange}
                    placeholder="R$ 0,00"
                    autoFocus
                    className="w-full text-4xl sm:text-[46px] font-black text-white bg-transparent tracking-tight focus:outline-none font-mono py-1 select-all"
                  />
                  <div className="w-full border-b border-white/[0.08] mt-3" />
                </div>

                {/* Linhas limpas */}
                <div className="flex flex-col divide-y divide-white/[0.06] text-sm">
                  <div className="py-3.5 flex items-center justify-between gap-4 relative">
                    <span className="text-zinc-400 font-normal shrink-0">Para quem</span>
                    <div className="flex items-center gap-1.5 text-zinc-200 relative">
                      <select
                        value={debtPersonId}
                        onChange={(e) => setDebtPersonId(e.target.value)}
                        className="appearance-none bg-transparent text-right font-medium pr-5 focus:outline-none cursor-pointer text-white"
                      >
                        <option value="" disabled className="bg-[#1c1c22]">
                          Selecione...
                        </option>
                        {people.map((p) => (
                          <option key={p.id} value={p.id} className="bg-[#1c1c22]">
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-0" />
                    </div>
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Descrição</span>
                    <input
                      type="text"
                      value={debtTitle}
                      onChange={(e) => setDebtTitle(e.target.value)}
                      placeholder="Ex: Jantar, Ingresso..."
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4 relative">
                    <span className="text-zinc-400 font-normal shrink-0">Até quando pagar</span>
                    <div className="flex items-center gap-1.5 text-zinc-200 hover:text-white cursor-pointer relative">
                      <span className="font-medium text-sm">
                        {debtDueDate ? formatDayMonthNumeric(debtDueDate) : "Selecionar"}
                      </span>
                      <ChevronDown className="w-4 h-4 text-zinc-500" />
                      <input
                        type="date"
                        value={debtDueDate}
                        onChange={(e) => setDebtDueDate(e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full"
                      />
                    </div>
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4 relative">
                    <span className="text-zinc-400 font-normal shrink-0">Parcelamento</span>
                    <div className="flex items-center gap-1.5 text-zinc-200 relative">
                      <select
                        value={debtInstallments}
                        onChange={(e) => setDebtInstallments(Number(e.target.value) || 1)}
                        className="appearance-none bg-transparent text-right font-medium pr-5 focus:outline-none cursor-pointer text-white"
                      >
                        {[1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24].map((n) => {
                          const parcelText =
                            debtCentsAmount > 0 && n > 1
                              ? ` de R$ ${formatCurrency(debtCentsAmount / 100 / n)}`
                              : "";
                          return (
                            <option key={n} value={n} className="bg-[#1c1c22]">
                              {n === 1 ? "À vista (1x)" : `${n}x${parcelText}`}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown className="w-4 h-4 text-zinc-500 pointer-events-none absolute right-0" />
                    </div>
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Observação</span>
                    <input
                      type="text"
                      value={debtNotes}
                      onChange={(e) => setDebtNotes(e.target.value)}
                      placeholder="Opcional"
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-zinc-500">
                  Apenas controle pessoal — não altera o saldo das suas contas bancárias.
                </p>

                {errorMsg && (
                  <p className="text-xs font-semibold text-rose-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {errorMsg}
                  </p>
                )}
              </div>

              <div className="shrink-0 p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black border-t border-white/[0.08] z-20">
                <button
                  type="button"
                  disabled={!canSubmitDebt}
                  onClick={() => void handleCreatePersonDebt()}
                  className={`w-full py-4 rounded-full font-bold text-base transition-all active:scale-[0.98] flex items-center justify-center gap-2 ${
                    canSubmitDebt
                      ? "bg-[#ccff00] hover:bg-[#b8e600] text-black cursor-pointer"
                      : "bg-[#27272a] text-zinc-500 cursor-not-allowed"
                  }`}
                >
                  {isSavingDebt && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Salvar dívida</span>
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* MODAL FULL-SCREEN DE COBRANÇA PIX BR CODE */}
      {chargingEntry && (
        <Portal>
          <div className="fixed inset-0 z-[130] bg-black/80 backdrop-blur-sm flex justify-center overflow-hidden select-none">
            <div className="w-full max-w-full sm:max-w-[460px] h-[100dvh] max-h-[100dvh] bg-black text-white flex flex-col animate-in slide-in-from-bottom duration-300 overflow-hidden sm:border-x sm:border-white/10 sm:shadow-2xl relative">
              <div className="shrink-0 px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08] relative flex items-center justify-center bg-black z-10">
                <h2 className="text-base sm:text-[17px] font-bold text-white tracking-tight truncate px-10">
                  Cobrar {chargingEntry.person.name}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setChargingPersonId(null);
                    setCopiedBrCode(false);
                  }}
                  aria-label="Fechar"
                  className="absolute right-5 sm:right-6 w-9 h-9 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 flex flex-col gap-5 no-scrollbar">
                <div className="pb-4 border-b border-zinc-900">
                  <span className="text-xs font-medium text-zinc-400">Valor da fatura atual</span>
                  <p
                    className={`text-4xl font-black text-white tracking-tight tabular-nums mt-1 ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R$ {formatCurrency(chargingEntry.receivableRemainingAfterPix)}
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">
                    {chargingEntry.pendingCount}{" "}
                    {chargingEntry.pendingCount === 1
                      ? "parcela/item na fatura"
                      : "parcelas/itens na fatura"}
                    {chargingEntry.pixReceivedAbatement > 0
                      ? ` • abatido R$ ${formatCurrency(chargingEntry.pixReceivedAbatement)} via Pix`
                      : ""}
                  </p>
                </div>

                <div className="flex flex-col divide-y divide-white/[0.06] text-sm">
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-400 font-normal shrink-0">Sua chave Pix</span>
                    <input
                      type="text"
                      value={receiverPixKey}
                      onChange={(e) => handleReceiverPixChange(e.target.value)}
                      placeholder="CPF, e-mail, celular ou aleatória"
                      className="w-full text-right bg-transparent text-white placeholder-zinc-600 focus:outline-none font-medium"
                    />
                  </div>
                </div>

                {generatedPixBrCode ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-400">Pix Copia e Cola (EMVCo)</span>
                      <span className="text-[11px] text-zinc-500">Valor travado</span>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-zinc-950 border border-zinc-800 max-h-32 overflow-y-auto">
                      <p className="text-[11px] font-mono text-zinc-300 break-all select-all leading-relaxed">
                        {generatedPixBrCode}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">
                    Informe sua chave Pix recebedora acima para gerar o código Copia e Cola.
                  </p>
                )}
              </div>

              <div className="shrink-0 p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black border-t border-white/[0.08] flex flex-col gap-2.5 z-20">
                <button
                  type="button"
                  disabled={!generatedPixBrCode}
                  onClick={handleCopyBrCode}
                  className={`w-full py-3.5 rounded-full font-bold text-sm flex items-center justify-center gap-2 transition-colors ${
                    generatedPixBrCode
                      ? "bg-[#ccff00] hover:bg-[#b8e600] text-black cursor-pointer"
                      : "bg-[#27272a] text-zinc-500 cursor-not-allowed"
                  }`}
                >
                  {copiedBrCode ? (
                    <>
                      <Check className="w-4 h-4" />
                      BR Code copiado!
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Copiar Pix
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!whatsAppChargeUrl}
                  onClick={handleSendWhatsApp}
                  className="w-full py-3.5 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-40"
                >
                  <MessageCircle className="w-4 h-4 text-zinc-300" />
                  Enviar no WhatsApp
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </OverlayScreenShell>
  );
}
