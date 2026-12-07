import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { checkRateLimit, penalizeIp } from "@/lib/security/rateLimit";
import {
  chatRequestSchema,
  detectInjectionAttempt,
} from "@/lib/security/validation";
import {
  extractRequestContext,
  recordSecurityEvent,
} from "@/lib/security/audit";
import type {
  PaymentMethodOption,
  ProposedAction,
} from "@/components/finance/AiChatDrawer";

type GeminiPart =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } };

const GEMINI_TIMEOUT_MS = 25_000;

const VALID_PAYMENT_METHODS = new Set<PaymentMethodOption>([
  "credit",
  "pix",
  "debit",
  "vr",
  "va",
  "cash",
]);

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

function normalizeAction(raw: unknown): ProposedAction | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Record<string, unknown>;
  const type = candidate.type;
  const payload = candidate.payload as Record<string, unknown> | undefined;
  if (!payload || typeof payload !== "object") return undefined;

  if (type === "create_transaction") {
    const description =
      typeof payload.description === "string" ? payload.description.trim() : "";
    const amount = Number(payload.amount);
    if (!description || !Number.isFinite(amount) || amount <= 0) {
      return undefined;
    }

    const txType = payload.txType === "income" ? "income" : "expense";
    const rawMethod =
      typeof payload.paymentMethod === "string"
        ? (payload.paymentMethod.toLowerCase() as PaymentMethodOption)
        : "pix";
    const paymentMethod: PaymentMethodOption = VALID_PAYMENT_METHODS.has(rawMethod)
      ? rawMethod
      : "pix";

    const installmentTotalRaw = Number(payload.installmentTotal);
    const installmentTotal =
      Number.isFinite(installmentTotalRaw) && installmentTotalRaw > 1
        ? Math.floor(installmentTotalRaw)
        : undefined;

    const splitPersonNames = Array.isArray(payload.splitPersonNames)
      ? payload.splitPersonNames
          .filter(
            (item): item is string =>
              typeof item === "string" && item.trim().length > 0
          )
          .map((item) => item.trim())
      : undefined;

    const label =
      typeof candidate.label === "string" && candidate.label.trim()
        ? candidate.label.trim()
        : `Registrar ${description} (R$ ${amount.toFixed(2)})`;

    return {
      type: "create_transaction",
      label,
      payload: {
        description,
        amount: Number(amount.toFixed(2)),
        txType,
        paymentMethod,
        categoryName:
          typeof payload.categoryName === "string" && payload.categoryName.trim()
            ? payload.categoryName.trim()
            : undefined,
        accountName:
          typeof payload.accountName === "string" && payload.accountName.trim()
            ? payload.accountName.trim()
            : undefined,
        cardName:
          typeof payload.cardName === "string" && payload.cardName.trim()
            ? payload.cardName.trim()
            : undefined,
        installmentTotal,
        transactionDate:
          typeof payload.transactionDate === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(payload.transactionDate.trim())
            ? payload.transactionDate.trim()
            : undefined,
        splitPersonNames:
          splitPersonNames && splitPersonNames.length > 0
            ? splitPersonNames
            : undefined,
      },
    };
  }

  if (type === "contribute_goal") {
    const goalTitle =
      typeof payload.goalTitle === "string" ? payload.goalTitle.trim() : "";
    const amount = Number(payload.amount);
    if (!goalTitle || !Number.isFinite(amount) || amount <= 0) {
      return undefined;
    }
    const label =
      typeof candidate.label === "string" && candidate.label.trim()
        ? candidate.label.trim()
        : `Guardar R$ ${amount.toFixed(2)} em ${goalTitle}`;

    return {
      type: "contribute_goal",
      label,
      payload: {
        goalTitle,
        amount: Number(amount.toFixed(2)),
      },
    };
  }

  if (type === "settle_split") {
    const personName =
      typeof payload.personName === "string" ? payload.personName.trim() : "";
    if (!personName) return undefined;

    const label =
      typeof candidate.label === "string" && candidate.label.trim()
        ? candidate.label.trim()
        : `Quitar pendências de ${personName}`;

    return {
      type: "settle_split",
      label,
      payload: {
        personName,
      },
    };
  }

  return undefined;
}

