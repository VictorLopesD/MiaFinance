-- ============================================================================
-- MiaFinance - Politicas de Row Level Security (RLS) Multi-Tenant
-- Execute em PostgreSQL (Supabase, Neon, Railway ou local) apos criar tabelas.
-- ============================================================================

DO $$
DECLARE
  tbl text;
  business_tables text[] := ARRAY[
    'categories',
    'responsibility_tags',
    'cards',
    'card_statement_adjustments',
    'debt_agreements',
    'recurring_rules',
    'import_batches',
    'transactions',
    'emergency_fund_configs',
    'emergency_fund_entries',
    'categorization_rules'
  ];
BEGIN
  FOREACH tbl IN ARRAY business_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS workspace_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY workspace_isolation_policy ON %I
       USING (workspace_id = NULLIF(current_setting(''app.current_workspace_id'', true), '''')::uuid)
       WITH CHECK (workspace_id = NULLIF(current_setting(''app.current_workspace_id'', true), '''')::uuid)',
      tbl
    );
  END LOOP;
END $$;
