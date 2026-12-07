import "server-only";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/server";
import { hmacHash, maskIp } from "@/lib/security/crypto";
import { sendSecurityAlertEmail } from "@/lib/security/email";

export type SecurityEventCategory =
  | "login"
  | "failed_login"
  | "suspicious_activity"
  | "pluggy"
  | "destructive"
  | "large_transaction"
  | "settings";

export type SecuritySeverity = "info" | "warning" | "critical";

export interface RequestContext {
  ip: string;
  ipHash: string;
  ipMasked: string;
  userAgent: string;
  path: string;
  deviceHash: string;
  deviceLabel: string;
}

export interface SecuritySettings {
  user_id: string;
  alert_email: string | null;
  notify_on_login: boolean;
  notify_on_failed_login: boolean;
  notify_on_suspicious_activity: boolean;
  notify_on_pluggy_events: boolean;
  notify_on_destructive_actions: boolean;
  notify_on_large_transaction: boolean;
  large_transaction_threshold: number;
  account_locked: boolean;
  locked_at: string | null;
  locked_reason: string | null;
  updated_at: string;
}

export interface RecordSecurityEventParams {
  userId?: string | null;
  userEmail?: string | null;
  category: SecurityEventCategory;
  eventType: string;
  severity: SecuritySeverity;
  title: string;
  summary: string;
  details?: Record<string, unknown>;
  req?: Request;
  path?: string;
  forceEmail?: boolean;
}

const SENSITIVE_DETAIL_KEYS = new Set([
  "password",
  "token",
  "accesstoken",
  "refreshtoken",
  "secret",
  "apikey",
  "authorization",
  "cookie",
  "set-cookie",
  "clientsecret",
  "webhooksecret",
]);

function sanitizeDetails(
  details?: Record<string, unknown>
): Record<string, unknown> {
  if (!details) return {};
  const sanitized: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(details)) {
    if (SENSITIVE_DETAIL_KEYS.has(key.toLowerCase())) {
      sanitized[key] = "[REDACTED]";
      continue;
    }
    if (typeof val === "string") {
      sanitized[key] = val.slice(0, 500);
    } else if (
      typeof val === "number" ||
      typeof val === "boolean" ||
      val === null
    ) {
      sanitized[key] = val;
    } else if (Array.isArray(val)) {
      sanitized[key] = val.slice(0, 20);
    } else if (typeof val === "object") {
      sanitized[key] = "[Object]";
    }
  }

  return sanitized;
}

function buildDeviceLabel(userAgent: string): string {
  const ua = userAgent.toLowerCase();

  let browser = "Navegador";
  if (ua.includes("edg/")) browser = "Edge";
  else if (ua.includes("opr/") || ua.includes("opera")) browser = "Opera";
  else if (ua.includes("chrome/") && !ua.includes("edg/")) browser = "Chrome";
  else if (ua.includes("firefox/")) browser = "Firefox";
  else if (ua.includes("safari/") && !ua.includes("chrome/")) browser = "Safari";
  else if (ua.includes("curl/")) browser = "cURL";

  let os = "Dispositivo desconhecido";
  if (ua.includes("iphone")) os = "iPhone";
  else if (ua.includes("ipad")) os = "iPad";
  else if (ua.includes("android")) os = "Android";
  else if (ua.includes("windows")) os = "Windows";
  else if (ua.includes("mac os x") || ua.includes("macintosh")) os = "macOS";
  else if (ua.includes("linux")) os = "Linux";

  return `${browser} • ${os}`;
}

function extractIpFromHeaders(h: Headers): string {
  const candidates = [
    h.get("cf-connecting-ip"),
    h.get("x-real-ip"),
    h.get("x-forwarded-for")?.split(",")[0],
    h.get("x-vercel-forwarded-for")?.split(",")[0],
  ];

  for (const candidate of candidates) {
    const cleaned = candidate?.trim();
    if (cleaned) return cleaned;
  }

  return "unknown";
}

function extractPathFromRequestOrHeaders(req: Request | undefined, h: Headers): string {
  if (req?.url) {
    try {
      return new URL(req.url).pathname;
    } catch {
      // Fallback para headers
    }
  }

  const nextUrl = h.get("next-url") || h.get("x-invoke-path") || h.get("x-matched-path");
  if (nextUrl) {
    return nextUrl.split("?")[0] || "/";
  }

  return "/";
}

