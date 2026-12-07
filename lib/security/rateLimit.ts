import "server-only";

import { createAdminClient } from "@/lib/supabase/server";

export interface RateLimitPresetConfig {
  maxAttempts: number;
  windowMs: number;
  blockDurationMs: number;
}

export const RATE_LIMIT_PRESETS = {
  login: {
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    blockDurationMs: 15 * 60 * 1000,
  },
  mfa: {
    maxAttempts: 5,
    windowMs: 10 * 60 * 1000,
    blockDurationMs: 15 * 60 * 1000,
  },
  api_chat: {
    maxAttempts: 20,
    windowMs: 60 * 1000,
    blockDurationMs: 2 * 60 * 1000,
  },
  api_chat_execute: {
    maxAttempts: 15,
    windowMs: 60 * 1000,
    blockDurationMs: 2 * 60 * 1000,
  },
  api_pluggy_connect: {
    maxAttempts: 10,
    windowMs: 10 * 60 * 1000,
    blockDurationMs: 10 * 60 * 1000,
  },
  api_pluggy_sync: {
    maxAttempts: 10,
    windowMs: 5 * 60 * 1000,
    blockDurationMs: 5 * 60 * 1000,
  },
  api_webhook: {
    maxAttempts: 120,
    windowMs: 60 * 1000,
    blockDurationMs: 60 * 1000,
  },
  test_email: {
    maxAttempts: 3,
    windowMs: 15 * 60 * 1000,
    blockDurationMs: 15 * 60 * 1000,
  },
  suspicious_ip: {
    maxAttempts: 5,
    windowMs: 10 * 60 * 1000,
    blockDurationMs: 60 * 60 * 1000,
  },
} as const satisfies Record<string, RateLimitPresetConfig>;

export type RateLimitPresetName = keyof typeof RATE_LIMIT_PRESETS;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  attempts: number;
  resetAt: number;
  blockedUntil: number | null;
  retryAfterSeconds: number;
}

interface MemoryBucket {
  attempts: number;
  windowStartedAt: number;
  blockedUntil: number | null;
}

const memoryBuckets = new Map<string, MemoryBucket>();
const MAX_MEMORY_BUCKETS = 2000;

function normalizeKey(bucketKey: string, preset: RateLimitPresetName): string {
  const prefix = `${preset}:`;
  return bucketKey.startsWith(prefix) ? bucketKey : `${prefix}${bucketKey}`;
}

function pruneMemoryBuckets(now: number): void {
  if (memoryBuckets.size <= MAX_MEMORY_BUCKETS) return;
  for (const [key, entry] of memoryBuckets.entries()) {
    const expiredBlock = !entry.blockedUntil || entry.blockedUntil <= now;
    const staleWindow = now - entry.windowStartedAt > 60 * 60 * 1000;
    if (expiredBlock && staleWindow) {
      memoryBuckets.delete(key);
    }
  }
}

function tryGetAdminClient() {
  try {
    if (!process.env.SUPABASE_SECRET_KEY) return null;
    if (!process.env.SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_URL) return null;
    return createAdminClient();
  } catch {
    return null;
  }
}

