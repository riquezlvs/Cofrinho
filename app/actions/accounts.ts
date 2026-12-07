"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { createAccount, deleteAccount } from "@/lib/finance";
import { extractRequestContext, recordSecurityEvent } from "@/lib/security/audit";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  accountCreateSchema,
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
        title: "Tentativa de injeção bloqueada em contas",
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

export async function addAccountAction(payload: Parameters<typeof createAccount>[0]) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "addAccountAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = accountCreateSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados da conta inválidos.",
      };
    }

    const result = await createAccount(parsed.data);
    if (result.success) {
      revalidatePath("/");
      revalidatePath("/extrato");
    }
    return result;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em addAccountAction:", err);
    return { success: false, error: "Erro interno ao cadastrar conta." };
  }
}

export async function deleteAccountAction(accountId: string) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ accountId });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "deleteAccountAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = uuidSchema.safeParse(accountId);
    if (!parsed.success) {
      return { success: false, error: "Identificador de conta inválido." };
    }

    const result = await deleteAccount(parsed.data);
    if (result.success) {
      revalidatePath("/");
      revalidatePath("/extrato");
    }
    return result;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em deleteAccountAction:", err);
    return { success: false, error: "Erro interno ao remover conta." };
  }
}
