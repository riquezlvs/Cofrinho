import "server-only";

import { taintServerSecrets } from "@/lib/security/crypto";

const PLUGGY_BASE_URL = "https://api.pluggy.ai";
const PLUGGY_ORIGIN = "https://api.pluggy.ai";
const PLUGGY_TRANSACTIONS_PATH = "/v2/transactions";
const PLUGGY_FETCH_TIMEOUT_MS = 15_000;
const API_KEY_CACHE_TTL_MS = 90 * 60 * 1000; // 90 min (Pluggy TTL ~2h, 30 min buffer)
const API_KEY_EXPIRY_BUFFER_MS = 60 * 1000;
const MAX_TRANSACTION_PAGES = 50;
const MAX_INVESTMENT_PAGES = 50;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CachedApiKey {
  value: string;
  expiresAt: number;
}

let cachedApiKey: CachedApiKey | null = null;
let inflightApiKeyPromise: Promise<string> | null = null;

function assertValidUuid(value: string, label: string): string {
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new Error(`${label} inválido: formato UUID esperado.`);
  }
  return trimmed;
}

function buildSafeNextTransactionsUrl(nextValue: string): string {
  const trimmed = nextValue.trim();
  if (!trimmed) {
    throw new Error("URL de paginação Pluggy vazia.");
  }

  const candidate =
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/")
      ? trimmed
      : trimmed.startsWith("?")
      ? `${PLUGGY_TRANSACTIONS_PATH}${trimmed}`
      : `${PLUGGY_TRANSACTIONS_PATH}?${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate, PLUGGY_BASE_URL);
  } catch {
    throw new Error("Paginação Pluggy inválida (URL malformada).");
  }

  if (
    parsed.origin !== PLUGGY_ORIGIN ||
    parsed.pathname !== PLUGGY_TRANSACTIONS_PATH
  ) {
    throw new Error("Paginação Pluggy bloqueada (destino não permitido).");
  }

  return parsed.toString();
}

export function isPluggyConfigured(): boolean {
  return Boolean(
    (process.env.PLUGGY_CLIENT_ID || process.env.CLIENT_ID) &&
      (process.env.PLUGGY_CLIENT_SECRET || process.env.CLIENT_SECRET)
  );
}

export async function getPluggyApiKey(): Promise<string> {
  taintServerSecrets();

  const now = Date.now();
  if (
    cachedApiKey &&
    cachedApiKey.expiresAt - API_KEY_EXPIRY_BUFFER_MS > now
  ) {
    return cachedApiKey.value;
  }

  if (inflightApiKeyPromise) {
    return inflightApiKeyPromise;
  }

  const clientId = process.env.PLUGGY_CLIENT_ID || process.env.CLIENT_ID;
  const clientSecret =
    process.env.PLUGGY_CLIENT_SECRET || process.env.CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error(
      "Credenciais PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET não configuradas."
    );
  }

  inflightApiKeyPromise = (async () => {
    try {
      const res = await fetch(`${PLUGGY_BASE_URL}/auth`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, clientSecret }),
        cache: "no-store",
        signal: AbortSignal.timeout(PLUGGY_FETCH_TIMEOUT_MS),
      });

      if (!res.ok) {
        throw new Error(`Falha ao autenticar na Pluggy (${res.status})`);
      }

      const data = (await res.json()) as { apiKey?: string };
      if (!data.apiKey) {
        throw new Error("Resposta de autenticação Pluggy sem apiKey.");
      }

      cachedApiKey = {
        value: data.apiKey,
        expiresAt: Date.now() + API_KEY_CACHE_TTL_MS,
      };
      return data.apiKey;
    } finally {
      inflightApiKeyPromise = null;
    }
  })();

  return inflightApiKeyPromise;
}

export async function createPluggyConnectToken(
  clientUserId: string
): Promise<string> {
  const safeClientUserId = assertValidUuid(clientUserId, "clientUserId");
  const apiKey = await getPluggyApiKey();

  const res = await fetch(`${PLUGGY_BASE_URL}/connect_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-KEY": apiKey,
    },
    body: JSON.stringify({
      options: { clientUserId: safeClientUserId },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(PLUGGY_FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Falha ao gerar connectToken (${res.status})`);
  }

  const data = (await res.json()) as { accessToken: string };
  return data.accessToken;
}

export interface PluggyItem {
  id: string;
  clientUserId?: string | null;
  status?: string;
  connector?: {
    id?: number;
    name?: string;
    imageUrl?: string;
  };
}

export interface PluggyAccount {
  id: string;
  name: string;
  type: string;
  subtype?: string;
  balance: number;
  currencyCode: string;
  creditData?: {
    creditLimit?: number;
    balanceCloseDate?: string;
    balanceDueDate?: string;
  };
}

export interface PluggyTransaction {
  id: string;
  accountId: string;
  description: string;
  amount: number;
  date: string;
  category?: string;
  type: "DEBIT" | "CREDIT";
  status?: string;
  creditCardMetadata?: {
    billForecastDate?: string;
    billPostDate?: string;
    totalInstallments?: number;
    installmentNumber?: number;
  };
}

export interface PluggyInvestment {
  id: string;
  itemId: string;
  type: string;
  subtype?: string;
  name: string;
  code?: string;
  isin?: string;
  number?: string;
  owner?: string;
  currencyCode: string;
  balance: number;
  amount?: number;
  amountOriginal?: number;
  amountProfit?: number;
  amountWithdrawal?: number;
  quantity?: number;
  value?: number;
  rate?: number;
  rateType?: string;
  fixedIncomeType?: string;
  annualRate?: number;
  lastTwelveMonthsRate?: number;
  lastMonthRate?: number;
  date?: string;
  dueDate?: string;
  issueDate?: string;
  status?: string;
  issuer?: string;
  taxes?: number;
  taxes2?: number;
  institution?: {
    name?: string;
    number?: string;
  };
}

export async function fetchPluggyItem(itemId: string): Promise<PluggyItem> {
  const safeItemId = assertValidUuid(itemId, "itemId");
  const apiKey = await getPluggyApiKey();

  const res = await fetch(
    `${PLUGGY_BASE_URL}/items/${encodeURIComponent(safeItemId)}`,
    {
      headers: { "X-API-KEY": apiKey },
      cache: "no-store",
      signal: AbortSignal.timeout(PLUGGY_FETCH_TIMEOUT_MS),
    }
  );

  if (!res.ok) {
    throw new Error(`Falha ao buscar item Pluggy (${res.status})`);
  }

  const data = (await res.json()) as PluggyItem;
  return {
    id: data.id,
    clientUserId: data.clientUserId ?? null,
    status: data.status,
    connector: data.connector,
  };
}

export async function deletePluggyItem(itemId: string): Promise<boolean> {
  try {
    const safeItemId = assertValidUuid(itemId, "itemId");
    const apiKey = await getPluggyApiKey();

    const res = await fetch(
      `${PLUGGY_BASE_URL}/items/${encodeURIComponent(safeItemId)}`,
      {
        method: "DELETE",
        headers: { "X-API-KEY": apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(PLUGGY_FETCH_TIMEOUT_MS),
      }
    );

    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

export async function fetchPluggyAccounts(
  itemId: string
): Promise<PluggyAccount[]> {
  const safeItemId = assertValidUuid(itemId, "itemId");
  const apiKey = await getPluggyApiKey();
  const res = await fetch(
    `${PLUGGY_BASE_URL}/accounts?itemId=${encodeURIComponent(safeItemId)}`,
    {
      headers: { "X-API-KEY": apiKey },
      cache: "no-store",
      signal: AbortSignal.timeout(PLUGGY_FETCH_TIMEOUT_MS),
    }
  );

  if (!res.ok) {
    throw new Error(`Falha ao buscar contas (${res.status})`);
  }

  const data = (await res.json()) as { results?: PluggyAccount[] };
  return data.results ?? [];
}

export async function fetchPluggyTransactions(
  accountId: string
): Promise<PluggyTransaction[]> {
  const safeAccountId = assertValidUuid(accountId, "accountId");
  const apiKey = await getPluggyApiKey();
  const allTransactions: PluggyTransaction[] = [];
  let nextUrl: string | null = `${PLUGGY_BASE_URL}${PLUGGY_TRANSACTIONS_PATH}?accountId=${encodeURIComponent(
    safeAccountId
  )}`;
  let pageCount = 0;

  while (nextUrl && pageCount < MAX_TRANSACTION_PAGES) {
    pageCount += 1;
    const res = await fetch(nextUrl, {
      headers: { "X-API-KEY": apiKey },
      cache: "no-store",
      signal: AbortSignal.timeout(PLUGGY_FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      throw new Error(`Falha ao buscar transações (${res.status})`);
    }

    const data = (await res.json()) as {
      results?: PluggyTransaction[];
      next?: string | null;
    };

    if (data.results?.length) {
      allTransactions.push(...data.results);
    }

    nextUrl = data.next ? buildSafeNextTransactionsUrl(data.next) : null;
  }

  return allTransactions;
}

export async function fetchPluggyInvestments(
  itemId: string
): Promise<PluggyInvestment[]> {
  const safeItemId = assertValidUuid(itemId, "itemId");
  const apiKey = await getPluggyApiKey();
  const allInvestments: PluggyInvestment[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_INVESTMENT_PAGES) {
    const res = await fetch(
      `${PLUGGY_BASE_URL}/investments?itemId=${encodeURIComponent(
        safeItemId
      )}&pageSize=500&page=${encodeURIComponent(String(page))}`,
      {
        headers: { "X-API-KEY": apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(PLUGGY_FETCH_TIMEOUT_MS),
      }
    );

    if (!res.ok) {
      throw new Error(`Falha ao buscar investimentos (${res.status})`);
    }

    const data = (await res.json()) as {
      results?: PluggyInvestment[];
      totalPages?: number;
    };

    if (data.results?.length) {
      allInvestments.push(...data.results);
    }

    totalPages =
      typeof data.totalPages === "number" && data.totalPages > 0
        ? data.totalPages
        : 1;
    page += 1;
  }

  return allInvestments;
}

export async function triggerPluggyItemUpdate(itemId: string): Promise<boolean> {
  try {
    const safeItemId = assertValidUuid(itemId, "itemId");
    const apiKey = await getPluggyApiKey();
    const res = await fetch(
      `${PLUGGY_BASE_URL}/items/${encodeURIComponent(safeItemId)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-API-KEY": apiKey,
        },
        body: JSON.stringify({}),
        cache: "no-store",
        signal: AbortSignal.timeout(PLUGGY_FETCH_TIMEOUT_MS),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}
