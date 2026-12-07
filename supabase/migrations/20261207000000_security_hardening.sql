-- ==============================================================================
-- Migration: security_hardening
-- Description: Security hardening for Cofrinho:
--   - Immutable search_path on handle_updated_at()
--   - FORCE ROW LEVEL SECURITY on all user tables
--   - Tightened RLS policies (TO authenticated + WITH CHECK on UPDATE)
--   - Per-user unique index on external_id replacing global uniqueness
--   - Encrypted/hashed item_id columns on open_finance_connections
--   - Security tables: security_settings, security_audit_logs, trusted_devices,
--     rate_limit_buckets, pluggy_webhook_events
-- ==============================================================================

-- 1. Harden handle_updated_at() with empty search_path
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = pg_catalog.clock_timestamp();
    RETURN NEW;
END;
$$;

-- 2. FORCE ROW LEVEL SECURITY on existing user tables
-- ------------------------------------------------------------------------------
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.credit_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_cards FORCE ROW LEVEL SECURITY;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events FORCE ROW LEVEL SECURITY;

ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goals FORCE ROW LEVEL SECURITY;

ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals FORCE ROW LEVEL SECURITY;

ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.people FORCE ROW LEVEL SECURITY;

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.splits FORCE ROW LEVEL SECURITY;

ALTER TABLE public.open_finance_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.open_finance_connections FORCE ROW LEVEL SECURITY;

-- 3. Recreate RLS policies for public.goals and public.open_finance_connections
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view their own goals" ON public.goals;
DROP POLICY IF EXISTS "Users can insert their own goals" ON public.goals;
DROP POLICY IF EXISTS "Users can update their own goals" ON public.goals;
DROP POLICY IF EXISTS "Users can delete their own goals" ON public.goals;

CREATE POLICY "Users can view their own goals"
    ON public.goals FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can insert their own goals"
    ON public.goals FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update their own goals"
    ON public.goals FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete their own goals"
    ON public.goals FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can view their own open finance connections" ON public.open_finance_connections;
DROP POLICY IF EXISTS "Users can insert their own open finance connections" ON public.open_finance_connections;
DROP POLICY IF EXISTS "Users can update their own open finance connections" ON public.open_finance_connections;
DROP POLICY IF EXISTS "Users can delete their own open finance connections" ON public.open_finance_connections;

CREATE POLICY "Users can view their own open finance connections"
    ON public.open_finance_connections FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can insert their own open finance connections"
    ON public.open_finance_connections FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update their own open finance connections"
    ON public.open_finance_connections FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete their own open finance connections"
    ON public.open_finance_connections FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- 4. Replace global external_id uniqueness with per-user composite unique index
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    tbl TEXT;
    r RECORD;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['accounts', 'transactions', 'cards'] LOOP
        IF EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = tbl
        ) THEN
            -- Drop single-column UNIQUE constraints on external_id
            FOR r IN
                SELECT c.conname
                FROM pg_constraint c
                JOIN pg_class t ON t.oid = c.conrelid
                JOIN pg_namespace n ON n.oid = t.relnamespace
                WHERE n.nspname = 'public'
                  AND t.relname = tbl
                  AND c.contype = 'u'
                  AND array_length(c.conkey, 1) = 1
                  AND EXISTS (
                      SELECT 1
                      FROM pg_attribute a
                      WHERE a.attrelid = t.oid
                        AND a.attnum = c.conkey[1]
                        AND a.attname = 'external_id'
                  )
            LOOP
                EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', tbl, r.conname);
            END LOOP;

            -- Drop standalone single-column UNIQUE indexes on external_id
            FOR r IN
                SELECT i.relname AS index_name
                FROM pg_index ix
                JOIN pg_class t ON t.oid = ix.indrelid
                JOIN pg_class i ON i.oid = ix.indexrelid
                JOIN pg_namespace n ON n.oid = t.relnamespace
                WHERE n.nspname = 'public'
                  AND t.relname = tbl
                  AND ix.indisunique = true
                  AND ix.indisprimary = false
                  AND ix.indnkeyatts = 1
                  AND EXISTS (
                      SELECT 1
                      FROM pg_attribute a
                      WHERE a.attrelid = t.oid
                        AND a.attnum = (ix.indkey::smallint[])[1]
                        AND a.attname = 'external_id'
                  )
            LOOP
                EXECUTE format('DROP INDEX IF EXISTS public.%I', r.index_name);
            END LOOP;
        END IF;
    END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_user_external_id
    ON public.accounts (user_id, external_id)
    WHERE external_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_user_external_id
    ON public.transactions (user_id, external_id)
    WHERE external_id IS NOT NULL;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'cards'
          AND column_name = 'external_id'
    ) THEN
        EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS idx_cards_user_external_id ON public.cards (user_id, external_id) WHERE external_id IS NOT NULL';
    END IF;
