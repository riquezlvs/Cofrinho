import "server-only";

import { z } from "zod";

export interface InjectionDetectionResult {
  detected: boolean;
  reason?: string;
  field?: string;
}

const INJECTION_RULES: Array<{ reason: string; pattern: RegExp }> = [
  {
    reason: "Null byte não permitido",
    pattern: /\u0000/,
  },
  {
    reason: "Possível tentativa de XSS (<script>)",
    pattern: /<script\b/i,
  },
  {
    reason: "Possível tentativa de XSS (javascript:)",
    pattern: /javascript:/i,
  },
  {
    reason: "Possível tentativa de XSS (handler inline)",
    pattern: /\bon(?:error|load|click|mouseover|focus)\s*=/i,
  },
  {
    reason: "Possível tentativa de SQL Injection (UNION SELECT)",
    pattern: /\bUNION\s+(?:ALL\s+)?SELECT\b/i,
  },
  {
    reason: "Possível tentativa de SQL Injection (OR booleano)",
    pattern: /'\s*OR\s+'?\d+'?\s*=\s*'?\d+/i,
  },
  {
    reason: "Possível tentativa de SQL Injection (AND numérico)",
    pattern: /\bAND\s+\d+\s*=\s*\d+\b/i,
  },
  {
    reason: "Possível tentativa de SQL Injection (comando encadeado)",
    pattern: /;\s*(?:DROP|ALTER|TRUNCATE|DELETE|INSERT|UPDATE|EXEC|EXECUTE)\b/i,
  },
  {
    reason: "Possível tentativa de SQL Injection (comentário SQL --)",
    pattern: /--(?:\s|$)/,
  },
  {
    reason: "Possível tentativa de SQL Injection (comentário de bloco SQL)",
    pattern: /\/\*[\s\S]*\*\//,
  },
  {
    reason: "Possível tentativa de SQL Injection (função ou catálogo de sistema)",
    pattern:
      /\b(?:pg_sleep|sleep|waitfor\s+delay|benchmark|information_schema|pg_catalog|xp_cmdshell)\b/i,
  },
  {
    reason: "Possível tentativa de PostgREST filter injection (operador lógico)",
    pattern: /(?:\.|,|^)\s*(?:or|and)\s*\(/i,
  },
  {
    reason: "Possível tentativa de PostgREST filter injection (sintaxe de filtro)",
    pattern:
      /\b[a-z_][a-z0-9_]*\.(?:eq|neq|gt|gte|lt|lte|like|ilike|cs|cd)\.|(?:\.|,)\s*(?:eq|neq|gt|gte|lt|lte|like|ilike|cs|cd)\.|(?:\b|\.)(?:is|in)\.(?:null|true|false|\()/i,
  },
];

function checkStringForInjection(value: string): string | null {
  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(value)) {
      return rule.reason;
    }
  }
  return null;
}

export function detectInjectionAttempt(
  input: unknown,
  path = "root",
  depth = 0,
  visited = new Set<object>()
): InjectionDetectionResult {
  if (depth > 25 || input === null || input === undefined) {
    return { detected: false };
  }

  if (typeof input === "string") {
    const reason = checkStringForInjection(input);
    if (reason) {
      return { detected: true, reason, field: path };
    }
    return { detected: false };
  }

  if (typeof input !== "object") {
    return { detected: false };
  }

  if (visited.has(input)) {
    return { detected: false };
  }
  visited.add(input);

  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i += 1) {
      const res = detectInjectionAttempt(input[i], `${path}[${i}]`, depth + 1, visited);
      if (res.detected) return res;
    }
    return { detected: false };
  }

  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    const keyReason = checkStringForInjection(key);
    if (keyReason) {
      return { detected: true, reason: keyReason, field: `${path}.${key}` };
    }
    const res = detectInjectionAttempt(val, `${path}.${key}`, depth + 1, visited);
    if (res.detected) return res;
  }

  return { detected: false };
}

export function sanitizeText(value: string, maxLen = 500): string {
  const cleaned = value
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();

  if (maxLen > 0 && cleaned.length > maxLen) {
    return cleaned.slice(0, maxLen).trim();
  }
  return cleaned;
}

function isValidYmdDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const safeText = (minLen: number, maxLen: number) =>
  z
    .string()
    .transform((v) => sanitizeText(v, maxLen))
    .pipe(z.string().min(minLen).max(maxLen))
    .refine((v) => !detectInjectionAttempt(v).detected, {
      message: "Conteúdo inválido detectado no campo.",
    });

export const uuidSchema = z
  .string()
  .trim()
  .uuid("Identificador UUID inválido.");

export const dateYmdSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data deve estar no formato YYYY-MM-DD.")
  .refine(isValidYmdDate, "Data de calendário inválida.");