export async function extractRequestContext(req?: Request): Promise<RequestContext> {
  let h: Headers;
  if (req) {
    h = req.headers;
  } else {
    try {
      h = await headers();
    } catch {
      h = new Headers();
    }
  }

  const ip = extractIpFromHeaders(h);
  const ipHash = hmacHash(ip);
  const ipMasked = maskIp(ip);
  const userAgent = (h.get("user-agent") || "unknown").slice(0, 300);
  const acceptLang = (h.get("accept-language") || "").slice(0, 64);
  const path = extractPathFromRequestOrHeaders(req, h);
  const deviceHash = hmacHash(`${userAgent}|${acceptLang}`);
  const deviceLabel = buildDeviceLabel(userAgent);

  return {
    ip,
    ipHash,
    ipMasked,
    userAgent,
    path,
    deviceHash,
    deviceLabel,
  };
}

function normalizeSecuritySettings(
  userId: string,
  row: Partial<SecuritySettings> | null,
  fallbackEmail?: string | null
): SecuritySettings {
  return {
    user_id: userId,
    alert_email:
      row?.alert_email ?? fallbackEmail ?? process.env.SECURITY_ALERT_EMAIL?.trim() ?? null,
    notify_on_login: row?.notify_on_login ?? true,
    notify_on_failed_login: row?.notify_on_failed_login ?? true,
    notify_on_suspicious_activity: row?.notify_on_suspicious_activity ?? true,
    notify_on_pluggy_events: row?.notify_on_pluggy_events ?? true,
    notify_on_destructive_actions: row?.notify_on_destructive_actions ?? true,
    notify_on_large_transaction: row?.notify_on_large_transaction ?? false,
    large_transaction_threshold: Number(row?.large_transaction_threshold ?? 1000),
    account_locked: Boolean(row?.account_locked ?? false),
    locked_at: row?.locked_at ?? null,
    locked_reason: row?.locked_reason ?? null,
    updated_at: row?.updated_at ?? new Date().toISOString(),
  };
}

export async function getOrCreateSecuritySettings(
  userId: string,
  fallbackEmail?: string | null
): Promise<SecuritySettings> {
  try {
    const admin = createAdminClient();

    const { data: existing, error: fetchError } = await admin
      .from("security_settings")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (!fetchError && existing) {
      return normalizeSecuritySettings(
        userId,
        existing as Partial<SecuritySettings>,
        fallbackEmail
      );
    }

    const defaultEmail =
      fallbackEmail?.trim() || process.env.SECURITY_ALERT_EMAIL?.trim() || null;

    const { data: inserted, error: insertError } = await admin
      .from("security_settings")
      .upsert(
        {
          user_id: userId,
          alert_email: defaultEmail,
        },
        { onConflict: "user_id" }
      )
      .select("*")
      .single();

    if (insertError) {
      return normalizeSecuritySettings(userId, null, defaultEmail);
    }

    return normalizeSecuritySettings(
      userId,
      inserted as Partial<SecuritySettings>,
      defaultEmail
    );
  } catch {
    return normalizeSecuritySettings(userId, null, fallbackEmail);
  }
}

function shouldSendEmailForCategory(
  category: SecurityEventCategory,
  severity: SecuritySeverity,
  settings: SecuritySettings,
  forceEmail?: boolean
): boolean {
  if (forceEmail || severity === "critical") {
    return true;
  }

  switch (category) {
    case "login":
      return settings.notify_on_login;
    case "failed_login":
      return settings.notify_on_failed_login;
    case "suspicious_activity":
      return settings.notify_on_suspicious_activity;
    case "pluggy":
      return settings.notify_on_pluggy_events;
    case "destructive":
      return settings.notify_on_destructive_actions;
    case "large_transaction":
      return settings.notify_on_large_transaction;
    case "settings":
      return true;
    default:
      return false;
  }
}

