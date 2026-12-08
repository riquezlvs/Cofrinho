import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/server";
import {
  fetchPluggyAccounts,
  fetchPluggyTransactions,
  isPluggyConfigured,
  triggerPluggyItemUpdate,
} from "@/lib/openFinance";
import {
  cleanMerchantName,
  inferCategoryId,
} from "@/lib/openFinanceIntelligence";
import {
  decryptSecret,
  encryptSecret,
  hmacHash,
} from "@/lib/security/crypto";
import { sanitizeText } from "@/lib/security/validation";
import { recordSecurityEvent } from "@/lib/security/audit";

const AUTO_SYNC_COOLDOWN_MS = 3 * 60 * 1000; // 3 minutos

type SyncSupabaseClient = SupabaseClient;

export interface SyncPluggyItemResult {
  accountsCount: number;
  transactionsCount: number;
  isNewConnection: boolean;
}

async function findConnectionByItemId(
  itemId: string,
  itemHash: string
): Promise<{
  id: string;
  user_id: string;
  institution_name: string | null;
} | null> {
  const admin = createAdminClient();
  const { data: byHash, error: hashError } = await admin
    .from("open_finance_connections")
    .select("id, user_id, institution_name")
    .eq("item_id_hash", itemHash)
    .maybeSingle();

  if (hashError) {
    throw new Error(`Erro ao consultar conexão: ${hashError.message}`);
  }

  if (byHash) {
    return byHash as {
      id: string;
      user_id: string;
      institution_name: string | null;
    };
  }

  const { data: byLegacy, error: legacyError } = await admin
    .from("open_finance_connections")
    .select("id, user_id, institution_name")
    .eq("item_id", itemId)
    .maybeSingle();

  if (legacyError) {
    throw new Error(`Erro ao consultar conexão: ${legacyError.message}`);
  }

  return (byLegacy as {
    id: string;
    user_id: string;
    institution_name: string | null;
  } | null) ?? null;
}