export const loginSchema = z.object({
  email: z.string().trim().email("E-mail inválido.").max(254),
  password: z
    .string()
    .min(6, "A senha deve ter no mínimo 6 caracteres.")
    .max(256, "Senha excede o tamanho máximo permitido."),
});

export const mfaVerifySchema = z.object({
  factorId: uuidSchema.optional(),
  challengeId: uuidSchema.optional(),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Informe um código TOTP válido de 6 dígitos."),
});

const paymentMethodEnum = z.enum(["pix", "debit", "credit", "vr", "va", "cash"]);

const splitInputSchema = z.object({
  personId: uuidSchema,
  amountOwed: z.coerce.number().finite().positive().max(100_000_000),
  percentage: z.coerce.number().finite().min(0).max(100),
});

const fixedRuleSchema = z.object({
  dayOfMonth: z.coerce.number().int().min(1).max(31),
  adjustBusinessDay: z.boolean(),
  shiftDirection: z.enum(["anticipate", "postpone"]),
});

export const transactionCreateSchema = z.object({
  description: safeText(1, 200),
  amount: z.coerce.number().finite().positive("O valor deve ser maior que zero.").max(100_000_000),
  type: z.enum(["income", "expense"]),
  paymentMethod: paymentMethodEnum,
  transactionDate: dateYmdSchema,
  categoryId: uuidSchema.optional().nullable(),
  categoryName: safeText(1, 80).optional(),
  categoryColor: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
  categoryIcon: safeText(1, 40).optional(),
  accountId: uuidSchema.optional().nullable(),
  creditCardId: uuidSchema.optional().nullable(),
  isFixed: z.boolean().optional(),
  installmentNumber: z.coerce.number().int().min(1).max(120).optional(),
  installmentTotal: z.coerce.number().int().min(1).max(120).optional(),
  incomeType: safeText(1, 60).optional(),
  split: splitInputSchema.optional(),
  splits: z.array(splitInputSchema).max(30).optional(),
  fixedRule: fixedRuleSchema.optional(),
});

export const transactionUpdateSchema = z.object({
  description: safeText(1, 200).optional(),
  amount: z.coerce.number().finite().positive().max(100_000_000).optional(),
  categoryId: uuidSchema.optional().nullable(),
  categoryName: safeText(1, 80).optional(),
  categoryColor: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
  categoryIcon: safeText(1, 40).optional(),
  isFixed: z.boolean().optional(),
  paymentMethod: paymentMethodEnum.optional(),
  accountId: uuidSchema.optional().nullable(),
  creditCardId: uuidSchema.optional().nullable(),
  transactionDate: dateYmdSchema.optional(),
  isHidden: z.boolean().optional(),
  installmentTotal: z.coerce.number().int().min(1).max(120).optional(),
  originalTotalAmount: z.coerce.number().finite().positive().max(100_000_000).optional(),
  splits: z
    .array(
      splitInputSchema.extend({
        isPaid: z.boolean().optional(),
      })
    )
    .max(30)
    .optional(),
  applyToAllInstallments: z.boolean().optional(),
});

export const accountCreateSchema = z.object({
  name: safeText(1, 100),
  type: z.enum(["checking", "savings", "vr", "va", "cash"]),
  balance: z.coerce.number().finite().min(-100_000_000).max(100_000_000),
  color: safeText(1, 32).optional(),
});

export const creditCardCreateSchema = z.object({
  name: safeText(1, 100),
  limit: z.coerce.number().finite().min(0).max(100_000_000),
  closingDay: z.coerce.number().int().min(1).max(31),
  dueDay: z.coerce.number().int().min(1).max(31),
  color: safeText(1, 32).optional(),
  isDefault: z.boolean().optional(),
});

export const creditCardUpdateSchema = creditCardCreateSchema.partial();

export const eventCreateSchema = z
  .object({
    name: safeText(1, 120),
    description: safeText(0, 500).optional(),
    startDate: dateYmdSchema.optional(),
    endDate: dateYmdSchema.optional(),
    budget: z.coerce.number().finite().min(0).max(100_000_000).optional(),
    isolateFromMonthlyAverage: z.boolean().optional(),
  })
  .refine(
    (data) => !data.startDate || !data.endDate || data.endDate >= data.startDate,
    {
      message: "A data de término não pode ser anterior à data de início.",
      path: ["endDate"],
    }
  );

export const personCreateSchema = z.object({
  name: safeText(1, 100),
  pixKey: safeText(0, 140).optional(),
  phone: safeText(0, 30).optional(),
});

export const personDebtCreateSchema = z.object({
  personId: uuidSchema,
  title: safeText(1, 160),
  amount: z.coerce.number().finite().positive("O valor deve ser maior que zero.").max(100_000_000),
  dueDate: dateYmdSchema,
  installmentTotal: z.coerce.number().int().min(1).max(60).optional().default(1),
  notes: safeText(0, 300).optional(),
});

const yearMonthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês alvo inválido (use AAAA-MM).");

const expectedIncomeCategoryEnum = z.enum([
  "salary",
  "advance",
  "bonus",
  "freelance",
  "investment",
  "other",
]);

const expectedIncomeRecurrenceEnum = z.enum(["monthly", "once", "yearly"]);

export const expectedIncomeCreateSchema = z.object({
  title: safeText(1, 120),
  category: expectedIncomeCategoryEnum.optional().default("salary"),
  amount: z.coerce.number().finite().positive("O valor deve ser maior que zero.").max(100_000_000),
  recurrence: expectedIncomeRecurrenceEnum.optional().default("monthly"),
  dayOfMonth: z.coerce.number().int().min(1).max(31).optional().default(5),
  targetMonth: yearMonthSchema.optional().nullable(),
  monthOfYear: z.coerce.number().int().min(1).max(12).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  notes: safeText(0, 300).optional().nullable(),
});

export const expectedIncomeUpdateSchema = z
  .object({
    title: safeText(1, 120).optional(),
    category: expectedIncomeCategoryEnum.optional(),
    amount: z.coerce.number().finite().positive("O valor deve ser maior que zero.").max(100_000_000).optional(),
    recurrence: expectedIncomeRecurrenceEnum.optional(),
    dayOfMonth: z.coerce.number().int().min(1).max(31).optional(),
    targetMonth: yearMonthSchema.optional().nullable(),
    monthOfYear: z.coerce.number().int().min(1).max(12).optional().nullable(),
    isActive: z.boolean().optional(),
    notes: safeText(0, 300).optional().nullable(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "Informe ao menos um campo para atualização.",
  });

export const pluggySyncSchema = z.object({
  itemId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_-]+$/, "itemId Pluggy inválido.")
    .optional(),
  institutionName: safeText(1, 120).optional(),
  auto: z.boolean().optional(),
  refreshFromBank: z.boolean().optional(),
});

export const pluggyWebhookSchema = z.object({
  event: safeText(1, 100),
  eventId: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .regex(/^[a-zA-Z0-9_.:-]+$/, "eventId inválido.")
    .optional(),
  id: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .regex(/^[a-zA-Z0-9_.:-]+$/, "id inválido.")
    .optional(),
  itemId: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .regex(/^[a-zA-Z0-9_.:-]+$/, "itemId inválido.")
    .optional(),
  error: z
    .object({
      message: safeText(0, 500).optional(),
      code: safeText(0, 100).optional(),
    })
    .optional(),
});

export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().transform((v) => sanitizeText(v, 4000)).pipe(z.string().min(1).max(4000)),
      })
    )
    .min(1, "Envie ao menos uma mensagem.")
    .max(50, "Limite de mensagens excedido."),
  imageBase64: z
    .string()
    .max(10_000_000, "Imagem excede o limite permitido.")
    .regex(/^[A-Za-z0-9+/=_-]+$/, "Base64 de imagem inválido.")
    .optional(),
  imageMimeType: z
    .enum(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"])
    .optional(),
  context: z.record(z.string(), z.unknown()).optional(),
});

export const chatExecuteSchema = z.object({
  action: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("create_transaction"),
      label: safeText(1, 200).optional(),
      payload: z.object({
        description: safeText(1, 200),
        amount: z.coerce.number().finite().positive().max(100_000_000),
        txType: z.enum(["expense", "income"]),
        paymentMethod: paymentMethodEnum,
        categoryName: safeText(1, 100).optional(),
        accountName: safeText(1, 100).optional(),
        cardName: safeText(1, 100).optional(),
        installmentTotal: z.coerce.number().int().min(1).max(120).optional(),
        transactionDate: dateYmdSchema.optional(),
        splitPersonNames: z.array(safeText(1, 100)).max(20).optional(),
      }),
    }),
    z.object({
      type: z.literal("settle_split"),
      label: safeText(1, 200).optional(),
      payload: z.object({
        personName: safeText(1, 100),
      }),
    }),
  ]),
});

export const securitySettingsUpdateSchema = z.object({
  alert_email: z
    .string()
    .trim()
    .email("E-mail de alerta inválido.")
    .max(254)
    .nullable()
    .optional(),
  notify_on_login: z.boolean().optional(),
  notify_on_failed_login: z.boolean().optional(),
  notify_on_suspicious_activity: z.boolean().optional(),
  notify_on_pluggy_events: z.boolean().optional(),
  notify_on_destructive_actions: z.boolean().optional(),
  notify_on_large_transaction: z.boolean().optional(),
  large_transaction_threshold: z.coerce
    .number()
    .finite()
    .min(1, "Limite mínimo é R$ 1,00.")
    .max(100_000_000)
    .optional(),
  account_locked: z.boolean().optional(),
  locked_reason: safeText(0, 300).nullable().optional(),
});
