"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  createExpectedIncome,
  deleteExpectedIncome,
  updateExpectedIncome,
} from "@/lib/finance";
import { extractRequestContext, recordSecurityEvent } from "@/lib/security/audit";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  detectInjectionAttempt,
  expectedIncomeCreateSchema,
  expectedIncomeUpdateSchema,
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
        title: "Tentativa de injeção bloqueada em rendas previstas",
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

export async function createExpectedIncomeAction(
  payload: Parameters<typeof createExpectedIncome>[0]
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "createExpectedIncomeAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = expectedIncomeCreateSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados da renda prevista inválidos.",
      };
    }

    const res = await createExpectedIncome(parsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em createExpectedIncomeAction:", err);
    return { success: false, error: "Erro interno ao salvar renda prevista." };
  }
}

export async function updateExpectedIncomeAction(
  incomeId: string,
  updates: Parameters<typeof updateExpectedIncome>[1]
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ incomeId, updates });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "updateExpectedIncomeAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(incomeId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de renda inválido." };
    }

    const parsed = expectedIncomeUpdateSchema.safeParse(updates);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados de atualização inválidos.",
      };
    }

    const res = await updateExpectedIncome(idParsed.data, parsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em updateExpectedIncomeAction:", err);
    return { success: false, error: "Erro interno ao atualizar renda prevista." };
  }
}

export async function deleteExpectedIncomeAction(incomeId: string) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ incomeId });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "deleteExpectedIncomeAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(incomeId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de renda inválido." };
    }

    const res = await deleteExpectedIncome(idParsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em deleteExpectedIncomeAction:", err);
    return { success: false, error: "Erro interno ao excluir renda prevista." };
  }
}
