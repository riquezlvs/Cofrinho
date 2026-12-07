"use client";

import React, { useState } from "react";
import { Plus, X, Loader2 } from "lucide-react";
import { AccountSummary, Transaction } from "@/types/finance";
import { AccountLogo, formatAccountCurrency } from "@/components/finance/AccountsOverviewCard";
import { TransactionIcon } from "@/components/finance/TransactionIcon";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";
import { addAccountAction, deleteAccountAction } from "@/app/actions/accounts";
import { ConnectBankButton } from "@/components/finance/ConnectBankButton";

interface AccountsDetailsScreenProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: AccountSummary[];
  totalBalance: number;
  recentTransactions: Transaction[];
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  onViewAllTransactions: () => void;
  onSelectTransaction?: (txId: string) => void;
  onAccountAdded?: (newAccount: AccountSummary) => void;
  onAccountDeleted?: (accountId: string) => void;
}

const ACCOUNT_TYPES: {
  value: AccountSummary["type"];
  label: string;
}[] = [
  { value: "checking", label: "Conta Corrente" },
  { value: "savings", label: "Poupança" },
  { value: "cash", label: "Carteira / Dinheiro" },
  { value: "vr", label: "Vale Refeição (VR)" },
  { value: "va", label: "Vale Alimentação (VA)" },
];

