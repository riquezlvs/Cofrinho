import { NextResponse } from "next/server";
import { AuthError, requireAuth } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/server";
import { extractRequestContext, recordSecurityEvent } from "@/lib/security/audit";
import { penalizeIp } from "@/lib/security/rateLimit";
import { detectInjectionAttempt } from "@/lib/security/validation";

const SAFE_AVATAR_DATA_URL_REGEX =
  /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_AVATAR_DATA_URL_LENGTH = 500_000;
const AVATARS_BUCKET = "avatars";

async function ensureAvatarsBucket(
  admin: ReturnType<typeof createAdminClient>
): Promise<void> {
  const { data: buckets, error: listErr } = await admin.storage.listBuckets();
  if (!listErr && buckets?.some((b) => b.id === AVATARS_BUCKET || b.name === AVATARS_BUCKET)) {
    return;
  }

  const { error: createErr } = await admin.storage.createBucket(AVATARS_BUCKET, {
    public: true,
    fileSizeLimit: 1024 * 1024, // 1 MB
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
  });

  if (createErr && !createErr.message?.toLowerCase().includes("already exists")) {
    throw createErr;
  }
}

export async function POST(req: Request) {
  try {
    const { user, supabase } = await requireAuth({
      requireMfaIfEnabled: true,
    });

    const rawBody: unknown = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      return NextResponse.json(
        { error: "Corpo da requisição inválido." },
        { status: 400 }
      );
    }

    const injectionCheck = detectInjectionAttempt(rawBody);
    if (injectionCheck.detected) {
      const ctx = await extractRequestContext(req);
      await penalizeIp(ctx.ipHash);
      await recordSecurityEvent({
        userId: user.id,
        userEmail: user.email,
        category: "suspicious_activity",
        eventType: "sqli_attempt",
        severity: "critical",
        title: "Tentativa de injeção bloqueada ao atualizar foto",
        summary: "Entrada suspeita detectada ao atualizar a foto de perfil.",
        details: {
          reason: injectionCheck.reason,
          field: injectionCheck.field,
        },
        req,
        forceEmail: true,
      });

      return NextResponse.json(
        { error: "Dados inválidos detectados." },
        { status: 400 }
      );
    }

    const candidate = (rawBody as { avatarDataUrl?: unknown }).avatarDataUrl;
    let nextAvatarUrl: string | null = null;

    const admin = createAdminClient();

    if (candidate !== null && candidate !== undefined && candidate !== "") {
      if (typeof candidate !== "string") {
        return NextResponse.json(
          { error: "Formato de imagem inválido." },
          { status: 400 }
        );
      }

      const trimmed = candidate.trim();
      if (trimmed.length > MAX_AVATAR_DATA_URL_LENGTH) {
        return NextResponse.json(
          { error: "A imagem é muito grande. Escolha uma foto menor." },
          { status: 400 }
        );
      }

      const match = SAFE_AVATAR_DATA_URL_REGEX.exec(trimmed);
      if (!match) {
        return NextResponse.json(
          { error: "Formato permitido: PNG, JPEG ou WEBP." },
          { status: 400 }
        );
      }

      const format = match[1]; // jpeg | png | webp
      const base64Payload = match[2];
      const ext = format === "jpeg" ? "jpg" : format;
      const contentType = `image/${format}`;
      const fileBuffer = Buffer.from(base64Payload, "base64");

      await ensureAvatarsBucket(admin);

      const objectPath = `${user.id}/avatar.${ext}`;
      const { error: uploadErr } = await admin.storage
        .from(AVATARS_BUCKET)
        .upload(objectPath, fileBuffer, {
          contentType,
          upsert: true,
          cacheControl: "3600",
        });

      if (uploadErr) {
        console.error("[Cofrinho Avatar] Erro no upload para Storage:", uploadErr);
        return NextResponse.json(
          { error: "Não foi possível enviar a foto para o armazenamento." },
          { status: 500 }
        );
      }

      const { data: publicUrlData } = admin.storage
        .from(AVATARS_BUCKET)
        .getPublicUrl(objectPath);

      // Salva apenas a URL pública curta (~100 bytes) no user_metadata, evitando estourar o cookie JWT (HTTP 494)
      nextAvatarUrl = `${publicUrlData.publicUrl}?v=${Date.now()}`;
    } else {
      // Remoção da foto: limpa arquivos antigos do Storage silenciosamente
      await admin.storage
        .from(AVATARS_BUCKET)
        .remove([
          `${user.id}/avatar.jpg`,
          `${user.id}/avatar.png`,
          `${user.id}/avatar.webp`,
        ])
        .catch(() => {});
    }

    const { error } = await supabase.auth.updateUser({
      data: {
        avatar_url: nextAvatarUrl,
      },
    });

    if (error) {
      return NextResponse.json(
        { error: "Não foi possível salvar a foto de perfil." },
        { status: 500 }
      );
    }

    await recordSecurityEvent({
      userId: user.id,
      userEmail: user.email,
      category: "settings",
      eventType: "profile_avatar_updated",
      severity: "info",
      title: nextAvatarUrl
        ? "Foto de perfil atualizada"
        : "Foto de perfil removida",
      summary: nextAvatarUrl
        ? "A foto de perfil da sua conta foi alterada nas configurações."
        : "A foto de perfil foi restaurada para o ícone padrão.",
      req,
    });

    return NextResponse.json({
      success: true,
      avatarUrl: nextAvatarUrl,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }

    console.error("[Cofrinho Security] Erro ao atualizar foto:", err);
    return NextResponse.json(
      { error: "Erro interno ao atualizar a foto de perfil." },
      { status: 500 }
    );
  }
}
