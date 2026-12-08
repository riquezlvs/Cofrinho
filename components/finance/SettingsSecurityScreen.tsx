"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  History,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  User,
  X,
} from "lucide-react";
import { createClient as createBrowserSupabase } from "@/lib/supabase/client";

export interface SettingsSecurityScreenProps {
  onClose?: () => void;
  onAvatarUpdated?: (avatarUrl: string | null) => void;
}

type SettingsTab = "conta" | "alertas" | "mfa" | "auditoria";

interface SecuritySettingsDto {
  user_id: string;
  alert_email: string | null;
  notify_on_login: boolean;
  notify_on_failed_login: boolean;
  notify_on_suspicious_activity: boolean;
  notify_on_pluggy_events: boolean;
  notify_on_destructive_actions: boolean;
  notify_on_large_transaction: boolean;
  large_transaction_threshold: number;
  account_locked: boolean;
  locked_at: string | null;
  locked_reason: string | null;
}

interface MfaFactorDto {
  id: string;
  friendlyName: string | null;
  factorType: string;
  status: string;
}

interface TrustedDeviceDto {
  id: string;
  device_label: string | null;
  ip_masked: string | null;
  first_seen_at: string;
  last_seen_at: string;
  is_revoked: boolean;
}

interface AuditLogDto {
  id: string;
  event_type: string;
  severity: "info" | "warning" | "critical";
  ip_masked: string | null;
  user_agent: string | null;
  path: string | null;
  details: Record<string, unknown>;
  email_sent: boolean;
  created_at: string;
}

interface OpenFinanceConnectionDto {
  id: string;
  institution_name: string | null;
  status: string | null;
  last_sync_at: string | null;
  created_at: string;
}

interface SecurityOverviewResponse {
  user: {
    id: string;
    email: string | null;
    name: string;
    avatarUrl?: string | null;
  };
  aal: string | null;
  settings: SecuritySettingsDto;
  emailProviderConfigured: boolean;
  allowlistEnabled: boolean;
  mfaFactors: MfaFactorDto[];
  trustedDevices: TrustedDeviceDto[];
  auditLogs: AuditLogDto[];
}

const EVENT_LABELS: Record<string, string> = {
  login_success: "Login realizado",
  login_failed: "Falha no login",
  login_rate_limited: "Bloqueio por excesso de logins",
  unauthorized_email_login: "E-mail fora da allowlist bloqueado",
  new_device_login: "Novo dispositivo ou IP detectado",
  logout: "Logout realizado",
  mfa_verified: "Código 2FA verificado",
  mfa_failed: "Falha na verificação 2FA",
  mfa_rate_limited: "Bloqueio por tentativas de 2FA",
  mfa_disabled: "2FA desativado",
  security_settings_updated: "Preferências de segurança salvas",
  security_test_email: "E-mail de teste solicitado",
  trusted_device_revoked: "Dispositivo confiável revogado",
  account_panic_locked: "Conta travada (Modo Pânico)",
  account_unlocked: "Conta desbloqueada",
  account_unlock_failed: "Falha ao desbloquear conta",
  pluggy_bank_connected: "Banco conectado (Open Finance)",
  pluggy_bank_disconnected: "Banco desconectado (Open Finance)",
  pluggy_connect_token_created: "Token Open Finance gerado",
  pluggy_webhook_invalid_signature: "Webhook Pluggy rejeitado",
  pluggy_item_error: "Erro na conexão Open Finance",
  pluggy_hijack_attempt: "Tentativa de vínculo não autorizado",
  sqli_attempt: "Tentativa de injeção bloqueada",
  account_deleted: "Conta financeira removida",
  credit_card_deleted: "Cartão removido",
  transaction_deleted: "Transação removida",
  goal_deleted: "Meta removida",
  event_deleted: "Evento removido",
  large_transaction_created: "Transação de alto valor",
};

function summarizeUserAgent(ua?: string | null): string {
  if (!ua || ua === "unknown") return "Dispositivo não identificado";
  const lower = ua.toLowerCase();

  let browser = "Navegador";
  if (lower.includes("edg/")) browser = "Edge";
  else if (lower.includes("opr/") || lower.includes("opera")) browser = "Opera";
  else if (lower.includes("chrome/") && !lower.includes("edg/")) browser = "Chrome";
  else if (lower.includes("firefox/")) browser = "Firefox";
  else if (lower.includes("safari/") && !lower.includes("chrome/")) browser = "Safari";

  let os = "Sistema";
  if (lower.includes("iphone")) os = "iPhone";
  else if (lower.includes("ipad")) os = "iPad";
  else if (lower.includes("android")) os = "Android";
  else if (lower.includes("windows")) os = "Windows";
  else if (lower.includes("mac os x") || lower.includes("macintosh")) os = "macOS";
  else if (lower.includes("linux")) os = "Linux";

  return `${browser} • ${os}`;
}

