"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { extractRequestContext, recordSecurityEvent } from "@/lib/security/audit";
import { penalizeIp } from "@/lib/security/rateLimit";
import {
  detectInjectionAttempt,
  eventCreateSchema,
  uuidSchema,
} from "@/lib/security/validation";

export interface FinanceEvent {
  id: string;
  name: string;
  description?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  budget?: number | null;
  isActive: boolean;
  isolateFromMonthlyAverage: boolean;
  linkedTransactionIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateEventInput {
  name: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  budget?: number;
  isolateFromMonthlyAverage?: boolean;
}

export interface EventActionResult<T = undefined> {
  success: boolean;
  data?: T;
  error?: string;
}

interface RawEventRow {
  id: string;
  name: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
  budget: number | string | null;
  is_active: boolean;
  isolate_from_monthly_average: boolean;
  created_at: string;
  updated_at: string;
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
        title: "Tentativa de injeção bloqueada em eventos",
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

function mapEventRow(
  row: RawEventRow,
  linkedTransactionIds: string[] = []
): FinanceEvent {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    startDate: row.start_date,
    endDate: row.end_date,
    budget: row.budget !== null && row.budget !== undefined ? Number(row.budget) : null,
    isActive: Boolean(row.is_active),
    isolateFromMonthlyAverage: Boolean(row.isolate_from_monthly_average),
    linkedTransactionIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getEventsAction(): Promise<EventActionResult<FinanceEvent[]>> {
  try {
    const { supabase, user } = await requireAuth();

    const [eventsRes, txLinksRes] = await Promise.all([
      supabase
        .from("events")
        .select("*")
        .eq("user_id", user.id)
        .order("is_active", { ascending: false })
        .order("start_date", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("transactions")
        .select("id, event_id")
        .eq("user_id", user.id)
        .not("event_id", "is", null),
    ]);

    if (eventsRes.error) {
      console.error("Erro ao listar eventos:", eventsRes.error);
      return { success: false, error: "Não foi possível carregar os eventos." };
    }

    if (txLinksRes.error) {
      console.error("Erro ao listar vínculos de transações:", txLinksRes.error);
      return { success: false, error: "Não foi possível carregar os vínculos dos eventos." };
    }

    const linksByEvent = new Map<string, string[]>();
    for (const row of txLinksRes.data || []) {
      if (!row.event_id) continue;
      const list = linksByEvent.get(row.event_id) ?? [];
      list.push(row.id);
      linksByEvent.set(row.event_id, list);
    }

    const mapped = ((eventsRes.data || []) as RawEventRow[]).map((row) =>
      mapEventRow(row, linksByEvent.get(row.id) ?? [])
    );

    return { success: true, data: mapped };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno em getEventsAction:", err);
    return { success: false, error: "Erro ao carregar eventos." };
  }
}

export async function createEventAction(
  input: CreateEventInput
): Promise<EventActionResult<FinanceEvent>> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt(input);
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "createEventAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const normalizedInput = {
      name: input?.name,
      description: input?.description?.trim() ? input.description : undefined,
      startDate: input?.startDate?.trim() || undefined,
      endDate: input?.endDate?.trim() || undefined,
      budget: input?.budget,
      isolateFromMonthlyAverage: input?.isolateFromMonthlyAverage,
    };

    const parsed = eventCreateSchema.safeParse(normalizedInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados do evento inválidos.",
      };
    }

    const valid = parsed.data;
    const parsedBudget =
      valid.budget !== undefined ? Number(valid.budget.toFixed(2)) : null;

    const { data, error } = await supabase
      .from("events")
      .insert({
        user_id: user.id,
        name: valid.name,
        description: valid.description?.trim() || null,
        start_date: valid.startDate || null,
        end_date: valid.endDate || null,
        budget: parsedBudget,
        is_active: true,
        isolate_from_monthly_average: valid.isolateFromMonthlyAverage ?? true,
      })
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao criar evento:", error);
      return {
        success: false,
        error: "Não foi possível criar o evento.",
      };
    }

