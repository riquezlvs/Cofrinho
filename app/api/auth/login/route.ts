import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AuthError, isEmailAllowed } from "@/lib/auth/session";
import {
  checkAndRegisterDevice,
  extractRequestContext,
  getOrCreateSecuritySettings,
  recordSecurityEvent,
} from "@/lib/security/audit";
import { hmacHash } from "@/lib/security/crypto";
import {
  checkRateLimit,
  penalizeIp,
  resetRateLimit,
} from "@/lib/security/rateLimit";
import {
  detectInjectionAttempt,
  loginSchema,
} from "@/lib/security/validation";

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export async function POST(req: Request) {
  try {
    const rawBody: unknown = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json(
        { error: "Corpo da requisição inválido." },
        { status: 400 }
      );
    }

    const injectionCheck = detectInjectionAttempt(rawBody);
    if (injectionCheck.detected) {
      const ctx = await extractRequestContext(req);
      await penalizeIp(ctx.ipHash);
      await recordSecurityEvent({
        userEmail: process.env.SECURITY_ALERT_EMAIL?.trim() || null,
        category: "suspicious_activity",
        eventType: "sqli_attempt",
        severity: "critical",
        title: "Tentativa de injeção bloqueada no login",
        summary: "Uma requisição com padrão suspeito foi bloqueada na rota de login.",
        details: {
          reason: injectionCheck.reason,
          field: injectionCheck.field,
        },
        req,
        forceEmail: true,
      });

      return NextResponse.json(
        { error: "Entrada bloqueada por conter padrão inválido." },
        { status: 400 }
      );
    }

    const parsed = loginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Informe um e-mail e senha válidos.",
        },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const password = parsed.data.password;
    const emailHash = hmacHash(email);
    const emailBucketKey = `email:${emailHash}`;

    const ctx = await extractRequestContext(req);
    const [ipLimit, emailLimit] = await Promise.all([
      checkRateLimit(ctx.ipHash, "login"),
      checkRateLimit(emailBucketKey, "login"),
    ]);

    if (!ipLimit.allowed || !emailLimit.allowed) {
      const retryAfterSeconds = Math.max(
        ipLimit.retryAfterSeconds,
        emailLimit.retryAfterSeconds,
        60
      );

      const alertRecipient = isEmailAllowed(email)
        ? email
        : process.env.SECURITY_ALERT_EMAIL?.trim() || null;

      await recordSecurityEvent({
        userEmail: alertRecipient,
        category: "failed_login",
        eventType: "login_rate_limited",
        severity: "critical",
        title: "Bloqueio temporário por excesso de tentativas de login",
        summary:
          "O limite de tentativas de login foi excedido e novas tentativas foram bloqueadas temporariamente.",
        details: {
          emailMasked: maskEmail(email),
          ipBlocked: !ipLimit.allowed,
          emailBlocked: !emailLimit.allowed,
          retryAfterSeconds,
        },
        req,
        forceEmail: true,
      });

      return NextResponse.json(
        {
          error:
            "Muitas tentativas de login. Aguarde alguns minutos antes de tentar novamente.",
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSeconds),
          },
        }
      );
    }

    if (!isEmailAllowed(email)) {
      await recordSecurityEvent({
        userEmail: process.env.SECURITY_ALERT_EMAIL?.trim() || null,
        category: "failed_login",
        eventType: "unauthorized_email_login",
        severity: "critical",
        title: "Tentativa de login com e-mail não autorizado",
        summary:
          "Uma tentativa de acesso foi bloqueada porque o e-mail informado não faz parte da allowlist.",
        details: {
          emailMasked: maskEmail(email),
        },
        req,
        forceEmail: true,
      });

      return NextResponse.json(
        { error: "E-mail ou senha inválidos." },
        { status: 401 }
      );
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      const attemptsRemaining = Math.min(ipLimit.remaining, emailLimit.remaining);

      await recordSecurityEvent({
        userEmail: email,
        category: "failed_login",
        eventType: "login_failed",
        severity: "warning",
        title: "Tentativa de login falhou no Cofrinho",
        summary:
          "Foi registrada uma tentativa de login com e-mail ou senha inválidos.",
        details: {
          emailMasked: maskEmail(email),
          attemptsRemaining,
        },
        req,
        forceEmail: attemptsRemaining <= 2,
      });

      return NextResponse.json(
        { error: "E-mail ou senha inválidos." },
        { status: 401 }
      );
    }

    await Promise.all([
      resetRateLimit(ctx.ipHash),
      resetRateLimit(emailBucketKey),
    ]);

    const [deviceStatus, settings, aalResult] = await Promise.all([
      checkAndRegisterDevice({
        userId: data.user.id,
        userEmail: data.user.email,
        req,
      }),
      getOrCreateSecuritySettings(data.user.id, data.user.email),
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);

    await recordSecurityEvent({
      userId: data.user.id,
      userEmail: data.user.email,
      category: "login",
      eventType: "login_success",
      severity: "info",
      title: "Login realizado no Cofrinho",
      summary: `Acesso autenticado com sucesso a partir de ${ctx.deviceLabel} (${ctx.ipMasked}).`,
      details: {
        isNewDevice: deviceStatus.isNewDevice,
        isNewIp: deviceStatus.isNewIp,
        accountLocked: settings.account_locked,
      },
      req,
    });

    const aal = aalResult.data;
    const requiresMfa =
      aal?.nextLevel === "aal2" && aal?.currentLevel !== "aal2";

    return NextResponse.json({
      success: true,
      requiresMfa,
      accountLocked: settings.account_locked,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho Auth] Erro inesperado no login:", err);
    return NextResponse.json(
      { error: "Não foi possível concluir o login no momento." },
      { status: 500 }
    );
  }
}