function extractProposedAction(rawReply: string): {
  reply: string;
  proposedAction?: ProposedAction;
} {
  const blockRegex = /```cofrinho_action\s*([\s\S]*?)\s*```/i;
  const match = rawReply.match(blockRegex);
  if (!match) {
    return { reply: rawReply.trim() };
  }

  let proposedAction: ProposedAction | undefined;
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    proposedAction = normalizeAction(parsed);
  } catch (err) {
    console.warn("Falha ao interpretar bloco cofrinho_action:", err);
  }

  const cleanedReply = rawReply.replace(blockRegex, "").trim();
  return {
    reply:
      cleanedReply ||
      (proposedAction
        ? "Pronto! Preparei a ação abaixo para você confirmar:"
        : "Não consegui gerar uma resposta agora. Tente novamente."),
    proposedAction,
  };
}

async function loadUserFinancialEnrichment(
  supabase: Awaited<ReturnType<typeof requireAuth>>["supabase"],
  userId: string
) {
  const [goalsRes, accountsRes, cardsRes, categoriesRes, peopleRes] =
    await Promise.all([
      supabase
        .from("goals")
        .select("id, title, current_amount, target_amount, deadline")
        .eq("user_id", userId),
      supabase
        .from("accounts")
        .select("id, name, type, balance, is_isolated")
        .eq("user_id", userId),
      supabase
        .from("credit_cards")
        .select("id, name, credit_limit, closing_day, due_day, is_default")
        .eq("user_id", userId),
      supabase
        .from("categories")
        .select("id, name, type")
        .eq("user_id", userId),
      supabase
        .from("people")
        .select("id, name, pix_key, phone")
        .eq("user_id", userId),
    ]);

  return {
    goals: (goalsRes.data ?? []).map((g) => ({
      id: g.id,
      title: g.title,
      current_amount: Number(g.current_amount),
      target_amount: Number(g.target_amount),
      deadline: g.deadline,
    })),
    accounts: (accountsRes.data ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      amount: Number(a.balance || 0),
      isIsolated: Boolean(a.is_isolated),
    })),
    creditCards: (cardsRes.data ?? []).map((c) => ({
      id: c.id,
      cardName: c.name,
      limit: Number(c.credit_limit || 0),
      closingDay: c.closing_day,
      dueDay: c.due_day,
      isDefault: Boolean(c.is_default),
    })),
    categories: (categoriesRes.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
    })),
    people: (peopleRes.data ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      pixKey: p.pix_key || undefined,
      phone: p.phone || undefined,
    })),
  };
}

function getFiniteMetric(
  context: Record<string, unknown> | undefined,
  key: string
): number | undefined {
  const val = context?.[key];
  return typeof val === "number" && Number.isFinite(val) ? val : undefined;
}

