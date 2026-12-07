"use client";

import React, { useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  CreditCard,
  Flame,
  Info,
  Repeat,
  Sparkles,
  Users,
} from "lucide-react";
import { BottomSheetModal } from "@/components/ui/BottomSheetModal";
import { AlertCategory, AlertSeverity, PredictiveAlert } from "@/lib/wrappedAndAlerts";

export interface PredictiveAlertsCenterProps {
  isOpen: boolean;
  onClose: () => void;
  alerts: PredictiveAlert[];
  isPrivacyHidden: boolean;
  onOpenWrapped?: () => void;
}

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
  badgeClass: string;
  cardBorderClass: string;
} {
  if (severity === "high") {
    return {
      label: "Urgente",
      badgeClass: "bg-rose-500/20 text-[#fda4af] border border-rose-400/35",
      cardBorderClass: "border-rose-500/30",
    };
  }
  if (severity === "medium") {
    return {
      label: "Atenção",
      badgeClass: "bg-amber-500/20 text-amber-300 border border-amber-400/35",
      cardBorderClass: "border-amber-400/25",
    };
  }
  return {
    label: "Insight",
    badgeClass: "bg-[#ccff00]/15 text-[#ccff00] border border-[#ccff00]/30",
    cardBorderClass: "border-white/[0.12]",
  };
}

function getCategoryIcon(category: AlertCategory) {
  switch (category) {
    case "budget":
      return <Flame className="w-4 h-4 text-amber-300" />;
    case "card":
      return <CreditCard className="w-4 h-4 text-rose-300" />;
    case "subscription":
      return <Repeat className="w-4 h-4 text-sky-300" />;
    case "split":
      return <Users className="w-4 h-4 text-emerald-300" />;
    case "wrapped":
      return <Sparkles className="w-4 h-4 text-[#ccff00]" />;
    default:
      return <Info className="w-4 h-4 text-zinc-300" />;
  }
}

export function PredictiveAlertsCenter({
  isOpen,
  onClose,
  alerts,
  isPrivacyHidden,
  onOpenWrapped,
}: PredictiveAlertsCenterProps) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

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

  const highCount = alerts.filter((a) => a.severity === "high").length;
  const mediumCount = alerts.filter((a) => a.severity === "medium").length;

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

  return (
    <BottomSheetModal
      isOpen={isOpen}
      onClose={onClose}
      title="Alertas Preditivos"
      subtitle="Radar inteligente de faturas, ritmo e assinaturas"
      ariaLabel="Central de Alertas Preditivos"
    >
      <div className="space-y-4 pb-2">
        {/* Atalho Cofrinho Wrapped */}
        {onOpenWrapped && (
          <div className="liquid-glass-card rounded-[28px] p-4 border border-[#ccff00]/25 bg-gradient-to-br from-[#ccff00]/[0.08] via-black/40 to-black/60 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#ccff00]/15 border border-[#ccff00]/35 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-[#ccff00]" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">Cofrinho Wrapped Mensal</p>
                <p className="text-xs text-zinc-400 truncate">
                  Stories com vilões, VR/VA e Score 0–100
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOpenWrapped}
              className="px-3.5 py-2 rounded-full liquid-glass-btn-accent text-xs font-black shrink-0 cursor-pointer"
            >
              Abrir
            </button>
          </div>
        )}

        {/* Card de Ativação Push / PWA */}
        <div className="liquid-glass-card rounded-[28px] p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-white/[0.06] border border-white/15 flex items-center justify-center shrink-0">
                {effectivePermission === "granted" ? (
                  <BellRing className="w-5 h-5 text-[#ccff00]" />
                ) : (
                  <Bell className="w-5 h-5 text-zinc-200" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white">Notificações no navegador</p>
                <p className="text-xs text-zinc-400">
                  {effectivePermission === "granted"
                    ? "Service Worker ativo para alertas locais e push."
                    : effectivePermission === "denied"
                    ? "Permissão bloqueada nas preferências do navegador."
                    : effectivePermission === "unsupported"
                    ? "Recurso indisponível neste navegador."
                    : "Receba alertas antes da fatura fechar ou vencer."}
                </p>
              </div>
            </div>

            {effectivePermission === "granted" && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-bold text-[#52e374] shrink-0">
                <CheckCircle2 className="w-3 h-3" />
                Ativo
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleEnableNotifications}
              disabled={isRegisteringPush || effectivePermission === "unsupported"}
              className={`w-full py-2.5 px-4 rounded-full text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 ${
                effectivePermission === "granted"
                  ? "liquid-glass-btn text-white"
                  : "liquid-glass-btn-accent"
              }`}
            >
              <BellRing className="w-4 h-4" />
              {isRegisteringPush
                ? "Ativando..."
                : effectivePermission === "granted"
                ? "Enviar notificação de teste"
                : "Ativar alertas PWA"}
            </button>
          </div>

          {pushFeedback && (
            <p className="text-[11px] text-zinc-300 bg-white/[0.04] border border-white/[0.08] rounded-xl px-3 py-2">
              {pushFeedback}
            </p>
          )}
        </div>

        {/* Resumo de Prioridades */}
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Radar de Alertas ({alerts.length})
          </span>
          <div className="flex items-center gap-1.5">
            {highCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-[#fda4af] text-[10px] font-bold">
                {highCount} urgente{highCount > 1 ? "s" : ""}
              </span>
            )}
            {mediumCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                {mediumCount} atenção
              </span>
            )}
          </div>
        </div>

        {/* Lista Priorizada de Alertas */}
        {alerts.length === 0 ? (
          <div className="liquid-glass-card rounded-[28px] p-6 text-center space-y-2">
            <AlertTriangle className="w-6 h-6 text-[#ccff00] mx-auto opacity-80" />
            <p className="text-sm font-bold text-white">Nenhum risco detectado</p>
            <p className="text-xs text-zinc-400">
              Seu ritmo de gastos, cartões e assinaturas estão sob controle.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {alerts.map((alert) => {
              const severityMeta = getSeverityMeta(alert.severity);
              const isWrappedAction = alert.category === "wrapped" && Boolean(onOpenWrapped);

              return (
                <div
                  key={alert.id}
                  className={`liquid-glass-card rounded-[28px] p-4 space-y-2.5 border ${severityMeta.cardBorderClass}`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0">
                        {getCategoryIcon(alert.category)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-white leading-snug">
                          {alert.title}
                        </h3>
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide shrink-0 ${severityMeta.badgeClass}`}
                    >
                      {severityMeta.label}
                    </span>
                  </div>

                  <p className="text-xs text-zinc-300 leading-relaxed">
                    {maskCurrencyInText(alert.description, isPrivacyHidden)}
                  </p>

                  {(alert.amount !== undefined || alert.actionLabel) && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      {alert.amount !== undefined ? (
                        <span
                          className={`text-xs font-black text-white px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 ${
                            isPrivacyHidden ? "balance-blur" : ""
                          }`}
                        >
                          {formatBRL(alert.amount)}
                        </span>
                      ) : (
                        <span />
                      )}

                      {alert.actionLabel &&
                        (isWrappedAction ? (
                          <button
                            type="button"
                            onClick={handleOpenWrapped}
                            className="px-3 py-1 rounded-full liquid-glass-pill text-[11px] font-bold text-[#ccff00] hover:border-[#ccff00]/50 cursor-pointer"
                          >
                            {alert.actionLabel}
                          </button>
                        ) : (
                          <span className="px-3 py-1 rounded-full liquid-glass-pill text-[11px] font-semibold text-zinc-200">
                            {alert.actionLabel}
                          </span>
                        ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </BottomSheetModal>
  );
}
