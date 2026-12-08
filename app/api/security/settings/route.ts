import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  extractRequestContext,
  getOrCreateSecuritySettings,
  recordSecurityEvent,
} from "@/lib/security/audit";
import { isEmailProviderConfigured } from "@/lib/security/email";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  detectInjectionAttempt,
  securitySettingsUpdateSchema,
  uuidSchema,
} from "@/lib/security/validation";

export async function GET() {
  try {
    const { user, supabase, aal } = await requireAuth({
      allowWhenLocked: true,
    });

    const [
      settings,
      factorsRes,
      devicesRes,
      auditRes,
    ] = await Promise.all([
      getOrCreateSecuritySettings(user.id, user.email),
      supabase.auth.mfa.listFactors(),
      supabase
        .from("trusted_devices")
        .select("id, device_label, ip_masked, first_seen_at, last_seen_at, is_revoked")
        .eq("user_id", user.id)
        .order("last_seen_at", { ascending: false })
        .limit(20),
      supabase
        .from("security_audit_logs")
        .select(
          "id, event_type, severity, ip_masked, user_agent, path, details, email_sent, created_at"
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    const mfaFactors = (factorsRes.data?.all ?? []).map((factor) => ({
      id: factor.id,
      friendlyName: factor.friendly_name ?? null,
      factorType: factor.factor_type,
      status: factor.status,
    }));

    const userName =
      (typeof user.user_metadata?.full_name === "string" &&
        user.user_metadata.full_name.trim()) ||
      (typeof user.user_metadata?.name === "string" &&
        user.user_metadata.name.trim()) ||
      user.email?.split("@")[0] ||
      "Usuário";

    const avatarUrl =
      typeof user.user_metadata?.avatar_url === "string" &&
      (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(
        user.user_metadata.avatar_url.trim()
      ) ||
        user.user_metadata.avatar_url.trim().startsWith("https://"))
        ? user.user_metadata.avatar_url.trim()
        : null;

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email ?? null,
        name: userName,
        avatarUrl,
      },
      aal,
      settings,
      emailProviderConfigured: isEmailProviderConfigured(),
      allowlistEnabled: Boolean(process.env.ALLOWED_EMAILS?.trim()),
      mfaFactors,
      trustedDevices: devicesRes.data ?? [],
      auditLogs: auditRes.data ?? [],
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho Security] Erro ao carregar configurações:", err);
    return NextResponse.json(
      { error: "Não foi possível carregar as configurações de segurança." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, supabase } = await requireAuth({
      requireMfaIfEnabled: true,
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
        title: "Tentativa de injeção bloqueada nas configurações",
        summary:
          "Entrada suspeita detectada ao atualizar configurações de segurança.",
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

    const parsed = securitySettingsUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Dados inválidos para configurações de segurança.",
        },
        { status: 400 }
      );
    }

    if (parsed.data.account_locked !== undefined) {
      return NextResponse.json(
        {
          error:
            "Use a ação de bloqueio de emergência para travar ou desbloquear a conta.",
        },
        { status: 400 }
      );
    }

    await getOrCreateSecuritySettings(user.id, user.email);

    const updatePayload: Record<string, unknown> = {};
    if (parsed.data.alert_email !== undefined) {
      updatePayload.alert_email = parsed.data.alert_email;
    }
    if (parsed.data.notify_on_login !== undefined) {
      updatePayload.notify_on_login = parsed.data.notify_on_login;
    }
    if (parsed.data.notify_on_failed_login !== undefined) {
      updatePayload.notify_on_failed_login = parsed.data.notify_on_failed_login;
    }
    if (parsed.data.notify_on_suspicious_activity !== undefined) {
      updatePayload.notify_on_suspicious_activity =
        parsed.data.notify_on_suspicious_activity;
    }
    if (parsed.data.notify_on_pluggy_events !== undefined) {
      updatePayload.notify_on_pluggy_events =
        parsed.data.notify_on_pluggy_events;
    }
    if (parsed.data.notify_on_destructive_actions !== undefined) {
      updatePayload.notify_on_destructive_actions =
        parsed.data.notify_on_destructive_actions;
    }
    if (parsed.data.notify_on_large_transaction !== undefined) {
      updatePayload.notify_on_large_transaction =
        parsed.data.notify_on_large_transaction;
    }
    if (parsed.data.large_transaction_threshold !== undefined) {
      updatePayload.large_transaction_threshold =
        parsed.data.large_transaction_threshold;
    }

    if (Object.keys(updatePayload).length === 0) {
      return NextResponse.json(
        { error: "Nenhuma alteração informada." },
        { status: 400 }
      );
    }

    const { data: updated, error: updateError } = await supabase
      .from("security_settings")
      .update(updatePayload)
      .eq("user_id", user.id)
      .select("*")
      .single();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: "Não foi possível salvar as preferências de segurança." },
        { status: 500 }
      );
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "settings",
      eventType: "security_settings_updated",
      severity: "info",
      title: "Preferências de segurança atualizadas",
      summary:
        "As configurações de alertas e monitoramento da conta foram atualizadas.",
      details: {
        updatedFields: Object.keys(updatePayload),
      },
      req,
    });

    return NextResponse.json({
      success: true,
      settings: updated,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho Security] Erro ao atualizar configurações:", err);
    return NextResponse.json(
      { error: "Erro interno ao salvar configurações." },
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
        { error: "Informe o dispositivo para revogar." },
        { status: 400 }
      );
    }

    const body = rawBody as { deviceId?: unknown };
    const parsedId = uuidSchema.safeParse(body.deviceId);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: "Identificador de dispositivo inválido." },
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from("trusted_devices")
      .update({ is_revoked: true })
      .eq("id", parsedId.data)
      .eq("user_id", user.id);

    if (error) {
      return NextResponse.json(
        { error: "Não foi possível revogar o dispositivo." },
        { status: 500 }
      );
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "settings",
      eventType: "trusted_device_revoked",
      severity: "warning",
      title: "Dispositivo confiável revogado",
      summary: "Um dispositivo foi marcado como revogado na central de segurança.",
      details: { deviceId: parsedId.data },
      req,
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho Security] Erro ao revogar dispositivo:", err);
    return NextResponse.json(
      { error: "Erro interno ao revogar dispositivo." },
      { status: 500 }
    );
  }
}
