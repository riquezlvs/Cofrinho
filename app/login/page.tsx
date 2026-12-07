import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/session";
import { getOrCreateSecuritySettings } from "@/lib/security/audit";
import { LoginForm } from "@/components/auth/LoginForm";

function sanitizeNextPath(raw?: string): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  return "/";
}

function LoginSkeleton() {
  return (
    <main className="w-full max-w-full sm:max-w-[440px] min-h-screen bg-black text-white flex flex-col justify-center px-5 py-10">
      <div className="liquid-glass-card rounded-[28px] p-6 space-y-5 animate-pulse">
        <div className="h-12 w-12 rounded-2xl bg-white/10" />
        <div className="space-y-2">
          <div className="h-6 w-48 rounded-lg bg-white/10" />
          <div className="h-4 w-64 rounded-lg bg-white/5" />
        </div>
        <div className="h-12 w-full rounded-2xl bg-white/10" />
        <div className="h-12 w-full rounded-2xl bg-white/10" />
        <div className="h-12 w-full rounded-full bg-[#ccff00]/20" />
      </div>
    </main>
  );
}

async function LoginGate({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; locked?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);
  const isLockedQuery = params.locked === "1" || params.error === "locked";
  const isForbiddenQuery = params.error === "forbidden";

  let initialAccountLocked = false;
  let initialAccountEmail = "";
  let initialRequiresMfa = false;

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user && isEmailAllowed(user.email)) {
      const [settings, aalRes] = await Promise.all([
        getOrCreateSecuritySettings(user.id, user.email),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);

      const requiresMfa =
        aalRes.data?.nextLevel === "aal2" &&
        aalRes.data?.currentLevel !== "aal2";

      if (settings.account_locked) {
        initialAccountLocked = true;
        initialAccountEmail = user.email ?? "";
        initialRequiresMfa = requiresMfa;
      } else if (requiresMfa) {
        const target =
          nextPath !== "/"
            ? `/auth/mfa?next=${encodeURIComponent(nextPath)}`
            : "/auth/mfa";
        redirect(target);
      } else {
        redirect(nextPath);
      }
    }
  } catch (err) {
    // Re-throw Next.js internal redirect errors
    if (
      err &&
      typeof err === "object" &&
      "digest" in err &&
      typeof (err as { digest?: unknown }).digest === "string" &&
      (err as { digest: string }).digest.startsWith("NEXT_REDIRECT")
    ) {
      throw err;
    }
  }

  return (
    <LoginForm
      nextPath={nextPath}
      initialLockedNotice={isLockedQuery}
      initialForbiddenNotice={isForbiddenQuery}
      initialAccountLocked={initialAccountLocked}
      initialAccountEmail={initialAccountEmail}
      initialRequiresMfa={initialRequiresMfa}
    />
  );
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; locked?: string }>;
}) {
  return (
    <Suspense fallback={<LoginSkeleton />}>
      <LoginGate searchParams={searchParams} />
    </Suspense>
  );
}
