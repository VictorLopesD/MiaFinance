import {
  categories,
  responsibilityTags,
  emergencyFundConfigs,
  subscriptions,
  type AppDatabase,
} from "@/db";
import { getCurrentMonthYYYYMM } from "@/lib/utils";

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: "Moradia", color: "#0f766e", icon: "home", isEssential: true, monthlyBudgetCents: 220000 },
  { name: "Mercado", color: "#059669", icon: "shopping-cart", isEssential: true, monthlyBudgetCents: 120000 },
  { name: "Contas da Casa", color: "#0284c7", icon: "zap", isEssential: true, monthlyBudgetCents: 60000 },
  { name: "Transporte", color: "#6366f1", icon: "car", isEssential: true, monthlyBudgetCents: 50000 },
  { name: "Saúde", color: "#ec4899", icon: "heart", isEssential: true, monthlyBudgetCents: 40000 },
  { name: "Delivery & Restaurantes", color: "#f59e0b", icon: "utensils", isEssential: false, monthlyBudgetCents: 45000 },
  { name: "Lazer & Assinaturas", color: "#8b5cf6", icon: "sparkles", isEssential: false, monthlyBudgetCents: 35000 },
  { name: "Pets", color: "#14b8a6", icon: "paw-print", isEssential: false, monthlyBudgetCents: 30000 },
  { name: "Educação", color: "#3b82f6", icon: "book", isEssential: false, monthlyBudgetCents: 30000 },
  { name: "Outros", color: "#64748b", icon: "tag", isEssential: false, monthlyBudgetCents: null },
];

export const DEFAULT_INCOME_CATEGORIES = [
  { name: "Salário", color: "#10b981", icon: "briefcase", isEssential: false, monthlyBudgetCents: null },
  { name: "Renda Extra / Freelance", color: "#06b6d4", icon: "trending-up", isEssential: false, monthlyBudgetCents: null },
  { name: "Benefícios / Vale", color: "#22c55e", icon: "gift", isEssential: false, monthlyBudgetCents: null },
  { name: "Outras Receitas", color: "#84cc16", icon: "plus-circle", isEssential: false, monthlyBudgetCents: null },
];

export async function provisionWorkspaceDefaults(
  db: AppDatabase,
  params: {
    workspaceId: string;
    ownerUserId: string;
    ownerName: string;
    mode: "individual" | "shared";
  }
) {
  const trialEnds = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const currentMonth = getCurrentMonthYYYYMM();

  await db.insert(subscriptions).values({
    workspaceId: params.workspaceId,
    provider: (process.env.BILLING_PROVIDER as "asaas" | "stripe") || "asaas",
    plan: "pro",
    billingCycle: "monthly",
    status: "trialing",
    currentPeriodEnd: trialEnds,
    aiMessagesUsedMonth: 0,
    aiQuotaResetMonth: currentMonth,
  });

  await db.insert(categories).values([
    ...DEFAULT_EXPENSE_CATEGORIES.map((c, idx) => ({
      workspaceId: params.workspaceId,
      name: c.name,
      type: "expense",
      color: c.color,
      icon: c.icon,
      isEssential: c.isEssential,
      monthlyBudgetCents: c.monthlyBudgetCents,
      sortOrder: idx,
    })),
    ...DEFAULT_INCOME_CATEGORIES.map((c, idx) => ({
      workspaceId: params.workspaceId,
      name: c.name,
      type: "income",
      color: c.color,
      icon: c.icon,
      isEssential: false,
      monthlyBudgetCents: null,
      sortOrder: idx,
    })),
  ]);

  const defaultTags = [
    {
      workspaceId: params.workspaceId,
      name: params.ownerName.split(" ")[0] || "Titular",
      color: "#059669",
      linkedUserId: params.ownerUserId,
    },
    ...(params.mode === "shared"
      ? [
          {
            workspaceId: params.workspaceId,
            name: "Casa / Compartilhado",
            color: "#0284c7",
            linkedUserId: null,
          },
        ]
      : []),
    {
      workspaceId: params.workspaceId,
      name: "Pets",
      color: "#f59e0b",
      linkedUserId: null,
    },
  ];

  await db.insert(responsibilityTags).values(defaultTags);

  await db.insert(emergencyFundConfigs).values({
    workspaceId: params.workspaceId,
    targetAmountCents: 1500000,
    suggestedMonthlyCents: 50000,
    initialBalanceCents: 0,
    investmentLabel: "CDB 100% CDI / Tesouro Selic",
    autoCreateBill: false,
  });
}
