import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  extractRequestContext,
  getOrCreateSecuritySettings,
  recordSecurityEvent,
} from "@/lib/security/audit";
import {
  checkRateLimit,
  penalizeIp,
  resetRateLimit,
} from "@/lib/security/rateLimit";
import { detectInjectionAttempt } from "@/lib/security/validation";

const LOCK_REASON_DEFAULT = "Bloqueio manual pelo usuário (Modo Pânico)";

export async function POST(req: Request) {
  try {
    const { user, supabase } = await requireAuth({
      allowWhenLocked: true,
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
        title: "Tentativa de injeção bloqueada no Modo Pânico",
        summary: "Entrada suspeita detectada na rota de bloqueio de emergência.",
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

    const body = rawBody as { action?: unknown; password?: unknown };

    if (body.action === "lock") {
      await getOrCreateSecuritySettings(user.id, user.email);
      const nowIso = new Date().toISOString();

      const [{ error: lockError }, { error: revokeError }] = await Promise.all([
        supabase
          .from("security_settings")
          .update({
            account_locked: true,
            locked_at: nowIso,
            locked_reason: LOCK_REASON_DEFAULT,
          })
          .eq("user_id", user.id),
        supabase
          .from("trusted_devices")
          .update({ is_revoked: true })
          .eq("user_id", user.id),
      ]);

      if (lockError || revokeError) {
        return NextResponse.json(
          { error: "Não foi possível ativar o bloqueio de emergência." },
          { status: 500 }
        );
      }

      await recordSecurityEvent({
        userId: user.id,
        userEmail: user.email,
        category: "suspicious_activity",
        eventType: "account_panic_locked",
        severity: "critical",
        title: "Conta bloqueada pelo Modo Pânico",
        summary:
          "O bloqueio de emergência foi ativado. Todos os dispositivos confiáveis foram revogados e as sessões foram encerradas.",
        details: {
          lockedReason: LOCK_REASON_DEFAULT,
        },
        req,
        forceEmail: true,
      });

      await supabase.auth.signOut({ scope: "global" });

      return NextResponse.json({
        success: true,
        locked: true,
      });
    }

    if (body.action === "unlock") {
      const unlockBucketKey = `unlock:${user.id}`;
      const limit = await checkRateLimit(unlockBucketKey, "login");
      if (!limit.allowed) {
        return NextResponse.json(
          {
            error:
              "Muitas tentativas de desbloqueio. Aguarde alguns minutos e tente novamente.",
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(limit.retryAfterSeconds),
            },
          }
        );
      }

      const password = typeof body.password === "string" ? body.password : "";
      if (password.length < 6 || password.length > 256) {
        return NextResponse.json(
          { error: "Informe sua senha atual para desbloquear a conta." },
          { status: 400 }
        );
      }

      if (!user.email) {
        return NextResponse.json(
          { error: "E-mail da conta não encontrado para reautenticação." },
          { status: 400 }
        );
      }

      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password,
      });

      if (reauthError) {
        await recordSecurityEvent({
          userId: user.id,
          userEmail: user.email,
          category: "failed_login",
          eventType: "account_unlock_failed",
          severity: "warning",
          title: "Falha ao tentar desbloquear conta",
          summary:
            "Tentativa de desbloqueio do Modo Pânico com senha incorreta.",
          details: { attemptsRemaining: limit.remaining },
          req,
          forceEmail: true,
        });

        return NextResponse.json(
          { error: "Senha incorreta. Não foi possível desbloquear a conta." },
          { status: 401 }
        );
      }

      await resetRateLimit(unlockBucketKey);
      await getOrCreateSecuritySettings(user.id, user.email);

      const { error: unlockError } = await supabase
        .from("security_settings")
        .update({
          account_locked: false,
          locked_at: null,
          locked_reason: null,
        })
        .eq("user_id", user.id);

      if (unlockError) {
        return NextResponse.json(
          { error: "Não foi possível desbloquear a conta." },
          { status: 500 }
        );
      }

      await recordSecurityEvent({
        userId: user.id,
        userEmail: user.email,
        category: "settings",
        eventType: "account_unlocked",
        severity: "warning",
        title: "Conta desbloqueada pelo usuário",
        summary:
          "O Modo Pânico foi desativado com sucesso após confirmação de senha.",
        details: {},
        req,
        forceEmail: true,
      });

      return NextResponse.json({
        success: true,
        locked: false,
      });
    }

    return NextResponse.json(
      { error: "Ação inválida para bloqueio de emergência." },
      { status: 400 }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho Security] Erro no Modo Pânico:", err);
    return NextResponse.json(
      { error: "Erro interno ao processar bloqueio de emergência." },
      { status: 500 }
    );
  }
}
