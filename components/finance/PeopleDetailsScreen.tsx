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
  UserPlus,
  Users,
} from "lucide-react";
import {
  CreditCardSummary,
  ExtratoTransaction,
  Person,
  PersonDebt,
} from "@/types/finance";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";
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

/** Tela de detalhes para cadastro de pessoas, rateios por fatura, dívidas "Eu devo" e abatimento Open Finance. */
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
}: PeopleDetailsScreenProps) {
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedPersonId, setExpandedPersonId] = useState<string | null>(null);
  const [expandedFutureByPerson, setExpandedFutureByPerson] = useState<Record<string, boolean>>({});
  const [copiedPersonId, setCopiedPersonId] = useState<string | null>(null);
  const [settlingKey, setSettlingKey] = useState<string | null>(null);
  const [confirmDeletePersonId, setConfirmDeletePersonId] = useState<string | null>(null);
  const [deletingPersonId, setDeletingPersonId] = useState<string | null>(null);

  // Preferência de abatimento automático via Pix do Open Finance (persistida em localStorage)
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

  // Estado do formulário de "Eu devo" (dívida a pagar)
  const [isAddDebtOpen, setIsAddDebtOpen] = useState(false);
  const [debtPersonId, setDebtPersonId] = useState("");
  const [debtTitle, setDebtTitle] = useState("");
  const [debtAmountText, setDebtAmountText] = useState("");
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

  const parsedDebtAmount = useMemo(() => {
    const normalized = debtAmountText.replace(/\./g, "").replace(",", ".").trim();
    const num = Number(normalized);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }, [debtAmountText]);

  if (!isOpen) return null;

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
    setDebtAmountText("");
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

  const handleSavePerson = async (e: React.FormEvent) => {
    e.preventDefault();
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

  const handleCreatePersonDebt = async (e: React.FormEvent) => {
    e.preventDefault();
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
        className={`flex items-center justify-between gap-2 py-2.5 px-3 rounded-2xl liquid-glass-surface-subtle transition-colors ${
          onSelectTransaction
            ? "hover:bg-white/[0.08] cursor-pointer active:scale-[0.99]"
            : ""
        } ${isFuture ? "opacity-80" : ""}`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-xs font-semibold text-white truncate">{sp.title}</p>
            {hasInstallment && (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-white/[0.08] text-zinc-300 border border-white/10 shrink-0">
                {sp.installmentNumber}/{sp.installmentTotal}
              </span>
            )}
            {sp.billingBucket === "overdue" && !sp.isPaid && (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0">
                Fatura anterior
              </span>
            )}
          </div>
          <p className="text-[10px] text-zinc-400 truncate mt-0.5">
            {sp.invoiceLabel ? `${sp.invoiceLabel} • ` : ""}
            {sp.formattedDate} • {sp.isPaid ? "Quitado" : isFuture ? "Fatura futura" : "Na fatura"}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-xs font-bold tabular-nums ${
              sp.isPaid
                ? "text-zinc-500 line-through"
                : isFuture
                ? "text-zinc-300"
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
              className="px-2.5 py-1 rounded-full bg-[#ccff00]/15 hover:bg-[#ccff00]/25 text-[#ccff00] border border-[#ccff00]/30 text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50"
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

    const badgeTone =
      item.urgency === "overdue"
        ? "bg-rose-500/15 text-rose-300 border-rose-500/35"
        : item.urgency === "due_soon"
        ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
        : "bg-white/[0.06] text-zinc-300 border-white/10";

    return (
      <div
        key={item.id}
        className="flex items-center justify-between gap-2 py-2.5 px-3 rounded-2xl liquid-glass-surface-subtle"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <p
              className={`text-xs font-semibold truncate ${
                item.isPaid ? "text-zinc-500 line-through" : "text-white"
              }`}
            >
              {item.title}
            </p>
            {hasInstallment && (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-white/[0.08] text-zinc-300 border border-white/10 shrink-0">
                {item.installmentNumber}/{item.installmentTotal}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
            {item.isPaid ? (
              <span className="text-[10px] text-emerald-400 font-medium">Pago</span>
            ) : (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badgeTone}`}
              >
                <CalendarClock className="w-2.5 h-2.5" />
                {dueLabel}
              </span>
            )}
            {item.notes && (
              <span className="text-[10px] text-zinc-500 truncate max-w-[140px]">
                • {item.notes}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`text-xs font-bold tabular-nums ${
              item.isPaid ? "text-zinc-500 line-through" : "text-amber-300"
            } ${isPrivacyHidden ? "balance-blur" : ""}`}
          >
            R$ {formatCurrency(item.amount)}
          </span>

          {!item.isPaid && (
            <button
              type="button"
              disabled={isBusy}
              onClick={(e) => void handleSettlePayable(item.id, "single", e)}
              className="px-2.5 py-1 rounded-full bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 border border-amber-400/35 text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              {settlingKey === `debt:${item.id}:single` ? "..." : "Paguei"}
            </button>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => void handleDeletePayable(item.id, "single", e)}
            title="Excluir dívida"
            className="p-1.5 rounded-full text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  const renderPersonCard = (entry: PersonDebtSummary) => {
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
      <div
        key={person.id}
        className="rounded-[28px] liquid-glass-card overflow-hidden transition-colors"
      >
        <div
          onClick={() => setExpandedPersonId(isExpanded ? null : person.id)}
          className="p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-white/[0.03] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ backgroundColor: avatarBg }}
              className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-sm text-white shrink-0 border border-white/15 shadow-sm"
            >
              {initials}
            </div>

            <div className="min-w-0 flex flex-col gap-0.5">
              <span className="text-sm font-bold text-white truncate">{person.name}</span>
              <div className="flex items-center gap-2 text-[11px] text-zinc-400 min-w-0">
                {person.pixKey ? (
                  <button
                    type="button"
                    onClick={(e) => handleCopyPix(person, e)}
                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition-colors truncate cursor-pointer"
                    title="Copiar chave Pix"
                  >
                    <span className="truncate">Pix: {person.pixKey}</span>
                    {copiedPersonId === person.id ? (
                      <Check className="w-3 h-3 text-[#ccff00] shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 shrink-0 opacity-70" />
                    )}
                  </button>
                ) : person.phone ? (
                  <span className="truncate">{person.phone}</span>
                ) : (
                  <span className="text-zinc-500">Sem Pix ou telefone</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right space-y-0.5">
              {/* Lado 1: O que ela te deve na fatura atual */}
              {hasReceivableNow && (
                <div>
                  <span
                    className={`block text-sm font-extrabold text-[#ccff00] tracking-tight tabular-nums ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    +R$ {formatCurrency(receivableRemainingAfterPix)}
                  </span>
                  <span className="block text-[10px] text-zinc-400 font-medium">
                    Te deve ({pendingCount} {pendingCount === 1 ? "na fatura" : "na fatura"})
                  </span>
                </div>
              )}

              {/* Lado 2: O que você deve para ela + prazo */}
              {hasPayableNow && (
                <div>
                  <span
                    className={`block text-xs font-extrabold tracking-tight tabular-nums ${
                      payableOverdueCount > 0 ? "text-rose-400" : "text-amber-300"
                    } ${isPrivacyHidden ? "balance-blur" : ""}`}
                  >
                    Você deve R$ {formatCurrency(payableRemainingAfterPix)}
                  </span>
                  {dueBadgeText && (
                    <span
                      className={`block text-[10px] font-semibold ${
                        payableOverdueCount > 0 ? "text-rose-300" : "text-amber-300/80"
                      }`}
                    >
                      {dueBadgeText}
                    </span>
                  )}
                </div>
              )}

              {/* Parcelas futuras (informativo) */}
              {receivableFuture > 0 && (
                <span
                  className={`block text-[10px] text-zinc-400 tabular-nums ${
                    isPrivacyHidden ? "balance-blur" : ""
                  }`}
                >
                  +R$ {formatCurrency(receivableFuture)} futuro
                </span>
              )}

              {/* Estados quitados / abatidos via Pix */}
              {!hasReceivableNow && !hasPayableNow && (
                <>
                  {hasReceivableAbatedFully || hasPayableAbatedFully ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      <Sparkles className="w-3 h-3" />
                      Abatido via Pix
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                      {receivableFuture > 0 ? "Fatura em dia" : "Quitado"}
                    </span>
                  )}
                </>
              )}
            </div>

            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
                isExpanded ? "rotate-180 text-white" : ""
              }`}
            />
          </div>
        </div>

        {/* Linha informativa de abatimento Pix ou saldo líquido */}
        {(pixReceivedAbatement > 0 || pixSentAbatement > 0 || isBothDirections) && (
          <div className="px-4 pb-2.5 pt-0 flex flex-wrap items-center gap-1.5">
            {pixReceivedAbatement > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/12 text-emerald-300 border border-emerald-500/25">
                <Sparkles className="w-2.5 h-2.5" />
                Pix recebido abatido: -R$ {formatCurrency(pixReceivedAbatement)}
              </span>
            )}
            {pixSentAbatement > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/12 text-sky-300 border border-sky-500/25">
                <Sparkles className="w-2.5 h-2.5" />
                Pix enviado abatido: -R$ {formatCurrency(pixSentAbatement)}
              </span>
            )}
            {isBothDirections && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.05] text-zinc-300 border border-white/10">
                Saldo líquido:{" "}
                {netBalance >= 0
                  ? `+R$ ${formatCurrency(netBalance)} a receber`
                  : `R$ ${formatCurrency(Math.abs(netBalance))} a pagar`}
              </span>
            )}
          </div>
        )}

        {/* Botões rápidos do card */}
        <div className="px-4 pb-3.5 pt-0 flex items-center gap-2">
          {hasReceivableNow && (
            <button
              type="button"
              onClick={(e) => handleOpenPixCharge(person.id, e)}
              className="flex-1 h-9 px-3.5 rounded-full liquid-glass-btn text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-[#ccff00]" />
              Cobrar fatura via Pix
            </button>
          )}
          <button
            type="button"
            onClick={(e) => handleOpenAddDebt(person.id, e)}
            className={`${
              hasReceivableNow ? "px-3.5" : "flex-1 px-3.5"
            } h-9 rounded-full liquid-glass-btn text-xs font-semibold text-amber-300 inline-flex items-center justify-center gap-1.5 cursor-pointer`}
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            Eu devo
          </button>
        </div>

        {/* Área expandida */}
        {isExpanded && (
          <div className="px-4 pb-4 pt-3 border-t border-white/[0.06] bg-black/25 space-y-4">
            {/* 1. Pix do Open Finance conciliados automaticamente */}
            {autoMatchedPixItems.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Pix Open Finance abatidos ({autoMatchedPixItems.length})
                  </span>
                  <span className="text-[10px] text-zinc-500">Apenas controle</span>
                </div>
                <div className="space-y-1.5">
                  {autoMatchedPixItems.map((pix) => (
                    <div
                      key={pix.transactionId}
                      className="flex items-center justify-between gap-2 py-2 px-3 rounded-2xl bg-emerald-500/[0.07] border border-emerald-500/20"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {pix.direction === "received" ? "Pix recebido" : "Pix enviado"} •{" "}
                          {pix.title}
                        </p>
                        <p className="text-[10px] text-zinc-400">
                          {pix.formattedDate}
                          {pix.origin === "open_finance" ? " • Open Finance" : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold tabular-nums ${
                            pix.direction === "received" ? "text-emerald-300" : "text-sky-300"
                          } ${isPrivacyHidden ? "balance-blur" : ""}`}
                        >
                          -R$ {formatCurrency(pix.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleIgnorePixTx(pix.transactionId, e)}
                          title="Ignorar este Pix no abatimento"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10px] font-semibold text-zinc-300 cursor-pointer"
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

            {/* 2. O que a pessoa te deve (Fatura atual + Parcelas futuras) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                  <ArrowDownLeft className="w-3.5 h-3.5 text-[#ccff00]" />
                  O que {person.name.split(" ")[0]} te deve
                </span>
                {receivableDueNow > 0 && (
                  <span
                    className={`text-[11px] font-bold text-[#ccff00] tabular-nums ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    Fatura: R$ {formatCurrency(receivableRemainingAfterPix)}
                  </span>
                )}
              </div>

              {dueNowSplits.length === 0 && futureSplits.length === 0 && paidSplits.length === 0 ? (
                <p className="text-xs text-zinc-500 py-1.5">
                  Nenhum rateio registrado com {person.name} ainda.
                </p>
              ) : (
                <>
                  {dueNowSplits.length > 0 ? (
                    <div className="space-y-2">
                      {dueNowSplits.map((sp) =>
                        renderSplitRow(person.id, sp, isSettlingInvoice, false)
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400 py-1">
                      Nenhuma parcela pendente na fatura atual.
                    </p>
                  )}

                  {/* Parcelas futuras colapsáveis */}
                  {futureSplits.length > 0 && (
                    <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] overflow-hidden">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedFutureByPerson((prev) => ({
                            ...prev,
                            [person.id]: !prev[person.id],
                          }));
                        }}
                        className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-zinc-300 hover:bg-white/[0.04] transition-colors cursor-pointer"
                      >
                        <span>
                          Parcelas futuras ({futureSplits.length}) •{" "}
                          <span className={isPrivacyHidden ? "balance-blur" : ""}>
                            R$ {formatCurrency(receivableFuture)}
                          </span>
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                            isFutureExpanded ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {isFutureExpanded && (
                        <div className="px-2.5 pb-2.5 space-y-1.5">
                          {futureSplits.map((sp) =>
                            renderSplitRow(person.id, sp, isSettlingInvoice, true)
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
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
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full liquid-glass-btn-accent text-xs font-bold cursor-pointer disabled:opacity-50"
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

            {/* 3. O que você deve para a pessoa ("Eu devo") */}
            <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  O que você deve para {person.name.split(" ")[0]}
                </span>
                {payableTotal > 0 && (
                  <span
                    className={`text-[11px] font-bold text-amber-300 tabular-nums ${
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
                <div className="space-y-2">
                  {pendingPayables.map(renderPayableRow)}
                  {paidPayables.slice(0, 3).map(renderPayableRow)}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {person.pixKey ? (
                  <button
                    type="button"
                    onClick={(e) => handleCopyPix(person, e)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-glass-btn text-[11px] font-semibold text-zinc-200 cursor-pointer"
                  >
                    {copiedPersonId === person.id ? (
                      <>
                        <Check className="w-3 h-3 text-[#ccff00]" />
                        Pix copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copiar Pix dela
                      </>
                    )}
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="button"
                  onClick={(e) => handleOpenAddDebt(person.id, e)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-300 text-[11px] font-bold transition-colors cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Registrar dívida
                </button>
              </div>
            </div>

            {/* 4. Editar / Excluir pessoa */}
            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={(e) => openEditPersonModal(person, e)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-glass-btn text-[11px] font-semibold text-zinc-200 hover:text-white transition-colors cursor-pointer"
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
                      className="px-3 py-1.5 rounded-full liquid-glass-btn text-[11px] font-semibold text-zinc-300 cursor-pointer disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={deletingPersonId === person.id}
                      onClick={(e) => void handleDeletePerson(person.id, e)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold text-rose-400/90 hover:text-rose-300 hover:bg-rose-500/10 border border-rose-500/20 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir pessoa
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const totalPixAbated = Number((totalPixAbatedReceived + totalPixAbatedSent).toFixed(2));

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Pessoas e rateios"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="aurora"
      rightSlot={
        <div className="flex items-center gap-2">
          {people.length > 0 && (
            <button
              type="button"
              onClick={() => handleOpenAddDebt()}
              className="h-10 px-3.5 rounded-full liquid-glass-btn text-xs font-bold text-amber-300 flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              Eu devo
            </button>
          )}
          <button
            type="button"
            onClick={openCreatePersonModal}
            className="h-10 px-3.5 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Pessoa
          </button>
        </div>
      }
    >
      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-8 space-y-4">
        {/* Hero Summary Dual Cards */}
        <div className="pt-1 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Pessoas & Rateios
            </span>
            <span className="text-[11px] text-zinc-400">
              {people.length} {people.length === 1 ? "pessoa" : "pessoas"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {/* Card A Receber (Fatura Atual) */}
            <div className="rounded-[24px] liquid-glass-card p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
                <ArrowDownLeft className="w-3.5 h-3.5 text-[#ccff00]" />
                <span>A receber (fatura)</span>
              </div>
              <p
                className={`text-xl sm:text-2xl font-black tracking-tight text-[#ccff00] tabular-nums ${
                  isPrivacyHidden ? "balance-blur" : ""
                }`}
              >
                R$ {formatCurrency(totalOwed)}
              </p>
              <p className="text-[10px] text-zinc-400 truncate">
                {totalReceivableFuture > 0
                  ? `+ R$ ${formatCurrency(totalReceivableFuture)} futuro`
                  : debtorsCount > 0
                  ? `${debtorsCount} ${debtorsCount === 1 ? "pessoa devendo" : "pessoas devendo"}`
                  : "Tudo em dia na fatura"}
              </p>
            </div>

            {/* Card Você Deve */}
            <div className="rounded-[24px] liquid-glass-card p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
                <ArrowUpRight className="w-3.5 h-3.5 text-amber-300" />
                <span>Você deve</span>
              </div>
              <p
                className={`text-xl sm:text-2xl font-black tracking-tight tabular-nums ${
                  totalPayable > 0 ? "text-amber-300" : "text-white"
                } ${isPrivacyHidden ? "balance-blur" : ""}`}
              >
                R$ {formatCurrency(totalPayable)}
              </p>
              <p className="text-[10px] text-zinc-400 truncate">
                {totalPayable > 0 && nextGlobalPayableDueDate
                  ? `Próximo: ${formatDayMonthNumeric(nextGlobalPayableDueDate)}`
                  : creditorsCount > 0
                  ? `${creditorsCount} ${creditorsCount === 1 ? "pendência" : "pendências"}`
                  : "Nenhuma dívida pendente"}
              </p>
            </div>
          </div>

          {/* Toggle de Abatimento Automático Open Finance */}
          <div className="rounded-2xl liquid-glass-surface-subtle px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-white truncate">
                  Abater Pix do Open Finance
                </span>
              </div>
              <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                {autoApplyOpenFinancePix
                  ? totalPixAbated > 0
                    ? `R$ ${formatCurrency(totalPixAbated)} abatido automaticamente (apenas controle)`
                    : "Monitorando Pix recebidos e enviados automaticamente"
                  : "Abatimento automático desativado"}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {ignoredPixTxIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetIgnoredPix}
                  title="Restaurar Pix ignorados"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10px] font-semibold text-zinc-300 cursor-pointer"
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
                  autoApplyOpenFinancePix ? "bg-[#ccff00]" : "bg-zinc-700"
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform ${
                    autoApplyOpenFinancePix
                      ? "translate-x-4 bg-black"
                      : "translate-x-0 bg-zinc-300"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="px-4 py-3 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Filtros e Busca */}
        <div className="space-y-3">
          <SegmentedControl
            size="sm"
            options={[
              { value: "all", label: `Todos (${summaries.length})` },
              { value: "owing", label: `Te devem (${debtorsCount})` },
              { value: "i_owe", label: `Você deve (${creditorsCount})` },
              { value: "settled", label: `Quitados (${settledCount})` },
            ]}
            value={filter}
            onChange={(val) => setFilter(val)}
          />

          {summaries.length > 3 && (
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome, Pix ou telefone..."
                className="w-full h-11 pl-10 pr-4 rounded-full liquid-glass-input text-xs text-white placeholder:text-zinc-500"
              />
            </div>
          )}
        </div>

        {/* Lista de Pessoas */}
        {filteredSummaries.length === 0 ? (
          <div className="rounded-[28px] liquid-glass-card p-8 text-center flex flex-col items-center gap-2.5">
            <div className="w-12 h-12 rounded-full liquid-glass flex items-center justify-center text-zinc-400">
              <Users className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-white">
              {people.length === 0
                ? "Nenhuma pessoa cadastrada"
                : "Nenhum resultado encontrado"}
            </p>
            <p className="text-xs text-zinc-400 max-w-[260px]">
              {people.length === 0
                ? "Cadastre amigos ou familiares para dividir despesas parceladas por fatura e acompanhar o que você deve ou tem a receber."
                : "Tente ajustar o filtro ou a busca."}
            </p>
          </div>
        ) : (
          <div className="space-y-3">{filteredSummaries.map(renderPersonCard)}</div>
        )}
      </div>

      {/* Modal de Cadastro / Edição de Pessoa */}
      <BottomSheetModal
        isOpen={isAddOpen}
        onClose={() => {
          setIsAddOpen(false);
          setEditingPerson(null);
        }}
        ariaLabel={editingPerson ? "Editar pessoa" : "Cadastrar nova pessoa"}
        headerLeft={
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            {editingPerson ? (
              <Pencil className="w-4 h-4 text-[#ccff00]" />
            ) : (
              <UserPlus className="w-4 h-4 text-[#ccff00]" />
            )}
            <span>{editingPerson ? "Editar pessoa" : "Cadastrar nova pessoa"}</span>
          </div>
        }
      >
        <form onSubmit={handleSavePerson} className="space-y-3.5">
          <div className="space-y-2.5">
            <input
              type="text"
              placeholder="Nome completo *"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
              required
              autoFocus
            />
            <input
              type="text"
              placeholder="Chave Pix (opcional)"
              value={newPixKey}
              onChange={(e) => setNewPixKey(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
            />
            <input
              type="tel"
              placeholder="Telefone (opcional)"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
            />
            <p className="text-[11px] text-zinc-500 px-1">
              Dica: preencher o nome completo (como aparece no banco) e a chave Pix ajuda o Open Finance a reconhecer e abater transferências automaticamente.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setIsAddOpen(false);
                setEditingPerson(null);
              }}
              className="px-4 h-11 rounded-full liquid-glass-btn text-xs font-semibold text-zinc-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSavingPerson || !newName.trim()}
              className="px-5 h-11 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSavingPerson && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editingPerson ? "Salvar alterações" : "Salvar pessoa"}
            </button>
          </div>
        </form>
      </BottomSheetModal>

      {/* Modal "Registrar o que eu devo" */}
      <BottomSheetModal
        isOpen={isAddDebtOpen}
        onClose={() => setIsAddDebtOpen(false)}
        ariaLabel="Registrar dívida que eu devo"
        headerLeft={
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <ArrowUpRight className="w-4 h-4 text-amber-300" />
            <span>Registrar o que eu devo</span>
          </div>
        }
      >
        <form onSubmit={handleCreatePersonDebt} className="space-y-3.5">
          <div className="space-y-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-zinc-400">Para quem?</label>
              <select
                value={debtPersonId}
                onChange={(e) => setDebtPersonId(e.target.value)}
                className="w-full h-11 px-3.5 rounded-2xl liquid-glass-input text-sm text-white bg-zinc-900"
                required
              >
                <option value="" disabled>
                  Selecione uma pessoa...
                </option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-zinc-400">Descrição *</label>
              <input
                type="text"
                placeholder="Ex: Jantar, Ingresso, Compra no cartão dela..."
                value={debtTitle}
                onChange={(e) => setDebtTitle(e.target.value)}
                className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-400">
                  Valor total (R$) *
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={debtAmountText}
                  onChange={(e) => setDebtAmountText(e.target.value)}
                  className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-400">
                  Até quando pagar *
                </label>
                <input
                  type="date"
                  value={debtDueDate}
                  onChange={(e) => setDebtDueDate(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-2xl liquid-glass-input text-sm text-white"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-zinc-400">
                Parcelamento (opcional)
              </label>
              <select
                value={debtInstallments}
                onChange={(e) => setDebtInstallments(Number(e.target.value) || 1)}
                className="w-full h-11 px-3.5 rounded-2xl liquid-glass-input text-sm text-white bg-zinc-900"
              >
                <option value={1}>À vista (1x)</option>
                {[2, 3, 4, 5, 6, 8, 10, 12, 18, 24].map((n) => (
                  <option key={n} value={n}>
                    Parcelado em {n}x
                  </option>
                ))}
              </select>
              {debtInstallments > 1 && parsedDebtAmount > 0 && (
                <p className="text-[11px] text-amber-300/90 pt-0.5">
                  {debtInstallments}x de R$ {formatCurrency(parsedDebtAmount / debtInstallments)} •
                  1ª vence em {formatDayMonthNumeric(debtDueDate)}
                </p>
              )}
            </div>

            <input
              type="text"
              placeholder="Observação (opcional)"
              value={debtNotes}
              onChange={(e) => setDebtNotes(e.target.value)}
              className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
            />
          </div>

          <p className="text-[11px] text-zinc-500">
            Apenas controle pessoal — não altera o saldo das suas contas bancárias.
          </p>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsAddDebtOpen(false)}
              className="px-4 h-11 rounded-full liquid-glass-btn text-xs font-semibold text-zinc-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSavingDebt || !debtPersonId || !debtTitle.trim() || parsedDebtAmount <= 0}
              className="px-5 h-11 rounded-full bg-amber-400 hover:bg-amber-300 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSavingDebt && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Salvar dívida
            </button>
          </div>
        </form>
      </BottomSheetModal>

      {/* Modal de Cobrança Pix BR Code em 1 toque (somente fatura atual + vencidas) */}
      <BottomSheetModal
        isOpen={Boolean(chargingEntry)}
        onClose={() => {
          setChargingPersonId(null);
          setCopiedBrCode(false);
        }}
        ariaLabel="Cobrar fatura via Pix"
        headerLeft={
          <div className="flex items-center gap-2 text-sm font-bold text-white min-w-0">
            <QrCode className="w-4 h-4 text-[#ccff00] shrink-0" />
            <span className="truncate">
              Cobrar {chargingEntry?.person.name ?? ""} via Pix
            </span>
          </div>
        }
      >
        {chargingEntry && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl liquid-glass-surface-subtle flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">
                  Valor da fatura atual
                </p>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {chargingEntry.pendingCount}{" "}
                  {chargingEntry.pendingCount === 1
                    ? "parcela/item na fatura"
                    : "parcelas/itens na fatura"}
                  {chargingEntry.pixReceivedAbatement > 0
                    ? ` (abatido R$ ${formatCurrency(chargingEntry.pixReceivedAbatement)} via Pix)`
                    : ""}
                </p>
                {chargingEntry.receivableFuture > 0 && (
                  <p className="text-[10px] text-zinc-500 mt-0.5">
                    Parcelas futuras (R$ {formatCurrency(chargingEntry.receivableFuture)}) não estão incluídas nesta cobrança.
                  </p>
                )}
              </div>
              <span
                className={`text-xl font-black text-[#ccff00] tracking-tight shrink-0 tabular-nums ${
                  isPrivacyHidden ? "balance-blur" : ""
                }`}
              >
                R$ {formatCurrency(chargingEntry.receivableRemainingAfterPix)}
              </span>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="receiver-pix-key"
                className="block text-xs font-semibold text-zinc-300"
              >
                Sua chave Pix recebedora
              </label>
              <input
                id="receiver-pix-key"
                type="text"
                value={receiverPixKey}
                onChange={(e) => handleReceiverPixChange(e.target.value)}
                placeholder="CPF, e-mail, celular ou chave aleatória"
                className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-sm text-white placeholder:text-zinc-500"
              />
              <p className="text-[11px] text-zinc-500">
                Salva automaticamente como sua chave padrão neste dispositivo.
              </p>
            </div>

            {generatedPixBrCode ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-300">
                    Pix Copia e Cola (EMVCo)
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#ccff00]/15 text-[#ccff00] border border-[#ccff00]/25">
                    Valor travado
                  </span>
                </div>
                <div className="p-3 rounded-2xl liquid-glass-surface-subtle max-h-28 overflow-y-auto">
                  <p className="text-[11px] font-mono text-zinc-300 break-all select-all leading-relaxed">
                    {generatedPixBrCode}
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl liquid-glass-surface-subtle text-xs text-zinc-400 text-center">
                Informe sua chave Pix recebedora acima para gerar o BR Code de cobrança.
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={!generatedPixBrCode}
                onClick={handleCopyBrCode}
                className="flex-1 h-11 px-4 rounded-full liquid-glass-btn-accent text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
                className="flex-1 h-11 px-4 rounded-full liquid-glass-btn text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <MessageCircle className="w-4 h-4 text-emerald-400" />
                Enviar no WhatsApp
              </button>
            </div>
          </div>
        )}
      </BottomSheetModal>
    </OverlayScreenShell>
  );
}