export async function POST(req: Request) {
  try {
    const { user, supabase } = await requireAuth();

    const rateLimit = await checkRateLimit(user.id, "api_chat");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error:
            "Muitas mensagens enviadas em sequência. Aguarde um momento para continuar.",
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
        { error: "Corpo da requisição inválido." },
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
        title: "Tentativa de injeção bloqueada no chat",
        summary:
          "Uma requisição ao chat do Cofrinho foi bloqueada por conter padrão suspeito.",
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

    const candidateBody = { ...(rawBody as Record<string, unknown>) };
    if (typeof candidateBody.imageBase64 === "string") {
      const cleaned = candidateBody.imageBase64
        .trim()
        .replace(/^data:[^;]+;base64,/, "")
        .replace(/\s+/g, "");
      if (cleaned.length > 0) {
        candidateBody.imageBase64 = cleaned;
      } else {
        delete candidateBody.imageBase64;
      }
    }

    const parsed = chatRequestSchema.safeParse(candidateBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos no chat." },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const messages = body.messages;
    const cleanedImageBase64 = body.imageBase64 ?? "";
    const hasImage = cleanedImageBase64.length > 0;

    const { goals, accounts, creditCards, categories, people } =
      await loadUserFinancialEnrichment(supabase, user.id);

    const goalsSummary =
      goals.length > 0
        ? goals
            .map(
              (g) =>
                `- ${g.title}: R$ ${Number(g.current_amount).toFixed(2)} / R$ ${Number(
                  g.target_amount
                ).toFixed(2)}`
            )
            .join("\n")
        : "Nenhuma meta cadastrada ainda.";

    const accountsSummary =
      accounts.length > 0
        ? accounts
            .map((a) => {
              const balText =
                a.amount !== undefined
                  ? ` (saldo: R$ ${Number(a.amount).toFixed(2)})`
                  : "";
              return `- ${a.name}${a.type ? ` [${a.type}]` : ""}${balText}`;
            })
            .join("\n")
        : "Nenhuma conta informada.";

    const cardsSummary =
      creditCards.length > 0
        ? creditCards
            .map((c) => {
              const limitText =
                c.limit !== undefined
                  ? `limite R$ ${Number(c.limit).toFixed(2)}`
                  : "";
              return `- ${c.cardName}${c.isDefault ? " (padrão)" : ""}${
                limitText ? `: ${limitText}` : ""
              }`;
            })
            .join("\n")
        : "Nenhum cartão informado.";

    const categoriesSummary =
      categories.length > 0
        ? categories
            .map((c) => `${c.name}${c.type ? ` (${c.type})` : ""}`)
            .join(", ")
        : "Alimentação, Moradia & Contas, Transporte, Lazer & Streaming, Saúde, Salário & Freelance, Investimentos, Outros";

    const peopleSummary =
      people.length > 0
        ? people.map((p) => p.name).join(", ")
        : "Nenhuma pessoa cadastrada.";

    const totalBalance = getFiniteMetric(body.context, "totalBalance");
    const monthlySpending = getFiniteMetric(body.context, "monthlySpending");
    const safeToSpend = getFiniteMetric(body.context, "safeToSpend");
    const todayYMD = getTodaySaoPauloYMD();

    const systemPrompt = `Você é o Cofrinho, o assistente financeiro pessoal autônomo do app Cofrinho.
Responda sempre em português do Brasil, de forma clara, direta, amigável e prática.
Formate valores monetários em R$ (ex.: R$ 1.250,00).
Data de hoje: ${todayYMD}.

Contexto financeiro atual do usuário:
- Saldo total disponível: ${
      totalBalance !== undefined
        ? `R$ ${totalBalance.toFixed(2)}`
        : "não informado"
    }
- Gastos no mês: ${
      monthlySpending !== undefined
        ? `R$ ${monthlySpending.toFixed(2)}`
        : "não informado"
    }
- Quanto ainda pode gastar (Safe to Spend): ${
      safeToSpend !== undefined
        ? `R$ ${safeToSpend.toFixed(2)}`
        : "não informado"
    }
- Contas:
${accountsSummary}
- Cartões de Crédito:
${cardsSummary}
- Categorias disponíveis: ${categoriesSummary}
- Pessoas/Contatos para rateio: ${peopleSummary}
- Metas (Cofrinhos):
${goalsSummary}

Leitura de Comprovantes e Notas Fiscais (Visão Multimodal):
- Se o usuário enviar uma imagem de comprovante, cupom fiscal, nota fiscal ou transferência Pix, extraia estabelecimento/descrição, valor total, data (ou use ${todayYMD} se não estiver legível), forma de pagamento provável e categoria mais adequada.

Execução de Ações Financeiras:
- Quando (e SOMENTE quando) o usuário pedir para:
  1. Registrar um gasto ou receita (inclusive com parcelamento ou divisão/rateio com amigos, ou ao enviar um comprovante para registrar),
  2. Contribuir / guardar dinheiro em um cofrinho/meta,
  3. Quitar a dívida/rateio de uma pessoa,
  explique brevemente o que vai fazer no texto e inclua NO FINAL da resposta um único bloco JSON delimitado exatamente por \`\`\`cofrinho_action ... \`\`\`.
- Nunca mencione o bloco JSON nem termos técnicos como "cofrinho_action" ou "JSON" no texto visível ao usuário.
- Use preferencialmente os nomes exatos listados acima para categoria, conta, cartão, pessoa e meta.
- Para compras parceladas, \`amount\` deve ser o VALOR TOTAL da compra e \`installmentTotal\` o número de parcelas.

Formatos válidos do bloco \`\`\`cofrinho_action\`\`\`:

1) Registrar gasto/receita/divisão:
\`\`\`cofrinho_action
{
  "type": "create_transaction",
  "label": "Resumo curto (ex: Registrar R$ 58,90 no iFood)",
  "payload": {
    "description": "Descrição clara do lançamento",
    "amount": 58.90,
    "txType": "expense",
    "paymentMethod": "credit",
    "categoryName": "Alimentação",
    "accountName": "Nome da conta (se pix, debit, vr, va ou cash)",
    "cardName": "Nome do cartão (se credit)",
    "installmentTotal": 1,
    "transactionDate": "${todayYMD}",
    "splitPersonNames": ["Nome da Pessoa"]
  }
}
\`\`\`
Valores aceitos para \`txType\`: "expense" | "income".
Valores aceitos para \`paymentMethod\`: "credit" | "pix" | "debit" | "vr" | "va" | "cash".
Omita campos opcionais não aplicáveis (ex.: \`splitPersonNames\` se não houver divisão, \`installmentTotal\` se for à vista).

2) Contribuir em cofrinho/meta:
\`\`\`cofrinho_action
{
  "type": "contribute_goal",
  "label": "Resumo curto (ex: Guardar R$ 200,00 em Reserva)",
  "payload": {
    "goalTitle": "Título da meta",
    "amount": 200.00
  }
}
\`\`\`

3) Quitar dívida de pessoa:
\`\`\`cofrinho_action
{
  "type": "settle_split",
  "label": "Resumo curto (ex: Quitar rateios de Mariana)",
  "payload": {
    "personName": "Nome da pessoa"
  }
}
\`\`\``;

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json({
        reply:
          "Olá! Eu sou o **Cofrinho**, seu assistente financeiro. Para ativar minhas respostas com IA, leitura de comprovantes e execução automática de ações, adicione a variável `GEMINI_API_KEY` no arquivo `.env` do projeto.\n\nPor enquanto, já consigo ver suas metas:\n" +
          goalsSummary,
      });
    }

    const lastUserIdx = (() => {
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === "user") return i;
      }
      return -1;
    })();

    const geminiContents = messages.map((m, idx) => {
      const parts: GeminiPart[] = [{ text: m.content }];

      if (hasImage && idx === lastUserIdx) {
        parts.push({
          inline_data: {
            mime_type: body.imageMimeType ?? "image/jpeg",
            data: cleanedImageBase64,
          },
        });
      }

      return {
        role: m.role === "assistant" ? "model" : "user",
        parts,
      };
    });

    if (hasImage && lastUserIdx === -1) {
      geminiContents.push({
        role: "user",
        parts: [
          { text: "Analise este comprovante e prepare o lançamento." },
          {
            inline_data: {
              mime_type: body.imageMimeType ?? "image/jpeg",
              data: cleanedImageBase64,
            },
          },
        ],
      });
    }

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: geminiContents,
        }),
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      }
    );

    if (!response.ok) {
      console.error("Gemini API error status:", response.status);
      return NextResponse.json(
        { error: "Erro ao consultar o assistente Cofrinho." },
        { status: 502 }
      );
    }

    const data = await response.json();
    const rawReply: string =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ??
      "Não consegui gerar uma resposta agora. Tente novamente.";

    const { reply, proposedAction } = extractProposedAction(rawReply);

    return NextResponse.json(
      proposedAction ? { reply, proposedAction } : { reply }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error(
      "Chat API error:",
      err instanceof Error ? err.message : "erro desconhecido"
    );
    return NextResponse.json(
      { error: "Erro interno no chat do Cofrinho." },
      { status: 500 }
    );
  }
}
