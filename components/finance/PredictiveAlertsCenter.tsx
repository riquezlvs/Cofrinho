"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Bell,
  BellRing,
  CheckCircle2,
  CreditCard,
  Flame,
  Info,
  Repeat,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { OverlayScreenShell } from "@/components/ui/OverlayScreenShell";
import { Portal } from "@/components/ui/Portal";
import { AlertCategory, AlertSeverity, PredictiveAlert } from "@/lib/wrappedAndAlerts";

export interface PredictiveAlertsCenterProps {
  isOpen: boolean;
  onClose: () => void;
  alerts: PredictiveAlert[];
  isPrivacyHidden: boolean;
  onTogglePrivacy?: () => void;
  onOpenWrapped?: () => void;
  variant?: "overlay" | "popover";
}

type AlertFilter = "all" | "high" | "medium";

const emptySubscribe = () => () => {};

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function maskCurrencyInText(text: string, isPrivacyHidden: boolean): string {
  if (!isPrivacyHidden) return text;
  return text.replace(/R\$\s?[\d.,]+/g, "R$ •••••");
}

function getSeverityMeta(severity: AlertSeverity): {
  label: string;
  dotClass: string;
  labelClass: string;
} {
  if (severity === "high") {
    return {
      label: "Urgente",
      dotClass: "bg-rose-500",
      labelClass: "text-rose-400",
    };
  }
  if (severity === "medium") {
    return {
      label: "Atenção",
      dotClass: "bg-amber-400",
      labelClass: "text-amber-400",
    };
  }
  return {
    label: "Informativo",
    dotClass: "bg-zinc-600",
    labelClass: "text-zinc-500",
  };
}

function getCategoryIcon(category: AlertCategory) {
  const cls = "w-4 h-4 text-zinc-400 stroke-[1.75]";
  switch (category) {
    case "budget":
      return <Flame className={cls} />;
    case "card":
      return <CreditCard className={cls} />;
    case "subscription":
      return <Repeat className={cls} />;
    case "split":
      return <Users className={cls} />;
    case "wrapped":
      return <Sparkles className={cls} />;
    default:
      return <Info className={cls} />;
  }
}

