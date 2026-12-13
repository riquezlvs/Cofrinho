"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  createTransaction,
  createPerson,
  updatePerson,
  createPersonDebt,
  deletePerson,
  deletePersonDebt,
  deleteTransaction,
  updateTransaction,
  settlePersonSplits,
  settlePersonDebt,
} from "@/lib/finance";
import { extractRequestContext, recordSecurityEvent } from "@/lib/security/audit";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  detectInjectionAttempt,
  personCreateSchema,
  personDebtCreateSchema,
  transactionCreateSchema,
  transactionUpdateSchema,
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
        title: "Tentativa de injeção bloqueada em transações",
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

export async function addTransactionAction(payload: Parameters<typeof createTransaction>[0]) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "addTransactionAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const rawDateStr =
      typeof payload?.transactionDate === "string" ? payload.transactionDate.trim() : "";
    const hasTime = rawDateStr.includes("T");
    const dateOnly = hasTime ? rawDateStr.split("T")[0] : rawDateStr;
    const rawTimePart = hasTime ? rawDateStr.split("T")[1] : undefined;
    if (hasTime && rawTimePart && !/^\d{2}:\d{2}(?::\d{2})?$/.test(rawTimePart)) {
      return { success: false, error: "Horário da transação inválido." };
    }

    const normalized = {
      ...payload,
      transactionDate: dateOnly,
      categoryId:
        !payload?.categoryId ||
        payload.categoryId.startsWith("cat-") ||
        payload.categoryId.startsWith("sub-")
          ? undefined
          : payload.categoryId,
      accountId:
        !payload?.accountId || payload.accountId.startsWith("acc-")
          ? undefined
          : payload.accountId,
      creditCardId:
        !payload?.creditCardId || payload.creditCardId.startsWith("card-")
          ? undefined
          : payload.creditCardId,
      incomeType: payload?.incomeType?.trim() ? payload.incomeType : undefined,
      split:
        payload?.split && !payload.split.personId?.startsWith("p-")
          ? payload.split
          : undefined,
      splits: Array.isArray(payload?.splits)
        ? payload.splits.filter((sp) => !sp?.personId?.startsWith("p-"))
        : undefined,
    };

    const parsed = transactionCreateSchema.safeParse(normalized);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados da transação inválidos.",
      };
    }

    const res = await createTransaction(payload);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em addTransactionAction:", err);
    return { success: false, error: "Erro interno ao registrar transação." };
  }
}

export async function createPersonAction(payload: Parameters<typeof createPerson>[0]) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "createPersonAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = personCreateSchema.safeParse({
      name: payload?.name,
      pixKey: payload?.pixKey || undefined,
      phone: payload?.phone || undefined,
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados inválidos para cadastro de pessoa.",
      };
    }

    const res = await createPerson(parsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em createPersonAction:", err);
    return { success: false, error: "Erro interno ao cadastrar pessoa." };
  }
}

export async function updatePersonAction(
  personId: string,
  payload: Parameters<typeof updatePerson>[1]
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ personId, payload });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "updatePersonAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(personId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de pessoa inválido." };
    }

    const parsed = personCreateSchema.safeParse({
      name: payload?.name,
      pixKey: payload?.pixKey || undefined,
      phone: payload?.phone || undefined,
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados inválidos para edição de pessoa.",
      };
    }

    const res = await updatePerson(idParsed.data, parsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em updatePersonAction:", err);
    return { success: false, error: "Erro interno ao atualizar pessoa." };
  }
}

export async function deletePersonAction(personId: string) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ personId });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "deletePersonAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(personId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de pessoa inválido." };
    }

    const res = await deletePerson(idParsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em deletePersonAction:", err);
    return { success: false, error: "Erro interno ao excluir pessoa." };
  }
}

export async function settlePersonSplitsAction(
  personId: string,
  transactionId?: string,
  transactionIds?: string[]
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ personId, transactionId, transactionIds });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "settlePersonSplitsAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const personParsed = uuidSchema.safeParse(personId);
    if (!personParsed.success) {
      return { success: false, error: "Identificador de pessoa inválido." };
    }

    if (transactionId !== undefined) {
      const cleanTxId = transactionId.replace(/-parc-\d+$/, "");
      const txParsed = uuidSchema.safeParse(cleanTxId);
      if (!txParsed.success) {
        return { success: false, error: "Identificador de transação inválido." };
      }
    }

    if (transactionIds !== undefined) {
      if (!Array.isArray(transactionIds) || transactionIds.length > 200) {
        return { success: false, error: "Lista de transações inválida." };
      }
      for (const rawId of transactionIds) {
        const cleanTxId = String(rawId).replace(/-parc-\d+$/, "");
        const txParsed = uuidSchema.safeParse(cleanTxId);
        if (!txParsed.success) {
          return { success: false, error: "Identificador de transação inválido." };
        }
      }
    }

    const res = await settlePersonSplits(personParsed.data, transactionId, transactionIds);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em settlePersonSplitsAction:", err);
    return { success: false, error: "Erro interno ao quitar rateio." };
  }
}

