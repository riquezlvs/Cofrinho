-- ==============================================================================
-- Migration: create_expected_incomes
-- Description: Creates public.expected_incomes for persistent user-configured
--              planned incomes (salary, advance, 13th/bonus, freelance, extra)
--              used across Dashboard Safe to Spend, Cash Flow, Alerts, Wrapped,
--              AI Assistant, and the Financial Simulator, with strict RLS.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.expected_incomes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'salary'
        CHECK (category IN ('salary', 'advance', 'bonus', 'freelance', 'investment', 'other')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    recurrence TEXT NOT NULL DEFAULT 'monthly'
        CHECK (recurrence IN ('monthly', 'once', 'yearly')),
    day_of_month SMALLINT NOT NULL DEFAULT 5 CHECK (day_of_month BETWEEN 1 AND 31),
    target_month TEXT CHECK (target_month IS NULL OR target_month ~ '^\d{4}-\d{2}$'),
    month_of_year SMALLINT CHECK (month_of_year IS NULL OR month_of_year BETWEEN 1 AND 12),
    is_active BOOLEAN NOT NULL DEFAULT true,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_expected_incomes_user_id ON public.expected_incomes(user_id);
CREATE INDEX IF NOT EXISTS idx_expected_incomes_user_active ON public.expected_incomes(user_id, is_active);

-- Row Level Security
ALTER TABLE public.expected_incomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expected_incomes FORCE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own expected incomes"
    ON public.expected_incomes FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can create their own expected incomes"
    ON public.expected_incomes FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update their own expected incomes"
    ON public.expected_incomes FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete their own expected incomes"
    ON public.expected_incomes FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- Automated updated_at trigger
CREATE TRIGGER trigger_set_updated_at_expected_incomes
    BEFORE UPDATE ON public.expected_incomes
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
