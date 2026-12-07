import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { recordSecurityEvent } from "@/lib/security/audit";
import { detectInjectionAttempt } from "@/lib/security/validation";

export async function POST(req: Request) {
  try {
    const { user, supabase } = await requireAuth({
      allowWhenLocked: true,
      requireMfaIfEnabled: false,
    });

    const rawBody: unknown = await req.json().catch(() => ({}));
    if (rawBody && typeof rawBody === "object") {
      const injectionCheck = detectInjectionAttempt(rawBody);
      if (injectionCheck.detected) {
        return NextResponse.json(
          { error: "Entrada bloqueada por conter padrão inválido." },
          { status: 400 }
        );
      }
    }

    const body = (rawBody ?? {}) as { scope?: unknown };
    const scope: "local" | "global" =
      body.scope === "global" ? "global" : "local";

    const { error } = await supabase.auth.signOut({ scope });
    if (error) {
      return NextResponse.json(
        { error: "Não foi possível encerrar a sessão." },
        { status: 500 }
      );
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "login",
      eventType: "logout",
      severity: scope === "global" ? "warning" : "info",
      title:
        scope === "global"
          ? "Todas as sessões foram encerradas"
          : "Logout realizado no Cofrinho",
      summary:
        scope === "global"
          ? "Você encerrou todas as sessões ativas em todos os dispositivos."
          : "Você saiu da sua conta neste dispositivo.",
      details: { scope },
      req,
    });

    return NextResponse.json({ success: true, scope });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho Auth] Erro inesperado no logout:", err);
    return NextResponse.json(
      { error: "Erro ao encerrar sessão." },
      { status: 500 }
    );
  }
}
