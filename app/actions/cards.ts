"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  createCreditCard,
  updateCreditCard,
  deleteCreditCard,
} from "@/lib/finance";
import { extractRequestContext, recordSecurityEvent } from "@/lib/security/audit";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  creditCardCreateSchema,
  creditCardUpdateSchema,
  detectInjectionAttempt,
  uuidSchema,
} from "@/lib/security/validation";

async function reportActionInjection(
  userId: string,
  userEmail: string | undefined,
  actionName: string,
  detection: { reason?: string; field?: string }
): Promise<void> {
  try {
    const ctx = await extractRequestContext();
    await Promise.all([
      recordSecurityEvent({
        userId,
        userEmail: userEmail ?? null,
        category: "suspicious_activity",
        eventType: "sqli_attempt",
        severity: "critical",
        title: "Tentativa de injeção bloqueada em cartões",
        summary: `Padrão suspeito detectado em ${actionName} (${detection.field || "root"}): ${detection.reason || "padrão inválido"}.`,
        details: {
          action: actionName,
          field: detection.field ?? "root",
          reason: detection.reason ?? "invalid_pattern",
        },
        forceEmail: true,
      }),
      penalizeIp(ctx.ipHash),
    ]);
  } catch (err) {
    console.error("[Cofrinho Security] Falha ao registrar tentativa de injeção:", err);
  }
}

export async function addCreditCardAction(payload: Parameters<typeof createCreditCard>[0]) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "addCreditCardAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = creditCardCreateSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados do cartão inválidos.",
      };
    }

    const result = await createCreditCard(parsed.data);
    if (result.success) {
      revalidatePath("/", "layout");
    }
    return result;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em addCreditCardAction:", err);
    return { success: false, error: "Erro interno ao cadastrar cartão." };
  }
}

export async function updateCreditCardAction(
  cardId: string,
  updates: Parameters<typeof updateCreditCard>[1]
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ cardId, updates });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "updateCreditCardAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(cardId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de cartão inválido." };
    }

    const updatesParsed = creditCardUpdateSchema.safeParse(updates);
    if (!updatesParsed.success) {
      return {
        success: false,
        error: updatesParsed.error.issues[0]?.message || "Dados do cartão inválidos.",
      };
    }

    const result = await updateCreditCard(idParsed.data, updatesParsed.data);
    if (result.success) {
      revalidatePath("/", "layout");
    }
    return result;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em updateCreditCardAction:", err);
    return { success: false, error: "Erro interno ao atualizar cartão." };
  }
}

export async function deleteCreditCardAction(cardId: string) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ cardId });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "deleteCreditCardAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(cardId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de cartão inválido." };
    }

    const result = await deleteCreditCard(idParsed.data);
    if (result.success) {
      revalidatePath("/", "layout");
    }
    return result;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em deleteCreditCardAction:", err);
    return { success: false, error: "Erro interno ao remover cartão." };
  }
}