export function PredictiveAlertsCenter({
  isOpen,
  onClose,
  alerts,
  isPrivacyHidden,
  onTogglePrivacy,
  onOpenWrapped,
  variant = "overlay",
}: PredictiveAlertsCenterProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || variant !== "popover") return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        const targetEl = e.target as HTMLElement | null;
        if (targetEl?.closest('[data-alerts-trigger="true"]')) return;
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [isOpen, variant, onClose]);
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [activeFilter, setActiveFilter] = useState<AlertFilter>("all");
  const [permissionOverride, setPermissionOverride] = useState<
    NotificationPermission | "unsupported" | null
  >(null);
  const [isRegisteringPush, setIsRegisteringPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);

  const effectivePermission: NotificationPermission | "unsupported" =
    permissionOverride ??
    (isClient
      ? "Notification" in window
        ? Notification.permission
        : "unsupported"
      : "default");

  const highCount = useMemo(
    () => alerts.filter((a) => a.severity === "high").length,
    [alerts]
  );
  const mediumCount = useMemo(
    () => alerts.filter((a) => a.severity === "medium").length,
    [alerts]
  );

  const filteredAlerts = useMemo(() => {
    if (activeFilter === "high") return alerts.filter((a) => a.severity === "high");
    if (activeFilter === "medium") return alerts.filter((a) => a.severity === "medium");
    return alerts;
  }, [alerts, activeFilter]);

  const handleEnableNotifications = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermissionOverride("unsupported");
      setPushFeedback("Seu navegador atual não suporta notificações push locais.");
      return;
    }

    setIsRegisteringPush(true);
    setPushFeedback(null);

    try {
      let registration: ServiceWorkerRegistration | undefined;
      if ("serviceWorker" in navigator) {
        registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        await navigator.serviceWorker.ready;
      }

      const permission = await Notification.requestPermission();
      setPermissionOverride(permission);

      if (permission === "granted") {
        const title = "Alertas do Cofrinho ativados";
        const options: NotificationOptions = {
          body: "Você receberá avisos de fechamento de fatura, assinaturas e ritmo de gastos.",
          tag: "cofrinho-alerts-confirmation",
          data: { url: "/" },
        };

        if (registration && typeof registration.showNotification === "function") {
          await registration.showNotification(title, options);
        } else {
          new Notification(title, options);
        }

        setPushFeedback("Notificações ativadas e aviso de confirmação enviado.");
      } else if (permission === "denied") {
        setPushFeedback(
          "Permissão bloqueada. Habilite as notificações nas configurações do navegador para este site."
        );
      } else {
        setPushFeedback("Permissão pendente. Clique novamente para confirmar.");
      }
    } catch {
      setPushFeedback("Não foi possível registrar as notificações neste momento.");
    } finally {
      setIsRegisteringPush(false);
    }
  };

  const handleOpenWrapped = () => {
    onClose();
    onOpenWrapped?.();
  };

  const alertsBody = (
    <div
      className={`flex-1 overflow-y-auto ${
        variant === "popover" ? "px-4 pb-5" : "no-scrollbar bg-black px-5 pb-10"
      }`}
    >
      {/* Cabeçalho editorial (apenas no overlay fullscreen mobile) */}
      {variant !== "popover" && (
        <div className="pt-2 pb-5 border-b border-zinc-900">
          <h1 className="text-2xl font-bold tracking-tight text-white">Notificações</h1>
          <p className="text-xs text-zinc-500 mt-1">
            Alertas de faturas, ritmo de gastos, assinaturas e vencimentos.
          </p>
        </div>
      )}

        {/* Notificações no navegador (sem fundo/card) */}
        <div className="py-4 border-b border-zinc-900 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="mt-0.5 text-zinc-400 shrink-0">
                {effectivePermission === "granted" ? (
                  <BellRing className="w-4 h-4" />
                ) : (
                  <Bell className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-white">
                    Alertas no navegador
                  </p>
                  {effectivePermission === "granted" && (
                    <span className="text-[11px] font-medium text-zinc-400">
                      • Ativo
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                  {effectivePermission === "granted"
                    ? "Service Worker ativo para avisos de fatura e vencimentos."
                    : effectivePermission === "denied"
                    ? "Permissão bloqueada nas configurações do navegador."
                    : effectivePermission === "unsupported"
                    ? "Recurso indisponível neste navegador."
                    : "Receba avisos antes da fatura fechar ou vencer."}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 pl-7">
            <button
              type="button"
              onClick={handleEnableNotifications}
              disabled={isRegisteringPush || effectivePermission === "unsupported"}
              className={`px-4 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                effectivePermission === "granted"
                  ? "bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-white"
                  : "bg-[#ccff00] hover:bg-[#b8e600] text-black"
              }`}
            >
              {isRegisteringPush
                ? "Ativando..."
                : effectivePermission === "granted"
                ? "Enviar teste"
                : "Ativar alertas"}
            </button>
          </div>

          {pushFeedback && (
            <p className="pl-7 text-[11px] text-zinc-400 leading-relaxed">
              {pushFeedback}
            </p>
          )}
        </div>

        {/* Atalho Cofrinho Wrapped (sem fundo/card) */}
        {onOpenWrapped && (
          <div className="py-4 border-b border-zinc-900 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="mt-0.5 text-zinc-400 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">
                  Resumo Mensal (Wrapped)
                </p>
                <p className="text-xs text-zinc-500 truncate mt-0.5">
                  Análise de gastos, benefícios e pontuação mensal
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenWrapped}
              className="px-4 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
            >
              Abrir
            </button>
          </div>
        )}

        {/* Filtros minimalistas por prioridade */}
        <div className="pt-5 pb-1 flex items-center gap-5 border-b border-zinc-900">
          {(
            [
              { id: "all", label: `Todas (${alerts.length})` },
              { id: "high", label: `Urgentes (${highCount})` },
              { id: "medium", label: `Atenção (${mediumCount})` },
            ] as const
          ).map((tab) => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  isActive
                    ? "border-white text-white"
                    : "border-transparent text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Lista de Notificações (sem fundo, separada apenas por linhas finas) */}
        {filteredAlerts.length === 0 ? (
          <div className="py-16 text-center flex flex-col items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-zinc-600 stroke-[1.75]" />
            <p className="text-sm font-semibold text-white">
              {activeFilter === "all"
                ? "Nenhuma notificação pendente"
                : "Nenhum alerta nesta categoria"}
            </p>
            <p className="text-xs text-zinc-500 max-w-[260px]">
              Seu ritmo de gastos, faturas e assinaturas estão dentro do esperado.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-zinc-900">
            {filteredAlerts.map((alert) => {
              const severityMeta = getSeverityMeta(alert.severity);
              const isWrappedAction = alert.category === "wrapped" && Boolean(onOpenWrapped);

              return (
                <li key={alert.id} className="py-4 flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">{getCategoryIcon(alert.category)}</div>

                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${severityMeta.dotClass}`} />
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wider ${severityMeta.labelClass}`}
                        >
                          {severityMeta.label}
                        </span>
                      </span>

                      {alert.amount !== undefined && (
                        <span
                          className={`text-xs font-semibold text-white tabular-nums ${
                            isPrivacyHidden ? "balance-blur" : ""
                          }`}
                        >
                          {formatBRL(alert.amount)}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold text-white leading-snug">
                      {alert.title}
                    </h3>

                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {maskCurrencyInText(alert.description, isPrivacyHidden)}
                    </p>

                    {alert.actionLabel && (
                      <div className="pt-1.5">
                        {isWrappedAction ? (
                          <button
                            type="button"
                            onClick={handleOpenWrapped}
                            className="px-4 py-1.5 rounded-full bg-[#ccff00] hover:bg-[#b8e600] text-black text-xs font-bold transition-colors cursor-pointer"
                          >
                            {alert.actionLabel}
                          </button>
                        ) : (
                          <span className="text-[11px] font-medium text-zinc-500">
                            {alert.actionLabel}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
  );

  if (variant === "popover") {
    if (!isOpen) return null;
    return (
      <Portal>
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Notificações"
          className="fixed top-[68px] right-5 lg:right-7 z-[120] w-[400px] max-w-[calc(100vw-2rem)] max-h-[76vh] rounded-2xl bg-[#0e0e15]/95 backdrop-blur-2xl border border-white/[0.14] shadow-[0_24px_64px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150"
        >
          <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0 bg-white/[0.02]">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#ccff00]" />
              <span className="text-sm font-bold text-white">Notificações</span>
              {alerts.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#ccff00]/15 text-[#ccff00] text-[10px] font-bold tabular-nums">
                  {alerts.length}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar notificações"
              className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {alertsBody}
        </div>
      </Portal>
    );
  }

  return (
    <OverlayScreenShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Notificações"
      ambientVariant="none"
      isPrivacyHidden={isPrivacyHidden}
      onTogglePrivacy={onTogglePrivacy}
      centerSlot={
        <span className="text-sm font-semibold text-white tracking-tight">
          Notificações
        </span>
      }
    >
      {alertsBody}
    </OverlayScreenShell>
  );
}
