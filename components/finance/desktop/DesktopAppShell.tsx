"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AccountSummary,
  CreditCardSummary,
  DashboardData,
  ExpectedIncome,
  ExtratoData,
  Person,
  PersonDebt,
  SubscriptionItem,
  SubscriptionSummary,
} from "@/types/finance";
import { sortCardsWithDefaultFirst } from "@/lib/cards";
import {
  computeEffectiveMonthlyIncome,
  getExpectedIncomeForMonth,
} from "@/lib/expectedIncomes";
import { computePredictiveAlerts } from "@/lib/wrappedAndAlerts";
import { buildExtratoCsv, DesktopPeriodKey } from "@/lib/desktopAnalytics";
import { useDesktopShortcuts } from "@/hooks/useDesktopShortcuts";
import { AiChatDrawer } from "@/components/finance/AiChatDrawer";
import { AccountsDetailsScreen } from "@/components/finance/AccountsDetailsScreen";
import { CardsTabClient } from "@/components/finance/CardsTabClient";
import { InvestmentsTabClient } from "@/components/finance/InvestmentsTabClient";
import { TimeMachineScreen } from "@/components/finance/TimeMachineScreen";
import { SubscriptionsDetailsScreen } from "@/components/finance/SubscriptionsDetailsScreen";
import { PeopleDetailsScreen } from "@/components/finance/PeopleDetailsScreen";
import { EventsModeScreen } from "@/components/finance/EventsModeScreen";
import { CofrinhoWrappedScreen } from "@/components/finance/CofrinhoWrappedScreen";
import { PredictiveAlertsCenter } from "@/components/finance/PredictiveAlertsCenter";
import { SettingsSecurityScreen } from "@/components/finance/SettingsSecurityScreen";
import { ExtratoClient } from "@/components/finance/ExtratoClient";
import { DesktopSidebar } from "./DesktopSidebar";
import { DesktopTopbar } from "./DesktopTopbar";
import { DesktopCommandPalette } from "./DesktopCommandPalette";
import { DesktopOverviewView } from "./DesktopOverviewView";
import {
  DesktopExtratoFilterPreset,
  DesktopExtratoView,
} from "./DesktopExtratoView";
import { DesktopFluxoView } from "./DesktopFluxoView";
import { DESKTOP_SHORTCUT_ORDER, DesktopNavSection } from "./types";

const SIDEBAR_STORAGE_KEY = "cofrinho_desktop_sidebar_collapsed";

export interface DesktopAppShellProps {
  initialTab: "home" | "extrato" | "fluxo";
  initialDashboardData: DashboardData;
  initialExtratoData: ExtratoData;
  isPrivacyHidden: boolean;
  onTogglePrivacy: () => void;
  isAiChatOpen: boolean;
  onSetAiChatOpen: (open: boolean) => void;
  initialChatPrompt?: string;
  onClearChatPrompt: () => void;
  isSettingsOpen: boolean;
  onSetSettingsOpen: (open: boolean) => void;
  customAvatarUrl?: string | null;
  onAvatarUpdated: (nextUrl: string | null) => void;
}

