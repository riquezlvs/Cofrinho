import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { fetchPluggyItem, isPluggyConfigured } from "@/lib/openFinance";
import {
  syncPluggyItem,
  syncUserOpenFinanceConnections,
} from "@/lib/openFinanceSync";
import { hmacHash } from "@/lib/security/crypto";
import {
  detectInjectionAttempt,
  pluggySyncSchema,
  uuidSchema,
} from "@/lib/security/validation";
import { checkRateLimit, penalizeIp } from "@/lib/security/rateLimit";
import {
  extractRequestContext,
  recordSecurityEvent,
} from "@/lib/security/audit";

export async function POST(req: Request) {
  try {
    if (!isPluggyConfigured()) {
      return NextResponse.json(
        { error: "Credenciais Pluggy não configuradas." },
        { status: 503 }
      );
    }

    const { user, supabase } = await requireAuth();

    const rateLimit = await checkRateLimit(user.id, "api_pluggy_sync");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error:
            "Limite de sincronizações atingido. Aguarde alguns minutos e tente novamente.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
        }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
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
        title: "Tentativa de injeção na sincronização Open Finance",
        summary:
          "Um padrão inválido foi bloqueado durante a sincronização Open Finance.",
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

    const parsed = pluggySyncSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Dados inválidos para sincronização Open Finance." },
        { status: 400 }
      );
    }

    const body = parsed.data;

    if (body.itemId) {
      const uuidCheck = uuidSchema.safeParse(body.itemId);
      if (!uuidCheck.success) {
        return NextResponse.json(
          { error: "Identificador itemId da Pluggy inválido." },
          { status: 400 }
        );
      }

      const itemHash = hmacHash(body.itemId);

      const [{ data: existingByHash }, { data: existingByLegacy }] =
        await Promise.all([
          supabase
            .from("open_finance_connections")
            .select("id, user_id")
            .eq("user_id", user.id)
            .eq("item_id_hash", itemHash)
            .maybeSingle(),
          supabase
            .from("open_finance_connections")
            .select("id, user_id")
            .eq("user_id", user.id)
            .eq("item_id", body.itemId)
            .maybeSingle(),
        ]);

      const existingConn = existingByHash ?? existingByLegacy;

      let ownerConfirmed = false;
      if (existingConn) {
        ownerConfirmed = existingConn.user_id === user.id;
      } else {
        const pluggyItem = await fetchPluggyItem(body.itemId);
        ownerConfirmed = pluggyItem.clientUserId === user.id;
      }

      if (!ownerConfirmed) {
        await recordSecurityEvent({
          userId: user.id,
          userEmail: user.email,
          category: "pluggy",
          eventType: "pluggy_hijack_attempt",
          severity: "critical",
          title: "Tentativa de sincronizar item Open Finance não autorizado",
          summary:
            "O usuário tentou sincronizar um itemId da Pluggy que não pertence à sua conta.",
          details: { itemIdHash: itemHash },
          req,
          forceEmail: true,
        });

        return NextResponse.json(
          { error: "Conexão Open Finance não pertence ao usuário autenticado." },
          { status: 403 }
        );
      }

      const result = await syncPluggyItem({
        supabase,
        userId: user.id,
        itemId: body.itemId,
        institutionName: body.institutionName,
        refreshFromBank: Boolean(body.refreshFromBank),
      });

      if (result.isNewConnection) {
        await recordSecurityEvent({
          userId: user.id,
          userEmail: user.email,
          category: "pluggy",
          eventType: "pluggy_bank_connected",
          severity: "info",
          title: "Conta bancária conectada via Open Finance",
          summary: `Instituição "${
            body.institutionName || "Open Finance"
          }" conectada e sincronizada.`,
          details: {
            institutionName: body.institutionName || null,
            accountsCount: result.accountsCount,
            transactionsCount: result.transactionsCount,
          },
          req,
        });
      }

      return NextResponse.json({
        success: true,
        syncedConnections: 1,
        skipped: false,
        accountsCount: result.accountsCount,
        transactionsCount: result.transactionsCount,
      });
    }

    const result = await syncUserOpenFinanceConnections({
      supabase,
      userId: user.id,
      auto: Boolean(body.auto),
      refreshFromBank: Boolean(body.refreshFromBank),
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error(
      "Open Finance sync error:",
      err instanceof Error ? err.message : "erro desconhecido"
    );
    return NextResponse.json(
      { error: "Erro interno ao sincronizar Open Finance." },
      { status: 500 }
    );
  }
}