export async function recordSecurityEvent(
  params: RecordSecurityEventParams
): Promise<{ id?: string; emailSent: boolean }> {
  try {
    const ctx = await extractRequestContext(params.req);
    const eventPath = params.path || ctx.path;
    const sanitizedDetails = sanitizeDetails(params.details);

    let admin: ReturnType<typeof createAdminClient> | null = null;
    try {
      admin = createAdminClient();
    } catch {
      admin = null;
    }

    let logId: string | undefined;
    if (admin) {
      const { data: insertedLog } = await admin
        .from("security_audit_logs")
        .insert({
          user_id: params.userId ?? null,
          event_type: params.eventType,
          severity: params.severity,
          ip_hash: ctx.ipHash,
          ip_masked: ctx.ipMasked,
          user_agent: ctx.userAgent,
          path: eventPath,
          details: sanitizedDetails,
          email_sent: false,
        })
        .select("id")
        .maybeSingle();

      logId = insertedLog?.id;
    }

    let recipientEmail: string | null = null;
    let shouldNotify = false;

    if (params.userId) {
      const settings = await getOrCreateSecuritySettings(
        params.userId,
        params.userEmail
      );
      recipientEmail =
        settings.alert_email ||
        params.userEmail ||
        process.env.SECURITY_ALERT_EMAIL?.trim() ||
        null;
      shouldNotify = shouldSendEmailForCategory(
        params.category,
        params.severity,
        settings,
        params.forceEmail
      );
    } else {
      recipientEmail =
        params.userEmail?.trim() ||
        process.env.SECURITY_ALERT_EMAIL?.trim() ||
        null;
      shouldNotify =
        Boolean(params.forceEmail) ||
        params.severity === "critical" ||
        params.severity === "warning" ||
        params.category === "failed_login" ||
        params.category === "suspicious_activity";
    }

    if (!shouldNotify || !recipientEmail) {
      return { id: logId, emailSent: false };
    }

    const emailResult = await sendSecurityAlertEmail({
      to: recipientEmail,
      eventType: params.eventType,
      severity: params.severity,
      title: params.title,
      summary: params.summary,
      ipMasked: ctx.ipMasked,
      userAgent: ctx.userAgent,
      path: eventPath,
      metadata: sanitizedDetails,
    });

    if (emailResult.sent && logId && admin) {
      await admin
        .from("security_audit_logs")
        .update({ email_sent: true })
        .eq("id", logId);
    }

    return { id: logId, emailSent: emailResult.sent };
  } catch (err) {
    console.error(
      "[Cofrinho Security] Falha ao registrar evento de auditoria:",
      err instanceof Error ? err.message : "erro desconhecido"
    );
    return { emailSent: false };
  }
}

export async function checkAndRegisterDevice(params: {
  userId: string;
  userEmail?: string | null;
  req?: Request;
}): Promise<{ isNewDevice: boolean; isNewIp: boolean; isRevoked: boolean }> {
  try {
    const ctx = await extractRequestContext(params.req);
    const admin = createAdminClient();
    const nowIso = new Date().toISOString();

    const { data: existing } = await admin
      .from("trusted_devices")
      .select("id, ip_masked, is_revoked, device_label")
      .eq("user_id", params.userId)
      .eq("device_hash", ctx.deviceHash)
      .maybeSingle();

    if (!existing) {
      await admin.from("trusted_devices").upsert(
        {
          user_id: params.userId,
          device_hash: ctx.deviceHash,
          device_label: ctx.deviceLabel,
          ip_masked: ctx.ipMasked,
          first_seen_at: nowIso,
          last_seen_at: nowIso,
          is_revoked: false,
        },
        { onConflict: "user_id,device_hash" }
      );

      await recordSecurityEvent({
        userId: params.userId,
        userEmail: params.userEmail,
        category: "login",
        eventType: "new_device_login",
        severity: "warning",
        title: "Novo dispositivo detectado no login",
        summary: `Um acesso foi realizado a partir de um novo dispositivo (${ctx.deviceLabel}) no IP ${ctx.ipMasked}.`,
        details: {
          deviceLabel: ctx.deviceLabel,
          ipMasked: ctx.ipMasked,
          reason: "new_device",
        },
        req: params.req,
      });

      return { isNewDevice: true, isNewIp: false, isRevoked: false };
    }

    const isNewIp =
      Boolean(existing.ip_masked) && existing.ip_masked !== ctx.ipMasked;

    await admin
      .from("trusted_devices")
      .update({
        last_seen_at: nowIso,
        ip_masked: ctx.ipMasked,
        device_label: existing.device_label || ctx.deviceLabel,
      })
      .eq("id", existing.id);

    if (isNewIp) {
      await recordSecurityEvent({
        userId: params.userId,
        userEmail: params.userEmail,
        category: "login",
        eventType: "new_device_login",
        severity: "warning",
        title: "Login de novo endereço IP detectado",
        summary: `O dispositivo ${ctx.deviceLabel} acessou sua conta a partir de um novo IP (${ctx.ipMasked}).`,
        details: {
          deviceLabel: ctx.deviceLabel,
          previousIpMasked: existing.ip_masked,
          ipMasked: ctx.ipMasked,
          reason: "new_ip",
        },
        req: params.req,
      });
    }

    return {
      isNewDevice: isNewIp,
      isNewIp,
      isRevoked: Boolean(existing.is_revoked),
    };
  } catch (err) {
    console.error(
      "[Cofrinho Security] Erro ao verificar dispositivo confiável:",
      err instanceof Error ? err.message : "erro desconhecido"
    );
    return { isNewDevice: false, isNewIp: false, isRevoked: false };
  }
}
