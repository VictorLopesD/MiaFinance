export const BOOTSTRAP_DDL_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  password_hash text NOT NULL,
  email_verified_at timestamptz,
  totp_secret_enc text,
  totp_enabled boolean NOT NULL DEFAULT false,
  is_super_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  active_workspace_id uuid,
  ip_hash text,
  user_agent text,
  two_factor_verified boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_unique ON sessions (token_hash);
CREATE INDEX IF NOT EXISTS sessions_user_revoked_idx ON sessions (user_id, revoked_at);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS auth_tokens_hash_unique ON auth_tokens (token_hash);
CREATE INDEX IF NOT EXISTS auth_tokens_user_type_idx ON auth_tokens (user_id, type);

CREATE TABLE IF NOT EXISTS totp_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS totp_recovery_codes_user_idx ON totp_recovery_codes (user_id);

CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  mode text NOT NULL DEFAULT 'individual',
  carry_over_enabled boolean NOT NULL DEFAULT false,
  carry_over_start_month text,
  onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  display_label text NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_members_ws_user_unique ON workspace_members (workspace_id, user_id);
CREATE INDEX IF NOT EXISTS workspace_members_user_idx ON workspace_members (user_id);

CREATE TABLE IF NOT EXISTS workspace_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invited_email text NOT NULL,
  token_hash text NOT NULL,
  invited_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_invites_token_unique ON workspace_invites (token_hash);
CREATE INDEX IF NOT EXISTS workspace_invites_ws_idx ON workspace_invites (workspace_id);

CREATE TABLE IF NOT EXISTS subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'asaas',
  provider_customer_id text,
  provider_subscription_id text,
  plan text NOT NULL DEFAULT 'pro',
  billing_cycle text NOT NULL DEFAULT 'monthly',
  status text NOT NULL DEFAULT 'trialing',
  current_period_end timestamptz,
  ai_messages_used_month integer NOT NULL DEFAULT 0,
  ai_quota_reset_month text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_workspace_unique ON subscriptions (workspace_id);
CREATE INDEX IF NOT EXISTS subscriptions_provider_sub_idx ON subscriptions (provider_subscription_id);

CREATE TABLE IF NOT EXISTS categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL DEFAULT 'expense',
  color text NOT NULL DEFAULT '#059669',
  icon text NOT NULL DEFAULT 'tag',
  is_essential boolean NOT NULL DEFAULT false,
  monthly_budget_cents integer,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS categories_ws_type_idx ON categories (workspace_id, type);

CREATE TABLE IF NOT EXISTS responsibility_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#0ea5e9',
  linked_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS responsibility_tags_ws_idx ON responsibility_tags (workspace_id);

CREATE TABLE IF NOT EXISTS cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  nickname text NOT NULL,
  holder_name text NOT NULL,
  color text NOT NULL DEFAULT '#0f766e',
  brand text NOT NULL DEFAULT 'Visa',
  credit_limit_cents integer NOT NULL DEFAULT 0,
  closing_day integer NOT NULL DEFAULT 10,
  due_day integer NOT NULL DEFAULT 17,
  status text NOT NULL DEFAULT 'active',
  paused_debt_cents integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cards_ws_status_idx ON cards (workspace_id, status);

CREATE TABLE IF NOT EXISTS card_statement_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  card_id uuid NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  reference_month text NOT NULL,
  manual_amount_cents integer,
  status text NOT NULL DEFAULT 'pending',
  paid_amount_cents integer,
  paid_at timestamptz,
  due_date_override text,
  notes_enc text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS card_stmt_adj_ws_card_month_unique ON card_statement_adjustments (workspace_id, card_id, reference_month);

CREATE TABLE IF NOT EXISTS debt_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  card_id uuid REFERENCES cards(id) ON DELETE SET NULL,
  title text NOT NULL,
  total_negotiated_cents integer NOT NULL,
  installments_count integer NOT NULL,
  start_month text NOT NULL,
  due_day integer NOT NULL DEFAULT 10,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS debt_agreements_ws_idx ON debt_agreements (workspace_id);

CREATE TABLE IF NOT EXISTS recurring_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title text NOT NULL,
  type text NOT NULL DEFAULT 'expense',
  category_id uuid REFERENCES categories(id) ON DELETE SET NULL,
  payment_method text NOT NULL DEFAULT 'pix',
  default_amount_cents integer NOT NULL,
  default_due_day integer NOT NULL DEFAULT 10,
  responsible_tag_id uuid REFERENCES responsibility_tags(id) ON DELETE SET NULL,
  is_emergency_contribution boolean NOT NULL DEFAULT false,
  start_month text NOT NULL,
  end_month text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recurring_rules_ws_active_idx ON recurring_rules (workspace_id, active);

