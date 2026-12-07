import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { deletePluggyItem, isPluggyConfigured } from "@/lib/openFinance";
import { decryptSecret } from "@/lib/security/crypto";
import { detectInjectionAttempt, uuidSchema } from "@/lib/security/validation";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  extractRequestContext,
  recordSecurityEvent,
} from "@/lib/security/audit";

const deleteConnectionSchema = z.object({
  connectionId: uuidSchema,
});

export async function GET() {
  try {
    const { supabase, user } = await requireAuth();

    const { data, error } = await supabase
      .from("open_finance_connections")
      .select("id, institution_name, status, last_sync_at, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json(
        { error: "Não foi possível carregar as conexões Open Finance." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      connections: (data ?? []).map((conn) => ({
        id: conn.id,
        institution_name: conn.institution_name,
        status: conn.status,
        last_sync_at: conn.last_sync_at,
        created_at: conn.created_at,
      })),
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    return NextResponse.json(
      { error: "Erro interno ao consultar conexões Open Finance." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { supabase, user } = await requireAuth({ requireMfaIfEnabled: true });

    const rawBody = await req.json().catch(() => null);
    const injection = detectInjectionAttempt(rawBody);
    if (injection.detected) {
      const ctx = await extractRequestContext(req);
      await penalizeIp(ctx.ipHash);
      await recordSecurityEvent({
        userId: user.id,
        userEmail: user.email,
        category: "suspicious_activity",
        eventType: "sqli_attempt",
        severity: "critical",
        title: "Tentativa de injeção ao desconectar banco Open Finance",
        summary:
          "Um padrão inválido foi bloqueado ao tentar remover conexão Open Finance.",
        details: {
          field: injection.field ?? "root",
          reason: injection.reason ?? "invalid_pattern",
        },
        req,
        forceEmail: true,
      });

      return NextResponse.json(
        { error: "Entrada bloqueada por conter padrão inválido." },
        { status: 400 }
      );
    }

    const parsed = deleteConnectionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Identificador de conexão inválido." },
        { status: 400 }
      );
    }

    const { connectionId } = parsed.data;

    const { data: conn, error: fetchError } = await supabase
      .from("open_finance_connections")
      .select("id, institution_name, item_id_encrypted, item_id")
      .eq("id", connectionId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (fetchError) {
      return NextResponse.json(
        { error: "Erro ao localizar conexão bancária." },
        { status: 500 }
      );
    }

    if (!conn) {
      return NextResponse.json(
        { error: "Conexão Open Finance não encontrada." },
        { status: 404 }
      );
    }

    const encryptedOrLegacy = conn.item_id_encrypted || conn.item_id;
    if (encryptedOrLegacy && isPluggyConfigured()) {
      try {
        const itemId = decryptSecret(encryptedOrLegacy);
        await deletePluggyItem(itemId);
      } catch {
        // Best-effort na Pluggy; prossegue removendo localmente
      }
    }

    const { error: deleteError } = await supabase
      .from("open_finance_connections")
      .delete()
      .eq("id", connectionId)
      .eq("user_id", user.id);

    if (deleteError) {
      return NextResponse.json(
        { error: "Não foi possível remover a conexão bancária." },
        { status: 500 }
      );
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "pluggy",
      eventType: "pluggy_bank_disconnected",
      severity: "warning",
      title: "Conexão Open Finance desconectada",
      summary: `A conexão com "${
        conn.institution_name || "instituição bancária"
      }" foi revogada.`,
      details: {
        connectionId,
        institutionName: conn.institution_name ?? null,
      },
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

    return NextResponse.json(
      { error: "Erro interno ao desconectar banco Open Finance." },
      { status: 500 }
    );
  }
}
