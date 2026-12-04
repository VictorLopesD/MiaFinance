import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  timestamp,
  uniqueIndex,
  index,
  jsonb,
} from "drizzle-orm/pg-core";

// ============================================================================
// 1. IDENTIDADE, SESSOES E MULTI-TENANT
// ============================================================================

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    totpSecretEnc: text("totp_secret_enc"),
    totpEnabled: boolean("totp_enabled").notNull().default(false),
    isSuperAdmin: boolean("is_super_admin").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("users_email_unique").on(table.email)]
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    activeWorkspaceId: uuid("active_workspace_id"),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    twoFactorVerified: boolean("two_factor_verified").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_unique").on(table.tokenHash),
    index("sessions_user_revoked_idx").on(table.userId, table.revokedAt),
  ]
);

export const authTokens = pgTable(
  "auth_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // 'email_verify' | 'password_reset'
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("auth_tokens_hash_unique").on(table.tokenHash),
    index("auth_tokens_user_type_idx").on(table.userId, table.type),
  ]
);

export const totpRecoveryCodes = pgTable(
  "totp_recovery_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("totp_recovery_codes_user_idx").on(table.userId)]
);

export const workspaces = pgTable("workspaces", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  mode: text("mode").notNull().default("individual"), // 'individual' | 'shared'
  carryOverEnabled: boolean("carry_over_enabled").notNull().default(false),
  carryOverStartMonth: text("carry_over_start_month"), // 'YYYY-MM'
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("member"), // 'owner' | 'member'
    displayLabel: text("display_label").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("workspace_members_ws_user_unique").on(table.workspaceId, table.userId),
    index("workspace_members_user_idx").on(table.userId),
  ]
);

export const workspaceInvites = pgTable(
  "workspace_invites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    invitedEmail: text("invited_email").notNull(),
    tokenHash: text("token_hash").notNull(),
    invitedBy: uuid("invited_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("workspace_invites_token_unique").on(table.tokenHash),
    index("workspace_invites_ws_idx").on(table.workspaceId),
  ]
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("asaas"), // 'asaas' | 'stripe' | 'manual'
    providerCustomerId: text("provider_customer_id"),
    providerSubscriptionId: text("provider_subscription_id"),
    plan: text("plan").notNull().default("pro"), // 'free' | 'essential' | 'pro'
    billingCycle: text("billing_cycle").notNull().default("monthly"), // 'monthly' | 'yearly'
    status: text("status").notNull().default("trialing"), // 'active' | 'trialing' | 'past_due' | 'canceled'
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    aiMessagesUsedMonth: integer("ai_messages_used_month").notNull().default(0),
    aiQuotaResetMonth: text("ai_quota_reset_month"), // 'YYYY-MM'
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("subscriptions_workspace_unique").on(table.workspaceId),
    index("subscriptions_provider_sub_idx").on(table.providerSubscriptionId),
  ]
);

// ============================================================================
// 2. TABELAS DE NEGOCIO MULTI-TENANT (TODAS COM workspace_id + RLS)
// ============================================================================

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").notNull().default("expense"), // 'expense' | 'income'
    color: text("color").notNull().default("#059669"),
    icon: text("icon").notNull().default("tag"),
    isEssential: boolean("is_essential").notNull().default(false),
    monthlyBudgetCents: integer("monthly_budget_cents"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("categories_ws_type_idx").on(table.workspaceId, table.type)]
);

export const responsibilityTags = pgTable(
  "responsibility_tags",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#0ea5e9"),
    linkedUserId: uuid("linked_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("responsibility_tags_ws_idx").on(table.workspaceId)]
);

export const cards = pgTable(
  "cards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    nickname: text("nickname").notNull(),
    holderName: text("holder_name").notNull(),
    color: text("color").notNull().default("#0f766e"),
    brand: text("brand").notNull().default("Visa"),
    creditLimitCents: integer("credit_limit_cents").notNull().default(0),
    closingDay: integer("closing_day").notNull().default(10),
    dueDay: integer("due_day").notNull().default(17),
    status: text("status").notNull().default("active"), // 'active' | 'paused'
    pausedDebtCents: integer("paused_debt_cents").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("cards_ws_status_idx").on(table.workspaceId, table.status)]
);

