import type { AuthContext } from "@/lib/security/session";

export type PlanId = "free" | "essential" | "pro";

export interface PlanDefinition {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  maxMembers: number;
  maxCards: number;
  aiMessagesPerMonth: number;
  features: {
    sharedMode: boolean;
    stabilizationVault: boolean;
    emergencyFund: boolean;
    simulator: boolean;
    recurringBills: boolean;
    importOfxCsvXlsx: boolean;
    importPdfAi: boolean;
    exportExcel: boolean;
    aiAssistant: boolean;
    openFinanceFuture: boolean;
  };
  highlights: string[];
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: "Grátis",
    tagline: "Para dar o primeiro passo na organização pessoal",
    monthlyPriceCents: 0,
    yearlyPriceCents: 0,
    maxMembers: 1,
    maxCards: 2,
    aiMessagesPerMonth: 5,
    features: {
      sharedMode: false,
      stabilizationVault: false,
      emergencyFund: true,
      simulator: false,
      recurringBills: true,
      importOfxCsvXlsx: false,
      importPdfAi: false,
      exportExcel: false,
      aiAssistant: true,
      openFinanceFuture: false,
    },
    highlights: [
      "Uso individual",
      "Lançamentos manuais ilimitados",
      "Até 2 cartões de crédito",
      "Dashboard mensal + Extrato + Checklist",
      "5 mensagens/mês com a consultora IA Mia",
    ],
  },
  essential: {
    id: "essential",
    name: "Essencial",
    tagline: "Ideal para uso individual ou finanças em casal/família",
    monthlyPriceCents: 1990,
    yearlyPriceCents: 17900,
    maxMembers: 2,
    maxCards: 99,
    aiMessagesPerMonth: 30,
    features: {
      sharedMode: true,
      stabilizationVault: true,
      emergencyFund: true,
      simulator: true,
      recurringBills: true,
      importOfxCsvXlsx: true,
      importPdfAi: false,
      exportExcel: true,
      aiAssistant: true,
      openFinanceFuture: false,
    },
    highlights: [
      "Até 2 membros (Modo Casal/Família)",
      "Cartões ilimitados + Cofre de Estabilização",
      "Reserva de Emergência + Simulador de Compras",
      "Importação ilimitada de OFX, CSV e XLSX",
      "Exportação profissional Excel (.xlsx)",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro (IA & Automação)",
    tagline: "Automação máxima com faturas em PDF e consultoria IA Mia",
    monthlyPriceCents: 3490,
    yearlyPriceCents: 31900,
    maxMembers: 4,
    maxCards: 99,
    aiMessagesPerMonth: 150,
    features: {
      sharedMode: true,
      stabilizationVault: true,
      emergencyFund: true,
      simulator: true,
      recurringBills: true,
      importOfxCsvXlsx: true,
      importPdfAi: true,
      exportExcel: true,
      aiAssistant: true,
      openFinanceFuture: true,
    },
    highlights: [
      "Tudo do plano Essencial (até 4 membros)",
      "Importação de faturas em PDF com IA",
      "Consultora Financeira IA Mia (150 msgs/mês)",
      "Detecção inteligente de parcelas e acordos",
      "Acesso prioritário ao Open Finance (Fase 2)",
    ],
  },
};

export type FeatureKey = keyof PlanDefinition["features"];

export function checkFeatureAccess(
  auth: AuthContext,
  feature: FeatureKey
): { allowed: true } | { allowed: false; reason: string; requiredPlan: PlanId } {
  if (auth.user.isSuperAdmin) {
    return { allowed: true };
  }
  if (auth.subscription.isReadOnly) {
    return {
      allowed: false,
      reason:
        "Sua assinatura está pendente ou cancelada. A conta está em modo somente leitura (seus dados continuam visíveis e exportáveis).",
      requiredPlan: auth.subscription.plan === "free" ? "essential" : auth.subscription.plan,
    };
  }

  const plan = PLANS[auth.subscription.plan] ?? PLANS.free;
  if (plan.features[feature]) {
    return { allowed: true };
  }

  const requiredPlan: PlanId = PLANS.essential.features[feature] ? "essential" : "pro";
  return {
    allowed: false,
    reason: `Este recurso requer o plano ${PLANS[requiredPlan].name}.`,
    requiredPlan,
  };
}

export function assertWritableSubscription(auth: AuthContext): string | null {
  if (auth.user.isSuperAdmin) return null;
  if (auth.subscription.isReadOnly) {
    return "Conta em modo somente leitura devido à assinatura vencida/cancelada. Renove em Configurações para voltar a lançar e importar — seus dados permanecem preservados e exportáveis.";
  }
  return null;
}