    revalidatePath("/", "layout");
    return {
      success: true,
      data: mapEventRow(data as RawEventRow, []),
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno em createEventAction:", err);
    return { success: false, error: "Erro ao criar evento." };
  }
}

export async function toggleEventActiveAction(
  eventId: string,
  isActive: boolean
): Promise<EventActionResult<FinanceEvent>> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ eventId, isActive });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "toggleEventActiveAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(eventId);
    const activeParsed = z.boolean().safeParse(isActive);
    if (!idParsed.success || !activeParsed.success) {
      return { success: false, error: "Evento inválido." };
    }

    const { data, error } = await supabase
      .from("events")
      .update({ is_active: activeParsed.data })
      .eq("id", idParsed.data)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !data) {
      console.error("Erro ao atualizar status do evento:", error);
      return {
        success: false,
        error: "Não foi possível atualizar o evento.",
      };
    }

    revalidatePath("/", "layout");
    return {
      success: true,
      data: mapEventRow(data as RawEventRow),
    };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno em toggleEventActiveAction:", err);
    return { success: false, error: "Erro ao atualizar evento." };
  }
}

export async function deleteEventAction(
  eventId: string
): Promise<EventActionResult> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ eventId });
    if (injection.detected) {
      await reportInjectionAttempt(user.id, user.email, "deleteEventAction", injection);
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const idParsed = uuidSchema.safeParse(eventId);
    if (!idParsed.success) {
      return { success: false, error: "Evento inválido." };
    }

    const { data: deletedEvent, error } = await supabase
      .from("events")
      .delete()
      .eq("id", idParsed.data)
      .eq("user_id", user.id)
      .select("id, name")
      .maybeSingle();

    if (error) {
      console.error("Erro ao excluir evento:", error);
      return { success: false, error: "Não foi possível excluir o evento." };
    }

    if (!deletedEvent) {
      return { success: false, error: "Evento não encontrado." };
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "destructive",
      eventType: "event_deleted",
      severity: "warning",
      title: "Evento financeiro excluído",
      summary: `O evento "${deletedEvent.name}" foi removido.`,
      details: {
        eventId: idParsed.data,
        eventName: deletedEvent.name,
      },
    });

    revalidatePath("/", "layout");
    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno em deleteEventAction:", err);
    return { success: false, error: "Erro ao excluir evento." };
  }
}

export async function linkTransactionToEventAction(
  transactionId: string,
  eventId: string | null
): Promise<EventActionResult> {
  try {
    const { supabase, user } = await requireAuth();

    const injection = detectInjectionAttempt({ transactionId, eventId });
    if (injection.detected) {
      await reportInjectionAttempt(
        user.id,
        user.email,
        "linkTransactionToEventAction",
        injection
      );
      return { success: false, error: "Entrada bloqueada por conter padrão inválido." };
    }

    const cleanTxId = typeof transactionId === "string"
      ? transactionId.replace(/-parc-\d+$/, "")
      : transactionId;
    const txParsed = uuidSchema.safeParse(cleanTxId);
    const eventParsed = uuidSchema.nullable().safeParse(eventId);
    if (!txParsed.success || !eventParsed.success) {
      return { success: false, error: "Identificador de transação ou evento inválido." };
    }

    if (eventParsed.data) {
      const { data: ownedEvent, error: eventErr } = await supabase
        .from("events")
        .select("id")
        .eq("id", eventParsed.data)
        .eq("user_id", user.id)
        .maybeSingle();

      if (eventErr || !ownedEvent) {
        return { success: false, error: "Evento não encontrado." };
      }
    }

    const { error } = await supabase
      .from("transactions")
      .update({ event_id: eventParsed.data })
      .eq("id", txParsed.data)
      .eq("user_id", user.id);

    if (error) {
      console.error("Erro ao vincular transação ao evento:", error);
      return { success: false, error: "Não foi possível vincular a transação ao evento." };
    }

    revalidatePath("/", "layout");
    return { success: true };
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return { success: false, error: err.message };
    }
    console.error("Erro interno em linkTransactionToEventAction:", err);
    return { success: false, error: "Erro ao vincular transação." };
  }
}