export async function syncPluggyItem({
  supabase,
  userId,
  itemId,
  institutionName,
  refreshFromBank = false,
}: {
  supabase: SyncSupabaseClient;
  userId: string;
  itemId: string;
  institutionName?: string | null;
  refreshFromBank?: boolean;
}): Promise<SyncPluggyItemResult> {
  const itemHash = hmacHash(itemId);
  const itemEncrypted = encryptSecret(itemId);

  const existingConn = await findConnectionByItemId(itemId, itemHash);
  if (existingConn && existingConn.user_id !== userId) {
    throw new Error("Conexão pertence a outro usuário.");
  }

  const isNewConnection = !existingConn;

  if (refreshFromBank) {
    // Solicita atualização assíncrona na Pluggy (best-effort; conectores com MFA podem ignorar)
    await triggerPluggyItemUpdate(itemId);
  }

  const nowIso = new Date().toISOString();
  const safeInstitutionName = institutionName
    ? sanitizeText(institutionName, 120)
    : undefined;

  const connectionPayload = {
    user_id: userId,
    provider: "pluggy",
    item_id: null,
    item_id_encrypted: itemEncrypted,
    item_id_hash: itemHash,
    ...(safeInstitutionName ? { institution_name: safeInstitutionName } : {}),
    status: "UPDATED",
    last_sync_at: nowIso,
    updated_at: nowIso,
  };

  let connError: { message: string } | null = null;
  if (existingConn) {
    const { error } = await supabase
      .from("open_finance_connections")
      .update(connectionPayload)
      .eq("id", existingConn.id)
      .eq("user_id", userId);
    connError = error;
  } else {
    const { error } = await supabase
      .from("open_finance_connections")
      .insert(connectionPayload);
    connError = error;
  }

  if (connError) {
    throw new Error(`Erro ao salvar conexão: ${connError.message}`);
  }

  const accounts = await fetchPluggyAccounts(itemId);
  let syncedTransactions = 0;

  // Busca categorias, memória histórica e external_ids existentes uma única vez antes do loop
  const [categoriesRes, historicalTxsRes, existingSyncedRes] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name, type")
      .eq("user_id", userId),
    supabase
      .from("transactions")
      .select("description, category_id")
      .eq("user_id", userId)
      .not("category_id", "is", null)
      .order("transaction_date", { ascending: false })
      .limit(500),
    supabase
      .from("transactions")
      .select("external_id, category_id")
      .eq("user_id", userId)
      .not("external_id", "is", null),
  ]);

  const userCategories = (categoriesRes.data ?? []) as Array<{
    id: string;
    name: string;
    type?: string;
  }>;
  const historicalTxs = [
    ...((historicalTxsRes.data ?? []) as Array<{
      description: string;
      category_id?: string | null;
    }>),
  ];
  const existingCategoryByExternalId = new Map<string, string | null>();
  for (const row of existingSyncedRes.data ?? []) {
    if (row.external_id) {
      existingCategoryByExternalId.set(row.external_id, row.category_id ?? null);
    }
  }

  for (const acc of accounts) {
    const safeAccName = sanitizeText(acc.name || "Conta", 100) || "Conta";
    const isCreditCard = acc.type === "CREDIT";
    let accountIdForTx: string | null = null;
    let creditCardIdForTx: string | null = null;

    if (isCreditCard) {
      const closingDay = acc.creditData?.balanceCloseDate
        ? new Date(acc.creditData.balanceCloseDate).getUTCDate() || 1
        : 1;
      const dueDay = acc.creditData?.balanceDueDate
        ? new Date(acc.creditData.balanceDueDate).getUTCDate() || 10
        : 10;

      const { data: existingCard } = await supabase
        .from("credit_cards")
        .select("id")
        .eq("user_id", userId)
        .eq("name", safeAccName)
        .maybeSingle();

      let upsertedCardId = existingCard?.id ?? null;
      let cardError: { message: string } | null = null;

      if (upsertedCardId) {
        const { error } = await supabase
          .from("credit_cards")
          .update({
            credit_limit: acc.creditData?.creditLimit ?? 0,
            closing_day: closingDay,
            due_day: dueDay,
          })
          .eq("id", upsertedCardId)
          .eq("user_id", userId);
        cardError = error;
      } else {
        const { data: insertedCard, error } = await supabase
          .from("credit_cards")
          .insert({
            user_id: userId,
            name: safeAccName,
            credit_limit: acc.creditData?.creditLimit ?? 0,
            closing_day: closingDay,
            due_day: dueDay,
          })
          .select("id")
          .single();
        upsertedCardId = insertedCard?.id ?? null;
        cardError = error;
      }

      if (cardError) {
        throw new Error(`Erro ao salvar cartão ${safeAccName}: ${cardError.message}`);
      }

      creditCardIdForTx = upsertedCardId;
    } else {
      const { data: existingAcc } = await supabase
        .from("accounts")
        .select("id")
        .eq("user_id", userId)
        .eq("external_id", acc.id)
        .maybeSingle();

      if (existingAcc?.id) {
        const { error: accError } = await supabase
          .from("accounts")
          .update({
            name: safeAccName,
            balance: acc.balance,
          })
          .eq("id", existingAcc.id)
          .eq("user_id", userId);

        if (accError) {
          throw new Error(`Erro ao atualizar conta ${safeAccName}: ${accError.message}`);
        }
        accountIdForTx = existingAcc.id;
      } else {
        const { data: insertedAccount, error: accError } = await supabase
          .from("accounts")
          .insert({
            user_id: userId,
            name: safeAccName,
            balance: acc.balance,
            external_id: acc.id,
          })
          .select("id")
          .single();

        if (accError) {
          throw new Error(`Erro ao salvar conta ${safeAccName}: ${accError.message}`);
        }
        accountIdForTx = insertedAccount?.id ?? null;
      }
    }

    const txs = await fetchPluggyTransactions(acc.id);
    if (txs.length > 0 && (accountIdForTx || creditCardIdForTx)) {
      const rowsToInsert: Array<Record<string, unknown>> = [];
      const rowsToUpdate: Array<{ externalId: string; data: Record<string, unknown> }> = [];

      for (const tx of txs) {
        const rawDescription =
          cleanMerchantName(tx.description) || tx.description || "Lançamento";
        const cleanedDescription =
          sanitizeText(rawDescription, 250) || "Lançamento";
        const alreadyExists = existingCategoryByExternalId.has(tx.id);
        const existingCategoryId = existingCategoryByExternalId.get(tx.id) ?? null;
        const resolvedCategoryId =
          existingCategoryId ??
          inferCategoryId(tx.description, userCategories, historicalTxs);

        if (!alreadyExists && resolvedCategoryId) {
          historicalTxs.push({
            description: cleanedDescription,
            category_id: resolvedCategoryId,
          });
        }
        existingCategoryByExternalId.set(tx.id, resolvedCategoryId);

        const rawMeta = isCreditCard ? tx.creditCardMetadata : undefined;
        const competenceDate =
          rawMeta?.billForecastDate && /^\d{4}-\d{2}$/.test(rawMeta.billForecastDate)
            ? `${rawMeta.billForecastDate}-01`
            : null;
        const instTotal =
          rawMeta?.totalInstallments && rawMeta.totalInstallments >= 1
            ? Math.floor(rawMeta.totalInstallments)
            : 1;
        const instNum =
          rawMeta?.installmentNumber &&
          rawMeta.installmentNumber >= 1 &&
          rawMeta.installmentNumber <= instTotal
            ? Math.floor(rawMeta.installmentNumber)
            : 1;

        const descLower = (tx.description || "").trim().toLowerCase();
        const isBillPayment =
          isCreditCard &&
          tx.type === "CREDIT" &&
          (descLower.includes("pagamento recebido") ||
            descLower.includes("pagamento de fatura") ||
            descLower.includes("pagamento efetuado") ||
            descLower === "recebido");

        const txTags = ["open_finance", ...(isBillPayment ? ["bill_payment"] : [])];

        const todayYmd = new Date().toISOString().slice(0, 10);
        const isPendingTx =
          tx.status === "PENDING" ||
          (isCreditCard &&
            !isBillPayment &&
            competenceDate !== null &&
            competenceDate > `${todayYmd.slice(0, 7)}-01`);

        const rowData = {
          user_id: userId,
          account_id: accountIdForTx,
          credit_card_id: creditCardIdForTx,
          description: cleanedDescription,
          category_id: resolvedCategoryId,
          amount: Math.abs(tx.amount),
          type: tx.type === "DEBIT" ? "expense" : "income",
          payment_method: isCreditCard
            ? "credit"
            : tx.description.toUpperCase().includes("PIX")
            ? "pix"
            : "debit",
          transaction_date: tx.date.slice(0, 10),
          competence_date: competenceDate,
          installment_number: instNum,
          installment_total: instTotal,
          tags: txTags,
          status: isPendingTx ? "pending" : "paid",
          external_id: tx.id,
        };

        if (alreadyExists) {
          rowsToUpdate.push({ externalId: tx.id, data: rowData });
        } else {
          rowsToInsert.push(rowData);
        }
      }

      if (rowsToInsert.length > 0) {
        const { error: txError } = await supabase
          .from("transactions")
          .insert(rowsToInsert);

        if (txError) {
          throw new Error(`Erro ao salvar transações: ${txError.message}`);
        }
      }

      for (const item of rowsToUpdate) {
        const { error: updErr } = await supabase
          .from("transactions")
          .update({
            account_id: item.data.account_id,
            credit_card_id: item.data.credit_card_id,
            description: item.data.description,
            category_id: item.data.category_id,
            amount: item.data.amount,
            type: item.data.type,
            payment_method: item.data.payment_method,
            transaction_date: item.data.transaction_date,
            competence_date: item.data.competence_date,
            installment_number: item.data.installment_number,
            installment_total: item.data.installment_total,
            tags: item.data.tags,
            status: item.data.status,
          })
          .eq("user_id", userId)
          .eq("external_id", item.externalId);

        if (updErr) {
          throw new Error(`Erro ao atualizar transação: ${updErr.message}`);
        }
      }

      syncedTransactions += rowsToInsert.length + rowsToUpdate.length;
    }
  }

  return {
    accountsCount: accounts.length,
    transactionsCount: syncedTransactions,
    isNewConnection,
  };
}

