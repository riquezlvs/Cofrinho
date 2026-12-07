import { NextResponse } from "next/server";
import { recordSecurityEvent } from "@/lib/security/audit";

async function handleLegacyRoute(req: Request) {
  await recordSecurityEvent({
    category: "suspicious_activity",
    eventType: "legacy_connect_token_access",
    severity: "warning",
    title: "Acesso à rota legada /api/connect-token bloqueado",
    summary:
      "Uma requisição foi bloqueada na rota legada descontinuada /api/connect-token.",
    req,
  });

  return NextResponse.json(
    {
      error:
        "Este endpoint foi descontinuado. Utilize /api/open-finance/connect-token.",
    },
    { status: 410 }
  );
}

export async function POST(req: Request) {
  return handleLegacyRoute(req);
}

export async function GET(req: Request) {
  return handleLegacyRoute(req);
}