export async function createPersonDebtAction(
  payload: Parameters<typeof createPersonDebt>[0]
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt(payload);
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "createPersonDebtAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = personDebtCreateSchema.safeParse({
      personId: payload?.personId,
      title: payload?.title,
      amount: payload?.amount,
      dueDate: payload?.dueDate,
      installmentTotal: payload?.installmentTotal ?? 1,
      notes: payload?.notes?.trim() ? payload.notes.trim() : undefined,
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados inválidos para registrar a dívida.",
      };
    }

    const res = await createPersonDebt(parsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em createPersonDebtAction:", err);
    return { success: false, error: "Erro interno ao registrar dívida." };
  }
}

export async function settlePersonDebtAction(
  debtId: string,
  scope: "single" | "all" = "single"
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ debtId, scope });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "settlePersonDebtAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(debtId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de dívida inválido." };
    }

    const scopeParsed = z.enum(["single", "all"]).safeParse(scope);
    if (!scopeParsed.success) {
      return { success: false, error: "Escopo inválido." };
    }

    const res = await settlePersonDebt(idParsed.data, scopeParsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em settlePersonDebtAction:", err);
    return { success: false, error: "Erro interno ao quitar dívida." };
  }
}

export async function deletePersonDebtAction(
  debtId: string,
  scope: "single" | "all" = "single"
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ debtId, scope });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "deletePersonDebtAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(debtId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de dívida inválido." };
    }

    const scopeParsed = z.enum(["single", "all"]).safeParse(scope);
    if (!scopeParsed.success) {
      return { success: false, error: "Escopo inválido." };
    }

    const res = await deletePersonDebt(idParsed.data, scopeParsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em deletePersonDebtAction:", err);
    return { success: false, error: "Erro interno ao excluir dívida." };
  }
}

export async function deleteTransactionAction(
  transactionId: string,
  scope: "single" | "all" = "single"
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ transactionId, scope });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "deleteTransactionAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const scopeParsed = z.enum(["single", "all"]).safeParse(scope);
    if (!scopeParsed.success) {
      return { success: false, error: "Escopo de exclusão inválido." };
    }

    const cleanTxId =
      typeof transactionId === "string" ? transactionId.replace(/-parc-\d+$/, "") : "";
    const idParsed = uuidSchema.safeParse(cleanTxId);
    if (!idParsed.success) {
      return {
        success: false,
        error: "Transação local/demonstração não pode ser excluída do banco.",
      };
    }

    const res = await deleteTransaction(transactionId, scopeParsed.data);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em deleteTransactionAction:", err);
    return { success: false, error: "Erro interno ao excluir transação." };
  }
}

export async function updateTransactionAction(
  transactionId: string,
  updates: Parameters<typeof updateTransaction>[1]
) {
  try {
    const { user } = await requireAuth();

    const injection = detectInjectionAttempt({ transactionId, updates });
    if (injection.detected) {
      await reportActionInjection(user.id, user.email, "updateTransactionAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const cleanTxId =
      typeof transactionId === "string" ? transactionId.replace(/-parc-\d+$/, "") : "";
    const idParsed = uuidSchema.safeParse(cleanTxId);
    if (!idParsed.success) {
      return {
        success: false,
        error: "Transação local/demonstração não pode ser persistida no banco.",
      };
    }

    const rawUpdateDate =
      typeof updates?.transactionDate === "string" ? updates.transactionDate.trim() : undefined;
    const updateHasTime = Boolean(rawUpdateDate && rawUpdateDate.includes("T"));
    const updateDateOnly = rawUpdateDate
      ? updateHasTime
        ? rawUpdateDate.split("T")[0]
        : rawUpdateDate
      : undefined;
    const updateRawTime = updateHasTime && rawUpdateDate ? rawUpdateDate.split("T")[1] : undefined;
    if (updateHasTime && updateRawTime && !/^\d{2}:\d{2}(?::\d{2})?$/.test(updateRawTime)) {
      return { success: false, error: "Horário da transação inválido." };
    }

    const normalizedUpdates = {
      ...updates,
      transactionDate: updateDateOnly,
      categoryId:
        updates?.categoryId === undefined
          ? undefined
          : !updates.categoryId ||
            updates.categoryId.startsWith("cat-") ||
            updates.categoryId.startsWith("sub-")
          ? null
          : updates.categoryId,
      accountId:
        updates?.accountId === undefined
          ? undefined
          : !updates.accountId || updates.accountId.startsWith("acc-")
          ? null
          : updates.accountId,
      creditCardId:
        updates?.creditCardId === undefined
          ? undefined
          : !updates.creditCardId || updates.creditCardId.startsWith("card-")
          ? null
          : updates.creditCardId,
      splits: Array.isArray(updates?.splits)
        ? updates.splits.filter((sp) => !sp?.personId?.startsWith("p-"))
        : undefined,
    };

    const parsed = transactionUpdateSchema.safeParse(normalizedUpdates);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados de atualização inválidos.",
      };
    }

    const res = await updateTransaction(transactionId, updates);
    if (res.success) {
      revalidatePath("/", "layout");
    }
    return res;
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro em updateTransactionAction:", err);
    return { success: false, error: "Erro interno ao atualizar transação." };
  }
}
