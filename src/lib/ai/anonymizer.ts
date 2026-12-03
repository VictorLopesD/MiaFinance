import type { MonthlyOverviewResult } from "@/lib/finance/metrics";
import { formatBRL } from "@/lib/utils";

/**
 * Constroi um resumo ESTRITAMENTE AGREGADO e ANONIMIZADO para enviar a IA.
 * NUNCA inclui CPF, e-mail, nomes de pessoas/terceiros, apelidos de bancos ou notas privadas.
 */
export function buildAnonymizedFinancialContext(overview: MonthlyOverviewResult): string {
  const { kpis, carryOver, emergencyFund, stabilizationVault, categoryDistribution, categoryBudgets } =
    overview;

  const lines = [
    `Mês de referência: ${overview.referenceMonth}`,
    `Receita Líquida Real: ${formatBRL(kpis.realIncomeCents)}`,
    `Contas Fixas + Variáveis (fora cartão): ${formatBRL(kpis.nonCardExpensesCents)}`,
    `Faturas Líquidas de Cartões Ativos (${overview.activeCardsSummary.length} cartão(ões)): ${formatBRL(kpis.activeCardsNetCents)}`,
    `Saldo Livre Operacional do Mês: ${formatBRL(kpis.freeBalanceCents)}`,
  ];

  if (carryOver.enabled) {
    lines.push(
      `Modo Carry-over ATIVO: Saldo Acumulado Anterior=${formatBRL(
        carryOver.previousAccumulatedCents
      )}, Usado da Reserva Acumulada=${formatBRL(
        carryOver.usedFromAccumulatedCents
      )}, Saldo Acumulado Final=${formatBRL(carryOver.finalAccumulatedCents)}`
    );
  }

  lines.push(
    `Reserva de Emergência: Acumulado=${formatBRL(
      emergencyFund.totalAccumulatedCents
    )} (${emergencyFund.percentOfGoal}% da meta de ${formatBRL(
      emergencyFund.targetAmountCents
    )}), cobre ~${emergencyFund.monthsCovered} meses de custo essencial, aporte no mês=${formatBRL(
      emergencyFund.contributedThisMonthCents
    )} (meta mensal ${formatBRL(emergencyFund.suggestedMonthlyCents)}).`
  );

  if (stabilizationVault.pausedCardsCount > 0) {
    lines.push(
      `Cofre de Estabilização (dívidas pausadas fora do fluxo mensal): ${
        stabilizationVault.pausedCardsCount
      } item(ns), total congelado=${formatBRL(stabilizationVault.totalPausedDebtCents)}.`
    );
  }

  if (categoryDistribution.length > 0) {
    const topCats = categoryDistribution
      .slice(0, 8)
      .map((c) => `${c.name}: ${formatBRL(c.totalCents)} (${c.percentage}%)`)
      .join(" | ");
    lines.push(`Gastos por categoria: ${topCats}`);
  }

  const exceeded = categoryBudgets.filter((b) => b.alertLevel !== "ok");
  if (exceeded.length > 0) {
    lines.push(
      `Alertas de Teto: ${exceeded
        .map((b) => `${b.name} (${b.percent}% do teto de ${formatBRL(b.budgetCents)})`)
        .join(", ")}`
    );
  }

  lines.push(
    `Checklist do mês: ${overview.checklist.paidCount} de ${overview.checklist.totalCount} contas pagas (${overview.checklist.progressPercent}%).`
  );

  return lines.join("\n");
}