export const cardStatementAdjustments = pgTable(
  "card_statement_adjustments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    cardId: uuid("card_id")
      .notNull()
      .references(() => cards.id, { onDelete: "cascade" }),
    referenceMonth: text("reference_month").notNull(), // 'YYYY-MM'
    manualAmountCents: integer("manual_amount_cents"),
    status: text("status").notNull().default("pending"), // 'pending' | 'paid'
    paidAmountCents: integer("paid_amount_cents"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    dueDateOverride: text("due_date_override"), // 'YYYY-MM-DD'
    notesEnc: text("notes_enc"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("card_stmt_adj_ws_card_month_unique").on(
      table.workspaceId,
      table.cardId,
      table.referenceMonth
    ),
  ]
);

export const debtAgreements = pgTable(
  "debt_agreements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    cardId: uuid("card_id").references(() => cards.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    totalNegotiatedCents: integer("total_negotiated_cents").notNull(),
    installmentsCount: integer("installments_count").notNull(),
    startMonth: text("start_month").notNull(), // 'YYYY-MM'
    dueDay: integer("due_day").notNull().default(10),
    status: text("status").notNull().default("active"), // 'active' | 'settled' | 'canceled'
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("debt_agreements_ws_idx").on(table.workspaceId)]
);

export const recurringRules = pgTable(
  "recurring_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    type: text("type").notNull().default("expense"), // 'expense' | 'income'
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    paymentMethod: text("payment_method").notNull().default("pix"), // 'pix' | 'debit' | 'boleto' | 'cash' | 'transfer'
    defaultAmountCents: integer("default_amount_cents").notNull(),
    defaultDueDay: integer("default_due_day").notNull().default(10),
    responsibleTagId: uuid("responsible_tag_id").references(() => responsibilityTags.id, {
      onDelete: "set null",
    }),
    isEmergencyContribution: boolean("is_emergency_contribution").notNull().default(false),
    startMonth: text("start_month").notNull(), // 'YYYY-MM'
    endMonth: text("end_month"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("recurring_rules_ws_active_idx").on(table.workspaceId, table.active)]
);

