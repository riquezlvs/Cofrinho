import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/session";
import { MfaChallengeForm } from "@/components/auth/MfaChallengeForm";

function sanitizeNextPath(raw?: string): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  return "/";
}

function MfaSkeleton() {
  return (
    <main className="w-full max-w-full sm:max-w-[440px] min-h-screen bg-black text-white flex flex-col justify-center px-5 py-10">
      <div className="liquid-glass-card rounded-[28px] p-6 space-y-5 animate-pulse">
        <div className="h-12 w-12 rounded-2xl bg-white/10 mx-auto" />
        <div className="h-6 w-52 rounded-lg bg-white/10 mx-auto" />
        <div className="h-14 w-full rounded-2xl bg-white/10" />
        <div className="h-12 w-full rounded-full bg-[#ccff00]/20" />
      </div>
    </main>
  );
}

async function MfaGate({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  if (!isEmailAllowed(user.email)) {
    redirect("/login?error=forbidden");
  }

  const { data: aalData } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (
    aalData?.currentLevel === "aal2" ||
    aalData?.nextLevel !== "aal2"
  ) {
    redirect(nextPath);
  }

  return (
    <MfaChallengeForm
      nextPath={nextPath}
      userEmail={user.email ?? ""}
    />
  );
}

export default function MfaPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  return (
    <Suspense fallback={<MfaSkeleton />}>
      <MfaGate searchParams={searchParams} />
    </Suspense>
  );
}