export async function syncUserOpenFinanceConnections({
  supabase,
  userId,
  auto = false,
  refreshFromBank = false,
}: {
  supabase: SyncSupabaseClient;
  userId: string;
  auto?: boolean;
  refreshFromBank?: boolean;
}): Promise<{
  syncedConnections: number;
  accountsCount: number;
  transactionsCount: number;
  skipped: boolean;
}> {
  const { data: connections, error } = await supabase
    .from("open_finance_connections")
    .select("item_id_encrypted, item_id, institution_name, last_sync_at")
    .eq("user_id", userId)
    .eq("provider", "pluggy");

  if (error) {
    throw new Error(`Erro ao buscar conexões Open Finance: ${error.message}`);
  }

  if (!connections?.length) {
    return {
      syncedConnections: 0,
      accountsCount: 0,
      transactionsCount: 0,
      skipped: true,
    };
  }

  const now = Date.now();
  const dueConnections = auto
    ? connections.filter((conn) => {
        if (!conn.last_sync_at) return true;
        const elapsed = now - new Date(conn.last_sync_at).getTime();
        return elapsed >= AUTO_SYNC_COOLDOWN_MS;
      })
    : connections;

  if (dueConnections.length === 0) {
    return {
      syncedConnections: 0,
      accountsCount: 0,
      transactionsCount: 0,
      skipped: true,
    };
  }

  let accountsCount = 0;
  let transactionsCount = 0;

  for (const conn of dueConnections) {
    const encryptedOrLegacy = conn.item_id_encrypted || conn.item_id;
    if (!encryptedOrLegacy) {
      continue;
    }

    const decryptedItemId = decryptSecret(encryptedOrLegacy);
    const result = await syncPluggyItem({
      supabase,
      userId,
      itemId: decryptedItemId,
      institutionName: conn.institution_name,
      refreshFromBank,
    });
    accountsCount += result.accountsCount;
    transactionsCount += result.transactionsCount;
  }

  return {
    syncedConnections: dueConnections.length,
    accountsCount,
    transactionsCount,
    skipped: false,
  };
}

