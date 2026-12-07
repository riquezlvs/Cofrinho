import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  fetchPluggyInvestments,
  isPluggyConfigured,
  PluggyInvestment,
} from "@/lib/openFinance";
import { decryptSecret } from "@/lib/security/crypto";
import { checkRateLimit } from "@/lib/security/rateLimit";

export interface OpenFinanceInvestmentItem
  extends Omit<PluggyInvestment, "itemId"> {
  institutionName: string;
  connectionId: string;
}

export async function GET() {
  try {
    const { user, supabase } = await requireAuth();

    const rateLimit = await checkRateLimit(user.id, "api_pluggy_sync");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error:
            "Muitas solicitações de investimentos. Aguarde alguns instantes.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
        }
      );
    }

    if (!isPluggyConfigured()) {
      return NextResponse.json({
        configured: false,
        connections: [],
        investments: [],
        errors: [],
      });
    }

    const { data: connections, error: connError } = await supabase
      .from("open_finance_connections")
      .select(
        "id, item_id_encrypted, item_id, institution_name, status, last_sync_at"
      )
      .eq("user_id", user.id)
      .eq("provider", "pluggy")
      .order("updated_at", { ascending: false });

    if (connError) {
      return NextResponse.json(
        { error: "Erro ao buscar conexões Open Finance." },
        { status: 500 }
      );
    }

    if (!connections?.length) {
      return NextResponse.json({
        configured: true,
        connections: [],
        investments: [],
        errors: [],
      });
    }

    const settled = await Promise.allSettled(
      connections.map(async (conn) => {
        const encryptedOrLegacy = conn.item_id_encrypted || conn.item_id;
        if (!encryptedOrLegacy) {
          return [];
        }

        const itemId = decryptSecret(encryptedOrLegacy);
        const items = await fetchPluggyInvestments(itemId);

        return items.map<OpenFinanceInvestmentItem>((inv) => {
          const { itemId: omittedItemId, ...rest } = inv;
          void omittedItemId;
          return {
            ...rest,
            connectionId: conn.id,
            institutionName:
              inv.institution?.name ||
              conn.institution_name ||
              "Instituição Open Finance",
          };
        });
      })
    );

    const investments: OpenFinanceInvestmentItem[] = [];
    const errors: string[] = [];

    settled.forEach((result, idx) => {
      if (result.status === "fulfilled") {
        investments.push(...result.value);
      } else {
        const inst =
          connections[idx]?.institution_name || "Instituição Open Finance";
        errors.push(`${inst}: Falha ao carregar investimentos.`);
      }
    });

    investments.sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0));

    return NextResponse.json({
      configured: true,
      connections: connections.map((conn) => ({
        id: conn.id,
        institution_name: conn.institution_name,
        status: conn.status,
        last_sync_at: conn.last_sync_at,
      })),
      investments,
      errors,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error(
      "Open Finance investments error:",
      err instanceof Error ? err.message : "erro desconhecido"
    );
    return NextResponse.json(
      { error: "Erro interno ao buscar investimentos do Open Finance." },
      { status: 500 }
    );
  }
}
