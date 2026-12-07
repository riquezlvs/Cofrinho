import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC_PATHS = [
  "/login",
  "/auth/mfa",
  "/api/auth/login",
  "/api/open-finance/webhook",
  "/api/webhooks/pluggy",
  "/manifest.json",
  "/sw.js",
];

const PROTECTED_PAGE_PREFIXES = [
  "/",
  "/extrato",
  "/fluxo",
  "/fluxo-de-caixa",
  "/atividades",
];

const OBVIOUS_INJECTION_PATTERNS: RegExp[] = [
  /\.\.(?:\/|\\|%2e%2e)/i,
  /\u0000/,
  /%00/i,
  /\bUNION\s+(?:ALL\s+)?SELECT\b/i,
  /;\s*(?:DROP|ALTER|TRUNCATE|DELETE|INSERT|UPDATE|EXEC|EXECUTE)\b/i,
  /\b(?:pg_sleep|waitfor\s+delay|information_schema|pg_catalog|xp_cmdshell)\b/i,
  /'\s*OR\s+'?\d+'?\s*=\s*'?\d+/i,
  /<script\b/i,
  /javascript:/i,
];

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function hasObviousAttackInUrl(request: NextRequest): boolean {
  const { pathname, search } = request.nextUrl;
  const targets = [
    pathname,
    safeDecode(pathname),
    search,
    safeDecode(search),
  ];

  for (const target of targets) {
    if (!target) continue;
    for (const pattern of OBVIOUS_INJECTION_PATTERNS) {
      if (pattern.test(target)) {
        return true;
      }
    }
  }

  return false;
}

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some(
    (publicPath) =>
      pathname === publicPath || pathname.startsWith(`${publicPath}/`)
  );
}

function isProtectedPagePath(pathname: string): boolean {
  if (pathname === "/") return true;
  return PROTECTED_PAGE_PREFIXES.some(
    (prefix) =>
      prefix !== "/" &&
      (pathname === prefix || pathname.startsWith(`${prefix}/`))
  );
}

function isAllowedEmailInProxy(email?: string | null): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return false;

  const rawAllowlist = process.env.ALLOWED_EMAILS?.trim();
  if (!rawAllowlist) return true;

  const allowed = rawAllowlist
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  if (allowed.length === 0) return true;
  return allowed.includes(normalized);
}

export async function proxy(request: NextRequest) {
  if (hasObviousAttackInUrl(request)) {
    return NextResponse.json(
      { error: "Requisição bloqueada por política de segurança." },
      { status: 400 }
    );
  }

  const { pathname, search } = request.nextUrl;

  if (pathname === "/manifest.json" || pathname === "/sw.js") {
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request,
  });

  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isPublicPath(pathname)) {
    return response;
  }

  if (isProtectedPagePath(pathname)) {
    if (!user) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      const nextTarget = `${pathname}${search}`;
      loginUrl.search = "";
      if (nextTarget && nextTarget !== "/") {
        loginUrl.searchParams.set("next", nextTarget);
      }
      return NextResponse.redirect(loginUrl);
    }

    if (!isAllowedEmailInProxy(user.email)) {
      const forbiddenUrl = request.nextUrl.clone();
      forbiddenUrl.pathname = "/login";
      forbiddenUrl.search = "";
      forbiddenUrl.searchParams.set("error", "forbidden");
      return NextResponse.redirect(forbiddenUrl);
    }

    const { data: aalData } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

    if (aalData?.nextLevel === "aal2" && aalData?.currentLevel !== "aal2") {
      const mfaUrl = request.nextUrl.clone();
      mfaUrl.pathname = "/auth/mfa";
      mfaUrl.search = "";
      const nextTarget = `${pathname}${search}`;
      if (nextTarget && nextTarget !== "/") {
        mfaUrl.searchParams.set("next", nextTarget);
      }
      return NextResponse.redirect(mfaUrl);
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
