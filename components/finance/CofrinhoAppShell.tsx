"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { DashboardClient } from "@/components/finance/DashboardClient";
import { ExtratoClient } from "@/components/finance/ExtratoClient";
import { FluxoDeCaixaClient } from "@/components/finance/FluxoDeCaixaClient";
import { FloatingCofrinhoDock } from "@/components/finance/FloatingCofrinhoDock";
import { AiChatDrawer } from "@/components/finance/AiChatDrawer";
import { GoalsScreen } from "@/components/finance/GoalsScreen";
import { SettingsSecurityScreen } from "@/components/finance/SettingsSecurityScreen";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";
import { getGoals, Goal } from "@/app/actions/goals";
import { DashboardData, ExtratoData } from "@/types/finance";

export interface CofrinhoAppShellProps {
  initialTab?: "home" | "extrato" | "fluxo";
  initialDashboardData: DashboardData;
  initialExtratoData: ExtratoData;
}

export function CofrinhoAppShell({
  initialTab = "home",
  initialDashboardData,
  initialExtratoData,
}: CofrinhoAppShellProps) {
  const router = useRouter();
  const hasAutoSyncedRef = useRef(false);
  const [currentTab, setCurrentTab] = useState<"home" | "extrato" | "fluxo">(initialTab);
  const [isPrivacyHidden, setIsPrivacyHidden] = useState(false);
  const [isExtratoOverlayOpen, setIsExtratoOverlayOpen] = useState(false);
  const [isAiChatOpen, setIsAiChatOpen] = useState(false);
  const [initialChatPrompt, setInitialChatPrompt] = useState<string | undefined>(undefined);
  const [isGoalsOpen, setIsGoalsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [customAvatarUrl, setCustomAvatarUrl] = useState<string | null | undefined>(
    initialDashboardData.userAvatarUrl
  );
  const [goals, setGoals] = useState<Goal[]>([]);
  const [goalsVersion, setGoalsVersion] = useState(0);
  const [txDetailRequest, setTxDetailRequest] = useState<{
    txId: string;
    nonce: number;
  } | null>(null);
  const [extratoFilterRequest, setExtratoFilterRequest] = useState<{
    cardId?: string;
    period?: "invoice";
    nonce: number;
  } | null>(null);

  const refreshGoals = () => {
    getGoals()
      .then((data) => {
        setGoals(data);
        setGoalsVersion((v) => v + 1);
      })
      .catch(() => {
        // Silencioso caso usuário não esteja autenticado
      });
  };

  useEffect(() => {
    let cancelled = false;
    getGoals()
      .then((data) => {
        if (!cancelled) {
          setGoals(data);
          setGoalsVersion((v) => v + 1);
        }
      })
      .catch(() => {
        // Silencioso caso usuário não esteja autenticado
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleOpenTransactionDetail = (txId: string) => {
    setTxDetailRequest({ txId, nonce: Date.now() });
  };

  const openAiChat = (prompt?: string) => {
    setInitialChatPrompt(prompt);
    setIsAiChatOpen(true);
  };

  useEffect(() => {
    if (hasAutoSyncedRef.current) return;
    hasAutoSyncedRef.current = true;

    const controller = new AbortController();
    fetch("/api/open-finance/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ auto: true, refreshFromBank: true }),
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { syncedConnections?: number } | null) => {
        if (data?.syncedConnections && data.syncedConnections > 0) {
          router.refresh();
        }
      })
      .catch(() => {
        // Silencioso em auto-sync em segundo plano
      });

    return () => controller.abort();
  }, [router]);

  // Armazena a posição de rolagem de cada aba para manter o contexto do usuário
  const homeScrollRef = useRef(0);
  const extratoScrollRef = useRef(0);
  const fluxoScrollRef = useRef(0);

  const handleSwitchTab = (newTab: "home" | "extrato" | "fluxo") => {
    if (newTab === currentTab) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // Salva scroll da aba atual
    if (currentTab === "home") {
      homeScrollRef.current = window.scrollY;
    } else if (currentTab === "extrato") {
      extratoScrollRef.current = window.scrollY;
    } else {
      fluxoScrollRef.current = window.scrollY;
    }

    setCurrentTab(newTab);

    // Atualiza a URL no navegador sem acionar desmontagem ou reload de página
    const targetPath =
      newTab === "extrato" ? "/extrato" : newTab === "fluxo" ? "/fluxo" : "/";
    window.history.pushState({ tab: newTab }, "", targetPath);

    // Restaura o scroll salvo da nova aba suavemente
    const targetScroll =
      newTab === "home"
        ? homeScrollRef.current
        : newTab === "extrato"
        ? extratoScrollRef.current
        : fluxoScrollRef.current;
    requestAnimationFrame(() => {
      window.scrollTo({ top: targetScroll, behavior: "instant" });
    });
  };

  // Suporte a voltar/avançar no histórico do navegador
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      const targetTab = path.includes("fluxo")
        ? "fluxo"
        : path.includes("extrato") || path.includes("atividades")
        ? "extrato"
        : "home";
      setCurrentTab(targetTab);

      // Garante o desbloqueio do scroll da página
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";

      // Se voltar para a home ou fluxo, reseta a flag de overlay
      if (targetTab !== "extrato") {
        setIsExtratoOverlayOpen(false);
      }

      // Restaura o scroll salvo da aba correspondente
      const targetScroll =
        targetTab === "home"
          ? homeScrollRef.current
          : targetTab === "extrato"
          ? extratoScrollRef.current
          : fluxoScrollRef.current;
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetScroll, behavior: "instant" });
      });
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    };
  }, []);

  return (
    <main
      className="w-full max-w-full sm:max-w-[440px] md:max-w-[460px] min-h-screen bg-black text-white flex flex-col relative shadow-2xl sm:my-6 sm:rounded-[44px] sm:border sm:border-zinc-800/80 sm:overflow-clip selection:bg-lime-400 selection:text-black"
      data-purpose="cofrinho-main-shell"
    >
      {/* Dynamic Glowing Mesh Aurora Gradient FIXO no viewport do container com transição suave entre abas */}
      <div className="fixed top-0 left-1/2 -translate-x-1/2 w-full max-w-full sm:max-w-[440px] md:max-w-[460px] h-screen pointer-events-none overflow-hidden z-0">
        {/* Glows da Tela Inicial (Aurora Vibrante Neon) */}
        <div
          className={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
            currentTab === "home" ? "opacity-100" : "opacity-0"
          }`}
        >
          {/* Glow Top Left (Magenta / Violeta / Indigo) */}
          <div className="absolute -top-[120px] -left-[100px] w-[360px] h-[360px] bg-gradient-to-br from-indigo-600/70 via-purple-600/55 to-pink-600/60 rounded-full blur-[85px]" />

          {/* Glow Top Right (Rosa Neon / Laranja / Âmbar) */}
          <div className="absolute -top-[130px] -right-[80px] w-[360px] h-[360px] bg-gradient-to-bl from-rose-500/80 via-orange-500/45 to-amber-500/35 rounded-full blur-[90px]" />

          {/* Glow Central Meio (Ciano / Turquesa / Esmeralda) */}
          <div className="absolute top-[220px] left-[15%] w-[300px] h-[280px] bg-gradient-to-b from-cyan-500/25 via-teal-500/20 to-transparent rounded-full blur-[80px]" />

          {/* Glow Inferior Suave (Azul Profundo / Roxo) */}
          <div className="absolute bottom-10 left-[10%] w-[320px] h-[260px] bg-gradient-to-t from-purple-900/30 via-indigo-800/20 to-transparent rounded-full blur-[90px]" />
        </div>

        {/* Glows da Tela de Extrato (Ambient Dark Emerald Glass) */}
        <div
          className={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
            currentTab === "extrato" ? "opacity-100" : "opacity-0"
          }`}
        >
          {/* Glow Superior Suave Esmeralda/Lime */}
          <div className="absolute -top-[100px] left-[15%] w-[340px] h-[320px] bg-gradient-to-b from-lime-500/15 via-emerald-600/10 to-transparent rounded-full blur-[90px]" />

          {/* Glow Inferior Suave Roxo Profundo */}
          <div className="absolute bottom-16 right-[5%] w-[320px] h-[300px] bg-gradient-to-t from-purple-900/20 via-zinc-900/30 to-transparent rounded-full blur-[85px]" />
        </div>
      </div>

      {/* Área de Conteúdo com Transição Suave (Cross-Fade e Leve Deslizamento) */}
      <div className="relative w-full flex-1">
        {/* View da Tela Inicial */}
        <div
          className={`w-full transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            currentTab === "home"
              ? "opacity-100 transform-none visible relative"
              : "opacity-0 translate-y-2 pointer-events-none absolute top-0 left-0 w-full invisible h-0 overflow-hidden"
          }`}
        >
          <DashboardClient
            embedded
            initialData={initialDashboardData}
            allTransactions={initialExtratoData.transactions}
            allCategories={initialExtratoData.categories || []}
            initialPeople={initialExtratoData.people || []}
            initialPersonDebts={initialExtratoData.personDebts || []}
            isPrivacyHidden={isPrivacyHidden}
            onTogglePrivacy={() => setIsPrivacyHidden((prev) => !prev)}
            onNavigateToExtrato={(options) => {
              if (options?.cardId) {
                setExtratoFilterRequest({
                  cardId: options.cardId,
                  period: options.period ?? "invoice",
                  nonce: Date.now(),
                });
              }
              handleSwitchTab("extrato");
            }}
            onNavigateToFluxo={() => handleSwitchTab("fluxo")}
            onSelectTransaction={handleOpenTransactionDetail}
            onAskCofrinho={() => openAiChat()}
            onOpenMascot={() => openAiChat()}
            onOpenGoals={() => setIsGoalsOpen(true)}
            onOpenProfile={() => setIsSettingsOpen(true)}
            userAvatarUrl={customAvatarUrl}
          />
        </div>

        {/* View da Tela de Extrato */}
        <div
          className={`w-full transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            currentTab === "extrato"
              ? "opacity-100 transform-none visible relative"
              : "opacity-0 translate-y-2 pointer-events-none absolute top-0 left-0 w-full invisible h-0 overflow-hidden"
          }`}
        >
          <ExtratoClient
            embedded
            initialData={initialExtratoData}
            isPrivacyHidden={isPrivacyHidden}
            onTogglePrivacy={() => setIsPrivacyHidden((prev) => !prev)}
            onNavigateToHome={() => handleSwitchTab("home")}
            onAskCofrinho={() => openAiChat()}
            onOpenMascot={() => openAiChat()}
            onOverlayChange={setIsExtratoOverlayOpen}
            externalTxOpenRequest={txDetailRequest}
            externalFilterRequest={extratoFilterRequest}
          />
        </div>

        {/* View da Tela de Fluxo de Caixa */}
        <div
          className={`w-full transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            currentTab === "fluxo"
              ? "opacity-100 transform-none visible relative"
              : "opacity-0 translate-y-2 pointer-events-none absolute top-0 left-0 w-full invisible h-0 overflow-hidden"
          }`}
        >
          <FluxoDeCaixaClient
            initialExtratoData={initialExtratoData}
            isPrivacyHidden={isPrivacyHidden}
            onTogglePrivacy={() => setIsPrivacyHidden((prev) => !prev)}
            onNavigateHome={() => handleSwitchTab("home")}
            onNavigateToExtrato={() => handleSwitchTab("extrato")}
            onSelectTransaction={handleOpenTransactionDetail}
          />
        </div>
      </div>

      {/* Floating Liquid Glass Dock FIXO e PERMANENTE (oculto na aba de fluxo e quando modal estiver aberto na aba de extrato) */}
      <FloatingCofrinhoDock
        hidden={currentTab === "fluxo" || isExtratoOverlayOpen}
        activeTab={currentTab === "fluxo" ? "home" : currentTab}
        onNavigateHome={() => handleSwitchTab("home")}
        onTransfer={() => handleSwitchTab("extrato")}
        onAskCofrinho={(prompt) => openAiChat(prompt)}
        onOpenMascot={() => openAiChat()}
      />

      {/* Chat IA Cofrinho */}
      <AiChatDrawer
        isOpen={isAiChatOpen}
        onClose={() => {
          setIsAiChatOpen(false);
          setInitialChatPrompt(undefined);
        }}
        initialPrompt={initialChatPrompt}
        context={{
          totalBalance: initialDashboardData.totalAccountsBalance,
          monthlySpending: initialDashboardData.monthOverview.totalSpent,
          safeToSpend: initialDashboardData.safeToSpend.amount,
          accounts: initialDashboardData.accounts,
          creditCards: initialDashboardData.creditCards,
          categories: initialExtratoData.categories || [],
          people: initialExtratoData.people || [],
          goals,
        }}
      />

      {/* Modal de Metas */}
      <BottomSheetModal
        isOpen={isGoalsOpen}
        onClose={() => {
          setIsGoalsOpen(false);
          refreshGoals();
        }}
        ariaLabel="Metas e Cofrinhos"
      >
        <GoalsScreen
          key={goalsVersion}
          initialGoals={goals}
          onClose={() => {
            setIsGoalsOpen(false);
            refreshGoals();
          }}
        />
      </BottomSheetModal>

      {/* Modal de Configurações e Segurança */}
      <BottomSheetModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        ariaLabel="Configurações e Segurança"
      >
        <SettingsSecurityScreen
          onClose={() => setIsSettingsOpen(false)}
          onAvatarUpdated={(nextUrl) => setCustomAvatarUrl(nextUrl)}
        />
      </BottomSheetModal>
    </main>
  );
}
