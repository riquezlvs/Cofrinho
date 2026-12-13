"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { TopHeader, SegmentedFilterPills, SegmentType } from "@/components/finance/TopHeader";
import { BankCardsCarousel } from "@/components/finance/BankCardsCarousel";
import { AccountsDetailsScreen } from "@/components/finance/AccountsDetailsScreen";
import { SubscriptionsDetailsScreen } from "@/components/finance/SubscriptionsDetailsScreen";
import { MonthlySpendingCard } from "@/components/finance/MonthlySpendingCard";
import { MonthlySpendingDetailsScreen } from "@/components/finance/MonthlySpendingDetailsScreen";
import { SpendingDetailsScreen } from "@/components/finance/SpendingDetailsScreen";
import { CardLimitsDetailsScreen, CardLimitsTab } from "@/components/finance/CardLimitsDetailsScreen";
import { BentoDashboardGrid } from "@/components/finance/BentoDashboardGrid";
import { PeopleDetailsScreen } from "@/components/finance/PeopleDetailsScreen";
import { RecentTransactionsCard } from "@/components/finance/RecentTransactionsCard";
import { FloatingCofrinhoDock } from "@/components/finance/FloatingCofrinhoDock";
import { CardsTabClient } from "@/components/finance/CardsTabClient";
import { InvestmentsTabClient } from "@/components/finance/InvestmentsTabClient";
import { TimeMachineScreen } from "@/components/finance/TimeMachineScreen";
import { EventsModeScreen } from "@/components/finance/EventsModeScreen";
import { CofrinhoWrappedScreen } from "@/components/finance/CofrinhoWrappedScreen";
import { PredictiveAlertsCenter } from "@/components/finance/PredictiveAlertsCenter";
import { computePredictiveAlerts } from "@/lib/wrappedAndAlerts";
import { sortCardsWithDefaultFirst } from "@/lib/cards";
import {
  computeEffectiveMonthlyIncome,
  getExpectedIncomeForMonth,
} from "@/lib/expectedIncomes";
import {
  DashboardData,
  CreditCardSummary,
  AccountSummary,
  SubscriptionSummary,
  SubscriptionItem,
  ExpectedIncome,
  ExtratoTransaction,
  ExtratoCategory,
  Person,
  PersonDebt,
} from "@/types/finance";
import { Clock, Plane, Sparkles } from "lucide-react";

export interface DashboardClientProps {
  initialData: DashboardData;
  allTransactions?: ExtratoTransaction[];
  allCategories?: ExtratoCategory[];
  initialPeople?: Person[];
  initialPersonDebts?: PersonDebt[];
  embedded?: boolean;
  isPrivacyHidden?: boolean;
  onTogglePrivacy?: () => void;
  onNavigateToExtrato?: (options?: { cardId?: string; period?: "invoice" }) => void;
  onNavigateToFluxo?: () => void;
  onAskCofrinho?: () => void;
  onOpenMascot?: () => void;
  onSelectTransaction?: (txId: string) => void;
  onOpenProfile?: () => void;
  userAvatarUrl?: string | null;
}

