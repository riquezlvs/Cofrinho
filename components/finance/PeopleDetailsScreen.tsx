"use client";

import React, { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Loader2,
  MessageCircle,
  Plus,
  QrCode,
  Search,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { ExtratoTransaction, Person } from "@/types/finance";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  createPersonAction,
  deletePersonAction,
  settlePersonSplitsAction,
} from "@/app/actions/transactions";
import {
  computePeopleDebtSummary,
  getPersonAvatarColor,
  getPersonInitials,
  PersonDebtSummary,
} from "@/lib/peopleSummary";
import { buildWhatsAppChargeUrl, generatePixBrCode } from "@/lib/pixBrCode";

const RECEIVER_PIX_STORAGE_KEY = "cofrinho_receiver_pix_key";

export interface PeopleDetailsScreenProps {
  isOpen: boolean;
  onClose: () => void;
  people: Person[];
  allTransactions?: ExtratoTransaction[];
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  onSelectTransaction?: (txId: string) => void;
  onPersonAdded?: (person: Person) => void;
  onPersonDeleted?: (personId: string) => void;
  onSplitsSettled?: (personId: string, transactionId?: string) => void;
}

type PeopleFilter = "all" | "owing" | "settled";

function formatCurrency(val: number): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Tela de detalhes para cadastro de pessoas e acompanhamento de dívidas (rateios). */
export function PeopleDetailsScreen({
  isOpen,
  onClose,
  people,
  allTransactions = [],
  isPrivacyHidden,
  onTogglePrivacy,
  onSelectTransaction,
  onPersonAdded,
  onPersonDeleted,
  onSplitsSettled,
}: PeopleDetailsScreenProps) {
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedPersonId, setExpandedPersonId] = useState<string | null>(null);
  const [copiedPersonId, setCopiedPersonId] = useState<string | null>(null);
  const [settlingKey, setSettlingKey] = useState<string | null>(null);
  const [confirmDeletePersonId, setConfirmDeletePersonId] = useState<string | null>(null);
  const [deletingPersonId, setDeletingPersonId] = useState<string | null>(null);

  // Estado do formulário de cadastro de pessoa
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPixKey, setNewPixKey] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [isSavingPerson, setIsSavingPerson] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Estado do modal de cobrança via Pix BR Code
  const [chargingPersonId, setChargingPersonId] = useState<string | null>(null);
  const [receiverPixKey, setReceiverPixKey] = useState("");
  const [copiedBrCode, setCopiedBrCode] = useState(false);

  const { summaries, totalOwed, debtorsCount } = useMemo(
    () => computePeopleDebtSummary(people, allTransactions),
    [people, allTransactions]
  );

  const filteredSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summaries.filter((item) => {
      if (filter === "owing" && item.totalOwed <= 0) return false;
      if (filter === "settled" && item.totalOwed > 0) return false;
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
    if (!chargingEntry || !cleanKey || chargingEntry.totalOwed <= 0) return "";
    try {
      const cleanTxId = `COF${chargingEntry.person.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}`;
      return generatePixBrCode({
        pixKey: cleanKey,
        merchantName: "Cofrinho",
        merchantCity: "SAO PAULO",
        amount: chargingEntry.totalOwed,
        txId: cleanTxId,
        description: `Rateio ${chargingEntry.person.name}`,
      });
    } catch {
      return "";
    }
  }, [chargingEntry, receiverPixKey]);

  const whatsAppChargeUrl = useMemo(() => {
    if (!chargingEntry || !generatedPixBrCode) return "";
    return buildWhatsAppChargeUrl({
      personName: chargingEntry.person.name,
      amount: chargingEntry.totalOwed,
      splits: chargingEntry.splits,
      pixBrCode: generatedPixBrCode,
    });
  }, [chargingEntry, generatedPixBrCode]);

  if (!isOpen) return null;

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

  const handleCreatePerson = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setErrorMsg("Informe o nome da pessoa.");
      return;
    }

    setIsSavingPerson(true);
    setErrorMsg(null);
    try {
      const res = await createPersonAction({
        name: trimmedName,
        pixKey: newPixKey.trim() || undefined,
        phone: newPhone.trim() || undefined,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error || "Não foi possível cadastrar a pessoa.");
        return;
      }

      onPersonAdded?.(res.data);
      setNewName("");
      setNewPixKey("");
      setNewPhone("");
      setIsAddOpen(false);
    } catch (err) {
      console.error("Erro ao cadastrar pessoa:", err);
      setErrorMsg("Erro inesperado ao cadastrar pessoa.");
    } finally {
      setIsSavingPerson(false);
    }
  };

  const handleSettle = async (
    personId: string,
    transactionId?: string,
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    const key = transactionId ? `${personId}:${transactionId}` : personId;
    setSettlingKey(key);
    setErrorMsg(null);

    try {
      const res = await settlePersonSplitsAction(personId, transactionId);
      if (!res.success) {
        setErrorMsg(res.error || "Não foi possível dar baixa no rateio.");
        return;
      }
      onSplitsSettled?.(personId, transactionId);
    } catch (err) {
      console.error("Erro ao quitar rateio:", err);
      setErrorMsg("Erro inesperado ao quitar rateio.");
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

  const renderPersonCard = (entry: PersonDebtSummary) => {
    const { person, totalOwed: owed, totalPaid, pendingCount, splits } = entry;
    const isExpanded = expandedPersonId === person.id;
    const avatarBg = getPersonAvatarColor(person.name);
    const initials = getPersonInitials(person.name);
    const isOwing = owed > 0;
    const isSettlingAll = settlingKey === person.id;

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
              <span className="text-sm font-bold text-white truncate">
                {person.name}
              </span>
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
            <div className="text-right">
              {isOwing ? (
                <>
                  <span
                    className={`block text-sm font-extrabold text-[#ccff00] tracking-tight ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R$ {formatCurrency(owed)}
                  </span>
                  <span className="block text-[10px] text-zinc-400 font-medium">
                    {pendingCount}{" "}
                    {pendingCount === 1 ? "pendência" : "pendências"}
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                  Quitado
                </span>
              )}
            </div>

            <ChevronDown
              className={`w-4 h-4 text-zinc-400 transition-transform duration-200 ${
                isExpanded ? "rotate-180 text-white" : ""
              }`}
            />
          </div>
        </div>

        {isOwing && (
          <div className="px-4 pb-3.5 pt-0 flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => handleOpenPixCharge(person.id, e)}
              className="flex-1 h-9 px-3.5 rounded-full liquid-glass-btn text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-[#ccff00]" />
              Cobrar via Pix
            </button>
          </div>
        )}

        {isExpanded && (
          <div className="px-4 pb-4 pt-2 border-t border-white/[0.06] bg-black/25 space-y-3">
            {splits.length === 0 ? (
              <p className="text-xs text-zinc-500 py-2 text-center">
                Nenhum rateio registrado com {person.name} ainda.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  {splits.map((sp) => {
                    const itemKey = `${person.id}:${sp.transactionId}`;
                    const isSettlingItem = settlingKey === itemKey;
                    return (
                      <div
                        key={sp.transactionId}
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
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">
                            {sp.title}
                          </p>
                          <p className="text-[10px] text-zinc-400">
                            {sp.formattedDate} •{" "}
                            {sp.isPaid ? "Quitado" : "Pendente"}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-xs font-bold ${
                              sp.isPaid ? "text-zinc-500 line-through" : "text-white"
                            } ${isPrivacyHidden ? "balance-blur" : ""}`}
                          >
                            R$ {formatCurrency(sp.amountOwed)}
                          </span>

                          {!sp.isPaid && (
                            <button
                              type="button"
                              disabled={isSettlingItem || isSettlingAll}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSettle(person.id, sp.transactionId, e);
                              }}
                              className="px-2.5 py-1 rounded-full bg-[#ccff00]/15 hover:bg-[#ccff00]/25 text-[#ccff00] border border-[#ccff00]/30 text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isSettlingItem ? "..." : "Quitar"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-zinc-500">
                    Já quitado: R$ {formatCurrency(totalPaid)}
                  </span>

                  {isOwing && (
                    <button
                      type="button"
                      disabled={isSettlingAll}
                      onClick={(e) => handleSettle(person.id, undefined, e)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full liquid-glass-btn-accent text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {isSettlingAll ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      Quitar tudo
                    </button>
                  )}
                </div>
              </>
            )}

            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-end gap-2">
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
        )}
      </div>
    );
  };

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Pessoas e rateios"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="aurora"
      rightSlot={
        <button
          type="button"
          onClick={() => {
            setIsAddOpen(true);
            setErrorMsg(null);
          }}
          className="h-11 px-4 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nova pessoa
        </button>
      }
    >
          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-8 space-y-5">
            {/* Hero Summary */}
            <div className="pt-1 space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Pessoas & Rateios
              </span>
              <div className="flex items-baseline justify-between gap-2">
                <h2
                  className={`text-3xl font-black tracking-tight text-white ${
                    isPrivacyHidden ? "balance-blur" : ""
                  }`}
                >
                  R$ {formatCurrency(totalOwed)}
                </h2>
                <span className="text-xs font-medium text-zinc-400">
                  a receber
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                {people.length}{" "}
                {people.length === 1 ? "pessoa cadastrada" : "pessoas cadastradas"}{" "}
                •{" "}
                {debtorsCount > 0
                  ? `${debtorsCount} devendo`
                  : "tudo quitado"}
              </p>
            </div>

            {errorMsg && (
              <div className="px-4 py-3 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            {/* Filtros e Busca */}
            <div className="space-y-3">
              <SegmentedControl
                size="sm"
                options={[
                  { value: "all", label: `Todos (${summaries.length})` },
                  { value: "owing", label: `Devendo (${debtorsCount})` },
                  {
                    value: "settled",
                    label: `Quitados (${summaries.length - debtorsCount})`,
                  },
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
                <p className="text-xs text-zinc-400 max-w-[240px]">
                  {people.length === 0
                    ? "Cadastre amigos ou familiares para dividir despesas e acompanhar quem está devendo."
                    : "Tente ajustar o filtro ou a busca."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredSummaries.map(renderPersonCard)}
              </div>
            )}
          </div>

          {/* Modal de Cadastro de Pessoa */}
          <BottomSheetModal
            isOpen={isAddOpen}
            onClose={() => setIsAddOpen(false)}
            ariaLabel="Cadastrar nova pessoa"
            headerLeft={
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <UserPlus className="w-4 h-4 text-[#ccff00]" />
                <span>Cadastrar nova pessoa</span>
              </div>
            }
          >
            <form onSubmit={handleCreatePerson} className="space-y-3.5">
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
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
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
                  Salvar pessoa
                </button>
              </div>
            </form>
          </BottomSheetModal>

          {/* Modal de Cobrança Pix BR Code em 1 toque */}
          <BottomSheetModal
            isOpen={Boolean(chargingEntry)}
            onClose={() => {
              setChargingPersonId(null);
              setCopiedBrCode(false);
            }}
            ariaLabel="Cobrar via Pix"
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
                      Valor exato devido
                    </p>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {chargingEntry.pendingCount}{" "}
                      {chargingEntry.pendingCount === 1
                        ? "item pendente"
                        : "itens pendentes"}
                    </p>
                  </div>
                  <span
                    className={`text-xl font-black text-[#ccff00] tracking-tight shrink-0 ${
                      isPrivacyHidden ? "balance-blur" : ""
                    }`}
                  >
                    R$ {formatCurrency(chargingEntry.totalOwed)}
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