function formatDateTimePtBr(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function resizeImageFileToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Não foi possível ler a imagem."));
      el.src = objectUrl;
    });

    const targetSize = 256;
    const canvas = document.createElement("canvas");
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas indisponível neste navegador.");
    }

    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = Math.max(0, (img.naturalWidth - side) / 2);
    const sy = Math.max(0, (img.naturalHeight - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function SettingsSecurityScreen({
  onClose,
  onAvatarUpdated,
}: SettingsSecurityScreenProps) {
  const router = useRouter();
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<SettingsTab>("conta");
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<SecurityOverviewResponse | null>(null);
  const [connections, setConnections] = useState<OpenFinanceConnectionDto[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);

  // Feedback global da tela
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Aba Conta: Senha, Sessões, Modo Pânico
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [sessionBusy, setSessionBusy] = useState<"local" | "global" | null>(null);
  const [confirmPanic, setConfirmPanic] = useState(false);
  const [panicBusy, setPanicBusy] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState("");

  // Aba Alertas
  const [alertEmail, setAlertEmail] = useState("");
  const [notifyOnLogin, setNotifyOnLogin] = useState(true);
  const [notifyOnFailedLogin, setNotifyOnFailedLogin] = useState(true);
  const [notifyOnSuspicious, setNotifyOnSuspicious] = useState(true);
  const [notifyOnPluggy, setNotifyOnPluggy] = useState(true);
  const [notifyOnDestructive, setNotifyOnDestructive] = useState(true);
  const [notifyOnLargeTx, setNotifyOnLargeTx] = useState(false);
  const [largeTxThreshold, setLargeTxThreshold] = useState("1000");
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);

  // Aba 2FA & Open Finance
  const [enrollingMfa, setEnrollingMfa] = useState(false);
  const [enrollData, setEnrollData] = useState<{
    factorId: string;
    qrCode: string;
    secret: string;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [verifyingMfa, setVerifyingMfa] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [confirmDisableFactorId, setConfirmDisableFactorId] = useState<string | null>(
    null
  );
  const [disablingMfa, setDisablingMfa] = useState(false);
  const [confirmDisconnectId, setConfirmDisconnectId] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [revokingDeviceId, setRevokingDeviceId] = useState<string | null>(null);

  const applyOverview = useCallback((data: SecurityOverviewResponse) => {
    setOverview(data);
    setAlertEmail(data.settings.alert_email ?? data.user.email ?? "");
    setNotifyOnLogin(data.settings.notify_on_login);
    setNotifyOnFailedLogin(data.settings.notify_on_failed_login);
    setNotifyOnSuspicious(data.settings.notify_on_suspicious_activity);
    setNotifyOnPluggy(data.settings.notify_on_pluggy_events);
    setNotifyOnDestructive(data.settings.notify_on_destructive_actions);
    setNotifyOnLargeTx(data.settings.notify_on_large_transaction);
    setLargeTxThreshold(String(data.settings.large_transaction_threshold ?? 1000));
  }, []);

  const loadConnections = useCallback(async () => {
    setConnectionsLoading(true);
    try {
      const res = await fetch("/api/open-finance/connections");
      if (!res.ok) {
        setConnections([]);
        return;
      }
      const data = (await res.json()) as {
        connections?: OpenFinanceConnectionDto[];
      };
      setConnections(data.connections ?? []);
    } catch {
      setConnections([]);
    } finally {
      setConnectionsLoading(false);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/security/settings");
      const data = (await res.json().catch(() => null)) as
        | (SecurityOverviewResponse & { error?: string })
        | null;

      if (!res.ok || !data || !data.settings) {
        setFeedback({
          type: "error",
          message:
            data?.error || "Não foi possível carregar as configurações de segurança.",
        });
        return;
      }

      applyOverview(data);
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao buscar configurações.",
      });
    } finally {
      setLoading(false);
    }
  }, [applyOverview]);

  useEffect(() => {
    let active = true;

    fetch("/api/security/settings")
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as
          | (SecurityOverviewResponse & { error?: string })
          | null;
        if (!active) return;
        if (!res.ok || !data || !data.settings) {
          setFeedback({
            type: "error",
            message:
              data?.error ||
              "Não foi possível carregar as configurações de segurança.",
          });
          return;
        }
        applyOverview(data);
      })
      .catch(() => {
        if (active) {
          setFeedback({
            type: "error",
            message: "Erro de conexão ao buscar configurações.",
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    fetch("/api/open-finance/connections")
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setConnections([]);
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          connections?: OpenFinanceConnectionDto[];
        };
        if (active) {
          setConnections(data.connections ?? []);
        }
      })
      .catch(() => {
        if (active) setConnections([]);
      });

    return () => {
      active = false;
    };
  }, [applyOverview]);

  const handleAvatarSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setFeedback({
        type: "error",
        message: "Escolha uma imagem PNG, JPEG ou WEBP.",
      });
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setFeedback({
        type: "error",
        message: "A imagem deve ter no máximo 8 MB.",
      });
      return;
    }

    setFeedback(null);
    setAvatarSaving(true);
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      const res = await fetch("/api/security/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarDataUrl: dataUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        avatarUrl?: string | null;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível atualizar a foto.",
        });
        return;
      }

      const nextUrl = data.avatarUrl ?? null;
      setOverview((prev) =>
        prev ? { ...prev, user: { ...prev.user, avatarUrl: nextUrl } } : prev
      );
      onAvatarUpdated?.(nextUrl);
      setFeedback({
        type: "success",
        message: "Foto de perfil atualizada!",
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Não foi possível processar a imagem selecionada.",
      });
    } finally {
      setAvatarSaving(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setFeedback(null);
    setAvatarSaving(true);
    try {
      const res = await fetch("/api/security/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarDataUrl: null }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível remover a foto.",
        });
        return;
      }

      setOverview((prev) =>
        prev ? { ...prev, user: { ...prev.user, avatarUrl: null } } : prev
      );
      onAvatarUpdated?.(null);
      setFeedback({
        type: "success",
        message: "Foto removida. Ícone padrão restaurado.",
      });
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao remover a foto de perfil.",
      });
    } finally {
      setAvatarSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (newPassword.length < 6) {
      setFeedback({
        type: "error",
        message: "A nova senha deve ter pelo menos 6 caracteres.",
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      setFeedback({
        type: "error",
        message: "A confirmação da senha não confere.",
      });
      return;
    }

    setPasswordSaving(true);
    try {
      const supabase = createBrowserSupabase();
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        setFeedback({
          type: "error",
          message: "Não foi possível atualizar a senha. Faça login novamente e tente de novo.",
        });
        return;
      }

      setNewPassword("");
      setConfirmPassword("");
      setFeedback({
        type: "success",
        message: "Senha alterada com sucesso!",
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao alterar a senha.",
      });
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleLogout = async (scope: "local" | "global") => {
    setFeedback(null);
    setSessionBusy(scope);
    try {
      const res = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });

      if (!res.ok) {
        setFeedback({
          type: "error",
          message: "Não foi possível encerrar a sessão.",
        });
        return;
      }

      onClose?.();
      router.push("/login");
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao encerrar sessão.",
      });
    } finally {
      setSessionBusy(null);
    }
  };

  const handlePanicLock = async () => {
    setFeedback(null);
    setPanicBusy(true);
    try {
      const res = await fetch("/api/security/panic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lock" }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível travar a conta.",
        });
        return;
      }

      onClose?.();
      router.push("/login?locked=1");
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao ativar Modo Pânico.",
      });
    } finally {
      setPanicBusy(false);
    }
  };

  const handlePanicUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setPanicBusy(true);
    try {
      const res = await fetch("/api/security/panic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "unlock",
          password: unlockPassword,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível desbloquear a conta.",
        });
        return;
      }

      setUnlockPassword("");
      setFeedback({
        type: "success",
        message: "Conta desbloqueada com sucesso!",
      });
      await loadOverview();
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao desbloquear a conta.",
      });
    } finally {
      setPanicBusy(false);
    }
  };

  const handleSaveAlerts = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingAlerts(true);
    try {
      const thresholdValue = Number(largeTxThreshold.replace(",", "."));
      const res = await fetch("/api/security/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          alert_email: alertEmail.trim() || null,
          notify_on_login: notifyOnLogin,
          notify_on_failed_login: notifyOnFailedLogin,
          notify_on_suspicious_activity: notifyOnSuspicious,
          notify_on_pluggy_events: notifyOnPluggy,
          notify_on_destructive_actions: notifyOnDestructive,
          notify_on_large_transaction: notifyOnLargeTx,
          large_transaction_threshold:
            Number.isFinite(thresholdValue) && thresholdValue >= 1
              ? thresholdValue
              : 1000,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível salvar as preferências.",
        });
        return;
      }

      setFeedback({
        type: "success",
        message: "Preferências de alertas salvas com sucesso!",
      });
      await loadOverview();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao salvar preferências de alertas.",
      });
    } finally {
      setSavingAlerts(false);
    }
  };

  const handleSendTestEmail = async () => {
    setFeedback(null);
    setTestingEmail(true);
    try {
      const res = await fetch("/api/security/test-email", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        sent?: boolean;
        emailProviderConfigured?: boolean;
        recipientMasked?: string | null;
        error?: string | null;
      };

      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível enviar o e-mail de teste.",
        });
        return;
      }

      if (data.sent) {
        setFeedback({
          type: "success",
          message: `E-mail de teste enviado para ${data.recipientMasked || "seu e-mail"}!`,
        });
      } else if (!data.emailProviderConfigured) {
        setFeedback({
          type: "error",
          message:
            "Provedor de e-mail aguardando configuração da variável RESEND_API_KEY no servidor.",
        });
      } else {
        setFeedback({
          type: "error",
          message: data.error || "O envio foi ignorado ou bloqueado pelo provedor.",
        });
      }
      await loadOverview();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao enviar e-mail de teste.",
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const handleEnrollMfa = async () => {
    setFeedback(null);
    setEnrollingMfa(true);
    try {
      const res = await fetch("/api/auth/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "enroll" }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        factorId?: string;
        qrCode?: string;
        secret?: string;
        error?: string;
      };

      if (!res.ok || !data.factorId || !data.qrCode) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível gerar o QR Code 2FA.",
        });
        return;
      }

      setEnrollData({
        factorId: data.factorId,
        qrCode: data.qrCode,
        secret: data.secret || "",
      });
      setMfaCode("");
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao iniciar configuração do 2FA.",
      });
    } finally {
      setEnrollingMfa(false);
    }
  };

  const handleVerifyEnrollMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollData) return;
    setFeedback(null);
    setVerifyingMfa(true);
    try {
      const res = await fetch("/api/auth/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify",
          factorId: enrollData.factorId,
          code: mfaCode.replace(/\D/g, "").slice(0, 6),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Código inválido. Confira o autenticador.",
        });
        return;
      }

      setEnrollData(null);
      setMfaCode("");
      setFeedback({
        type: "success",
        message: "Autenticação em duas etapas (2FA) ativada com sucesso!",
      });
      await loadOverview();
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao validar código 2FA.",
      });
    } finally {
      setVerifyingMfa(false);
    }
  };

  const handleDisableMfa = async (factorId: string) => {
    setFeedback(null);
    setDisablingMfa(true);
    try {
      const res = await fetch("/api/auth/mfa", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível desativar o 2FA.",
        });
        return;
      }

      setConfirmDisableFactorId(null);
      setFeedback({
        type: "success",
        message: "2FA desativado com sucesso.",
      });
      await loadOverview();
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao desativar 2FA.",
      });
    } finally {
      setDisablingMfa(false);
    }
  };

  const handleDisconnectBank = async (connectionId: string) => {
    setFeedback(null);
    setDisconnectingId(connectionId);
    try {
      const res = await fetch("/api/open-finance/connections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error || "Não foi possível desconectar a instituição.",
        });
        return;
      }

      setConfirmDisconnectId(null);
      setFeedback({
        type: "success",
        message: "Conexão Open Finance removida com segurança.",
      });
      await Promise.all([loadConnections(), loadOverview()]);
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro de conexão ao remover instituição.",
      });
    } finally {
      setDisconnectingId(null);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setFeedback(null);
    setRevokingDeviceId(deviceId);
    try {
      const res = await fetch("/api/security/settings", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId }),
      });

      if (!res.ok) {
        setFeedback({
          type: "error",
          message: "Não foi possível revogar este dispositivo.",
        });
        return;
      }

      setFeedback({
        type: "success",
        message: "Dispositivo revogado com sucesso.",
      });
      await loadOverview();
    } catch {
      setFeedback({
        type: "error",
        message: "Erro ao revogar dispositivo.",
      });
    } finally {
      setRevokingDeviceId(null);
    }
  };

  const verifiedFactors = (overview?.mfaFactors ?? []).filter(
    (f) => f.factorType === "totp" && f.status === "verified"
  );

  return (
    <div className="flex flex-col gap-4 text-white">
      {/* Header do modal */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#ccff00]/15 border border-[#ccff00]/40 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-[#ccff00]" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold tracking-tight text-white truncate">
              Central de Segurança
            </h2>
            <p className="text-[11px] text-zinc-400 truncate">
              Conta, alertas, 2FA, Open Finance e auditoria
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações"
            className="w-9 h-9 rounded-full liquid-glass-btn flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            { id: "conta", label: "Conta", Icon: User },
            { id: "alertas", label: "Alertas", Icon: Bell },
            { id: "mfa", label: "2FA & Bancos", Icon: KeyRound },
            { id: "auditoria", label: "Auditoria", Icon: History },
          ] as const
        ).map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveTab(id);
                setFeedback(null);
              }}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                isActive
                  ? "bg-[#ccff00] text-black shadow-[0_0_16px_rgba(204,255,0,0.3)]"
                  : "liquid-glass-pill text-zinc-300 hover:text-white"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          );
        })}
      </div>

      {/* Feedback global */}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`rounded-[20px] px-4 py-3 text-xs font-medium flex items-start gap-2.5 ${
            feedback.type === "error"
              ? "bg-rose-500/15 border border-rose-500/35 text-rose-200"
              : "bg-lime-400/15 border border-lime-400/35 text-[#ccff00]"
          }`}
        >
          {feedback.type === "error" ? (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {loading && !overview ? (
        <div className="py-12 flex flex-col items-center justify-center gap-3 text-zinc-400">
          <Loader2 className="w-6 h-6 animate-spin text-[#ccff00]" />
          <span className="text-xs">Carregando dados de segurança...</span>
        </div>
      ) : (
        <>
          {/* ABA 1: CONTA */}
          {activeTab === "conta" && overview && (
            <div className="flex flex-col gap-4">
              {/* Perfil + Badges */}
              <div className="liquid-glass-card rounded-[24px] p-4 flex items-center gap-3.5">
                <div className="relative shrink-0">
                  <button
                    type="button"
                    disabled={avatarSaving}
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="Trocar foto de perfil"
                    className="w-16 h-16 rounded-full p-0.5 liquid-glass relative group overflow-hidden cursor-pointer disabled:opacity-60"
                  >
                    {overview.user.avatarUrl ? (
                      <img
                        src={overview.user.avatarUrl}
                        alt={overview.user.name}
                        className="w-full h-full rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full rounded-full bg-gradient-to-tr from-indigo-900 via-purple-700 to-pink-500 flex items-center justify-center text-2xl font-black select-none">
                        🐺
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-full">
                      {avatarSaving ? (
                        <Loader2 className="w-4 h-4 text-white animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4 text-white" />
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={avatarSaving}
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="Selecionar nova foto"
                    className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#ccff00] text-black flex items-center justify-center border-2 border-black shadow-md cursor-pointer disabled:opacity-60"
                  >
                    {avatarSaving ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Camera className="w-3 h-3" />
                    )}
                  </button>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleAvatarSelected(e)}
                    className="hidden"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-white truncate">
                    {overview.user.name}
                  </h3>
                  <p className="text-xs text-zinc-400 truncate">
                    {overview.user.email || "Sem e-mail"}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <button
                      type="button"
                      disabled={avatarSaving}
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/10 hover:bg-white/15 text-white border border-white/15 cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-3 h-3 text-[#ccff00]" />
                      Trocar foto
                    </button>
                    {overview.user.avatarUrl && (
                      <button
                        type="button"
                        disabled={avatarSaving}
                        onClick={() => void handleRemoveAvatar()}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 cursor-pointer disabled:opacity-50"
                      >
                        Remover foto
                      </button>
                    )}
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      <ShieldCheck className="w-3 h-3" />
                      Proteção RLS Ativa
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        overview.allowlistEnabled
                          ? "bg-[#ccff00]/15 text-[#ccff00] border-[#ccff00]/30"
                          : "bg-zinc-800 text-zinc-300 border-white/10"
                      }`}
                    >
                      <Shield className="w-3 h-3" />
                      {overview.allowlistEnabled
                        ? "Allowlist Ativa"
                        : "Allowlist Aberta"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Alterar senha */}
              <form
                onSubmit={handlePasswordChange}
                className="liquid-glass-card rounded-[24px] p-4 flex flex-col gap-3"
              >
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#ccff00]" />
                  <h4 className="text-sm font-bold text-white">Alterar senha</h4>
                </div>
                <div className="grid grid-cols-1 gap-2.5">
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Nova senha (mín. 6 caracteres)"
                    autoComplete="new-password"
                    minLength={6}
                    className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-xs text-white placeholder:text-zinc-500"
                  />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirmar nova senha"
                    autoComplete="new-password"
                    minLength={6}
                    className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-xs text-white placeholder:text-zinc-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={
                    passwordSaving || !newPassword || !confirmPassword
                  }
                  className="w-full h-10 rounded-full liquid-glass-btn text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {passwordSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5 text-[#ccff00]" />
                  )}
                  Atualizar senha
                </button>
              </form>

              {/* Sessões */}
              <div className="liquid-glass-card rounded-[24px] p-4 flex flex-col gap-2.5">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <LogOut className="w-4 h-4 text-zinc-300" />
                  Sessões ativas
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={sessionBusy !== null}
                    onClick={() => handleLogout("local")}
                    className="h-10 px-4 rounded-full liquid-glass-btn text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {sessionBusy === "local" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LogOut className="w-3.5 h-3.5" />
                    )}
                    Sair deste aparelho
                  </button>
                  <button
                    type="button"
                    disabled={sessionBusy !== null}
                    onClick={() => handleLogout("global")}
                    className="h-10 px-4 rounded-full liquid-glass-btn text-xs font-semibold text-amber-200 border-amber-400/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {sessionBusy === "global" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LogOut className="w-3.5 h-3.5" />
                    )}
                    Encerrar todas as sessões
                  </button>
                </div>
              </div>

              {/* Modo Pânico */}
              {overview.settings.account_locked ? (
                <form
                  onSubmit={handlePanicUnlock}
                  className="rounded-[24px] bg-rose-500/15 border border-rose-500/35 p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-bold text-rose-200">
                        Modo Pânico ativo
                      </h4>
                      <p className="text-xs text-rose-200/80 mt-0.5">
                        {overview.settings.locked_reason ||
                          "Sua conta está bloqueada. Digite sua senha para desbloquear."}
                      </p>
                    </div>
                  </div>
                  <input
                    type="password"
                    value={unlockPassword}
                    onChange={(e) => setUnlockPassword(e.target.value)}
                    placeholder="Digite sua senha atual para desbloquear"
                    required
                    minLength={6}
                    className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-xs text-white placeholder:text-zinc-500"
                  />
                  <button
                    type="submit"
                    disabled={panicBusy || unlockPassword.length < 6}
                    className="w-full h-11 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {panicBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Unlock className="w-4 h-4" />
                    )}
                    Desbloquear conta
                  </button>
                </form>
              ) : (
                <div className="rounded-[24px] bg-rose-950/35 border border-rose-500/30 p-4 flex flex-col gap-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-bold text-rose-200">
                        Botão de Pânico
                      </h4>
                      <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                        Trava imediatamente sua conta, revoga todos os
                        dispositivos confiáveis e encerra todas as sessões.
                      </p>
                    </div>
                  </div>

                  {!confirmPanic ? (
                    <button
                      type="button"
                      onClick={() => setConfirmPanic(true)}
                      className="w-full h-11 rounded-full liquid-glass-btn-danger text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <AlertTriangle className="w-4 h-4" />
                      Travar Conta Agora
                    </button>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <p className="text-xs font-semibold text-rose-200">
                        Tem certeza? Você precisará fazer login novamente e
                        confirmar sua senha para desbloquear.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmPanic(false)}
                          disabled={panicBusy}
                          className="flex-1 h-10 rounded-full liquid-glass-btn text-xs font-semibold text-zinc-300 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={handlePanicLock}
                          disabled={panicBusy}
                          className="flex-1 h-10 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {panicBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Lock className="w-3.5 h-3.5" />
                          )}
                          Confirmar Bloqueio
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ABA 2: ALERTAS */}
          {activeTab === "alertas" && overview && (
            <form onSubmit={handleSaveAlerts} className="flex flex-col gap-4">
              <div className="liquid-glass-card rounded-[24px] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-[#ccff00]" />
                    Provedor de e-mail (Resend)
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                      overview.emailProviderConfigured
                        ? "bg-[#ccff00]/15 text-[#ccff00] border-[#ccff00]/35"
                        : "bg-amber-500/15 text-amber-300 border-amber-500/35"
                    }`}
                  >
                    {overview.emailProviderConfigured
                      ? "Ativo"
                      : "Aguardando RESEND_API_KEY"}
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="alert-email"
                    className="text-xs font-semibold text-zinc-300"
                  >
                    E-mail para notificações de segurança
                  </label>
                  <input
                    id="alert-email"
                    type="email"
                    value={alertEmail}
                    onChange={(e) => setAlertEmail(e.target.value)}
                    placeholder="alertas@seudominio.com"
                    className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-xs text-white placeholder:text-zinc-500"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="liquid-glass-card rounded-[24px] p-4 flex flex-col gap-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Eventos monitorados
                </h4>

                {(
                  [
                    {
                      key: "login",
                      label: "Logins e novos dispositivos",
                      desc: "Notifica quando houver acesso ou novo dispositivo.",
                      checked: notifyOnLogin,
                      onChange: setNotifyOnLogin,
                    },
                    {
                      key: "failed",
                      label: "Falhas de login",
                      desc: "Notifica tentativas inválidas de senha ou 2FA.",
                      checked: notifyOnFailedLogin,
                      onChange: setNotifyOnFailedLogin,
                    },
                    {
                      key: "suspicious",
                      label: "Atividades suspeitas",
                      desc: "Bloqueios de entrada, injeções e Modo Pânico.",
                      checked: notifyOnSuspicious,
                      onChange: setNotifyOnSuspicious,
                    },
                    {
                      key: "pluggy",
                      label: "Eventos Open Finance (Pluggy)",
                      desc: "Conexões, desconexões e falhas de sincronização.",
                      checked: notifyOnPluggy,
                      onChange: setNotifyOnPluggy,
                    },
                    {
                      key: "destructive",
                      label: "Ações destrutivas",
                      desc: "Exclusão de contas, cartões, metas ou transações.",
                      checked: notifyOnDestructive,
                      onChange: setNotifyOnDestructive,
                    },
                    {
                      key: "large",
                      label: "Transações de alto valor",
                      desc: "Alerta quando uma transação atingir o limite abaixo.",
                      checked: notifyOnLargeTx,
                      onChange: setNotifyOnLargeTx,
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-3 py-1.5 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        {item.label}
                      </p>
                      <p className="text-[11px] text-zinc-400">{item.desc}</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => item.onChange(e.target.checked)}
                      className="w-5 h-5 rounded accent-[#ccff00] shrink-0 cursor-pointer"
                    />
                  </label>
                ))}

                <div className="pt-2 border-t border-white/10 flex flex-col gap-1.5">
                  <label
                    htmlFor="large-tx-threshold"
                    className="text-xs font-semibold text-zinc-300"
                  >
                    Limite para transação de alto valor (R$)
                  </label>
                  <input
                    id="large-tx-threshold"
                    type="number"
                    min={1}
                    step="0.01"
                    value={largeTxThreshold}
                    onChange={(e) => setLargeTxThreshold(e.target.value)}
                    className="w-full h-11 px-4 rounded-2xl liquid-glass-input text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="submit"
                  disabled={savingAlerts}
                  className="flex-1 h-11 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {savingAlerts ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  Salvar preferências
                </button>
                <button
                  type="button"
                  onClick={handleSendTestEmail}
                  disabled={testingEmail}
                  className="flex-1 h-11 rounded-full liquid-glass-btn text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {testingEmail ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5 text-[#ccff00]" />
                  )}
                  Enviar e-mail de teste
                </button>
              </div>
            </form>
          )}

          {/* ABA 3: 2FA & OPEN FINANCE */}
          {activeTab === "mfa" && overview && (
            <div className="flex flex-col gap-4">
              {/* 2FA */}
              <div className="liquid-glass-card rounded-[24px] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#ccff00]" />
                    <h4 className="text-sm font-bold text-white">
                      Autenticação em 2 Etapas (2FA)
                    </h4>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                      verifiedFactors.length > 0
                        ? "bg-[#ccff00]/15 text-[#ccff00] border-[#ccff00]/35"
                        : "bg-zinc-800 text-zinc-300 border-white/10"
                    }`}
                  >
                    {verifiedFactors.length > 0 ? "Ativo" : "Desativado"}
                  </span>
                </div>

                {verifiedFactors.length > 0 ? (
                  <div className="flex flex-col gap-2.5">
                    {verifiedFactors.map((factor) => (
                      <div
                        key={factor.id}
                        className="rounded-2xl liquid-glass-surface-subtle p-3 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-white">
                              {factor.friendlyName || "Cofrinho Authenticator"}
                            </p>
                            <p className="text-[11px] text-emerald-300">
                              TOTP verificado e protegendo novos logins
                            </p>
                          </div>
                          {confirmDisableFactorId !== factor.id && (
                            <button
                              type="button"
                              onClick={() => setConfirmDisableFactorId(factor.id)}
                              className="px-3 py-1.5 rounded-full liquid-glass-btn-danger text-[11px] font-bold cursor-pointer"
                            >
                              Desativar
                            </button>
                          )}
                        </div>

                        {confirmDisableFactorId === factor.id && (
                          <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-rose-200">
                              Confirmar remoção do 2FA?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDisableFactorId(null)}
                                className="px-3 py-1 rounded-full liquid-glass-btn text-[11px] cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={disablingMfa}
                                onClick={() => handleDisableMfa(factor.id)}
                                className="px-3 py-1 rounded-full bg-rose-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {disablingMfa ? "Removendo..." : "Confirmar"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : enrollData ? (
                  <form
                    onSubmit={handleVerifyEnrollMfa}
                    className="flex flex-col items-center gap-3 pt-1"
                  >
                    <p className="text-xs text-zinc-300 text-center">
                      Escaneie o QR Code abaixo no Google Authenticator, Authy
                      ou 1Password e digite o código de 6 dígitos.
                    </p>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={enrollData.qrCode}
                      alt="QR Code para autenticação em duas etapas"
                      className="w-44 h-44 rounded-2xl bg-white p-2 shadow-lg"
                    />
                    {enrollData.secret && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(enrollData.secret);
                          setCopiedSecret(true);
                          setTimeout(() => setCopiedSecret(false), 2000);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-glass-pill text-[11px] font-mono text-zinc-200 cursor-pointer"
                      >
                        {copiedSecret ? (
                          <Check className="w-3.5 h-3.5 text-[#ccff00]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedSecret ? "Chave copiada" : enrollData.secret}
                      </button>
                    )}

                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) =>
                        setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                      }
                      placeholder="000000"
                      className="w-48 h-12 px-4 rounded-2xl liquid-glass-input text-center text-lg font-mono font-bold tracking-[0.3em] text-white"
                    />

                    <div className="flex items-center gap-2 w-full">
                      <button
                        type="button"
                        onClick={() => {
                          setEnrollData(null);
                          setMfaCode("");
                        }}
                        className="flex-1 h-10 rounded-full liquid-glass-btn text-xs font-semibold text-zinc-300 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={verifyingMfa || mfaCode.length !== 6}
                        className="flex-1 h-10 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {verifyingMfa ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        Confirmar 2FA
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col gap-3">
                    <p className="text-xs text-zinc-400">
                      Adicione uma camada extra de proteção exigindo um código
                      temporário TOTP no login.
                    </p>
                    <button
                      type="button"
                      onClick={handleEnrollMfa}
                      disabled={enrollingMfa}
                      className="w-full h-11 rounded-full liquid-glass-btn-accent text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {enrollingMfa ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4" />
                      )}
                      Ativar 2FA agora
                    </button>
                  </div>
                )}
              </div>

              {/* Open Finance Connections */}
              <div className="liquid-glass-card rounded-[24px] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#ccff00]" />
                    Conexões Open Finance
                  </h4>
                  <button
                    type="button"
                    onClick={() => void loadConnections()}
                    className="p-1.5 rounded-full liquid-glass-btn text-zinc-300 hover:text-white cursor-pointer"
                    aria-label="Atualizar conexões"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        connectionsLoading ? "animate-spin" : ""
                      }`}
                    />
                  </button>
                </div>

                {connections.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    Nenhuma instituição financeira conectada no momento.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {connections.map((conn) => (
                      <div
                        key={conn.id}
                        className="rounded-2xl liquid-glass-surface-subtle p-3 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {conn.institution_name || "Instituição conectada"}
                            </p>
                            <p className="text-[11px] text-zinc-400">
                              Status: {conn.status || "ativa"} • Sync:{" "}
                              {formatDateTimePtBr(conn.last_sync_at)}
                            </p>
                          </div>
                          {confirmDisconnectId !== conn.id && (
                            <button
                              type="button"
                              onClick={() => setConfirmDisconnectId(conn.id)}
                              className="px-3 py-1.5 rounded-full liquid-glass-btn-danger text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                              Desconectar
                            </button>
                          )}
                        </div>

                        {confirmDisconnectId === conn.id && (
                          <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                            <span className="text-[11px] text-rose-200">
                              Revogar acesso desta instituição?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDisconnectId(null)}
                                className="px-3 py-1 rounded-full liquid-glass-btn text-[11px] cursor-pointer"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={disconnectingId === conn.id}
                                onClick={() => handleDisconnectBank(conn.id)}
                                className="px-3 py-1 rounded-full bg-rose-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {disconnectingId === conn.id
                                  ? "Removendo..."
                                  : "Confirmar"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Dispositivos Confiáveis */}
              <div className="liquid-glass-card rounded-[24px] p-4 flex flex-col gap-3">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-[#ccff00]" />
                  Dispositivos confiáveis
                </h4>

                {overview.trustedDevices.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    Nenhum dispositivo registrado até o momento.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {overview.trustedDevices.map((dev) => (
                      <div
                        key={dev.id}
                        className="rounded-2xl liquid-glass-surface-subtle p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-xs font-bold text-white truncate">
                              {dev.device_label || "Dispositivo"}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                dev.is_revoked
                                  ? "bg-rose-500/20 text-rose-300"
                                  : "bg-emerald-500/20 text-emerald-300"
                              }`}
                            >
                              {dev.is_revoked ? "Revogado" : "Confiável"}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 mt-0.5">
                            IP {dev.ip_masked || "—"} • Visto em{" "}
                            {formatDateTimePtBr(dev.last_seen_at)}
                          </p>
                        </div>
                        {!dev.is_revoked && (
                          <button
                            type="button"
                            disabled={revokingDeviceId === dev.id}
                            onClick={() => handleRevokeDevice(dev.id)}
                            className="px-3 py-1.5 rounded-full liquid-glass-btn text-[11px] font-semibold text-rose-200 cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            {revokingDeviceId === dev.id ? "..." : "Revogar"}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ABA 4: AUDITORIA */}
          {activeTab === "auditoria" && overview && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-400">
                  Últimos {overview.auditLogs.length} eventos registrados
                </span>
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-glass-btn text-[11px] font-semibold text-white cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Atualizar
                </button>
              </div>

              {overview.auditLogs.length === 0 ? (
                <div className="liquid-glass-card rounded-[24px] p-6 text-center text-xs text-zinc-400">
                  Nenhum evento de auditoria registrado ainda.
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {overview.auditLogs.map((log) => {
                    const badgeConfig =
                      log.severity === "critical"
                        ? {
                            label: "CRÍTICO",
                            cls: "bg-rose-500/20 text-rose-300 border-rose-500/40",
                          }
                        : log.severity === "warning"
                        ? {
                            label: "AVISO",
                            cls: "bg-amber-500/20 text-amber-300 border-amber-500/40",
                          }
                        : {
                            label: "INFO",
                            cls: "bg-[#ccff00]/15 text-[#ccff00] border-[#ccff00]/35",
                          };

                    return (
                      <div
                        key={log.id}
                        className="liquid-glass-card rounded-[20px] p-3.5 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold border shrink-0 ${badgeConfig.cls}`}
                            >
                              {badgeConfig.label}
                            </span>
                            <span className="text-xs font-bold text-white truncate">
                              {EVENT_LABELS[log.event_type] || log.event_type}
                            </span>
                          </div>
                          {log.email_sent && (
                            <span
                              title="Alerta enviado por e-mail"
                              className="text-[#ccff00] shrink-0"
                            >
                              <MailCheck className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-400">
                          <span>{formatDateTimePtBr(log.created_at)}</span>
                          <span>IP {log.ip_masked || "—"}</span>
                          <span>{summarizeUserAgent(log.user_agent)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