export async function checkRateLimit(
  bucketKey: string,
  preset: RateLimitPresetName
): Promise<RateLimitResult> {
  const config = RATE_LIMIT_PRESETS[preset];
  const key = normalizeKey(bucketKey, preset);
  const now = Date.now();

  pruneMemoryBuckets(now);

  let current: MemoryBucket | undefined = memoryBuckets.get(key);
  const admin = tryGetAdminClient();

  if (admin) {
    try {
      const { data } = await admin
        .from("rate_limit_buckets")
        .select("attempts, window_started_at, blocked_until")
        .eq("bucket_key", key)
        .maybeSingle();

      if (data) {
        const dbWindowStartedAt = data.window_started_at
          ? new Date(data.window_started_at).getTime()
          : now;
        const dbBlockedUntil = data.blocked_until
          ? new Date(data.blocked_until).getTime()
          : null;

        if (!current) {
          current = {
            attempts: Number(data.attempts ?? 0),
            windowStartedAt: dbWindowStartedAt,
            blockedUntil: dbBlockedUntil,
          };
        } else {
          const sameWindow =
            Math.abs(current.windowStartedAt - dbWindowStartedAt) < config.windowMs;
          current = {
            attempts: sameWindow
              ? Math.max(current.attempts, Number(data.attempts ?? 0))
              : Math.max(
                  current.windowStartedAt >= dbWindowStartedAt
                    ? current.attempts
                    : Number(data.attempts ?? 0),
                  0
                ),
            windowStartedAt: Math.max(current.windowStartedAt, dbWindowStartedAt),
            blockedUntil:
              current.blockedUntil || dbBlockedUntil
                ? Math.max(current.blockedUntil ?? 0, dbBlockedUntil ?? 0) || null
                : null,
          };
        }
      }
    } catch {
      // Melhor esforço: segue com cache em memória se o banco estiver indisponível
    }
  }

  if (current?.blockedUntil && current.blockedUntil > now) {
    memoryBuckets.set(key, current);
    return {
      allowed: false,
      remaining: 0,
      attempts: current.attempts,
      resetAt: current.blockedUntil,
      blockedUntil: current.blockedUntil,
      retryAfterSeconds: Math.max(1, Math.ceil((current.blockedUntil - now) / 1000)),
    };
  }

  let next: MemoryBucket;
  if (!current || now - current.windowStartedAt >= config.windowMs) {
    next = {
      attempts: 1,
      windowStartedAt: now,
      blockedUntil: null,
    };
  } else {
    const nextAttempts = current.attempts + 1;
    const isExceeded = nextAttempts > config.maxAttempts;
    next = {
      attempts: nextAttempts,
      windowStartedAt: current.windowStartedAt,
      blockedUntil: isExceeded ? now + config.blockDurationMs : null,
    };
  }

  memoryBuckets.set(key, next);

  if (admin) {
    try {
      await admin.from("rate_limit_buckets").upsert(
        {
          bucket_key: key,
          attempts: next.attempts,
          window_started_at: new Date(next.windowStartedAt).toISOString(),
          blocked_until: next.blockedUntil
            ? new Date(next.blockedUntil).toISOString()
            : null,
        },
        { onConflict: "bucket_key" }
      );
    } catch {
      // Melhor esforço
    }
  }

  const allowed = next.attempts <= config.maxAttempts && !next.blockedUntil;
  const resetAt = next.blockedUntil ?? next.windowStartedAt + config.windowMs;

  return {
    allowed,
    remaining: Math.max(0, config.maxAttempts - next.attempts),
    attempts: next.attempts,
    resetAt,
    blockedUntil: next.blockedUntil,
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((resetAt - now) / 1000)),
  };
}

export async function resetRateLimit(bucketKey: string): Promise<void> {
  memoryBuckets.delete(bucketKey);

  for (const preset of Object.keys(RATE_LIMIT_PRESETS) as RateLimitPresetName[]) {
    memoryBuckets.delete(normalizeKey(bucketKey, preset));
  }

  const admin = tryGetAdminClient();
  if (!admin) return;

  try {
    const keysToDelete = [
      bucketKey,
      ...(Object.keys(RATE_LIMIT_PRESETS) as RateLimitPresetName[]).map((preset) =>
        normalizeKey(bucketKey, preset)
      ),
    ];

    await admin.from("rate_limit_buckets").delete().in("bucket_key", keysToDelete);
  } catch {
    // Melhor esforço
  }
}

export async function penalizeIp(ipHash: string): Promise<{
  blocked: boolean;
  attempts: number;
  blockedUntil: number | null;
}> {
  const result = await checkRateLimit(ipHash, "suspicious_ip");
  return {
    blocked: !result.allowed,
    attempts: result.attempts,
    blockedUntil: result.blockedUntil,
  };
}
