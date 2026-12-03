import { and, eq } from "drizzle-orm";
import {
  withWorkspaceRLS,
  transactions,
  cards,
  cardStatementAdjustments,
  recurringRules,
} from "@/db";
import { addMonths } from "@/lib/utils";
import { splitInstallmentAmounts } from "./installments";

export interface SimulatedPurchaseItem {
  id: string;
  title: string;
  paymentType: "debit_pix" | "credit_card";
  cardId?: string | null;
  amountMode: "total" | "installment";
  amountCents: number;
  installments: number;
  startMonth: string; // 'YYYY-MM'
}

export interface SimulationOptions {
  workspaceId: string;
  baseMonth: string;
  horizonMonths: number;
  useCarryOver: boolean;
  initialCarryOverCents: number;
  estimateEmptyMonthsFromBase: boolean;
  items: SimulatedPurchaseItem[];
}

export interface SimulationMonthRow {
  month: string;
  incomeCents: number;
  baseExpensesCents: number;
  simulatedImpactCents: number;
  balanceBeforeCents: number;
  balanceAfterCents: number;
  accumulatedBeforeCents: number;
  accumulatedAfterCents: number;
  isEstimatedMonth: boolean;
  cardLimitAlerts: Array<{
    cardId: string;
    cardNickname: string;
    projectedBillCents: number;
    limitCents: number;
    exceededByCents: number;
  }>;
}