END $$;

-- 5. Open Finance connections: encrypted/hashed item_id support
-- ------------------------------------------------------------------------------
ALTER TABLE public.open_finance_connections
    ADD COLUMN IF NOT EXISTS item_id_encrypted TEXT;

ALTER TABLE public.open_finance_connections
    ADD COLUMN IF NOT EXISTS item_id_hash TEXT;

ALTER TABLE public.open_finance_connections
    ALTER COLUMN item_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_of_connections_item_id_hash
    ON public.open_finance_connections (item_id_hash)
    WHERE item_id_hash IS NOT NULL;

-- 6. Security settings table
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.security_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    alert_email TEXT,
    notify_on_login BOOLEAN NOT NULL DEFAULT true,
    notify_on_failed_login BOOLEAN NOT NULL DEFAULT true,
    notify_on_suspicious_activity BOOLEAN NOT NULL DEFAULT true,
    notify_on_pluggy_events BOOLEAN NOT NULL DEFAULT true,
    notify_on_destructive_actions BOOLEAN NOT NULL DEFAULT true,
    notify_on_large_transaction BOOLEAN NOT NULL DEFAULT false,
    large_transaction_threshold NUMERIC(12,2) NOT NULL DEFAULT 1000.00,
    account_locked BOOLEAN NOT NULL DEFAULT false,
    locked_at TIMESTAMPTZ,
    locked_reason TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.security_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own security settings" ON public.security_settings;
DROP POLICY IF EXISTS "Users can insert their own security settings" ON public.security_settings;
DROP POLICY IF EXISTS "Users can update their own security settings" ON public.security_settings;

CREATE POLICY "Users can view their own security settings"
    ON public.security_settings FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can insert their own security settings"
    ON public.security_settings FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update their own security settings"
    ON public.security_settings FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP TRIGGER IF EXISTS trigger_set_updated_at_security_settings ON public.security_settings;
CREATE TRIGGER trigger_set_updated_at_security_settings
    BEFORE UPDATE ON public.security_settings
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 7. Security audit logs table (append-only for server/admin, read-only for owner)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
    ip_hash TEXT,
    ip_masked TEXT,
    user_agent TEXT,
    path TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    email_sent BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_user_created
    ON public.security_audit_logs (user_id, created_at DESC);

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own security audit logs" ON public.security_audit_logs;

CREATE POLICY "Users can view their own security audit logs"
    ON public.security_audit_logs FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- 8. Trusted devices table
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trusted_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    device_hash TEXT NOT NULL,
    device_label TEXT,
    ip_masked TEXT,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    is_revoked BOOLEAN NOT NULL DEFAULT false,
    UNIQUE(user_id, device_hash)
);

ALTER TABLE public.trusted_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trusted_devices FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own trusted devices" ON public.trusted_devices;
DROP POLICY IF EXISTS "Users can update their own trusted devices" ON public.trusted_devices;
DROP POLICY IF EXISTS "Users can delete their own trusted devices" ON public.trusted_devices;

CREATE POLICY "Users can view their own trusted devices"
    ON public.trusted_devices FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update their own trusted devices"
    ON public.trusted_devices FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete their own trusted devices"
    ON public.trusted_devices FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- 9. Server-only rate limit buckets (no anon/authenticated policies)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
    bucket_key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    window_started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    blocked_until TIMESTAMPTZ
);

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limit_buckets FORCE ROW LEVEL SECURITY;

-- 10. Server-only Pluggy webhook idempotency log (no anon/authenticated policies)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pluggy_webhook_events (
    event_id TEXT PRIMARY KEY,
    item_id_hash TEXT,
    event_type TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.pluggy_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pluggy_webhook_events FORCE ROW LEVEL SECURITY;