export function DashboardClient({
  initialData,
  allTransactions,
  allCategories,
  initialPeople = [],
  initialPersonDebts = [],
  embedded = false,
  isPrivacyHidden: externalPrivacy,
  onTogglePrivacy: externalTogglePrivacy,
  onNavigateToExtrato,
  onNavigateToFluxo,
  onAskCofrinho,
  onOpenMascot,
  onSelectTransaction,
  onOpenProfile,
  userAvatarUrl: externalAvatarUrl,
}: DashboardClientProps) {
  const router = useRouter();
  const [internalPrivacy, setInternalPrivacy] = useState(false);
  const isPrivacyHidden = externalPrivacy !== undefined ? externalPrivacy : internalPrivacy;
  const [selectedSegment, setSelectedSegment] = useState<SegmentType>("contas");
  const [prevInitialCards, setPrevInitialCards] = useState(initialData.creditCards);
  const [cards, setCards] = useState<CreditCardSummary[]>(() =>
    sortCardsWithDefaultFirst(initialData.creditCards || [])
  );
  if (initialData.creditCards !== prevInitialCards) {
    setPrevInitialCards(initialData.creditCards);
    setCards(sortCardsWithDefaultFirst(initialData.creditCards || []));
  }
  const [prevInitialIncomes, setPrevInitialIncomes] = useState(initialData.expectedIncomes);
  const [expectedIncomes, setExpectedIncomes] = useState<ExpectedIncome[]>(
    initialData.expectedIncomes || []
  );
  if (initialData.expectedIncomes !== prevInitialIncomes) {
    setPrevInitialIncomes(initialData.expectedIncomes);
    setExpectedIncomes(initialData.expectedIncomes || []);
  }
  const [extraAccounts, setExtraAccounts] = useState<AccountSummary[]>([]);
  const [isAccountsDetailsOpen, setIsAccountsDetailsOpen] = useState(false);
  const [isSubscriptionsDetailsOpen, setIsSubscriptionsDetailsOpen] = useState(false);
  const [isMonthlySpendingDetailsOpen, setIsMonthlySpendingDetailsOpen] = useState(false);
  const [isSpendingDetailsOpen, setIsSpendingDetailsOpen] = useState(false);
  const [isPeopleDetailsOpen, setIsPeopleDetailsOpen] = useState(false);
  const [isTimeMachineOpen, setIsTimeMachineOpen] = useState(false);
  const [isEventsOpen, setIsEventsOpen] = useState(false);
  const [isWrappedOpen, setIsWrappedOpen] = useState(false);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [extraPeople, setExtraPeople] = useState<Person[]>([]);
  const [updatedPeopleById, setUpdatedPeopleById] = useState<Record<string, Person>>({});
  const [deletedPersonIds, setDeletedPersonIds] = useState<Set<string>>(() => new Set());
  const [settledSplitKeys, setSettledSplitKeys] = useState<Set<string>>(() => new Set());
  const [extraPersonDebts, setExtraPersonDebts] = useState<PersonDebt[]>([]);
  const [settledDebtIds, setSettledDebtIds] = useState<Set<string>>(() => new Set());
  const [deletedDebtIds, setDeletedDebtIds] = useState<Set<string>>(() => new Set());
  const [cardLimitsModalTab, setCardLimitsModalTab] = useState<CardLimitsTab | null>(null);
  const [subscriptionsState, setSubscriptionsState] = useState<SubscriptionSummary>(
    initialData.subscriptions
  );
  const [isGreetingScrolledOut, setIsGreetingScrolledOut] = useState(false);

  const greetingRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const peopleList: Person[] = useMemo(
    () =>
      [
        ...initialPeople,
        ...extraPeople.filter((extra) => !initialPeople.some((p) => p.id === extra.id)),
      ]
        .filter((p) => !deletedPersonIds.has(p.id))
        .map((p) => updatedPeopleById[p.id] ?? p),
    [initialPeople, extraPeople, deletedPersonIds, updatedPeopleById]
  );

  const transactionsWithSettledSplits: ExtratoTransaction[] = useMemo(
    () =>
      (allTransactions || []).map((tx) => {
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
    [allTransactions, settledSplitKeys, deletedPersonIds]
  );

  const personDebtsList: PersonDebt[] = useMemo(() => {
    const merged = [
      ...initialPersonDebts,
      ...extraPersonDebts.filter((d) => !initialPersonDebts.some((init) => init.id === d.id)),
    ];
    return merged
      .filter((d) => !deletedDebtIds.has(d.id) && !deletedPersonIds.has(d.personId))
      .map((d) => (settledDebtIds.has(d.id) ? { ...d, isPaid: true } : d));
  }, [initialPersonDebts, extraPersonDebts, deletedDebtIds, deletedPersonIds, settledDebtIds]);

  const effectiveCashFlow = useMemo(() => {
    const now = new Date();
    const currKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const expectedTotal = getExpectedIncomeForMonth(expectedIncomes, currKey).total;
    const realizedIncome = Number(initialData.cashFlow?.income || 0);
    const { pendingExpected } = computeEffectiveMonthlyIncome(realizedIncome, expectedTotal);
    return {
      ...initialData.cashFlow,
      expectedIncome: expectedTotal,
      pendingExpectedIncome: pendingExpected,
    };
  }, [initialData.cashFlow, expectedIncomes]);

  const effectiveDashboardData = useMemo<DashboardData>(
    () => ({
      ...initialData,
      expectedIncomes,
      expectedMonthlyIncome: effectiveCashFlow.expectedIncome,
      cashFlow: effectiveCashFlow,
    }),
    [initialData, expectedIncomes, effectiveCashFlow]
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

  const userName = initialData.userName || "João";

  const accounts = [
    ...(initialData.accounts || []),
    ...extraAccounts.filter(
      (extra) => !(initialData.accounts || []).some((a) => a.id === extra.id)
    ),
  ];

  const totalAccountsBalance = accounts.reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const totalAbsAccountsBalance = accounts.reduce(
    (sum, a) => sum + Math.abs(Number(a.amount || 0)),
    0
  );
  const accountsWithPercentages: AccountSummary[] = accounts.map((a) => ({
    ...a,
    percentage:
      totalAbsAccountsBalance > 0
        ? Math.round((Math.abs(Number(a.amount || 0)) / totalAbsAccountsBalance) * 100)
        : 0,
  }));

  const totalInvoices = cards.reduce((acc, c) => acc + (c.spent || 0), 0);
  const activeDefaultCard =
    cards.find((c) => c.isDefault) || cards[0] || initialData.creditCard;

  const handleTogglePrivacy = () => {
    if (externalTogglePrivacy) {
      externalTogglePrivacy();
    } else {
      setInternalPrivacy((prev) => !prev);
    }
  };

  const handleAskCofrinho = () => {
    if (onAskCofrinho) {
      onAskCofrinho();
    } else {
      console.log("Acionar assistente IA Cofrinho");
    }
  };

  const handleNavigateExtrato = (options?: { cardId?: string; period?: "invoice" }) => {
    const cardId =
      options && typeof options === "object" && "cardId" in options ? options.cardId : undefined;
    if (onNavigateToExtrato) {
      onNavigateToExtrato(cardId ? { cardId, period: options?.period ?? "invoice" } : undefined);
    } else if (cardId) {
      router.push(`/extrato?cardId=${encodeURIComponent(cardId)}&period=invoice`);
    } else {
      router.push("/extrato");
    }
  };

  const handleNavigateFluxo = () => {
    if (onNavigateToFluxo) {
      onNavigateToFluxo();
    } else {
      router.push("/fluxo");
    }
  };

  const handleWidgetClick = (widgetName: string) => {
    if (widgetName === "fluxo" || widgetName === "fluxo-de-caixa") {
      handleNavigateFluxo();
      return;
    }
    if (widgetName === "transacoes" || widgetName === "extrato") {
      handleNavigateExtrato();
      return;
    }
    if (widgetName === "fatura") {
      setCardLimitsModalTab("faturas");
      return;
    }
    if (widgetName === "assinaturas") {
      setIsSubscriptionsDetailsOpen(true);
      return;
    }
    if (widgetName === "gastos-categorias") {
      setIsSpendingDetailsOpen(true);
      return;
    }
    if (widgetName === "limite") {
      setCardLimitsModalTab("limites");
      return;
    }
    if (widgetName === "parcelamentos") {
      setCardLimitsModalTab("parcelas");
      return;
    }
    if (widgetName === "pessoas") {
      setIsPeopleDetailsOpen(true);
      return;
    }
    console.log("Widget clicado:", widgetName);
  };

  const handleAddWidgets = () => {
    console.log("Abrir modal de seleção de novos widgets");
  };

  const formatCurrency = (val: number) =>
    val.toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  // Detecta rolagem para a animação do nome no header
  useEffect(() => {
    const checkScrollPosition = () => {
      const windowScroll = window.scrollY || document.documentElement.scrollTop || 0;
      const containerScroll = scrollContainerRef.current?.scrollTop || 0;
      const effectiveScroll = Math.max(windowScroll, containerScroll);

      // O nome "João" só aparece ao lado da foto quando o título "Boa tarde, João" passar pelo header
      if (greetingRef.current) {
        const rect = greetingRef.current.getBoundingClientRect();
        setIsGreetingScrolledOut(rect.bottom <= 64);
      } else {
        setIsGreetingScrolledOut(effectiveScroll > 60);
      }
    };

    window.addEventListener("scroll", checkScrollPosition, { passive: true });
    
    const container = scrollContainerRef.current;
    if (container) {
      container.addEventListener("scroll", checkScrollPosition, { passive: true });
    }

    // IntersectionObserver para precisão adicional
    let observer: IntersectionObserver | null = null;
    if (greetingRef.current && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting && entry.boundingClientRect.bottom <= 64) {
            setIsGreetingScrolledOut(true);
          } else if (entry.isIntersecting) {
            setIsGreetingScrolledOut(false);
          }
        },
        {
          root: null,
          rootMargin: "-64px 0px 0px 0px",
          threshold: [0, 0.2, 0.8, 1],
        }
      );
      observer.observe(greetingRef.current);
    }

    checkScrollPosition();

    return () => {
      window.removeEventListener("scroll", checkScrollPosition);
      if (container) {
        container.removeEventListener("scroll", checkScrollPosition);
      }
      if (observer) {
        observer.disconnect();
      }
    };
  }, []);

  const content = (
    <>
      {/* Header Fixo: Com gradiente sombreado permanente e nome animado ao rolar */}
      <TopHeader
        userName={userName}
        userAvatarUrl={
          externalAvatarUrl !== undefined
            ? externalAvatarUrl
            : initialData.userAvatarUrl
        }
        showNameInHeader={isGreetingScrolledOut}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={handleTogglePrivacy}
        onOpenProfile={onOpenProfile}
        alertsCount={predictiveAlerts.length}
        onOpenAlerts={() => setIsAlertsOpen(true)}
      />

      {/* Main Content Area com scroll nativo e espaçamento otimizado para celulares reais */}
      <div
        ref={scrollContainerRef}
        className="w-full flex-1 px-4 sm:px-5 pt-2 pb-44 z-10 flex flex-col gap-6"
      >
        {/* Filtros de Segmento (Contas, Cartões, Investimentos) com altura e toque aumentados */}
        <SegmentedFilterPills
          selectedSegment={selectedSegment}
          onSelectSegment={setSelectedSegment}
        />

        {/* ABA 1: CARTÕES - Onde aparece todas as informações de todos os cartões e pode adicionar/editar */}
        {selectedSegment === "cartoes" || selectedSegment === "cartao" ? (
          <CardsTabClient
            cards={cards}
            userName={userName}
            isPrivacyHidden={isPrivacyHidden}
            onCardsChange={(newCards) => {
              setCards(sortCardsWithDefaultFirst(newCards));
              router.refresh();
            }}
            onOpenExtratoWithCard={(cardId) =>
              handleNavigateExtrato({ cardId, period: "invoice" })
            }
          />
        ) : selectedSegment === "investimentos" ? (
          /* ABA 2: INVESTIMENTOS (Open Finance) */
          <InvestmentsTabClient isPrivacyHidden={isPrivacyHidden} />
        ) : (
          /* ABA 3: CONTAS (Visão Inicial Padrão) */
          <>
            {/* Saudação Personalizada - Elemento monitorado para a animação do header fixo */}
            <div ref={greetingRef} className="pt-1">
              <h1 className="text-3xl font-extrabold tracking-tight text-white">
                Boa tarde, {userName}
              </h1>
            </div>

            {/* Faixa Liquid Glass: Ferramentas Inteligentes */}
            <section className="flex flex-col gap-2" aria-label="Ferramentas Inteligentes">
              <div className="flex items-center gap-1.5 px-0.5">
                <Sparkles className="w-3.5 h-3.5 text-[#ccff00]" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Ferramentas Inteligentes
                </span>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setIsTimeMachineOpen(true)}
                  className="liquid-glass-pill liquid-glass-interactive shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-white cursor-pointer min-h-[38px]"
                >
                  <Clock className="w-3.5 h-3.5 text-[#ccff00]" />
                  Simulador
                </button>
                <button
                  type="button"
                  onClick={() => setIsEventsOpen(true)}
                  className="liquid-glass-pill liquid-glass-interactive shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-white cursor-pointer min-h-[38px]"
                >
                  <Plane className="w-3.5 h-3.5 text-sky-300" />
                  Viagens
                </button>
                <button
                  type="button"
                  onClick={() => setIsWrappedOpen(true)}
                  className="liquid-glass-pill liquid-glass-interactive shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-white cursor-pointer min-h-[38px] border-[#ccff00]/30"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#ccff00]" />
                  Wrapped
                </button>
              </div>
            </section>

            {/* 1. Cartão com Conectar Bancos + Total em Faturas (Refletindo dados do Supabase) */}
            <BankCardsCarousel
              totalInvoices={totalInvoices}
              creditCard={activeDefaultCard}
              cards={cards}
              isPrivacyHidden={isPrivacyHidden}
              onConnectBank={() => setSelectedSegment("cartoes")}
              onOpenInvoices={() => setSelectedSegment("cartoes")}
            />

            {/* 2. Cartão Largura Total: Gastos do mês com curva verde neon */}
            <MonthlySpendingCard
              totalSpent={initialData.monthOverview.totalSpent}
              limitPlanned={initialData.monthOverview.limitPlanned}
              percentageConsumed={initialData.monthOverview.percentageConsumed}
              allTransactions={allTransactions}
              isPrivacyHidden={isPrivacyHidden}
              onOpenDetails={() => setIsMonthlySpendingDetailsOpen(true)}
            />

            {/* 4. Grid Bento de Widgets (Categorias, Fluxo de Caixa, Limite Usado, Parcelamentos, Fatura, Assinaturas, Gastos por Categoria) */}
            <BentoDashboardGrid
              isPrivacyHidden={isPrivacyHidden}
              creditCard={activeDefaultCard}
              creditCards={cards}
              subscriptions={subscriptionsState}
              categories={initialData.monthOverview.categories}
              people={peopleList}
              personDebts={personDebtsList}
              allTransactions={transactionsWithSettledSplits}
              totalMonthSpent={initialData.monthOverview.totalSpent}
              topCategoryName={initialData.monthOverview.topCategoryName}
              cashFlow={effectiveCashFlow}
              installments={initialData.installments}
              onWidgetClick={handleWidgetClick}
              onAddWidgets={handleAddWidgets}
              totalAccountsBalance={totalAccountsBalance}
              accounts={accountsWithPercentages}
              onOpenAccountsDetails={() => setIsAccountsDetailsOpen(true)}
            />

            {/* 5. Cartão Largura Total: 3 Últimas Transações */}
            <RecentTransactionsCard
              allTransactions={allTransactions}
              recentTransactions={initialData.recentTransactions || []}
              isPrivacyHidden={isPrivacyHidden}
              onOpenExtrato={handleNavigateExtrato}
              onSelectTransaction={onSelectTransaction}
            />

            {/* Insight / Notificação sutil com efeito Liquid Glass */}
            <div className="flex items-center gap-2.5 px-4 py-3 rounded-2xl liquid-glass border border-white/[0.08] text-xs text-zinc-300 font-medium pb-2 shadow-sm min-h-[44px]">
              <span className="text-base">💡</span>
              <span className={isPrivacyHidden ? "balance-blur" : ""}>
                R$ {formatCurrency(totalAccountsBalance)} parado poderia render mais em um cofrinho
              </span>
            </div>
    </>
        )}
      </div>

      {/* Tela de Detalhes de Saldos em Contas */}
      <AccountsDetailsScreen
        isOpen={isAccountsDetailsOpen}
        onClose={() => setIsAccountsDetailsOpen(false)}
        accounts={accountsWithPercentages}
        totalBalance={totalAccountsBalance}
        recentTransactions={initialData.recentTransactions || []}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={handleTogglePrivacy}
        onViewAllTransactions={handleNavigateExtrato}
        onSelectTransaction={onSelectTransaction}
        onAccountAdded={(newAcc) => {
          setExtraAccounts((prev) => [...prev, newAcc]);
          router.refresh();
        }}
      />

      {/* Tela de Detalhes de Assinaturas */}
      <SubscriptionsDetailsScreen
        isOpen={isSubscriptionsDetailsOpen}
        onClose={() => setIsSubscriptionsDetailsOpen(false)}
        subscriptions={subscriptionsState}
        allTransactions={allTransactions}
        recentTransactions={initialData.recentTransactions || []}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={handleTogglePrivacy}
        onSelectTransaction={onSelectTransaction}
        onSubscriptionAdded={(newItem: SubscriptionItem) => {
          setSubscriptionsState((prev) => {
            const nextItems = [...(prev.items || []), newItem].sort(
              (a, b) => a.daysUntilNext - b.daysUntilNext
            );
            const monthlyAmount = Number(
              nextItems.reduce((sum, item) => sum + item.amount, 0).toFixed(2)
            );
            const thisMonthAmount = Number(
              (
                (prev.thisMonthAmount ?? prev.monthlyAmount) +
                (newItem.status === "paid" ? newItem.amount : 0)
              ).toFixed(2)
            );
            return {
              monthlyAmount,
              thisMonthAmount,
              activeCount: nextItems.length,
              nextBillingDays:
                nextItems.length > 0 ? nextItems[0].daysUntilNext : null,
              services: nextItems.slice(0, 4).map((item) => ({
                name: item.name,
                domain: item.domain,
                initial: item.initial,
                bgColor: item.bgColor,
              })),
              items: nextItems,
            };
          });
          router.refresh();
        }}
      />
      {/* Tela de Detalhes de Gastos do Mês (Evolução Temporal, Estabelecimentos e Categorias) */}
      <MonthlySpendingDetailsScreen
        isOpen={isMonthlySpendingDetailsOpen}
        onClose={() => setIsMonthlySpendingDetailsOpen(false)}
        allTransactions={allTransactions}
        fallbackTotalSpent={initialData.monthOverview.totalSpent}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={handleTogglePrivacy}
        onOpenCategorySpending={() => setIsSpendingDetailsOpen(true)}
      />

      {/* Tela de Detalhes de Gastos por Categoria (Categorias e Grupos) */}
      <SpendingDetailsScreen
        isOpen={isSpendingDetailsOpen}
        onClose={() => setIsSpendingDetailsOpen(false)}
        allTransactions={allTransactions}
        allCategories={allCategories}
        fallbackTotalSpent={initialData.monthOverview.totalSpent}
        fallbackCategories={initialData.monthOverview.categories}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={handleTogglePrivacy}
        onViewExtrato={handleNavigateExtrato}
      />
      {/* Tela de Detalhes de Faturas, Parcelas e Limites */}
      {cardLimitsModalTab !== null && (
        <CardLimitsDetailsScreen
          key={cardLimitsModalTab}
          isOpen={true}
          initialTab={cardLimitsModalTab}
          onClose={() => setCardLimitsModalTab(null)}
          cards={cards}
          installments={initialData.installments}
          allTransactions={allTransactions}
          isPrivacyHidden={isPrivacyHidden}
          onTogglePrivacy={handleTogglePrivacy}
          onSelectTransaction={onSelectTransaction}
        />
      )}

      {/* Tela de Detalhes de Pessoas & Rateios */}
      <PeopleDetailsScreen
        isOpen={isPeopleDetailsOpen}
        onClose={() => setIsPeopleDetailsOpen(false)}
        people={peopleList}
        allTransactions={transactionsWithSettledSplits}
        creditCards={cards}
        personDebts={personDebtsList}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={handleTogglePrivacy}
        onSelectTransaction={onSelectTransaction}
        onPersonAdded={(newPerson) => {
          setDeletedPersonIds((prev) => {
            if (!prev.has(newPerson.id)) return prev;
            const next = new Set(prev);
            next.delete(newPerson.id);
            return next;
          });
          setExtraPeople((prev) => [...prev, newPerson]);
          router.refresh();
        }}
        onPersonUpdated={(updatedPerson) => {
          setUpdatedPeopleById((prev) => ({
            ...prev,
            [updatedPerson.id]: updatedPerson,
          }));
          setExtraPeople((prev) =>
            prev.map((p) => (p.id === updatedPerson.id ? updatedPerson : p))
          );
          router.refresh();
        }}
        onPersonDeleted={(personId) => {
          setDeletedPersonIds((prev) => {
            const next = new Set(prev);
            next.add(personId);
            return next;
          });
          setExtraPeople((prev) => prev.filter((p) => p.id !== personId));
          router.refresh();
        }}
        onSplitsSettled={(personId, transactionId, transactionIds) => {
          setSettledSplitKeys((prev) => {
            const next = new Set(prev);
            if (transactionIds && transactionIds.length > 0) {
              for (const txId of transactionIds) {
                next.add(`${personId}:${txId}`);
              }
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
        onPersonDebtSettled={(debtId, scope) => {
          setSettledDebtIds((prev) => {
            const next = new Set(prev);
            if (scope === "all") {
              const target = personDebtsList.find((d) => d.id === debtId);
              for (const d of personDebtsList) {
                if (
                  (target?.installmentGroupId && d.installmentGroupId === target.installmentGroupId) ||
                  (!target?.installmentGroupId && d.personId === target?.personId)
                ) {
                  next.add(d.id);
                }
              }
            }
            next.add(debtId);
            return next;
          });
          router.refresh();
        }}
        onPersonDebtDeleted={(debtId, scope) => {
          setDeletedDebtIds((prev) => {
            const next = new Set(prev);
            if (scope === "all") {
              const target = personDebtsList.find((d) => d.id === debtId);
              if (target?.installmentGroupId) {
                for (const d of personDebtsList) {
                  if (d.installmentGroupId === target.installmentGroupId) {
                    next.add(d.id);
                  }
                }
              }
            }
            next.add(debtId);
            return next;
          });
          router.refresh();
        }}
      />

      {/* Máquina do Tempo Financeira (Projeção, Rendas Previstas, E se... + Melhor Cartão) */}
      <TimeMachineScreen
        isOpen={isTimeMachineOpen}
        onClose={() => setIsTimeMachineOpen(false)}
        accounts={accountsWithPercentages}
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
        onTogglePrivacy={handleTogglePrivacy}
      />

      {/* Modo Viagem & Eventos */}
      <EventsModeScreen
        isOpen={isEventsOpen}
        onClose={() => setIsEventsOpen(false)}
        allTransactions={transactionsWithSettledSplits}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={handleTogglePrivacy}
        onSelectTransaction={onSelectTransaction}
      />

      {/* Cofrinho Wrapped Mensal */}
      <CofrinhoWrappedScreen
        isOpen={isWrappedOpen}
        onClose={() => setIsWrappedOpen(false)}
        dashboardData={effectiveDashboardData}
        allTransactions={transactionsWithSettledSplits}
        isPrivacyHidden={isPrivacyHidden}
      />

      {/* Central de Alertas Preditivos */}
      <PredictiveAlertsCenter
        isOpen={isAlertsOpen}
        onClose={() => setIsAlertsOpen(false)}
        alerts={predictiveAlerts}
        isPrivacyHidden={isPrivacyHidden}
        onTogglePrivacy={handleTogglePrivacy}
        onOpenWrapped={() => {
          setIsAlertsOpen(false);
          setIsWrappedOpen(true);
        }}
      />
    </>
  );

  if (embedded) {
    return (
      <div className="w-full flex flex-col relative" data-purpose="cofrinho-dashboard-view">
        {content}
      </div>
    );
  }

  return (
    <main
      className="w-full max-w-full sm:max-w-[440px] md:max-w-[460px] min-h-screen bg-black text-white flex flex-col relative shadow-2xl sm:my-6 sm:rounded-[44px] sm:border sm:border-zinc-800/80 sm:overflow-clip"
      data-purpose="cofrinho-liquid-glass-view"
    >
      {/* Dynamic Glowing Mesh Aurora Gradient FIXO no viewport do container */}
      <div className="fixed top-0 left-1/2 -translate-x-1/2 w-full max-w-full sm:max-w-[440px] md:max-w-[460px] h-screen pointer-events-none overflow-hidden z-0">
        {/* Glow Top Left (Magenta / Violeta / Indigo) */}
        <div className="absolute -top-[120px] -left-[100px] w-[360px] h-[360px] bg-gradient-to-br from-indigo-600/70 via-purple-600/55 to-pink-600/60 rounded-full blur-[85px]" />
        
        {/* Glow Top Right (Rosa Neon / Laranja / Âmbar) */}
        <div className="absolute -top-[130px] -right-[80px] w-[360px] h-[360px] bg-gradient-to-bl from-rose-500/80 via-orange-500/45 to-amber-500/35 rounded-full blur-[90px]" />
        
        {/* Glow Central Meio (Ciano / Turquesa / Esmeralda) */}
        <div className="absolute top-[220px] left-[15%] w-[300px] h-[280px] bg-gradient-to-b from-cyan-500/25 via-teal-500/20 to-transparent rounded-full blur-[80px]" />

        {/* Glow Inferior Suave (Azul Profundo / Roxo) para realçar o dock ao rolar */}
        <div className="absolute bottom-10 left-[10%] w-[320px] h-[260px] bg-gradient-to-t from-purple-900/30 via-indigo-800/20 to-transparent rounded-full blur-[90px]" />
      </div>

      {content}

      {/* Floating Liquid Glass Dock (Search bar + Bottom capsule navigation + Mascot) com alturas aumentadas */}
      <FloatingCofrinhoDock
        activeTab="home"
        onAskCofrinho={handleAskCofrinho}
        onNavigateHome={() => console.log("Já está na home")}
        onTransfer={handleNavigateExtrato}
        onOpenMascot={onOpenMascot}
      />
    </main>
  );
}