export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceFormat: text("source_format").notNull(), // 'ofx' | 'csv' | 'xlsx' | 'pdf'
    institutionHint: text("institution_hint"),
    targetCardId: uuid("target_card_id").references(() => cards.id, { onDelete: "set null" }),
    totalRows: integer("total_rows").notNull().default(0),
    importedRows: integer("imported_rows").notNull().default(0),
    skippedDuplicates: integer("skipped_duplicates").notNull().default(0),
    status: text("status").notNull().default("confirmed"), // 'confirmed' | 'canceled'
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("import_batches_ws_idx").on(table.workspaceId, table.createdAt)]
);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    responsibleTagId: uuid("responsible_tag_id").references(() => responsibilityTags.id, {
      onDelete: "set null",
    }),
    // 'expense' | 'income' | 'third_party_receivable' | 'third_party_payable'
    type: text("type").notNull(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    cardId: uuid("card_id").references(() => cards.id, { onDelete: "set null" }),
    recurringRuleId: uuid("recurring_rule_id").references(() => recurringRules.id, {
      onDelete: "set null",
    }),
    agreementId: uuid("agreement_id").references(() => debtAgreements.id, {
      onDelete: "set null",
    }),
    description: text("description").notNull(),
    notesEnc: text("notes_enc"),
    amountCents: integer("amount_cents").notNull(),
    date: text("date").notNull(), // 'YYYY-MM-DD'
    referenceMonth: text("reference_month").notNull(), // 'YYYY-MM'
    dueDate: text("due_date"), // 'YYYY-MM-DD'
    paymentMethod: text("payment_method").notNull().default("pix"), // 'pix'|'debit'|'boleto'|'cash'|'transfer'|'credit_card'
    status: text("status").notNull().default("pending"), // 'pending' | 'paid'
    paidAmountCents: integer("paid_amount_cents"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    installmentGroupId: uuid("installment_group_id"),
    installmentNumber: integer("installment_number"),
    installmentTotal: integer("installment_total"),
    thirdPartyPerson: text("third_party_person"),
    deductFromCardId: uuid("deduct_from_card_id").references(() => cards.id, {
      onDelete: "set null",
    }),
    isInternalTransfer: boolean("is_internal_transfer").notNull().default(false),
    dataSource: text("data_source").notNull().default("manual"), // 'manual' | 'import_file' | 'open_finance'
    importBatchId: uuid("import_batch_id").references(() => importBatches.id, {
      onDelete: "set null",
    }),
    dedupHash: text("dedup_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("transactions_ws_month_idx").on(table.workspaceId, table.referenceMonth),
    index("transactions_ws_card_month_idx").on(table.workspaceId, table.cardId, table.referenceMonth),
    index("transactions_ws_type_idx").on(table.workspaceId, table.type),
    index("transactions_ws_dedup_idx").on(table.workspaceId, table.dedupHash),
  ]
);

export const emergencyFundConfigs = pgTable(
  "emergency_fund_configs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    targetAmountCents: integer("target_amount_cents").notNull().default(1500000), // R$ 15.000
    suggestedMonthlyCents: integer("suggested_monthly_cents").notNull().default(50000), // R$ 500
    initialBalanceCents: integer("initial_balance_cents").notNull().default(0),
    investmentLabel: text("investment_label").notNull().default("CDB 100% CDI / Tesouro Selic"),
    autoCreateBill: boolean("auto_create_bill").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("emergency_fund_configs_ws_unique").on(table.workspaceId)]
);

export const emergencyFundEntries = pgTable(
  "emergency_fund_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    type: text("type").notNull(), // 'deposit' | 'withdrawal'
    amountCents: integer("amount_cents").notNull(),
    date: text("date").notNull(), // 'YYYY-MM-DD'
    referenceMonth: text("reference_month").notNull(), // 'YYYY-MM'
    status: text("status").notNull().default("confirmed"), // 'confirmed' | 'pending'
    notesEnc: text("notes_enc"),
    linkedTransactionId: uuid("linked_transaction_id").references(() => transactions.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("emergency_fund_entries_ws_date_idx").on(table.workspaceId, table.date)]
);

export const categorizationRules = pgTable(
  "categorization_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    patternNormalized: text("pattern_normalized").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    responsibleTagId: uuid("responsible_tag_id").references(() => responsibilityTags.id, {
      onDelete: "set null",
    }),
    priority: integer("priority").notNull().default(10),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("categorization_rules_ws_idx").on(table.workspaceId)]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_logs_ws_created_idx").on(table.workspaceId, table.createdAt),
    index("audit_logs_user_created_idx").on(table.userId, table.createdAt),
  ]
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: text("provider").notNull(),
    externalEventId: text("external_event_id").notNull(),
    eventType: text("event_type").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("webhook_events_provider_ext_unique").on(table.provider, table.externalEventId)]
);

export const planActivationCodes = pgTable(
  "plan_activation_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    codeHash: text("code_hash").notNull(),
    codePrefix: text("code_prefix").notNull(),
    plan: text("plan").notNull(), // 'essential' | 'pro'
    billingCycle: text("billing_cycle").notNull().default("monthly"), // 'monthly' | 'yearly'
    durationDays: integer("duration_days").notNull().default(30),
    targetEmail: text("target_email"),
    paymentReference: text("payment_reference"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    usedByUserId: uuid("used_by_user_id").references(() => users.id, { onDelete: "set null" }),
    usedByWorkspaceId: uuid("used_by_workspace_id").references(() => workspaces.id, {
      onDelete: "set null",
    }),
    usedAt: timestamp("used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("plan_activation_codes_hash_unique").on(table.codeHash),
    index("plan_activation_codes_created_idx").on(table.createdAt),
  ]
);
