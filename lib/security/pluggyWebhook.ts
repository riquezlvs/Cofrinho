import "server-only";

import { createHmac } from "node:crypto";
import { after, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { syncPluggyItemFromWebhook } from "@/lib/openFinanceSync";
import {
  hmacHash,
  taintServerSecrets,
  timingSafeEqualString,
} from "@/lib/security/crypto";
import {
  detectInjectionAttempt,
  pluggyWebhookSchema,
} from "@/lib/security/validation";
import { checkRateLimit, penalizeIp } from "@/lib/security/rateLimit";
import {
  extractRequestContext,
  recordSecurityEvent,
} from "@/lib/security/audit";

const MAX_WEBHOOK_BODY_BYTES = 64 * 1024; // 64 KB

const SYNC_EVENTS = new Set([
  "item/created",
  "item/updated",
  "transactions/created",
  "transactions/updated",
]);

const ERROR_EVENTS = new Set(["item/error", "item/login_error"]);

function verifyPluggySignature(
  signatureHeader: string | null,
  rawBody: string,
  secret: string
): boolean {
  if (!signatureHeader) {
    return false;
  }

  const provided = signatureHeader.trim();
  if (!provided) {
    return false;
  }

  if (timingSafeEqualString(provided, secret)) {
    return true;
  }

  const expectedHex = createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  const normalizedProvided = provided.toLowerCase().startsWith("sha256=")
    ? provided.slice(7).trim().toLowerCase()
    : provided.toLowerCase();

  return timingSafeEqualString(normalizedProvided, expectedHex);
}

async function findConnectionOwnerByItemId(
  itemId: string,
  itemHash: string
): Promise<{ user_id: string; institution_name: string | null } | null> {
  const admin = createAdminClient();

  const { data: byHash } = await admin
    .from("open_finance_connections")
    .select("user_id, institution_name")
    .eq("item_id_hash", itemHash)
    .maybeSingle();

  if (byHash?.user_id) {
    return byHash as { user_id: string; institution_name: string | null };
  }

  const { data: byLegacy } = await admin
    .from("open_finance_connections")
    .select("user_id, institution_name")
    .eq("item_id", itemId)
    .maybeSingle();

  return byLegacy?.user_id
    ? (byLegacy as { user_id: string; institution_name: string | null })
    : null;
}

export async function handlePluggyWebhook(req: Request): Promise<NextResponse> {
  taintServerSecrets();
  const ctx = await extractRequestContext(req);

  try {
    const rateLimit = await checkRateLimit(ctx.ipHash, "api_webhook");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Muitas requisições ao webhook." },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
        }
      );
    }

    const webhookSecret = process.env.PLUGGY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      return NextResponse.json(
        { error: "Webhook Open Finance não configurado." },
        { status: 503 }
      );
    }

    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
      return NextResponse.json(
        { error: "Payload do webhook excede o limite de 64 KB." },
        { status: 413 }
      );
    }

    const signature = req.headers.get("x-pluggy-signature");
    if (!verifyPluggySignature(signature, rawBody, webhookSecret)) {
      await penalizeIp(ctx.ipHash);
      await recordSecurityEvent({
        category: "pluggy",
        eventType: "pluggy_webhook_invalid_signature",
        severity: "critical",
        title: "Assinatura inválida em webhook Pluggy",
        summary:
          "Uma requisição com assinatura inválida foi rejeitada no endpoint de webhook da Pluggy.",
        details: {
          hasSignatureHeader: Boolean(signature),
          bodyBytes: Buffer.byteLength(rawBody, "utf8"),
        },
        req,
        forceEmail: true,
      });

      return NextResponse.json(
        { error: "Assinatura inválida." },
        { status: 401 }
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "JSON inválido no corpo do webhook." },
        { status: 400 }
      );
    }

    const injection = detectInjectionAttempt(parsedJson);
    if (injection.detected) {
      await penalizeIp(ctx.ipHash);
      await recordSecurityEvent({
        category: "suspicious_activity",
        eventType: "sqli_attempt",
        severity: "critical",
        title: "Tentativa de injeção em payload de webhook Pluggy",
        summary:
          "Um payload suspeito foi bloqueado durante o processamento de webhook.",
        details: {
          field: injection.field ?? "root",
          reason: injection.reason ?? "invalid_pattern",
        },
        req,
        forceEmail: true,
      });

      return NextResponse.json(
        { error: "Payload bloqueado por conter padrão inválido." },
        { status: 400 }
      );
    }

    const parsed = pluggyWebhookSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Estrutura do payload de webhook inválida." },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    const eventId = payload.eventId || payload.id;
    const itemIdHash = payload.itemId ? hmacHash(payload.itemId) : null;

    if (eventId) {
      const admin = createAdminClient();
      const { error: replayError } = await admin
        .from("pluggy_webhook_events")
        .insert({
          event_id: eventId,
          item_id_hash: itemIdHash,
          event_type: payload.event,
        });

      if (replayError) {
        if (replayError.code === "23505") {
          return NextResponse.json({ received: true, duplicate: true });
        }
        console.error(
          "[Cofrinho Security] Erro ao registrar idempotência do webhook Pluggy."
        );
      }
    }

    if (payload.itemId && SYNC_EVENTS.has(payload.event)) {
      const itemId = payload.itemId;
      after(async () => {
        try {
          await syncPluggyItemFromWebhook(itemId);
        } catch (err) {
          console.error(
            "[Cofrinho Open Finance] Erro no processamento assíncrono do webhook:",
            err instanceof Error ? err.message : "erro desconhecido"
          );
        }
      });
    } else if (payload.itemId && ERROR_EVENTS.has(payload.event)) {
      const itemId = payload.itemId;
      const hash = itemIdHash ?? hmacHash(itemId);
      const eventName = payload.event;
      const errorCode = payload.error?.code;
      const errorMessage = payload.error?.message;
      const requestPath = ctx.path;

      after(async () => {
        try {
          const owner = await findConnectionOwnerByItemId(itemId, hash);
          await recordSecurityEvent({
            userId: owner?.user_id ?? null,
            category: "pluggy",
            eventType: "pluggy_item_error",
            severity: "warning",
            title: "Erro na conexão bancária Open Finance",
            summary: `A Pluggy reportou o evento "${eventName}" para a conexão${
              owner?.institution_name ? ` (${owner.institution_name})` : ""
            }.`,
            details: {
              event: eventName,
              itemIdHash: hash,
              errorCode: errorCode ?? null,
              errorMessage: errorMessage ?? null,
            },
            path: requestPath,
          });
        } catch (err) {
          console.error(
            "[Cofrinho Open Finance] Falha ao registrar evento de erro Pluggy:",
            err instanceof Error ? err.message : "erro desconhecido"
          );
        }
      });
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error(
      "[Cofrinho Open Finance] Erro ao processar webhook Pluggy:",
      err instanceof Error ? err.message : "erro desconhecido"
    );
    return NextResponse.json(
      { error: "Erro ao processar webhook." },
      { status: 500 }
    );
  }
}
