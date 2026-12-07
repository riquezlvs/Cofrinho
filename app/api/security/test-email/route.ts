import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  extractRequestContext,
  getOrCreateSecuritySettings,
  recordSecurityEvent,
} from "@/lib/security/audit";
import {
  isEmailProviderConfigured,
  sendSecurityAlertEmail,
} from "@/lib/security/email";
import { checkRateLimit } from "@/lib/security/rateLimit";

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export async function POST(req: Request) {
  try {
    const { user } = await requireAuth();

    const limit = await checkRateLimit(user.id, "test_email");
    if (!limit.allowed) {
      return NextResponse.json(
        {
          error:
            "Limite de testes de e-mail atingido. Aguarde alguns minutos e tente novamente.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(limit.retryAfterSeconds),
          },
        }
      );
    }

    const [settings, ctx] = await Promise.all([
      getOrCreateSecuritySettings(user.id, user.email),
      extractRequestContext(req),
    ]);

    const recipient =
      settings.alert_email?.trim() ||
      user.email?.trim() ||
      process.env.SECURITY_ALERT_EMAIL?.trim() ||
      "";

    const emailProviderConfigured = isEmailProviderConfigured();
    const recipientMasked = recipient ? maskEmail(recipient) : null;

    if (!recipient) {
      return NextResponse.json(
        {
          sent: false,
          emailProviderConfigured,
          recipientMasked: null,
          error: "Nenhum e-mail de destino configurado para alertas.",
        },
        { status: 400 }
      );
    }

    const emailResult = await sendSecurityAlertEmail({
      to: recipient,
      eventType: "security_test_email",
      severity: "info",
      title: "Teste de alerta de segurança do Cofrinho",
      summary:
        "Este é um e-mail de verificação para confirmar que os alertas de segurança da sua conta Cofrinho estão ativos e funcionando.",
      ipMasked: ctx.ipMasked,
      userAgent: ctx.userAgent,
      path: ctx.path,
      metadata: {
        solicitadoPor: recipientMasked,
      },
    });

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "settings",
      eventType: "security_test_email",
      severity: "info",
      title: "Teste de e-mail de segurança solicitado",
      summary: emailResult.sent
        ? `E-mail de teste enviado para ${recipientMasked}.`
        : "Teste de e-mail solicitado sem envio efetivo.",
      details: {
        sent: emailResult.sent,
        emailProviderConfigured,
        skipped: emailResult.skipped ?? null,
      },
      req,
      forceEmail: false,
    });

    return NextResponse.json({
      sent: emailResult.sent,
      emailProviderConfigured,
      recipientMasked,
      error: emailResult.error ?? emailResult.skipped ?? null,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho Security] Erro no teste de e-mail:", err);
    return NextResponse.json(
      { error: "Erro interno ao testar envio de e-mail." },
      { status: 500 }
    );
  }
}
