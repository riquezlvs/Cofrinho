import "server-only";

import { Resend } from "resend";

export type SecurityEmailSeverity = "info" | "warning" | "critical";

export interface SendSecurityAlertEmailParams {
  to: string;
  eventType: string;
  severity: SecurityEmailSeverity;
  title: string;
  summary: string;
  ipMasked?: string;
  userAgent?: string;
  path?: string;
  metadata?: Record<string, unknown>;
}

export interface SendSecurityAlertEmailResult {
  sent: boolean;
  skipped?: string;
  error?: string;
  id?: string;
}

const NON_CRITICAL_COOLDOWN_MS = 2 * 60 * 1000;
const recentEmailCooldowns = new Map<string, number>();

export function isEmailProviderConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSaoPauloTimestamp(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "medium",
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function getSeverityBadge(severity: SecurityEmailSeverity): {
  label: string;
  bg: string;
  fg: string;
  border: string;
} {
  switch (severity) {
    case "critical":
      return {
        label: "CRÍTICO",
        bg: "#3b0d12",
        fg: "#ff5a6b",
        border: "#ff5a6b",
      };
    case "warning":
      return {
        label: "ATENÇÃO",
        bg: "#2d2204",
        fg: "#facc15",
        border: "#facc15",
      };
    default:
      return {
        label: "INFORMATIVO",
        bg: "#162404",
        fg: "#ccff00",
        border: "#ccff00",
      };
  }
}

function renderMetadataRows(metadata?: Record<string, unknown>): string {
  if (!metadata || Object.keys(metadata).length === 0) {
    return "";
  }

  const rows = Object.entries(metadata)
    .slice(0, 12)
    .map(([key, val]) => {
      const renderedVal =
        typeof val === "string"
          ? val
          : val === null || val === undefined
            ? "-"
            : JSON.stringify(val);

      return `
        <tr>
          <td style="padding: 6px 0; color: #9ca3af; font-size: 12px; width: 140px; vertical-align: top;">${escapeHtml(key)}</td>
          <td style="padding: 6px 0; color: #f3f4f6; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-word;">${escapeHtml(renderedVal.slice(0, 300))}</td>
        </tr>
      `;
    })
    .join("");

  return `
    <div style="margin-top: 20px; padding-top: 16px; border-top: 1px solid #222222;">
      <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #ccff00; margin-bottom: 8px; font-weight: 700;">Detalhes adicionais</div>
      <table style="width: 100%; border-collapse: collapse;">${rows}</table>
    </div>
  `;
}

function buildSecurityEmailHtml(params: SendSecurityAlertEmailParams): string {
  const badge = getSeverityBadge(params.severity);
  const timestamp = formatSaoPauloTimestamp();
  const safeTitle = escapeHtml(params.title);
  const safeSummary = escapeHtml(params.summary);
  const safeEventType = escapeHtml(params.eventType);
  const safeIp = escapeHtml(params.ipMasked || "não identificado");
  const safeUa = escapeHtml((params.userAgent || "não identificado").slice(0, 220));
  const safePath = escapeHtml(params.path || "-");

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
</head>
<body style="margin: 0; padding: 24px 16px; background-color: #000000; color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
  <div style="max-width: 560px; margin: 0 auto; background-color: #0b0b0b; border: 1px solid #222222; border-radius: 16px; overflow: hidden;">
    <div style="padding: 20px 24px; border-bottom: 1px solid #1f1f1f; display: flex; align-items: center; justify-content: space-between;">
      <div>
        <span style="display: inline-block; font-size: 18px; font-weight: 800; letter-spacing: -0.02em; color: #ccff00;">Cofrinho</span>
        <span style="font-size: 12px; color: #9ca3af; margin-left: 8px;">Central de Segurança</span>
      </div>
    </div>
    <div style="padding: 24px;">
      <div style="margin-bottom: 16px;">
        <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; background-color: ${badge.bg}; color: ${badge.fg}; border: 1px solid ${badge.border};">
          ${badge.label}
        </span>
        <span style="font-size: 12px; color: #6b7280; margin-left: 10px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">${safeEventType}</span>
      </div>

      <h1 style="margin: 0 0 12px; font-size: 20px; line-height: 1.3; font-weight: 700; color: #ffffff;">${safeTitle}</h1>
      <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #d1d5db;">${safeSummary}</p>

      <div style="background-color: #121212; border: 1px solid #262626; border-radius: 12px; padding: 16px;">
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 5px 0; color: #9ca3af; font-size: 12px; width: 140px;">Horário (BRT)</td>
            <td style="padding: 5px 0; color: #ffffff; font-size: 12px;">${escapeHtml(timestamp)}</td>
          </tr>
          <tr>
            <td style="padding: 5px 0; color: #9ca3af; font-size: 12px;">IP (mascarado)</td>
            <td style="padding: 5px 0; color: #ccff00; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">${safeIp}</td>
          </tr>
          <tr>
            <td style="padding: 5px 0; color: #9ca3af; font-size: 12px;">Rota</td>
            <td style="padding: 5px 0; color: #f3f4f6; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">${safePath}</td>
          </tr>
          <tr>
            <td style="padding: 5px 0; color: #9ca3af; font-size: 12px; vertical-align: top;">Dispositivo / UA</td>
            <td style="padding: 5px 0; color: #d1d5db; font-size: 12px; word-break: break-word;">${safeUa}</td>
          </tr>
        </table>
        ${renderMetadataRows(params.metadata)}
      </div>

      <p style="margin: 20px 0 0; font-size: 12px; line-height: 1.5; color: #9ca3af;">
        Se você não reconhece esta atividade, acesse o painel de Segurança do Cofrinho imediatamente para revisar dispositivos confiáveis, ativar/revisar seu 2FA ou ativar o bloqueio de emergência.
      </p>
    </div>
    <div style="padding: 14px 24px; background-color: #050505; border-top: 1px solid #1a1a1a; font-size: 11px; color: #6b7280;">
      Alerta automático de segurança • Cofrinho PWA
    </div>
  </div>
</body>
</html>`;
}

export async function sendSecurityAlertEmail(
  params: SendSecurityAlertEmailParams
): Promise<SendSecurityAlertEmailResult> {
  try {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      return { sent: false, skipped: "provider_not_configured" };
    }

    const to = params.to?.trim();
    if (!to) {
      return { sent: false, skipped: "missing_recipient" };
    }

    const now = Date.now();
    const cooldownKey = `${to.toLowerCase()}:${params.eventType}`;
    if (params.severity !== "critical") {
      const lastSentAt = recentEmailCooldowns.get(cooldownKey);
      if (lastSentAt && now - lastSentAt < NON_CRITICAL_COOLDOWN_MS) {
        return { sent: false, skipped: "cooldown_active" };
      }
    }

    const from =
      process.env.SECURITY_EMAIL_FROM?.trim() ||
      "Cofrinho Segurança <onboarding@resend.dev>";

    const resend = new Resend(apiKey);
    const { data, error } = await resend.emails.send({
      from,
      to,
      subject: `[Cofrinho Segurança] ${params.title}`,
      html: buildSecurityEmailHtml(params),
    });

    if (error) {
      console.error("[Cofrinho Security] Falha ao enviar e-mail de alerta:", error.message);
      return { sent: false, error: error.message };
    }

    recentEmailCooldowns.set(cooldownKey, now);
    if (recentEmailCooldowns.size > 500) {
      for (const [k, ts] of recentEmailCooldowns.entries()) {
        if (now - ts >= NON_CRITICAL_COOLDOWN_MS) {
          recentEmailCooldowns.delete(k);
        }
      }
    }

    return { sent: true, id: data?.id };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro desconhecido ao enviar alerta.";
    console.error("[Cofrinho Security] Exceção ao enviar e-mail:", message);
    return { sent: false, error: message };
  }
}