export function AccountsDetailsScreen({
  isOpen,
  onClose,
  accounts,
  totalBalance,
  recentTransactions,
  isPrivacyHidden,
  onTogglePrivacy,
  onViewAllTransactions,
  onSelectTransaction,
  onAccountAdded,
  onAccountDeleted,
}: AccountsDetailsScreenProps) {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<AccountSummary["type"]>("checking");
  const [balanceInput, setBalanceInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingAccountId, setDeletingAccountId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  // Prioriza transações vinculadas a contas; caso contrário exibe as últimas transações do banco
  const accountLinkedTxs = recentTransactions.filter((t) => Boolean(t.accountId));
  const displayedTransactions = (
    accountLinkedTxs.length > 0 ? accountLinkedTxs : recentTransactions
  ).slice(0, 5);

  const hasPositiveBalances = accounts.some((a) => a.amount > 0);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg("Informe o nome da conta.");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    const parsedBalance = parseFloat(balanceInput.replace(",", ".")) || 0;

    const result = await addAccountAction({
      name: name.trim(),
      type: accountType,
      balance: parsedBalance,
    });

    setIsSubmitting(false);

    if (!result.success || !result.data) {
      setErrorMsg(result.error || "Não foi possível adicionar a conta.");
      return;
    }

    onAccountAdded?.(result.data);
    setName("");
    setBalanceInput("");
    setAccountType("checking");
    setIsAddModalOpen(false);
  };

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Detalhes de saldos em contas"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      ambientVariant="aurora"
    >
          {/* Conteúdo rolável */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 pb-10 flex flex-col gap-5">
            {/* Cabeçalho de Saldo */}
            <section className="pt-1 flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-sm font-normal text-zinc-400">
                  {accounts.length === 0
                    ? "Saldo em contas"
                    : `Saldo em ${accounts.length} ${
                        accounts.length === 1 ? "conta" : "contas"
                      }`}
                </span>
                <h1
                  className={`text-[36px] leading-tight font-extrabold tracking-tight text-white ${
                    isPrivacyHidden ? "balance-blur" : ""
                  }`}
                >
                  {formatAccountCurrency(totalBalance)}
                </h1>
              </div>

              {/* Barra horizontal de proporção */}
              <div className="w-full h-2 rounded-full bg-white/[0.1] overflow-hidden flex gap-0.5">
                {hasPositiveBalances &&
                  accounts
                    .filter((a) => a.amount > 0 && a.percentage > 0)
                    .map((acc, i) => {
                      let barColor = "bg-zinc-300";
                      if (acc.logoType === "santander") barColor = "bg-[#ec0000]";
                      else if (acc.logoType === "nubank") barColor = "bg-[#820AD1]";
                      else if (acc.logoType === "vr") barColor = "bg-emerald-500";
                      else if (i === 1) barColor = "bg-emerald-400";

                      return (
                        <div
                          key={acc.id}
                          style={{ width: `${Math.max(4, acc.percentage)}%` }}
                          className={`h-full ${barColor} rounded-full transition-all duration-500`}
                          title={`${acc.name}: ${acc.percentage}%`}
                        />
                      );
                    })}
              </div>
            </section>

            {/* Lista de Contas */}
            <section className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-1">
              {accounts.length > 0 ? (
                accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex items-center justify-between py-2.5 px-2 rounded-2xl hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <AccountLogo
                        name={acc.name}
                        logoType={acc.logoType}
                        size={42}
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="text-[15px] font-bold text-white truncate">
                          {acc.name}
                        </span>
                        <span className="text-xs font-medium text-zinc-400">
                          {acc.percentage}%
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`text-[15px] font-semibold text-white ${
                          isPrivacyHidden ? "balance-blur" : ""
                        }`}
                      >
                        {formatAccountCurrency(acc.amount)}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remover conta ${acc.name}`}
                        disabled={deletingAccountId === acc.id}
                        onClick={async () => {
                          if (!window.confirm(`Deseja remover a conta "${acc.name}"?`)) {
                            return;
                          }
                          setDeletingAccountId(acc.id);
                          try {
                            const res = await deleteAccountAction(acc.id);
                            if (res.success) {
                              onAccountDeleted?.(acc.id);
                            }
                          } finally {
                            setDeletingAccountId(null);
                          }
                        }}
                        className="p-1.5 rounded-full text-zinc-400 hover:text-red-400 hover:bg-white/[0.08] transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {deletingAccountId === acc.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <X className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-6 text-center text-sm text-zinc-500">
                  Nenhuma conta conectada ainda.
                </div>
              )}
            </section>

            {/* Botão Adicionar Conta */}
            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="w-full py-3.5 rounded-full liquid-glass-btn text-sm font-semibold text-white cursor-pointer"
            >
              Adicionar conta
            </button>

            {/* Open Finance */}
            <ConnectBankButton />

            {/* Seção Últimos lançamentos */}
            <section className="rounded-[28px] liquid-glass-card p-4 flex flex-col gap-3">
              <h2 className="text-sm font-medium text-zinc-400">
                Últimos lançamentos
              </h2>

              {displayedTransactions.length > 0 ? (
                <div className="flex flex-col gap-1">
                  {displayedTransactions.map((tx) => {
                    const isExpense = tx.type === "expense";
                    const formattedSubtitle = [
                      tx.formattedDate,
                      tx.categoryName,
                    ]
                      .filter(Boolean)
                      .join(" • ");

                    return (
                      <div
                        key={tx.id}
                        onClick={() => onSelectTransaction?.(tx.id)}
                        role={onSelectTransaction ? "button" : undefined}
                        tabIndex={onSelectTransaction ? 0 : undefined}
                        onKeyDown={(e) => {
                          if (onSelectTransaction && (e.key === "Enter" || e.key === " ")) {
                            e.preventDefault();
                            onSelectTransaction(tx.id);
                          }
                        }}
                        className={`flex items-center justify-between py-2.5 px-2 -mx-2 rounded-2xl gap-3 transition-colors ${
                          onSelectTransaction
                            ? "hover:bg-white/[0.05] cursor-pointer active:scale-[0.99]"
                            : ""
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <TransactionIcon
                            title={tx.title}
                            categoryIcon={tx.categoryIcon}
                            domain={tx.domain}
                            type={tx.type}
                            size={42}
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="text-[15px] font-bold text-white truncate">
                              {tx.title}
                            </span>
                            <span className="text-xs text-zinc-400 truncate">
                              {formattedSubtitle || tx.description}
                            </span>
                          </div>
                        </div>

                        <span
                          className={`text-[15px] font-semibold shrink-0 ${
                            isExpense ? "text-rose-500" : "text-emerald-400"
                          } ${isPrivacyHidden ? "balance-blur" : ""}`}
                        >
                          {isExpense
                            ? `-${formatAccountCurrency(Math.abs(tx.amount))}`
                            : formatAccountCurrency(Math.abs(tx.amount))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-4 text-center text-sm text-zinc-500">
                  Nenhum lançamento encontrado.
                </div>
              )}

              {/* Botão Ver lançamentos */}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewAllTransactions();
                }}
                className="w-full mt-1 py-3.5 rounded-full liquid-glass-btn text-sm font-semibold text-white cursor-pointer"
              >
                Ver lançamentos
              </button>
            </section>
          </div>

          {/* Modal para Adicionar Conta */}
          <BottomSheetModal
            isOpen={isAddModalOpen}
            onClose={() => setIsAddModalOpen(false)}
            ariaLabel="Adicionar conta"
            headerLeft={
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#ccff00]" />
                Adicionar conta
              </h3>
            }
          >
            <form onSubmit={handleCreateAccount} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-zinc-400">
                  Nome da conta ou banco
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Nubank, Santander, Carteira"
                  className="w-full rounded-2xl liquid-glass-input px-4 py-3 text-sm text-white placeholder:text-zinc-500"
                  autoFocus
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-zinc-400">
                  Tipo de conta
                </label>
                <div className="flex flex-wrap gap-2">
                  {ACCOUNT_TYPES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setAccountType(t.value)}
                      className={`px-3.5 py-2 rounded-full text-xs font-medium transition-all cursor-pointer ${
                        accountType === t.value
                          ? "liquid-glass-pill active"
                          : "liquid-glass-pill text-zinc-300 hover:text-white"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-zinc-400">
                  Saldo atual (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={balanceInput}
                  onChange={(e) => setBalanceInput(e.target.value)}
                  placeholder="0,00"
                  className="w-full rounded-2xl liquid-glass-input px-4 py-3 text-sm text-white placeholder:text-zinc-500"
                />
              </div>

              {errorMsg && (
                <p className="text-xs text-rose-400 font-medium">{errorMsg}</p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-1 py-3.5 rounded-full liquid-glass-btn-accent text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  "Salvar conta"
                )}
              </button>
            </form>
          </BottomSheetModal>
    </OverlayScreenShell>
  );
}
