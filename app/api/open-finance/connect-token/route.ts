import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import {
  createPluggyConnectToken,
  isPluggyConfigured,
} from "@/lib/openFinance";
import { checkRateLimit } from "@/lib/security/rateLimit";
import { recordSecurityEvent } from "@/lib/security/audit";

export async function POST(req: Request) {
  try {
    if (!isPluggyConfigured()) {
      return NextResponse.json(
        {
          error:
            "Open Finance ainda não configurado. Adicione PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no .env.",
        },
        { status: 503 }
      );
    }

    const { user } = await requireAuth({ requireMfaIfEnabled: true });

    const rateLimit = await checkRateLimit(user.id, "api_pluggy_connect");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Muitas tentativas de conexão. Aguarde alguns minutos." },
        {
          status: 429,
          headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
        }
      );
    }

    const accessToken = await createPluggyConnectToken(user.id);

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "pluggy",
      eventType: "pluggy_connect_token_created",
      severity: "info",
      title: "Token de conexão Open Finance gerado",
      summary:
        "Um token temporário foi gerado para iniciar a conexão bancária via Pluggy.",
      req,
    });

    return NextResponse.json({ accessToken });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error(
      "Open Finance connect-token error:",
      err instanceof Error ? err.message : "erro desconhecido"
    );
    return NextResponse.json(
      { error: "Erro ao gerar token de conexão." },
      { status: 500 }
    );
  }
}
