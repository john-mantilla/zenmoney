-- ============================================================================
-- ZenMoney - Personal & Family Finance App
-- Migration 00020: Schema Parity, Automatic Balance Triggers & Realtime
--
-- 1. Agrega columnas faltantes en `accounts` (closing_day, payment_day, color, icon)
--    para paridad 1:1 con SQLite local.
-- 2. Crea triggers automáticos en `transactions` y `accounts` para mantener
--    `accounts.current_balance` siempre actualizado en PostgreSQL.
-- 3. Recalcula el `current_balance` de todas las cuentas existentes.
-- 4. Habilita publicación en `supabase_realtime` para sincronización permanente.
-- ============================================================================

-- 1. Paridad estructural en `accounts`
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS closing_day integer,
  ADD COLUMN IF NOT EXISTS payment_day integer,
  ADD COLUMN IF NOT EXISTS color text,
  ADD COLUMN IF NOT EXISTS icon text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- 2. Trigger automático para mantener `accounts.current_balance` en PostgreSQL
CREATE OR REPLACE FUNCTION public.trg_sync_account_balance_from_tx()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF (TG_OP = 'DELETE') THEN
    IF OLD.account_id IS NOT NULL THEN
      PERFORM public.recalculate_account_balance(OLD.account_id);
    END IF;
    IF OLD.transfer_to_account_id IS NOT NULL THEN
      PERFORM public.recalculate_account_balance(OLD.transfer_to_account_id);
    END IF;
    RETURN OLD;
  END IF;

  IF (TG_OP = 'UPDATE') THEN
    IF OLD.account_id IS NOT NULL AND OLD.account_id IS DISTINCT FROM NEW.account_id THEN
      PERFORM public.recalculate_account_balance(OLD.account_id);
    END IF;
    IF OLD.transfer_to_account_id IS NOT NULL AND OLD.transfer_to_account_id IS DISTINCT FROM NEW.transfer_to_account_id THEN
      PERFORM public.recalculate_account_balance(OLD.transfer_to_account_id);
    END IF;
  END IF;

  IF NEW.account_id IS NOT NULL THEN
    PERFORM public.recalculate_account_balance(NEW.account_id);
  END IF;
  IF NEW.transfer_to_account_id IS NOT NULL THEN
    PERFORM public.recalculate_account_balance(NEW.transfer_to_account_id);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_recalculate_balance ON public.transactions;
CREATE TRIGGER trg_transactions_recalculate_balance
  AFTER INSERT OR UPDATE OR DELETE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_account_balance_from_tx();

-- También recalcular si cambia `initial_balance` o `type` en `accounts`
CREATE OR REPLACE FUNCTION public.trg_sync_account_balance_on_account_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF (NEW.initial_balance IS DISTINCT FROM OLD.initial_balance OR NEW.type IS DISTINCT FROM OLD.type) THEN
    NEW.current_balance := (
      SELECT COALESCE(
        CASE
          WHEN NEW.type IN ('credit_card', 'loan', 'mortgage') THEN
            NEW.initial_balance + COALESCE(SUM(
              CASE
                WHEN t.type = 'expense' THEN t.amount
                WHEN t.type = 'income' THEN -t.amount
                WHEN t.type = 'transfer' AND t.transfer_to_account_id = NEW.id THEN -t.amount
                WHEN t.type = 'transfer' AND t.account_id = NEW.id THEN t.amount
                ELSE 0
              END
            ), 0)
          ELSE
            NEW.initial_balance + COALESCE(SUM(
              CASE
                WHEN t.type = 'income' THEN t.amount
                WHEN t.type = 'expense' THEN -t.amount
                WHEN t.type = 'transfer' AND t.account_id = NEW.id THEN -t.amount
                WHEN t.type = 'transfer' AND t.transfer_to_account_id = NEW.id THEN t.amount
                ELSE 0
              END
            ), 0)
        END,
        NEW.initial_balance
      )
      FROM public.transactions t
      WHERE t.status = 'confirmed' AND (t.account_id = NEW.id OR t.transfer_to_account_id = NEW.id)
    );
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_accounts_recalculate_balance ON public.accounts;
CREATE TRIGGER trg_accounts_recalculate_balance
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_account_balance_on_account_change();

-- 3. Backfill: Recalcular `current_balance` de todas las cuentas existentes
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.accounts LOOP
    PERFORM public.recalculate_account_balance(r.id);
  END LOOP;
END;
$$;

-- 4. Habilitar Supabase Realtime para sincronización permanente multi-dispositivo
DO $$
DECLARE
  t text;
  tables_to_publish text[] := ARRAY[
    'transactions',
    'accounts',
    'categories',
    'budgets',
    'tags',
    'recurring_rules',
    'auto_categorization_rules'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY tables_to_publish LOOP
      BEGIN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      EXCEPTION
        WHEN duplicate_object THEN NULL;
        WHEN undefined_table THEN NULL;
      END;
    END LOOP;
  END IF;
END;
$$;