export async function runPurchaseSimulation(options: SimulationOptions) {
  const horizon = Math.min(24, Math.max(3, options.horizonMonths));
  const months = Array.from({ length: horizon }, (_, idx) =>
    addMonths(options.baseMonth, idx)
  );

  return await withWorkspaceRLS(options.workspaceId, async (tx) => {
    const [activeCards, allTxs, allAdj, activeRules] = await Promise.all([
      tx
        .select()
        .from(cards)
        .where(and(eq(cards.workspaceId, options.workspaceId), eq(cards.status, "active"))),
      tx.select().from(transactions).where(eq(transactions.workspaceId, options.workspaceId)),
      tx
        .select()
        .from(cardStatementAdjustments)
        .where(eq(cardStatementAdjustments.workspaceId, options.workspaceId)),
      tx
        .select()
        .from(recurringRules)
        .where(and(eq(recurringRules.workspaceId, options.workspaceId), eq(recurringRules.active, true))),
    ]);

    const activeCardMap = new Map(activeCards.map((c) => [c.id, c]));

    // Calcula receita/despesa fixa estimada a partir do mes base (ou recorrentes)
    const baseMonthTxs = allTxs.filter(
      (t) => t.referenceMonth === options.baseMonth && !t.isInternalTransfer
    );
    const baseRealIncome = baseMonthTxs
      .filter((t) => t.type === "income")
      .reduce((acc, t) => acc + t.amountCents, 0);
    const baseNonCardExpenses = baseMonthTxs
      .filter((t) => t.type === "expense" && !t.cardId && t.paymentMethod !== "credit_card")
      .reduce((acc, t) => acc + t.amountCents, 0);

    const recurringIncomeEstimate = activeRules
      .filter((r) => r.type === "income")
      .reduce((acc, r) => acc + r.defaultAmountCents, 0);
    const recurringExpenseEstimate = activeRules
      .filter((r) => r.type === "expense")
      .reduce((acc, r) => acc + r.defaultAmountCents, 0);

    const fallbackIncome = baseRealIncome > 0 ? baseRealIncome : recurringIncomeEstimate;
    const fallbackFixedExpense =
      baseNonCardExpenses > 0 ? baseNonCardExpenses : recurringExpenseEstimate;

    // Expande todos os itens simulados por mes e por cartao
    const simTotalByMonth = new Map<string, number>();
    const simByCardMonth = new Map<string, number>();

    for (const item of options.items) {
      const count = item.paymentType === "debit_pix" ? 1 : Math.min(24, Math.max(1, item.installments));
      const totalCents =
        item.amountMode === "installment" ? item.amountCents * count : item.amountCents;
      const parts = splitInstallmentAmounts(totalCents, count);

      parts.forEach((partCents, idx) => {
        const m = addMonths(item.startMonth, idx);
        simTotalByMonth.set(m, (simTotalByMonth.get(m) ?? 0) + partCents);
        if (item.paymentType === "credit_card" && item.cardId) {
          const key = `${item.cardId}:${m}`;
          simByCardMonth.set(key, (simByCardMonth.get(key) ?? 0) + partCents);
        }
      });
    }

    let runningBefore = options.useCarryOver ? options.initialCarryOverCents : 0;
    let runningAfter = options.useCarryOver ? options.initialCarryOverCents : 0;

    const rows: SimulationMonthRow[] = [];

    for (const m of months) {
      const mTxs = allTxs.filter((t) => t.referenceMonth === m && !t.isInternalTransfer);
      let incomeCents = mTxs
        .filter((t) => t.type === "income")
        .reduce((acc, t) => acc + t.amountCents, 0);
      let nonCardExp = mTxs
        .filter((t) => t.type === "expense" && !t.cardId && t.paymentMethod !== "credit_card")
        .reduce((acc, t) => acc + t.amountCents, 0);

      let isEstimatedMonth = false;
      if (options.estimateEmptyMonthsFromBase && m !== options.baseMonth) {
        if (incomeCents === 0 && fallbackIncome > 0) {
          incomeCents = fallbackIncome;
          isEstimatedMonth = true;
        }
        if (nonCardExp === 0 && fallbackFixedExpense > 0) {
          nonCardExp = fallbackFixedExpense;
          isEstimatedMonth = true;
        }
      }

      // Faturas reais + simuladas por cartao ativo
      let activeCardsNetCents = 0;
      const cardLimitAlerts: SimulationMonthRow["cardLimitAlerts"] = [];

      for (const card of activeCards) {
        const adj = allAdj.find((a) => a.cardId === card.id && a.referenceMonth === m);
        const purchases = mTxs
          .filter(
            (t) =>
              t.cardId === card.id &&
              (t.type === "expense" || t.type === "third_party_receivable")
          )
          .reduce((acc, t) => acc + t.amountCents, 0);
        const deductions = mTxs
          .filter((t) => t.deductFromCardId === card.id)
          .reduce((acc, t) => acc + t.amountCents, 0);
        const baseCardNet = Math.max(0, (adj?.manualAmountCents ?? purchases) - deductions);
        activeCardsNetCents += baseCardNet;

        const simForCard = simByCardMonth.get(`${card.id}:${m}`) ?? 0;
        const projectedCardBill = baseCardNet + simForCard;
        if (card.creditLimitCents > 0 && projectedCardBill > card.creditLimitCents) {
          cardLimitAlerts.push({
            cardId: card.id,
            cardNickname: card.nickname,
            projectedBillCents: projectedCardBill,
            limitCents: card.creditLimitCents,
            exceededByCents: projectedCardBill - card.creditLimitCents,
          });
        }
      }

      const baseExpensesCents = nonCardExp + activeCardsNetCents;
      const simulatedImpactCents = simTotalByMonth.get(m) ?? 0;

      const balanceBeforeCents = incomeCents - baseExpensesCents;
      const balanceAfterCents = incomeCents - baseExpensesCents - simulatedImpactCents;

      const accumulatedBeforeCents = options.useCarryOver
        ? runningBefore + balanceBeforeCents
        : balanceBeforeCents;
      const accumulatedAfterCents = options.useCarryOver
        ? runningAfter + balanceAfterCents
        : balanceAfterCents;

      if (options.useCarryOver) {
        runningBefore = accumulatedBeforeCents;
        runningAfter = accumulatedAfterCents;
      }

      rows.push({
        month: m,
        incomeCents,
        baseExpensesCents,
        simulatedImpactCents,
        balanceBeforeCents,
        balanceAfterCents,
        accumulatedBeforeCents,
        accumulatedAfterCents,
        isEstimatedMonth,
        cardLimitAlerts,
      });
    }

    const negativeMonths = rows
      .filter((r) => (options.useCarryOver ? r.accumulatedAfterCents : r.balanceAfterCents) < 0)
      .map((r) => r.month);

    const lowestProjectedBalanceCents = rows.reduce((min, r) => {
      const val = options.useCarryOver ? r.accumulatedAfterCents : r.balanceAfterCents;
      return Math.min(min, val);
    }, Infinity);

    const allLimitAlerts = rows.flatMap((r) =>
      r.cardLimitAlerts.map((a) => ({ month: r.month, ...a }))
    );

    const totalSimulatedCents = options.items.reduce((acc, item) => {
      const count = item.paymentType === "debit_pix" ? 1 : Math.max(1, item.installments);
      return acc + (item.amountMode === "installment" ? item.amountCents * count : item.amountCents);
    }, 0);

    return {
      rows,
      summary: {
        totalSimulatedCents,
        negativeMonths,
        lowestProjectedBalanceCents:
          Number.isFinite(lowestProjectedBalanceCents) ? lowestProjectedBalanceCents : 0,
        limitAlertsCount: allLimitAlerts.length,
        limitAlerts: allLimitAlerts,
        verdict:
          negativeMonths.length > 0 || allLimitAlerts.length > 0
            ? "risk"
            : lowestProjectedBalanceCents < 30000
            ? "caution"
            : "safe",
      },
      cards: Array.from(activeCardMap.values()).map((c) => ({
        id: c.id,
        nickname: c.nickname,
        color: c.color,
        creditLimitCents: c.creditLimitCents,
      })),
    };
  });
}
