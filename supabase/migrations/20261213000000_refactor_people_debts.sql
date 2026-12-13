-- ==============================================================================
-- Migration: refactor_people_debts
-- Description: Creates public.person_debts for tracking money the user owes to
--              other people ("Eu devo") with explicit payment due dates and
--              optional installments, isolated from bank account balances until
--              settled, with strict Row Level Security.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.person_debts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
    person_id UUID NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    due_date DATE NOT NULL,
    installment_group_id UUID,
    installment_number SMALLINT NOT NULL DEFAULT 1 CHECK (installment_number >= 1),
    installment_total SMALLINT NOT NULL DEFAULT 1 CHECK (installment_total >= 1),
    is_paid BOOLEAN NOT NULL DEFAULT false,
    paid_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT check_person_debt_installment CHECK (installment_number <= installment_total)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_person_debts_user_id ON public.person_debts(user_id);
CREATE INDEX IF NOT EXISTS idx_person_debts_person_id ON public.person_debts(person_id);
CREATE INDEX IF NOT EXISTS idx_person_debts_status_due ON public.person_debts(user_id, is_paid, due_date);
CREATE INDEX IF NOT EXISTS idx_person_debts_installment_group ON public.person_debts(installment_group_id);

-- Row Level Security
ALTER TABLE public.person_debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.person_debts FORCE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own person debts"
    ON public.person_debts FOR SELECT
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can create their own person debts"
    ON public.person_debts FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update their own person debts"
    ON public.person_debts FOR UPDATE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete their own person debts"
    ON public.person_debts FOR DELETE
    TO authenticated
    USING ((SELECT auth.uid()) = user_id);

-- Automated updated_at trigger
CREATE TRIGGER trigger_set_updated_at_person_debts
    BEFORE UPDATE ON public.person_debts
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
