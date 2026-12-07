import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { createTransaction, settlePersonSplits } from "@/lib/finance";
import { contributeToGoal } from "@/app/actions/goals";
import { checkRateLimit, penalizeIp } from "@/lib/security/rateLimit";
import {
  chatExecuteSchema,
  detectInjectionAttempt,
} from "@/lib/security/validation";
import {
  extractRequestContext,
  recordSecurityEvent,
} from "@/lib/security/audit";

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function findBestMatch<T>(
  items: T[],
  query: string | undefined,
  getLabel: (item: T) => string
): T | undefined {
  if (!query?.trim() || items.length === 0) return undefined;
  const q = normalizeText(query);
  if (!q) return undefined;

  const exact = items.find((item) => normalizeText(getLabel(item)) === q);
  if (exact) return exact;

  const startsWith = items.find((item) =>
    normalizeText(getLabel(item)).startsWith(q)
  );
  if (startsWith) return startsWith;

  return items.find((item) => {
    const label = normalizeText(getLabel(item));
    return label.includes(q) || q.includes(label);
  });
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function getTodaySaoPauloYMD(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().split("T")[0];
  }
}

export async function POST(req: Request) {
  try {
    const { user, supabase } = await requireAuth();

    const rateLimit = await checkRateLimit(user.id, "api_chat_execute");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          message: "Limite de execuções atingido.",
          error: "Aguarde um momento antes de executar novas ações.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
        }
      );
    }

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json(
        {
          success: false,
          message: "Corpo da requisição inválido.",
          error: "Envie um JSON válido.",
        },
        { status: 400 }
      );
    }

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
        title: "Tentativa de injeção bloqueada na execução do chat",
        summary:
          "Uma tentativa de execução de ação via chat foi bloqueada por conter padrão inválido.",
        details: {
          field: injection.field ?? "root",
          reason: injection.reason ?? "invalid_pattern",
        },
        req,
        forceEmail: true,
      });

      return NextResponse.json(
        {
          success: false,
          message: "Ação bloqueada por segurança.",
          error: "Entrada bloqueada por conter padrão inválido.",
        },
        { status: 400 }
      );
    }

    const parsed = chatExecuteSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: "Ação inválida.",
          error:
            parsed.error.issues[0]?.message ||
            "Os dados da ação não são válidos.",
        },
        { status: 400 }
      );
    }

    const { action } = parsed.data;
    const userId = user.id;

    if (action.type === "create_transaction") {
      const { payload } = action;
      const amount = Number(payload.amount);
      const description = payload.description.trim();
      const txType = payload.txType === "income" ? "income" : "expense";
      const paymentMethod = payload.paymentMethod || "pix";
      const transactionDate = payload.transactionDate ?? getTodaySaoPauloYMD();

      const [catRes, accRes, cardRes, peopleRes] = await Promise.all([
        supabase
          .from("categories")
          .select("id, name, type")
          .eq("user_id", userId),
        supabase
          .from("accounts")
          .select("id, name, type")
          .eq("user_id", userId),
        supabase
          .from("credit_cards")
          .select("id, name, is_default")
          .eq("user_id", userId),
        supabase.from("people").select("id, name").eq("user_id", userId),
      ]);

      const categories = catRes.data ?? [];
      const accounts = accRes.data ?? [];
      const creditCards = cardRes.data ?? [];
      const people = peopleRes.data ?? [];

      const sameTypeCategories = categories.filter((c) => c.type === txType);
      const matchedCategory =
        findBestMatch(sameTypeCategories, payload.categoryName, (c) => c.name) ??
        findBestMatch(categories, payload.categoryName, (c) => c.name);

      let accountId: string | undefined;
      let creditCardId: string | undefined;

      if (paymentMethod === "credit") {
        const matchedCard =
          findBestMatch(creditCards, payload.cardName, (c) => c.name) ??
          creditCards.find((c) => c.is_default) ??
          creditCards[0];
        creditCardId = matchedCard?.id;
      } else {
        const matchedAccount =
          findBestMatch(accounts, payload.accountName, (a) => a.name) ??
          (paymentMethod === "vr" || paymentMethod === "va"
            ? accounts.find((a) => a.type === paymentMethod)
            : undefined);
        accountId = matchedAccount?.id;
      }

      let splits:
        | Array<{ personId: string; amountOwed: number; percentage: number }>
        | undefined;

      if (payload.splitPersonNames && payload.splitPersonNames.length > 0) {
        const matchedPeople: Array<{ id: string; name: string }> = [];
        const missingNames: string[] = [];

        for (const nameQuery of payload.splitPersonNames) {
          const person = findBestMatch(people, nameQuery, (p) => p.name);
          if (person) {
            if (!matchedPeople.some((mp) => mp.id === person.id)) {
              matchedPeople.push(person);
            }
          } else {
            missingNames.push(nameQuery);
          }
        }

        if (missingNames.length > 0) {
          return NextResponse.json(
            {
              success: false,
              message: "Pessoa não encontrada para rateio.",
              error: `Não encontrei no seu cadastro de pessoas: ${missingNames.join(", ")}.`,
            },
            { status: 404 }
          );
        }

        if (matchedPeople.length > 0) {
          const totalParticipants = matchedPeople.length + 1;
          const amountOwed = Number((amount / totalParticipants).toFixed(2));
          const percentage = Number((100 / totalParticipants).toFixed(2));
          splits = matchedPeople.map((person) => ({
            personId: person.id,
            amountOwed,
            percentage,
          }));
        }
      }

      const installmentTotal =
        payload.installmentTotal && payload.installmentTotal > 1
          ? Math.floor(payload.installmentTotal)
          : undefined;

      const result = await createTransaction({
        description,
        amount,
        type: txType,
        paymentMethod,
        transactionDate,
        categoryId: matchedCategory?.id,
        accountId,
        creditCardId,
        installmentNumber: installmentTotal ? 1 : undefined,
        installmentTotal,
        splits,
      });

      if (!result.success) {
        return NextResponse.json(
          {
            success: false,
            message: "Não foi possível registrar o lançamento.",
            error: result.error ?? "Erro ao salvar transação.",
          },
          { status: 500 }
        );
      }

      revalidatePath("/", "layout");
      revalidatePath("/extrato");

      const splitSuffix =
        splits && splits.length > 0
          ? ` (dividido com ${payload.splitPersonNames?.join(", ")})`
          : "";
      const instSuffix = installmentTotal ? ` em ${installmentTotal}x` : "";

      return NextResponse.json({
        success: true,
        message: `${
          txType === "income" ? "Receita" : "Gasto"
        } "${description}" de ${formatBRL(amount)}${instSuffix}${splitSuffix} registrado!`,
      });
    }

    if (action.type === "contribute_goal") {
      const { goalTitle, amount } = action.payload;
      const numericAmount = Number(amount);

      const { data: goals, error: goalsErr } = await supabase
        .from("goals")
        .select("id, title, current_amount, target_amount")
        .eq("user_id", userId);

      if (goalsErr) {
        return NextResponse.json(
          {
            success: false,
            message: "Erro ao consultar metas.",
            error: "Não foi possível consultar suas metas.",
          },
          { status: 500 }
        );
      }

      const matchedGoal = findBestMatch(goals ?? [], goalTitle, (g) => g.title);
      if (!matchedGoal) {
        return NextResponse.json(
          {
            success: false,
            message: "Meta não encontrada.",
            error: `Nenhuma meta encontrada com o nome "${goalTitle}".`,
          },
          { status: 404 }
        );
      }

      const res = await contributeToGoal(matchedGoal.id, numericAmount);
      if (!res.success || !res.goal) {
        return NextResponse.json(
          {
            success: false,
            message: "Erro ao atualizar meta.",
            error: res.error ?? "Não foi possível contribuir na meta.",
          },
          { status: 500 }
        );
      }

      revalidatePath("/", "layout");

      return NextResponse.json({
        success: true,
        message: `Aporte de ${formatBRL(numericAmount)} realizado na meta "${
          matchedGoal.title
        }"! Saldo atual: ${formatBRL(res.goal.current_amount)}.`,
      });
    }

    if (action.type === "settle_split") {
      const { personName } = action.payload;

      const { data: people, error: peopleErr } = await supabase
        .from("people")
        .select("id, name")
        .eq("user_id", userId);

      if (peopleErr) {
        return NextResponse.json(
          {
            success: false,
            message: "Erro ao consultar pessoas.",
            error: "Não foi possível consultar os contatos.",
          },
          { status: 500 }
        );
      }

      const matchedPerson = findBestMatch(people ?? [], personName, (p) => p.name);
      if (!matchedPerson) {
        return NextResponse.json(
          {
            success: false,
            message: "Pessoa não encontrada.",
            error: `Nenhuma pessoa cadastrada corresponde a "${personName}".`,
          },
          { status: 404 }
        );
      }

      const { data: openSplits } = await supabase
        .from("splits")
        .select("id, amount_owed")
        .eq("user_id", userId)
        .eq("person_id", matchedPerson.id)
        .eq("is_paid", false);

      const totalOwed = (openSplits ?? []).reduce(
        (sum, s) => sum + Number(s.amount_owed || 0),
        0
      );

      if (!openSplits || openSplits.length === 0) {
        return NextResponse.json({
          success: true,
          message: `${matchedPerson.name} não possuía pendências em aberto.`,
        });
      }

      const settleRes = await settlePersonSplits(matchedPerson.id);
      if (!settleRes.success) {
        return NextResponse.json(
          {
            success: false,
            message: "Erro ao quitar pendências.",
            error: settleRes.error ?? "Não foi possível quitar os rateios.",
          },
          { status: 500 }
        );
      }

      revalidatePath("/", "layout");
      revalidatePath("/extrato");

      return NextResponse.json({
        success: true,
        message: `Pendências de ${matchedPerson.name} (${formatBRL(
          totalOwed
        )}) quitadas com sucesso!`,
      });
    }

    return NextResponse.json(
      {
        success: false,
        message: "Tipo de ação não suportado.",
        error: "Ação desconhecida.",
      },
      { status: 400 }
    );
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        {
          success: false,
          message: err.message,
          error: err.message,
          code: err.code,
        },
        { status: err.status }
      );
    }

    console.error(
      "Chat execute API error:",
      err instanceof Error ? err.message : "erro desconhecido"
    );
    return NextResponse.json(
      {
        success: false,
        message: "Erro interno ao executar ação.",
        error: "Não foi possível concluir a operação.",
      },
      { status: 500 }
    );
  }
}