CREATE TABLE IF NOT EXISTS import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_format text NOT NULL,
  institution_hint text,
  target_card_id uuid REFERENCES cards(id) ON DELETE SET NULL,
  total_rows integer NOT NULL DEFAULT 0,
  imported_rows integer NOT NULL DEFAULT 0,
  skipped_duplicates integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'confirmed',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS import_batches_ws_idx ON import_batches (workspace_id, created_at);

CREATE TABLE IF NOT EXISTS transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  responsible_tag_id uuid REFERENCES responsibility_tags(id) ON DELETE SET NULL,
  type text NOT NULL,
  category_id uuid REFERENCES categories(id) ON DELETE SET NULL,
  card_id uuid REFERENCES cards(id) ON DELETE SET NULL,
  recurring_rule_id uuid REFERENCES recurring_rules(id) ON DELETE SET NULL,
  agreement_id uuid REFERENCES debt_agreements(id) ON DELETE SET NULL,
  description text NOT NULL,
  notes_enc text,
  amount_cents integer NOT NULL,
  date text NOT NULL,
  reference_month text NOT NULL,
  due_date text,
  payment_method text NOT NULL DEFAULT 'pix',
  status text NOT NULL DEFAULT 'pending',
  paid_amount_cents integer,
  paid_at timestamptz,
  installment_group_id uuid,
  installment_number integer,
  installment_total integer,
  third_party_person text,
  deduct_from_card_id uuid REFERENCES cards(id) ON DELETE SET NULL,
  is_internal_transfer boolean NOT NULL DEFAULT false,
  data_source text NOT NULL DEFAULT 'manual',
  import_batch_id uuid REFERENCES import_batches(id) ON DELETE SET NULL,
  dedup_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transactions_ws_month_idx ON transactions (workspace_id, reference_month);
CREATE INDEX IF NOT EXISTS transactions_ws_card_month_idx ON transactions (workspace_id, card_id, reference_month);
CREATE INDEX IF NOT EXISTS transactions_ws_type_idx ON transactions (workspace_id, type);
CREATE INDEX IF NOT EXISTS transactions_ws_dedup_idx ON transactions (workspace_id, dedup_hash);

CREATE TABLE IF NOT EXISTS emergency_fund_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  target_amount_cents integer NOT NULL DEFAULT 1500000,
  suggested_monthly_cents integer NOT NULL DEFAULT 50000,
  initial_balance_cents integer NOT NULL DEFAULT 0,
  investment_label text NOT NULL DEFAULT 'CDB 100% CDI / Tesouro Selic',
  auto_create_bill boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS emergency_fund_configs_ws_unique ON emergency_fund_configs (workspace_id);

CREATE TABLE IF NOT EXISTS emergency_fund_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  type text NOT NULL,
  amount_cents integer NOT NULL,
  date text NOT NULL,
  reference_month text NOT NULL,
  status text NOT NULL DEFAULT 'confirmed',
  notes_enc text,
  linked_transaction_id uuid REFERENCES transactions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emergency_fund_entries_ws_date_idx ON emergency_fund_entries (workspace_id, date);

CREATE TABLE IF NOT EXISTS categorization_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  pattern_normalized text NOT NULL,
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  responsible_tag_id uuid REFERENCES responsibility_tags(id) ON DELETE SET NULL,
  priority integer NOT NULL DEFAULT 10,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS categorization_rules_ws_idx ON categorization_rules (workspace_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  ip_hash text,
  user_agent text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_ws_created_idx ON audit_logs (workspace_id, created_at);
CREATE INDEX IF NOT EXISTS audit_logs_user_created_idx ON audit_logs (user_id, created_at);

CREATE TABLE IF NOT EXISTS webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  external_event_id text NOT NULL,
  event_type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS webhook_events_provider_ext_unique ON webhook_events (provider, external_event_id);

CREATE TABLE IF NOT EXISTS plan_activation_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash text NOT NULL,
  code_prefix text NOT NULL,
  plan text NOT NULL,
  billing_cycle text NOT NULL DEFAULT 'monthly',
  duration_days integer NOT NULL DEFAULT 30,
  target_email text,
  payment_reference text,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  used_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  used_by_workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL,
  used_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS plan_activation_codes_hash_unique ON plan_activation_codes (code_hash);
CREATE INDEX IF NOT EXISTS plan_activation_codes_created_idx ON plan_activation_codes (created_at);
`;

export const RLS_POLICIES_SQL = `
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
`;

export const APP_ROLE_SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mia_app_user') THEN
    CREATE ROLE mia_app_user NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO mia_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mia_app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mia_app_user;
`;
