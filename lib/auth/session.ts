import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { taintServerSecrets } from "@/lib/security/crypto";

export type AuthErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN_EMAIL"
  | "ACCOUNT_LOCKED"
  | "MFA_REQUIRED";

export class AuthError extends Error {
  readonly status: number;
  readonly code: AuthErrorCode;

  constructor(message: string, status: number, code: AuthErrorCode) {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

export interface RequireAuthOptions {
  requireMfaIfEnabled?: boolean;
  allowWhenLocked?: boolean;
}

export interface AuthenticatedContext {
  user: User;
  supabase: Awaited<ReturnType<typeof createClient>>;
  aal: string | null;
}

export function isEmailAllowed(email?: string | null): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  const rawAllowlist = process.env.ALLOWED_EMAILS?.trim();
  if (!rawAllowlist) {
    return true;
  }

  const allowedEmails = rawAllowlist
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  if (allowedEmails.length === 0) {
    return true;
  }

  return allowedEmails.includes(normalized);
}

export async function requireAuth(
  options?: RequireAuthOptions
): Promise<AuthenticatedContext> {
  taintServerSecrets();

  const requireMfaIfEnabled = options?.requireMfaIfEnabled ?? true;
  const allowWhenLocked = options?.allowWhenLocked ?? false;

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new AuthError(
      "Autenticação necessária para acessar este recurso.",
      401,
      "UNAUTHENTICATED"
    );
  }

  if (!isEmailAllowed(user.email)) {
    throw new AuthError(
      "Este e-mail não está autorizado a acessar esta conta.",
      403,
      "FORBIDDEN_EMAIL"
    );
  }

  if (!allowWhenLocked) {
    try {
      const admin = createAdminClient();
      const { data: settings } = await admin
        .from("security_settings")
        .select("account_locked")
        .eq("user_id", user.id)
        .maybeSingle();

      if (settings?.account_locked) {
        throw new AuthError(
          "Esta conta está temporariamente bloqueada pelo modo de emergência.",
          423,
          "ACCOUNT_LOCKED"
        );
      }
    } catch (err) {
      if (err instanceof AuthError) {
        throw err;
      }
      // Se security_settings ainda não existir ou admin client não estiver disponível em dev, não bloqueia indevidamente
    }
  }

  let currentAal: string | null = null;
  if (requireMfaIfEnabled) {
    const { data: aalData } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    currentAal = aalData?.currentLevel ?? null;

    if (
      aalData?.nextLevel === "aal2" &&
      aalData?.currentLevel !== "aal2"
    ) {
      throw new AuthError(
        "Verificação em duas etapas (MFA) obrigatória para continuar.",
        403,
        "MFA_REQUIRED"
      );
    }
  }

  return {
    user,
    supabase,
    aal: currentAal,
  };
}

export async function requireAuthForPage(
  options?: RequireAuthOptions
): Promise<AuthenticatedContext> {
  await connection();
  try {
    return await requireAuth(options);
  } catch (err) {
    if (err instanceof AuthError) {
      if (err.code === "MFA_REQUIRED") {
        redirect("/auth/mfa");
      }
      if (err.code === "ACCOUNT_LOCKED") {
        redirect("/login?error=locked");
      }
      if (err.code === "FORBIDDEN_EMAIL") {
        redirect("/login?error=forbidden");
      }
      redirect("/login");
    }

    throw err;
  }
}
