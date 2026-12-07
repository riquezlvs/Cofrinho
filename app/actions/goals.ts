"use server";

import { revalidatePath } from "next/cache";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { extractRequestContext, recordSecurityEvent } from "@/lib/security/audit";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  detectInjectionAttempt,
  goalContributeSchema,
  goalCreateSchema,
  uuidSchema,
} from "@/lib/security/validation";

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  icon: string;
  target_amount: number;
  current_amount: number;
  deadline: string | null;
  color: string;
  created_at: string;
}

export interface CreateGoalInput {
  title: string;
  icon?: string;
  target_amount: number;
  current_amount?: number;
  deadline?: string | null;
  color?: string;
}

async function reportInjectionAttempt(
  userId: string | null,
  userEmail: string | null | undefined,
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
        title: "Tentativa de injeção bloqueada em metas",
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

export async function getGoals(): Promise<Goal[]> {
  try {
    const { supabase, user } = await requireAuth();

    const { data, error } = await supabase
      .from("goals")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Error fetching goals:", error.message);
      return [];
    }

    return (data ?? []).map((g) => ({
      ...g,
      target_amount: Number(g.target_amount),
      current_amount: Number(g.current_amount),
    }));
  } catch (err) {
    if (!(err instanceof AuthError)) {
      console.error("Unexpected error in getGoals:", err);
    }
    return [];
  }
}

export async function createGoal(
  input: CreateGoalInput
): Promise<{ success: boolean; goal?: Goal; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt(input);
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "createGoal", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = goalCreateSchema.safeParse({
      title: input?.title,
      icon: input?.icon?.trim() || undefined,
      target_amount: input?.target_amount,
      current_amount: input?.current_amount,
      deadline: input?.deadline || null,
      color: input?.color?.trim() || undefined,
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados da meta inválidos.",
      };
    }

    const valid = parsed.data;
    const { data, error } = await supabase
      .from("goals")
      .insert({
        user_id: user.id,
        title: valid.title,
        icon: valid.icon ?? "piggy-bank",
        target_amount: valid.target_amount,
        current_amount: valid.current_amount ?? 0,
        deadline: valid.deadline || null,
        color: valid.color ?? "#ccff00",
      })
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao criar meta:", error);
      return { success: false, error: "Não foi possível criar a meta." };
    }

    revalidatePath("/");
    return {
      success: true,
      goal: {
        ...data,
        target_amount: Number(data.target_amount),
        current_amount: Number(data.current_amount),
      },
    };
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno em createGoal:", err);
    return {
      success: false,
      error: "Erro ao criar meta.",
    };
  }
}

export async function contributeToGoal(
  goalId: string,
  amount: number
): Promise<{ success: boolean; goal?: Goal; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ goalId, amount });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "contributeToGoal", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const parsed = goalContributeSchema.safeParse({ goalId, amount });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados da contribuição inválidos.",
      };
    }

    const { data: existing, error: fetchError } = await supabase
      .from("goals")
      .select("current_amount")
      .eq("id", parsed.data.goalId)
      .eq("user_id", user.id)
      .single();

    if (fetchError || !existing) {
      return { success: false, error: "Meta não encontrada." };
    }

    const nextAmount = Math.max(0, Number(existing.current_amount) + parsed.data.amount);

    const { data, error } = await supabase
      .from("goals")
      .update({
        current_amount: nextAmount,
        updated_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.goalId)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao atualizar meta:", error);
      return { success: false, error: "Não foi possível atualizar a meta." };
    }

    revalidatePath("/");
    return {
      success: true,
      goal: {
        ...data,
        target_amount: Number(data.target_amount),
        current_amount: Number(data.current_amount),
      },
    };
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno em contributeToGoal:", err);
    return {
      success: false,
      error: "Erro ao atualizar meta.",
    };
  }
}

export async function deleteGoal(
  goalId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ goalId });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "deleteGoal", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(goalId);
    if (!idParsed.success) {
      return { success: false, error: "Identificador de meta inválido." };
    }

    const { data: deletedGoal, error } = await supabase
      .from("goals")
      .delete()
      .eq("id", idParsed.data)
      .eq("user_id", user.id)
      .select("id, title")
      .maybeSingle();

    if (error) {
      console.error("Erro ao remover meta:", error);
      return { success: false, error: "Não foi possível remover a meta." };
    }

    if (!deletedGoal) {
      return { success: false, error: "Meta não encontrada." };
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "destructive",
      eventType: "goal_deleted",
      severity: "warning",
      title: "Meta financeira excluída",
      summary: `A meta "${deletedGoal.title}" foi removida.`,
      details: {
        goalId: idParsed.data,
        goalTitle: deletedGoal.title,
      },
    });

    revalidatePath("/");
    return { success: true };
  } catch (err) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno em deleteGoal:", err);
    return {
      success: false,
      error: "Erro ao remover meta.",
    };
  }
}