export function DesktopAppShell({
  initialTab,
  initialDashboardData,
  initialExtratoData,
  isPrivacyHidden,
  onTogglePrivacy,
  isAiChatOpen,
  onSetAiChatOpen,
  initialChatPrompt,
  onClearChatPrompt,
  isSettingsOpen,
  onSetSettingsOpen,
  customAvatarUrl,
  onAvatarUpdated,
}: DesktopAppShellProps) {
  const router = useRouter();

  const [activeSection, setActiveSection] = useState<DesktopNavSection>(() =>
    isSettingsOpen
      ? "configuracoes"
      : initialTab === "extrato"
      ? "extrato"
      : initialTab === "fluxo"
      ? "fluxo"
      : "overview"
  );
  const [period, setPeriod] = useState<DesktopPeriodKey>("month");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved !== null) return saved === "true";
    // Em tablets (768px..1023px) inicia colapsada; em desktop (>= 1024px) expandida
    return window.innerWidth < 1024;
  });
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);

  // Estado sincronizado com dados iniciais
  const [prevInitialCards, setPrevInitialCards] = useState(initialDashboardData.creditCards);
  const [cards, setCards] = useState<CreditCardSummary[]>(() =>
    sortCardsWithDefaultFirst(initialDashboardData.creditCards || [])
  );
  if (initialDashboardData.creditCards !== prevInitialCards) {
    setPrevInitialCards(initialDashboardData.creditCards);
    setCards(sortCardsWithDefaultFirst(initialDashboardData.creditCards || []));
  }

  const [prevInitialIncomes, setPrevInitialIncomes] = useState(
    initialDashboardData.expectedIncomes
  );
  const [expectedIncomes, setExpectedIncomes] = useState<ExpectedIncome[]>(
    initialDashboardData.expectedIncomes || []
  );
  if (initialDashboardData.expectedIncomes !== prevInitialIncomes) {
    setPrevInitialIncomes(initialDashboardData.expectedIncomes);
    setExpectedIncomes(initialDashboardData.expectedIncomes || []);
  }

  const [extraAccounts, setExtraAccounts] = useState<AccountSummary[]>([]);
  const [subscriptionsState, setSubscriptionsState] = useState<SubscriptionSummary>(
    initialDashboardData.subscriptions
  );
  const [extraPeople, setExtraPeople] = useState<Person[]>([]);
  const [updatedPeopleById, setUpdatedPeopleById] = useState<Record<string, Person>>({});
  const [deletedPersonIds, setDeletedPersonIds] = useState<Set<string>>(() => new Set());
  const [settledSplitKeys, setSettledSplitKeys] = useState<Set<string>>(() => new Set());
  const [extraPersonDebts, setExtraPersonDebts] = useState<PersonDebt[]>([]);
  const [settledDebtIds, setSettledDebtIds] = useState<Set<string>>(() => new Set());
  const [deletedDebtIds, setDeletedDebtIds] = useState<Set<string>>(() => new Set());

  // Extrato split-view & modal headless triggers
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [extratoFilterPreset, setExtratoFilterPreset] =
    useState<DesktopExtratoFilterPreset | null>(null);
  const [newTxRequestNonce, setNewTxRequestNonce] = useState<number | null>(null);
  const [fullEditorRequest, setFullEditorRequest] = useState<{
    txId: string;
    nonce: number;
  } | null>(null);

  const handleToggleSidebar = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleSelectSection = useCallback(
    (section: DesktopNavSection) => {
      setActiveSection(section);
      onSetSettingsOpen(section === "configuracoes");
      const targetPath =
        section === "extrato" ? "/extrato" : section === "fluxo" ? "/fluxo" : "/";
      if (typeof window !== "undefined" && window.location.pathname !== targetPath) {
        window.history.pushState({ section }, "", targetPath);
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [onSetSettingsOpen]
  );

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      if (path.includes("fluxo")) setActiveSection("fluxo");
      else if (path.includes("extrato") || path.includes("atividades"))
        setActiveSection("extrato");
      else setActiveSection("overview");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Agregações compartilhadas
  const accounts = useMemo(() => {
    const merged = [
      ...(initialDashboardData.accounts || []),
      ...extraAccounts.filter(
        (extra) => !(initialDashboardData.accounts || []).some((a) => a.id === extra.id)
      ),
    ];
    const totalAbs = merged.reduce((s, a) => s + Math.abs(Number(a.amount || 0)), 0);
    return merged.map((a) => ({
      ...a,
      percentage:
        totalAbs > 0 ? Math.round((Math.abs(Number(a.amount || 0)) / totalAbs) * 100) : 0,
    }));
  }, [initialDashboardData.accounts, extraAccounts]);

  const totalAccountsBalance = useMemo(
    () => accounts.reduce((sum, a) => sum + Number(a.amount || 0), 0),
    [accounts]
  );

  const peopleList: Person[] = useMemo(() => {
    const init = initialExtratoData.people || [];
    return [
      ...init,
      ...extraPeople.filter((extra) => !init.some((p) => p.id === extra.id)),
    ]
      .filter((p) => !deletedPersonIds.has(p.id))
      .map((p) => updatedPeopleById[p.id] ?? p);
  }, [initialExtratoData.people, extraPeople, deletedPersonIds, updatedPeopleById]);

  const transactionsWithSettledSplits = useMemo(
    () =>
      (initialExtratoData.transactions || []).map((tx) => {
        if (
          !tx.splits ||
          tx.splits.length === 0 ||
          (settledSplitKeys.size === 0 && deletedPersonIds.size === 0)
        ) {
          return tx;
        }
        return {
          ...tx,
          splits: tx.splits
            .filter((sp) => !deletedPersonIds.has(sp.personId))
            .map((sp) => {
              const isLocallySettled =
                settledSplitKeys.has(`${sp.personId}:ALL`) ||
                settledSplitKeys.has(`${sp.personId}:${tx.id}`);
              return isLocallySettled ? { ...sp, isPaid: true } : sp;
            }),
        };
      }),
    [initialExtratoData.transactions, settledSplitKeys, deletedPersonIds]
  );

  const personDebtsList: PersonDebt[] = useMemo(() => {
    const init = initialExtratoData.personDebts || [];
    const merged = [
      ...init,
      ...extraPersonDebts.filter((d) => !init.some((i) => i.id === d.id)),
    ];
    return merged
      .filter((d) => !deletedDebtIds.has(d.id) && !deletedPersonIds.has(d.personId))
      .map((d) => (settledDebtIds.has(d.id) ? { ...d, isPaid: true } : d));
  }, [
    initialExtratoData.personDebts,
    extraPersonDebts,
    deletedDebtIds,
    deletedPersonIds,
    settledDebtIds,
  ]);

  const effectiveCashFlow = useMemo(() => {
    const now = new Date();
    const currKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const expectedTotal = getExpectedIncomeForMonth(expectedIncomes, currKey).total;
    const realizedIncome = Number(initialDashboardData.cashFlow?.income || 0);
    const { pendingExpected } = computeEffectiveMonthlyIncome(realizedIncome, expectedTotal);
    return {
      ...initialDashboardData.cashFlow,
      expectedIncome: expectedTotal,
      pendingExpectedIncome: pendingExpected,
    };
  }, [initialDashboardData.cashFlow, expectedIncomes]);

  const effectiveDashboardData = useMemo<DashboardData>(
    () => ({
      ...initialDashboardData,
      accounts,
      totalAccountsBalance,
      creditCards: cards,
      expectedIncomes,
      expectedMonthlyIncome: effectiveCashFlow.expectedIncome,
      cashFlow: effectiveCashFlow,
      subscriptions: subscriptionsState,
    }),
    [
      initialDashboardData,
      accounts,
      totalAccountsBalance,
      cards,
      expectedIncomes,
      effectiveCashFlow,
      subscriptionsState,
    ]
  );

  const predictiveAlerts = useMemo(
    () =>
      computePredictiveAlerts(
        effectiveDashboardData,
        transactionsWithSettledSplits,
        peopleList,
        new Date(),
        personDebtsList
      ),
    [effectiveDashboardData, transactionsWithSettledSplits, peopleList, personDebtsList]
  );

  const handleOpenTransactionInExtrato = useCallback(
    (txId: string) => {
      setSelectedTxId(txId);
      handleSelectSection("extrato");
    },
    [handleSelectSection]
  );

  const handleOpenExtratoFiltered = useCallback(
    (options: { categoryName?: string; cardId?: string; period?: "invoice" }) => {
      setExtratoFilterPreset({
        categoryName: options.categoryName,
        cardId: options.cardId,
        period: options.period || (options.cardId ? "invoice" : "all"),
        nonce: Date.now(),
      });
      handleSelectSection("extrato");
    },
    [handleSelectSection]
  );

  const handleExportAllCsv = useCallback(() => {
    const csv = buildExtratoCsv(
      transactionsWithSettledSplits.filter((t) => !t.isHidden)
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `cofrinho-extrato-completo-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [transactionsWithSettledSplits]);

  // Atalhos globais de PC
  useDesktopShortcuts({
    enabled: true,
    onToggleCommandPalette: () => setIsCommandPaletteOpen((prev) => !prev),
    onNewTransaction: () => setNewTxRequestNonce(Date.now()),
    onTogglePrivacy,
    onToggleAiPanel: () => onSetAiChatOpen(!isAiChatOpen),
    onNavigateIndex: (index) => {
      const target = DESKTOP_SHORTCUT_ORDER[index];
      if (target) handleSelectSection(target);
    },
    onEscape: () => {
      if (isCommandPaletteOpen) setIsCommandPaletteOpen(false);
    },
  });

  const userName = initialDashboardData.userName || "Usuário";

  return (
    <div
      className="w-full min-h-screen bg-[#050508] text-white flex relative selection:bg-lime-400 selection:text-black"
      data-purpose="cofrinho-desktop-shell"
    >
      {/* Ambient subtle OLED aurora background */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-40 left-[12%] w-[520px] h-[520px] bg-gradient-to-br from-indigo-600/20 via-purple-700/12 to-transparent rounded-full blur-[120px]" />
        <div className="absolute -top-32 right-[8%] w-[460px] h-[460px] bg-gradient-to-bl from-lime-400/10 via-emerald-500/8 to-transparent rounded-full blur-[120px]" />
        <div className="absolute bottom-0 left-[35%] w-[560px] h-[320px] bg-gradient-to-t from-purple-900/15 via-cyan-900/10 to-transparent rounded-full blur-[120px]" />
      </div>

      {/* Left Sidebar */}
      <DesktopSidebar
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        userName={userName}
        userAvatarUrl={customAvatarUrl}
        alertsCount={predictiveAlerts.length}
        onOpenAlerts={() => setIsAlertsOpen((prev) => !prev)}
        onOpenSettings={() => handleSelectSection("configuracoes")}
      />

      {/* Center Column: Topbar + Main Canvas */}
      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        <DesktopTopbar
          activeSection={activeSection}
          period={period}
          onPeriodChange={setPeriod}
          isPrivacyHidden={isPrivacyHidden}
          onTogglePrivacy={onTogglePrivacy}
          isAiPanelOpen={isAiChatOpen}
          onToggleAiPanel={() => onSetAiChatOpen(!isAiChatOpen)}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          onAddTransaction={() => setNewTxRequestNonce(Date.now())}
          alertsCount={predictiveAlerts.length}
          onOpenAlerts={() => setIsAlertsOpen((prev) => !prev)}
        />

        <main className="flex-1 min-w-0 pb-12">
          {activeSection === "overview" && (
            <DesktopOverviewView
              dashboardData={effectiveDashboardData}
              allTransactions={transactionsWithSettledSplits}
              allCategories={initialExtratoData.categories || []}
              accounts={accounts}
              cards={cards}
              subscriptions={subscriptionsState}
              people={peopleList}
              personDebts={personDebtsList}
              expectedIncomes={expectedIncomes}
              predictiveAlerts={predictiveAlerts}
              period={period}
              isPrivacyHidden={isPrivacyHidden}
              onNavigateSection={handleSelectSection}
              onOpenExtratoFiltered={handleOpenExtratoFiltered}
              onSelectTransaction={handleOpenTransactionInExtrato}
              onOpenAlerts={() => setIsAlertsOpen(true)}
            />
          )}

          {activeSection === "extrato" && (
            <DesktopExtratoView
              extratoData={{
                ...initialExtratoData,
                transactions: transactionsWithSettledSplits,
                expectedIncomes,
              }}
              isPrivacyHidden={isPrivacyHidden}
              filterPreset={extratoFilterPreset}
              selectedTxId={selectedTxId}
              onSelectTxId={setSelectedTxId}
              onAddTransaction={() => setNewTxRequestNonce(Date.now())}
              onOpenFullEditor={(txId) =>
                setFullEditorRequest({ txId, nonce: Date.now() })
              }
            />
          )}

          {activeSection === "fluxo" && (
            <DesktopFluxoView
              extratoData={{
                ...initialExtratoData,
                transactions: transactionsWithSettledSplits,
                expectedIncomes,
              }}
              expectedIncomes={expectedIncomes}
              period={period}
              onPeriodChange={setPeriod}
              isPrivacyHidden={isPrivacyHidden}
              onSelectTransaction={handleOpenTransactionInExtrato}
            />
          )}

          {activeSection === "contas" && (
            <div className="w-full max-w-[1280px] mx-auto px-5 lg:px-7 py-6">
              <AccountsDetailsScreen
                isOpen
                inline
                onClose={() => handleSelectSection("overview")}
                accounts={accounts}
                totalBalance={totalAccountsBalance}
                recentTransactions={initialDashboardData.recentTransactions || []}
                isPrivacyHidden={isPrivacyHidden}
                onTogglePrivacy={onTogglePrivacy}
                onViewAllTransactions={() => handleSelectSection("extrato")}
                onSelectTransaction={handleOpenTransactionInExtrato}
                onAccountAdded={(newAcc) => {
                  setExtraAccounts((prev) => [...prev, newAcc]);
                  router.refresh();
                }}
              />
            </div>
          )}

          {activeSection === "cartoes" && (
            <div className="w-full max-w-[1360px] mx-auto px-5 lg:px-7 py-6">
              <CardsTabClient
                cards={cards}
                userName={userName}
                isPrivacyHidden={isPrivacyHidden}
                onCardsChange={(newCards) => {
                  setCards(sortCardsWithDefaultFirst(newCards));
                  router.refresh();
                }}
                onOpenExtratoWithCard={(cardId) =>
                  handleOpenExtratoFiltered({ cardId, period: "invoice" })
                }
              />
            </div>
          )}

          {activeSection === "investimentos" && (
            <div className="w-full max-w-[1360px] mx-auto px-5 lg:px-7 py-6">
              <InvestmentsTabClient isPrivacyHidden={isPrivacyHidden} />
            </div>
          )}

          {activeSection === "simulador" && (
            <div className="w-full max-w-[1360px] mx-auto px-5 lg:px-7 py-6">
              <TimeMachineScreen
                isOpen
                inline
                onClose={() => handleSelectSection("overview")}
                accounts={accounts}
                cards={cards}
                subscriptions={subscriptionsState}
                allTransactions={transactionsWithSettledSplits}
                personDebts={personDebtsList}
                expectedIncomes={expectedIncomes}
                onExpectedIncomesChange={(nextIncomes) => {
                  setExpectedIncomes(nextIncomes);
                  router.refresh();
                }}
                totalAccountsBalance={totalAccountsBalance}
                monthlyIncome={effectiveCashFlow.income}
                isPrivacyHidden={isPrivacyHidden}
                onTogglePrivacy={onTogglePrivacy}
              />
            </div>
          )}

          {activeSection === "assinaturas" && (
            <div className="w-full max-w-[1280px] mx-auto px-5 lg:px-7 py-6">
              <SubscriptionsDetailsScreen
                isOpen
                inline
                onClose={() => handleSelectSection("overview")}
                subscriptions={subscriptionsState}
                allTransactions={transactionsWithSettledSplits}
                recentTransactions={initialDashboardData.recentTransactions || []}
                isPrivacyHidden={isPrivacyHidden}
                onTogglePrivacy={onTogglePrivacy}
                onSelectTransaction={handleOpenTransactionInExtrato}
                onSubscriptionAdded={(newItem: SubscriptionItem) => {
                  setSubscriptionsState((prev) => {
                    const nextItems = [...(prev.items || []), newItem].sort(
                      (a, b) => a.daysUntilNext - b.daysUntilNext
                    );
                    const monthlyAmount = Number(
                      nextItems.reduce((sum, item) => sum + item.amount, 0).toFixed(2)
                    );
                    return {
                      ...prev,
                      monthlyAmount,
                      activeCount: nextItems.length,
                      nextBillingDays:
                        nextItems.length > 0 ? nextItems[0].daysUntilNext : null,
                      items: nextItems,
                    };
                  });
                  router.refresh();
                }}
              />
            </div>
          )}

          {activeSection === "pessoas" && (
            <div className="w-full max-w-[1280px] mx-auto px-5 lg:px-7 py-6">
              <PeopleDetailsScreen
                isOpen
                inline
                onClose={() => handleSelectSection("overview")}
                people={peopleList}
                allTransactions={transactionsWithSettledSplits}
                creditCards={cards}
                personDebts={personDebtsList}
                isPrivacyHidden={isPrivacyHidden}
                onTogglePrivacy={onTogglePrivacy}
                onSelectTransaction={handleOpenTransactionInExtrato}
                onPersonAdded={(newPerson) => {
                  setExtraPeople((prev) => [...prev, newPerson]);
                  router.refresh();
                }}
                onPersonUpdated={(updatedPerson) => {
                  setUpdatedPeopleById((prev) => ({
                    ...prev,
                    [updatedPerson.id]: updatedPerson,
                  }));
                  router.refresh();
                }}
                onPersonDeleted={(personId) => {
                  setDeletedPersonIds((prev) => {
                    const next = new Set(prev);
                    next.add(personId);
                    return next;
                  });
                  router.refresh();
                }}
                onSplitsSettled={(personId, transactionId, transactionIds) => {
                  setSettledSplitKeys((prev) => {
                    const next = new Set(prev);
                    if (transactionIds && transactionIds.length > 0) {
                      for (const txId of transactionIds) next.add(`${personId}:${txId}`);
                    } else if (transactionId) {
                      next.add(`${personId}:${transactionId}`);
                    } else {
                      next.add(`${personId}:ALL`);
                    }
                    return next;
                  });
                  router.refresh();
                }}
                onPersonDebtAdded={(debts) => {
                  setExtraPersonDebts((prev) => [...prev, ...debts]);
                  router.refresh();
                }}
                onPersonDebtSettled={(debtId) => {
                  setSettledDebtIds((prev) => {
                    const next = new Set(prev);
                    next.add(debtId);
                    return next;
                  });
                  router.refresh();
                }}
                onPersonDebtDeleted={(debtId) => {
                  setDeletedDebtIds((prev) => {
                    const next = new Set(prev);
                    next.add(debtId);
                    return next;
                  });
                  router.refresh();
                }}
              />
            </div>
          )}

          {activeSection === "viagens" && (
            <div className="w-full max-w-[1280px] mx-auto px-5 lg:px-7 py-6">
              <EventsModeScreen
                isOpen
                inline
                onClose={() => handleSelectSection("overview")}
                allTransactions={transactionsWithSettledSplits}
                isPrivacyHidden={isPrivacyHidden}
                onTogglePrivacy={onTogglePrivacy}
                onSelectTransaction={handleOpenTransactionInExtrato}
              />
            </div>
          )}

          {activeSection === "wrapped" && (
            <CofrinhoWrappedScreen
              isOpen
              onClose={() => handleSelectSection("overview")}
              dashboardData={effectiveDashboardData}
              allTransactions={transactionsWithSettledSplits}
              isPrivacyHidden={isPrivacyHidden}
            />
          )}

          {activeSection === "configuracoes" && (
            <div className="w-full max-w-[1120px] mx-auto px-5 lg:px-7 py-6">
              <SettingsSecurityScreen
                isOpen
                inline
                onClose={() => handleSelectSection("overview")}
                onAvatarUpdated={onAvatarUpdated}
              />
            </div>
          )}
        </main>
      </div>

      {/* Right Dockable AI Side Panel */}
      <AiChatDrawer
        variant="side-panel"
        isOpen={isAiChatOpen}
        onClose={() => {
          onSetAiChatOpen(false);
          onClearChatPrompt();
        }}
        initialPrompt={initialChatPrompt}
        context={{
          totalBalance: totalAccountsBalance,
          monthlySpending: effectiveDashboardData.monthOverview.totalSpent,
          safeToSpend: effectiveDashboardData.safeToSpend.amount,
          expectedMonthlyIncome: effectiveDashboardData.expectedMonthlyIncome,
          expectedIncomes,
          accounts,
          creditCards: cards,
          categories: initialExtratoData.categories || [],
          people: peopleList,
        }}
      />

      {/* Headless ExtratoClient to power full New/Edit Transaction modals via Portal */}
      <div className="hidden" aria-hidden="true">
        <ExtratoClient
          embedded
          initialData={initialExtratoData}
          isPrivacyHidden={isPrivacyHidden}
          onTogglePrivacy={onTogglePrivacy}
          externalNewTxRequest={newTxRequestNonce}
          externalTxOpenRequest={fullEditorRequest}
        />
      </div>

      {/* Command Palette (Ctrl+K) */}
      <DesktopCommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        transactions={transactionsWithSettledSplits}
        isPrivacyHidden={isPrivacyHidden}
        onNavigateSection={handleSelectSection}
        onSelectTransaction={handleOpenTransactionInExtrato}
        onNewTransaction={() => setNewTxRequestNonce(Date.now())}
        onTogglePrivacy={onTogglePrivacy}
        onToggleAiPanel={() => onSetAiChatOpen(!isAiChatOpen)}
        onExportCsv={handleExportAllCsv}
        onPeriodChange={setPeriod}
      />

      {/* Predictive Alerts Dropdown Popover */}
      <PredictiveAlertsCenter
        variant="popover"
        isOpen={isAlertsOpen}
        onClose={() => setIsAlertsOpen(false)}
        alerts={predictiveAlerts}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={onTogglePrivacy}
        onOpenWrapped={() => {
          setIsAlertsOpen(false);
          handleSelectSection("wrapped");
        }}
      />
    </div>
  );
}
