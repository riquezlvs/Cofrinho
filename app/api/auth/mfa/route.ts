import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { extractRequestContext, recordSecurityEvent } from "@/lib/security/audit";
import {
  checkRateLimit,
  penalizeIp,
  resetRateLimit,
} from "@/lib/security/rateLimit";
import {
  detectInjectionAttempt,
  mfaVerifySchema,
  uuidSchema,
} from "@/lib/security/validation";

export async function GET() {
  try {
    const { supabase } = await requireAuth({
      allowWhenLocked: true,
      requireMfaIfEnabled: false,
    });

    const [{ data: aalData, error: aalError }, { data: factorsData, error: factorsError }] =
      await Promise.all([
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        supabase.auth.mfa.listFactors(),
      ]);

    if (aalError || factorsError) {
      return NextResponse.json(
        { error: "Não foi possível carregar o status do 2FA." },
        { status: 500 }
      );
    }

    const factors = (factorsData?.all ?? []).map((factor) => ({
      id: factor.id,
      friendlyName: factor.friendly_name ?? null,
      factorType: factor.factor_type,
      status: factor.status,
    }));

    return NextResponse.json({
      aal: aalData
        ? {
            currentLevel: aalData.currentLevel,
            nextLevel: aalData.nextLevel,
          }
        : null,
      factors,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho MFA] Erro ao consultar MFA:", err);
    return NextResponse.json(
      { error: "Erro interno ao consultar MFA." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const { user, supabase } = await requireAuth({
      allowWhenLocked: true,
      requireMfaIfEnabled: false,
    });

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
        userId: user.id,
        userEmail: user.email,
        category: "suspicious_activity",
        eventType: "sqli_attempt",
        severity: "critical",
        title: "Tentativa de injeção bloqueada no MFA",
        summary: "Entrada suspeita detectada na rota de autenticação em duas etapas.",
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

    const body = rawBody as { action?: unknown };

    if (body.action === "enroll") {
      const { data: aalData } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalData?.nextLevel === "aal2" && aalData?.currentLevel !== "aal2") {
        return NextResponse.json(
          {
            error: "Conclua a verificação 2FA atual antes de registrar outro fator.",
            code: "MFA_REQUIRED",
          },
          { status: 403 }
        );
      }

      const { data: existingFactors } = await supabase.auth.mfa.listFactors();
      const unverifiedTotp = (existingFactors?.all ?? []).filter(
        (factor) =>
          factor.factor_type === "totp" && factor.status === "unverified"
      );

      for (const staleFactor of unverifiedTotp) {
        await supabase.auth.mfa.unenroll({ factorId: staleFactor.id });
      }

      const { data: enrollData, error: enrollError } =
        await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: "Cofrinho Authenticator",
        });

      if (enrollError || !enrollData) {
        return NextResponse.json(
          { error: "Não foi possível iniciar a configuração do 2FA." },
          { status: 400 }
        );
      }

      return NextResponse.json({
        factorId: enrollData.id,
        qrCode: enrollData.totp.qr_code,
        secret: enrollData.totp.secret,
        uri: enrollData.totp.uri,
      });
    }

    if (body.action === "verify") {
      const mfaBucketKey = `mfa:${user.id}`;
      const limit = await checkRateLimit(mfaBucketKey, "mfa");

      if (!limit.allowed) {
        await recordSecurityEvent({
          userId: user.id,
          userEmail: user.email,
          category: "failed_login",
          eventType: "mfa_rate_limited",
          severity: "critical",
          title: "Bloqueio por excesso de tentativas no 2FA",
          summary:
            "Muitas tentativas incorretas de código 2FA foram detectadas e bloqueadas temporariamente.",
          details: { retryAfterSeconds: limit.retryAfterSeconds },
          req,
          forceEmail: true,
        });

        return NextResponse.json(
          {
            error:
              "Muitas tentativas de código 2FA. Aguarde alguns minutos e tente novamente.",
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(limit.retryAfterSeconds),
            },
          }
        );
      }

      const parsed = mfaVerifySchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          {
            error:
              parsed.error.issues[0]?.message ||
              "Informe um código TOTP válido de 6 dígitos.",
          },
          { status: 400 }
        );
      }

      let factorId = parsed.data.factorId;
      if (!factorId) {
        const { data: factorsData } = await supabase.auth.mfa.listFactors();
        const totpFactor =
          factorsData?.totp?.find((f) => f.status === "verified") ??
          factorsData?.all?.find((f) => f.factor_type === "totp");
        factorId = totpFactor?.id;
      }

      if (!factorId) {
        return NextResponse.json(
          { error: "Nenhum fator 2FA encontrado para verificação." },
          { status: 400 }
        );
      }

      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: parsed.data.code,
      });

      if (verifyError) {
        await recordSecurityEvent({
          userId: user.id,
          userEmail: user.email,
          category: "failed_login",
          eventType: "mfa_failed",
          severity: "warning",
          title: "Falha na verificação em duas etapas (2FA)",
          summary: "Um código 2FA inválido ou expirado foi informado.",
          details: {
            factorId,
            attemptsRemaining: limit.remaining,
          },
          req,
          forceEmail: limit.remaining <= 2,
        });

        return NextResponse.json(
          { error: "Código 2FA inválido ou expirado." },
          { status: 401 }
        );
      }

      await resetRateLimit(mfaBucketKey);

      await recordSecurityEvent({
        userId: user.id,
        userEmail: user.email,
        category: "login",
        eventType: "mfa_verified",
        severity: "info",
        title: "Verificação 2FA confirmada",
        summary: "Autenticação em duas etapas concluída com sucesso.",
        details: { factorId },
        req,
      });

      return NextResponse.json({ success: true });
    }

    return NextResponse.json(
      { error: "Ação MFA inválida." },
      { status: 400 }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho MFA] Erro inesperado em POST /api/auth/mfa:", err);
    return NextResponse.json(
      { error: "Erro interno ao processar 2FA." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { user, supabase } = await requireAuth({
      requireMfaIfEnabled: true,
    });

    const rawBody: unknown = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json(
        { error: "Informe o identificador do fator 2FA." },
        { status: 400 }
      );
    }

    const injectionCheck = detectInjectionAttempt(rawBody);
    if (injectionCheck.detected) {
      return NextResponse.json(
        { error: "Entrada bloqueada por conter padrão inválido." },
        { status: 400 }
      );
    }

    const body = rawBody as { factorId?: unknown; code?: unknown };
    const parsedFactorId = uuidSchema.safeParse(body.factorId);
    if (!parsedFactorId.success) {
      return NextResponse.json(
        { error: "Identificador do fator 2FA inválido." },
        { status: 400 }
      );
    }

    if (typeof body.code === "string" && body.code.trim().length > 0) {
      const codeCheck = mfaVerifySchema.safeParse({
        factorId: parsedFactorId.data,
        code: body.code,
      });
      if (!codeCheck.success) {
        return NextResponse.json(
          { error: codeCheck.error.issues[0]?.message || "Código 2FA inválido." },
          { status: 400 }
        );
      }
      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId: parsedFactorId.data,
        code: codeCheck.data.code,
      });
      if (verifyErr) {
        return NextResponse.json(
          { error: "Código 2FA inválido para desativação." },
          { status: 401 }
        );
      }
    }

    const { error: unenrollError } = await supabase.auth.mfa.unenroll({
      factorId: parsedFactorId.data,
    });

    if (unenrollError) {
      return NextResponse.json(
        { error: "Não foi possível desativar o fator 2FA." },
        { status: 400 }
      );
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "settings",
      eventType: "mfa_disabled",
      severity: "critical",
      title: "Autenticação em duas etapas (2FA) desativada",
      summary:
        "Um fator de verificação em duas etapas foi removido da sua conta Cofrinho.",
      details: { factorId: parsedFactorId.data },
      req,
      forceEmail: true,
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho MFA] Erro inesperado em DELETE /api/auth/mfa:", err);
    return NextResponse.json(
      { error: "Erro interno ao desativar 2FA." },
      { status: 500 }
    );
  }
}