export async function syncPluggyItemFromWebhook(itemId: string): Promise<void> {
  if (!isPluggyConfigured() || !itemId) return;

  const supabase = createAdminClient();
  const itemHash = hmacHash(itemId);

  let conn: {
    id: string;
    user_id: string;
    institution_name: string | null;
  } | null = null;

  try {
    conn = await findConnectionByItemId(itemId, itemHash);
  } catch {
    console.error("[Cofrinho Open Finance] Erro ao buscar conexão para webhook Pluggy.");
    return;
  }

  if (!conn?.user_id) {
    console.warn("[Cofrinho Open Finance] Webhook Pluggy recebido para item não registrado.");
    return;
  }

  const { data: securitySettings } = await supabase
    .from("security_settings")
    .select("account_locked")
    .eq("user_id", conn.user_id)
    .maybeSingle();

  if (securitySettings?.account_locked === true) {
    await recordSecurityEvent({
      userId: conn.user_id,
      category: "pluggy",
      eventType: "pluggy_webhook_ignored_locked",
      severity: "warning",
      title: "Sincronização via webhook ignorada (conta bloqueada)",
      summary:
        "Um evento da Pluggy foi recebido enquanto a conta está bloqueada no modo de emergência.",
      details: { itemIdHash: itemHash },
    });
    return;
  }

  await syncPluggyItem({
    supabase,
    userId: conn.user_id,
    itemId,
    institutionName: conn.institution_name,
    refreshFromBank: false,
  });
}
