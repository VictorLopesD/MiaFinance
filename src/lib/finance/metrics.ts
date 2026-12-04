import { and, asc, desc, eq } from "drizzle-orm";
import {
  withWorkspaceRLS,
  transactions,
  cards,
  cardStatementAdjustments,
  categories,
  responsibilityTags,
  emergencyFundConfigs,
  emergencyFundEntries,
  recurringRules,
  debtAgreements,
} from "@/db";
import {
  addMonths,
  buildDueDateForMonth,
  compareMonths,
  monthsRange,
  todayYYYYMMDD,
} from "@/lib/utils";
import { decryptSensitive } from "@/lib/security/crypto";

export interface CardMonthlySummary {
  cardId: string;
  nickname: string;
  holderName: string;
  color: string;
  brand: string;
  creditLimitCents: number;
  closingDay: number;
  dueDay: number;
  status: "active" | "paused";
  pausedDebtCents: number;
  grossCents: number;
  thirdPartyDeductionCents: number;
  netCents: number;
  manualOverrideCents: number | null;
  purchaseCount: number;
  statementStatus: "pending" | "paid";
  paidAmountCents: number | null;
  paidAt: string | null;
  dueDate: string;
  categoryBreakdown: Array<{
    categoryId: string | null;
    categoryName: string;
    color: string;
    totalCents: number;
  }>;
}

export interface ChecklistItem {
  id: string;
  kind: "bill" | "card_statement";
  title: string;
  categoryName: string;
  categoryColor: string;
  paymentMethod: string;
  amountCents: number;
  paidAmountCents: number | null;
  dueDate: string;
  status: "paid" | "pending" | "overdue" | "due_today";
  paidAt: string | null;
  cardId?: string;
  transactionId?: string;
  recurringRuleId?: string | null;
  responsibleTagName?: string | null;
}

export interface CarryOverBreakdown {
  enabled: boolean;
  startMonth: string | null;
  previousAccumulatedCents: number;
  usedFromAccumulatedCents: number;
  effectiveIncomeCents: number;
  finalAccumulatedCents: number;
  uncoveredDeficitCents: number;
}

export interface MonthlyOverviewResult {
  referenceMonth: string;
  kpis: {
    realIncomeCents: number;
    nonCardExpensesCents: number;
    activeCardsNetCents: number;
    freeBalanceCents: number;
  };
  carryOver: CarryOverBreakdown;
  emergencyFund: {
    targetAmountCents: number;
    suggestedMonthlyCents: number;
    initialBalanceCents: number;
    investmentLabel: string;
    autoCreateBill: boolean;
    totalAccumulatedCents: number;
    percentOfGoal: number;
    essentialMonthlyCostCents: number;
    monthsCovered: number;
    contributedThisMonthCents: number;
    pendingThisMonthCents: number;
    monthStatus: "done" | "pending" | "not_started";
  };
  stabilizationVault: {
    pausedCardsCount: number;
    totalPausedDebtCents: number;
    activeAgreementsCount: number;
  };
  categoryDistribution: Array<{
    categoryId: string | null;
    name: string;
    color: string;
    totalCents: number;
    percentage: number;
  }>;
  categoryBudgets: Array<{
    categoryId: string;
    name: string;
    color: string;
    isEssential: boolean;
    budgetCents: number;
    spentCents: number;
    percent: number;
    alertLevel: "ok" | "warning" | "exceeded";
  }>;
  recentTransactions: Array<{
    id: string;
    description: string;
    type: string;
    amountCents: number;
    date: string;
    dueDate: string | null;
    referenceMonth: string;
    paymentMethod: string;
    status: string;
    computedStatus: "paid" | "pending" | "overdue" | "due_today";
    categoryId: string | null;
    categoryName: string;
    categoryColor: string;
    cardId: string | null;
    cardNickname: string | null;
    responsibleTagId: string | null;
    responsibleTagName: string | null;
    installmentNumber: number | null;
    installmentTotal: number | null;
    recurringRuleId: string | null;
    thirdPartyPerson: string | null;
    deductFromCardId: string | null;
    isInternalTransfer: boolean;
    notes: string;
  }>;
  activeCardsSummary: CardMonthlySummary[];
  pausedCards: CardMonthlySummary[];
  checklist: {
    items: ChecklistItem[];
    totalCount: number;
    paidCount: number;
    progressPercent: number;
    totalAmountCents: number;
    paidTotalCents: number;
  };
  thirdPartySummary: {
    totalReceivableCents: number;
    totalPayableCents: number;
    netThirdPartyCents: number;
    pendingReceivableCents: number;
    pendingPayableCents: number;
  };
}

export function computeDisplayStatus(
  rawStatus: string,
  dueDate: string | null | undefined
): "paid" | "pending" | "overdue" | "due_today" {
  if (rawStatus === "paid") return "paid";
  if (!dueDate) return "pending";
  const today = todayYYYYMMDD();
  if (dueDate < today) return "overdue";
  if (dueDate === today) return "due_today";
  return "pending";
}

/**
 * Garante que contas recorrentes ativas para o mes consultado estejam
 * materializadas como lancamentos reais (fonte unica de verdade).
 */
export async function ensureRecurringMaterializedForMonth(
  workspaceId: string,
  referenceMonth: string,
  userId?: string | null
) {
  await withWorkspaceRLS(workspaceId, async (tx) => {
    const rules = await tx
      .select()
      .from(recurringRules)
      .where(and(eq(recurringRules.workspaceId, workspaceId), eq(recurringRules.active, true)));

    if (rules.length === 0) return;

    const existing = await tx
      .select({ recurringRuleId: transactions.recurringRuleId })
      .from(transactions)
      .where(
        and(
          eq(transactions.workspaceId, workspaceId),
          eq(transactions.referenceMonth, referenceMonth)
        )
      );

    const existingRuleIds = new Set(
      existing.map((e) => e.recurringRuleId).filter((v): v is string => Boolean(v))
    );

    const toInsert = [];
    for (const rule of rules) {
      if (compareMonths(referenceMonth, rule.startMonth) < 0) continue;
      if (rule.endMonth && compareMonths(referenceMonth, rule.endMonth) > 0) continue;
      if (existingRuleIds.has(rule.id)) continue;

      const dueDate = buildDueDateForMonth(referenceMonth, rule.defaultDueDay);
      toInsert.push({
        workspaceId,
        createdBy: userId ?? null,
        responsibleTagId: rule.responsibleTagId,
        type: rule.type,
        categoryId: rule.categoryId,
        recurringRuleId: rule.id,
        description: rule.title,
        amountCents: rule.defaultAmountCents,
        date: dueDate,
        referenceMonth,
        dueDate,
        paymentMethod: rule.paymentMethod,
        status: "pending",
        isInternalTransfer: false,
        dataSource: "manual",
      });
    }

    if (toInsert.length > 0) {
      await tx.insert(transactions).values(toInsert);
    }
  });
}

function computeMonthCoreNumbers(params: {
  month: string;
  monthTxs: Array<typeof transactions.$inferSelect>;
  allCards: Array<typeof cards.$inferSelect>;
  monthAdjustments: Array<typeof cardStatementAdjustments.$inferSelect>;
  categoryMap: Map<string, typeof categories.$inferSelect>;
}) {
  const { month, monthTxs, allCards, monthAdjustments, categoryMap } = params;
  const activeCardIds = new Set(
    allCards.filter((c) => c.status === "active").map((c) => c.id)
  );
  const adjByCard = new Map(monthAdjustments.map((a) => [a.cardId, a]));

  let realIncomeCents = 0;
  let nonCardExpensesCents = 0;

  for (const tx of monthTxs) {
    if (tx.isInternalTransfer) continue;
    if (tx.type === "income") {
      realIncomeCents += tx.amountCents;
    } else if (tx.type === "expense" && !tx.cardId && tx.paymentMethod !== "credit_card") {
      nonCardExpensesCents += tx.amountCents;
    }
  }

  const cardSummaries: CardMonthlySummary[] = allCards.map((card) => {
    const cardPurchases = monthTxs.filter(
      (t) =>
        !t.isInternalTransfer &&
        t.cardId === card.id &&
        (t.type === "expense" || t.type === "third_party_receivable")
    );
    const purchasesSum = cardPurchases.reduce((acc, t) => acc + t.amountCents, 0);

    // Abatimentos vinculados por terceiros para este cartao no mes
    const thirdPartyDeductionCents = monthTxs
      .filter(
        (t) =>
          !t.isInternalTransfer &&
          t.deductFromCardId === card.id &&
          (t.type === "third_party_receivable" || t.type === "third_party_payable")
      )
      .reduce((acc, t) => acc + t.amountCents, 0);

    const adj = adjByCard.get(card.id);
    const manualOverrideCents =
      adj?.manualAmountCents !== null && adj?.manualAmountCents !== undefined
        ? adj.manualAmountCents
        : null;

    const grossCents = manualOverrideCents !== null ? manualOverrideCents : purchasesSum;
    const netCents = Math.max(0, grossCents - thirdPartyDeductionCents);

    const catTotals = new Map<
      string,
      { categoryId: string | null; categoryName: string; color: string; totalCents: number }
    >();
    for (const p of cardPurchases) {
      const cat = p.categoryId ? categoryMap.get(p.categoryId) : undefined;
      const key = p.categoryId ?? "uncategorized";
      const current = catTotals.get(key) ?? {
        categoryId: p.categoryId ?? null,
        categoryName:
          p.type === "third_party_receivable"
            ? "Compras para Terceiros"
            : cat?.name ?? "Sem categoria",
        color: p.type === "third_party_receivable" ? "#0ea5e9" : cat?.color ?? "#64748b",
        totalCents: 0,
      };
      current.totalCents += p.amountCents;
      catTotals.set(key, current);
    }

    const dueDate = adj?.dueDateOverride || buildDueDateForMonth(month, card.dueDay);

    return {
      cardId: card.id,
      nickname: card.nickname,
      holderName: card.holderName,
      color: card.color,
      brand: card.brand,
      creditLimitCents: card.creditLimitCents,
      closingDay: card.closingDay,
      dueDay: card.dueDay,
      status: card.status === "paused" ? "paused" : "active",
      pausedDebtCents: card.pausedDebtCents,
      grossCents,
      thirdPartyDeductionCents,
      netCents,
      manualOverrideCents,
      purchaseCount: cardPurchases.length,
      statementStatus: adj?.status === "paid" ? "paid" : "pending",
      paidAmountCents: adj?.paidAmountCents ?? null,
      paidAt: adj?.paidAt ? adj.paidAt.toISOString() : null,
      dueDate,
      categoryBreakdown: Array.from(catTotals.values()).sort(
        (a, b) => b.totalCents - a.totalCents
      ),
    };
  });

  const activeCardsSummary = cardSummaries.filter((c) => activeCardIds.has(c.cardId));
  const pausedCards = cardSummaries.filter((c) => !activeCardIds.has(c.cardId));
  const activeCardsNetCents = activeCardsSummary.reduce((acc, c) => acc + c.netCents, 0);
  const freeBalanceCents = realIncomeCents - nonCardExpensesCents - activeCardsNetCents;

  return {
    realIncomeCents,
    nonCardExpensesCents,
    activeCardsNetCents,
    freeBalanceCents,
    activeCardsSummary,
    pausedCards,
  };
}

export async function getMonthlyOverview(params: {
  workspaceId: string;
  referenceMonth: string;
  carryOverEnabled: boolean;
  carryOverStartMonth: string | null;
  userId?: string | null;
}): Promise<MonthlyOverviewResult> {
  const { workspaceId, referenceMonth, carryOverEnabled, carryOverStartMonth, userId } = params;

  await ensureRecurringMaterializedForMonth(workspaceId, referenceMonth, userId);

  return await withWorkspaceRLS(workspaceId, async (tx) => {
    const [
      allCategories,
      allTags,
      allCards,
      allTransactions,
      allAdjustments,
      efConfigRows,
      efEntries,
      agreements,
    ] = await Promise.all([
      tx
        .select()
        .from(categories)
        .where(eq(categories.workspaceId, workspaceId))
        .orderBy(asc(categories.sortOrder), asc(categories.name)),
      tx
        .select()
        .from(responsibilityTags)
        .where(eq(responsibilityTags.workspaceId, workspaceId)),
      tx
        .select()
        .from(cards)
        .where(eq(cards.workspaceId, workspaceId))
        .orderBy(asc(cards.nickname)),
      tx
        .select()
        .from(transactions)
        .where(eq(transactions.workspaceId, workspaceId))
        .orderBy(desc(transactions.date), desc(transactions.createdAt)),
      tx
        .select()
        .from(cardStatementAdjustments)
        .where(eq(cardStatementAdjustments.workspaceId, workspaceId)),
      tx
        .select()
        .from(emergencyFundConfigs)
        .where(eq(emergencyFundConfigs.workspaceId, workspaceId))
        .limit(1),
      tx
        .select()
        .from(emergencyFundEntries)
        .where(eq(emergencyFundEntries.workspaceId, workspaceId))
        .orderBy(desc(emergencyFundEntries.date)),
      tx
        .select()
        .from(debtAgreements)
        .where(
          and(eq(debtAgreements.workspaceId, workspaceId), eq(debtAgreements.status, "active"))
        ),
    ]);

    const categoryMap = new Map(allCategories.map((c) => [c.id, c]));
    const tagMap = new Map(allTags.map((t) => [t.id, t]));
    const cardMap = new Map(allCards.map((c) => [c.id, c]));

    const monthTxs = allTransactions.filter((t) => t.referenceMonth === referenceMonth);
    const monthAdj = allAdjustments.filter((a) => a.referenceMonth === referenceMonth);

    const core = computeMonthCoreNumbers({
      month: referenceMonth,
      monthTxs,
      allCards,
      monthAdjustments: monthAdj,
      categoryMap,
    });

    // Calculo do Modo Saldo Livre Acumulado (Carry-over)
    let carryOver: CarryOverBreakdown = {
      enabled: carryOverEnabled,
      startMonth: carryOverStartMonth,
      previousAccumulatedCents: 0,
      usedFromAccumulatedCents: 0,
      effectiveIncomeCents: core.realIncomeCents,
      finalAccumulatedCents: Math.max(0, core.freeBalanceCents),
      uncoveredDeficitCents: core.freeBalanceCents < 0 ? -core.freeBalanceCents : 0,
    };

    if (
      carryOverEnabled &&
      carryOverStartMonth &&
      compareMonths(referenceMonth, carryOverStartMonth) >= 0
    ) {
      const span = monthsRange(carryOverStartMonth, referenceMonth);
      let runningAccumulated = 0;

      for (const m of span) {
        const mCore =
          m === referenceMonth
            ? core
            : computeMonthCoreNumbers({
                month: m,
                monthTxs: allTransactions.filter((t) => t.referenceMonth === m),
                allCards,
                monthAdjustments: allAdjustments.filter((a) => a.referenceMonth === m),
                categoryMap,
              });

        const prev = runningAccumulated;
        let used = 0;
        let uncovered = 0;
        let nextAccum = 0;

        if (mCore.freeBalanceCents >= 0) {
          nextAccum = prev + mCore.freeBalanceCents;
        } else {
          const deficit = -mCore.freeBalanceCents;
          used = Math.min(prev, deficit);
          uncovered = Math.max(0, deficit - used);
          nextAccum = Math.max(0, prev - deficit);
        }

        if (m === referenceMonth) {
          carryOver = {
            enabled: true,
            startMonth: carryOverStartMonth,
            previousAccumulatedCents: prev,
            usedFromAccumulatedCents: used,
            effectiveIncomeCents: mCore.realIncomeCents + used,
            finalAccumulatedCents: nextAccum,
            uncoveredDeficitCents: uncovered,
          };
        }

        runningAccumulated = nextAccum;
      }
    }

    // Distribuicao por categoria (despesas proprias do mes: fora de cartao + cartoes ativos)
    const activeCardIds = new Set(core.activeCardsSummary.map((c) => c.cardId));
    const catSpentMap = new Map<string, number>();

    for (const t of monthTxs) {
      if (t.isInternalTransfer) continue;
      if (t.type !== "expense") continue;
      if (t.cardId && !activeCardIds.has(t.cardId)) continue; // ignora cartoes pausados
      const key = t.categoryId ?? "uncategorized";
      catSpentMap.set(key, (catSpentMap.get(key) ?? 0) + t.amountCents);
    }

    const totalCategorizedExpenses = Array.from(catSpentMap.values()).reduce((a, b) => a + b, 0);
    const categoryDistribution = Array.from(catSpentMap.entries())
      .map(([key, totalCents]) => {
        const cat = key !== "uncategorized" ? categoryMap.get(key) : undefined;
        return {
          categoryId: cat?.id ?? null,
          name: cat?.name ?? "Sem categoria",
          color: cat?.color ?? "#64748b",
          totalCents,
          percentage:
            totalCategorizedExpenses > 0
              ? Math.round((totalCents / totalCategorizedExpenses) * 1000) / 10
              : 0,
        };
      })
      .sort((a, b) => b.totalCents - a.totalCents);

    // Tetos mensais de gastos por categoria
    const categoryBudgets = allCategories
      .filter((c) => c.type === "expense" && c.monthlyBudgetCents && c.monthlyBudgetCents > 0)
      .map((c) => {
        const spentCents = catSpentMap.get(c.id) ?? 0;
        const budgetCents = c.monthlyBudgetCents ?? 0;
        const percent = budgetCents > 0 ? Math.round((spentCents / budgetCents) * 1000) / 10 : 0;
        const alertLevel: "ok" | "warning" | "exceeded" =
          percent >= 100 ? "exceeded" : percent >= 80 ? "warning" : "ok";
        return {
          categoryId: c.id,
          name: c.name,
          color: c.color,
          isEssential: c.isEssential,
          budgetCents,
          spentCents,
          percent,
          alertLevel,
        };
      })
      .sort((a, b) => b.percent - a.percent);

    // Reserva de Emergencia ("Pague-se Primeiro")
    const efCfg = efConfigRows[0] ?? {
      targetAmountCents: 1500000,
      suggestedMonthlyCents: 50000,
      initialBalanceCents: 0,
      investmentLabel: "CDB 100% CDI / Tesouro Selic",
      autoCreateBill: false,
    };

    const confirmedDeposits = efEntries
      .filter((e) => e.type === "deposit" && e.status === "confirmed")
      .reduce((acc, e) => acc + e.amountCents, 0);
    const confirmedWithdrawals = efEntries
      .filter((e) => e.type === "withdrawal" && e.status === "confirmed")
      .reduce((acc, e) => acc + e.amountCents, 0);
    const totalAccumulatedCents = Math.max(
      0,
      efCfg.initialBalanceCents + confirmedDeposits - confirmedWithdrawals
    );

    const contributedThisMonthCents = efEntries
      .filter(
        (e) =>
          e.referenceMonth === referenceMonth &&
          e.type === "deposit" &&
          e.status === "confirmed"
      )
      .reduce((acc, e) => acc + e.amountCents, 0);

    const pendingThisMonthCents = efEntries
      .filter(
        (e) =>
          e.referenceMonth === referenceMonth &&
          e.type === "deposit" &&
          e.status === "pending"
      )
      .reduce((acc, e) => acc + e.amountCents, 0);

    const essentialCategoryIds = new Set(
      allCategories.filter((c) => c.isEssential).map((c) => c.id)
    );
    let essentialMonthlyCostCents = monthTxs
      .filter(
        (t) =>
          !t.isInternalTransfer &&
          t.type === "expense" &&
          t.categoryId &&
          essentialCategoryIds.has(t.categoryId) &&
          (!t.cardId || activeCardIds.has(t.cardId))
      )
      .reduce((acc, t) => acc + t.amountCents, 0);

    // Se o mes ainda nao tem gastos essenciais lancados, estima pelos tetos essenciais
    if (essentialMonthlyCostCents === 0) {
      essentialMonthlyCostCents = allCategories
        .filter((c) => c.isEssential && c.monthlyBudgetCents)
        .reduce((acc, c) => acc + (c.monthlyBudgetCents ?? 0), 0);
    }

    const percentOfGoal =
      efCfg.targetAmountCents > 0
        ? Math.min(100, Math.round((totalAccumulatedCents / efCfg.targetAmountCents) * 1000) / 10)
        : 0;

    const monthsCovered =
      essentialMonthlyCostCents > 0
        ? Math.round((totalAccumulatedCents / essentialMonthlyCostCents) * 10) / 10
        : 0;

    const monthStatus: "done" | "pending" | "not_started" =
      contributedThisMonthCents >= efCfg.suggestedMonthlyCents && efCfg.suggestedMonthlyCents > 0
        ? "done"
        : contributedThisMonthCents > 0 || pendingThisMonthCents > 0
        ? "pending"
        : "not_started";

    // Cofre de Regularizacao Futura (Modo Estabilizacao)
    const totalPausedDebtCents = core.pausedCards.reduce((acc, c) => acc + c.pausedDebtCents, 0);

    // Checklist de Contas & Pagamentos do Mes (Fonte unica de verdade)
    const checklistItems: ChecklistItem[] = [];

    // (1) Despesas fora de cartao
    for (const t of monthTxs) {
      if (t.isInternalTransfer) continue;
      if (t.type !== "expense" || t.cardId || t.paymentMethod === "credit_card") continue;
      const cat = t.categoryId ? categoryMap.get(t.categoryId) : undefined;
      const tag = t.responsibleTagId ? tagMap.get(t.responsibleTagId) : undefined;
      const dueDate = t.dueDate || t.date;
      checklistItems.push({
        id: `tx:${t.id}`,
        kind: "bill",
        title: t.description,
        categoryName: cat?.name ?? "Despesa",
        categoryColor: cat?.color ?? "#64748b",
        paymentMethod: t.paymentMethod,
        amountCents: t.amountCents,
        paidAmountCents: t.paidAmountCents,
        dueDate,
        status: computeDisplayStatus(t.status, dueDate),
        paidAt: t.paidAt ? t.paidAt.toISOString() : null,
        transactionId: t.id,
        recurringRuleId: t.recurringRuleId,
        responsibleTagName: tag?.name ?? null,
      });
    }

    // (2) Faturas consolidadas liquidas dos cartoes ATIVOS com movimentacao > 0
    for (const c of core.activeCardsSummary) {
      if (c.netCents <= 0 && c.grossCents <= 0) continue;
      checklistItems.push({
        id: `card:${c.cardId}:${referenceMonth}`,
        kind: "card_statement",
        title: `Fatura ${c.nickname}`,
        categoryName: "Cartão de Crédito",
        categoryColor: c.color,
        paymentMethod: "credit_card",
        amountCents: c.netCents,
        paidAmountCents: c.paidAmountCents,
        dueDate: c.dueDate,
        status: computeDisplayStatus(c.statementStatus, c.dueDate),
        paidAt: c.paidAt,
        cardId: c.cardId,
      });
    }

    checklistItems.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const paidItems = checklistItems.filter((i) => i.status === "paid");
    const totalCount = checklistItems.length;
    const paidCount = paidItems.length;
    const progressPercent = totalCount > 0 ? Math.round((paidCount / totalCount) * 100) : 0;

    // Resumo de Terceiros & Emprestimos (Aba 6 - isolado)
    const thirdPartyMonthTxs = monthTxs.filter(
      (t) => t.type === "third_party_receivable" || t.type === "third_party_payable"
    );
    const totalReceivableCents = thirdPartyMonthTxs
      .filter((t) => t.type === "third_party_receivable")
      .reduce((acc, t) => acc + t.amountCents, 0);
    const totalPayableCents = thirdPartyMonthTxs
      .filter((t) => t.type === "third_party_payable")
      .reduce((acc, t) => acc + t.amountCents, 0);
    const pendingReceivableCents = thirdPartyMonthTxs
      .filter((t) => t.type === "third_party_receivable" && t.status !== "paid")
      .reduce((acc, t) => acc + t.amountCents, 0);
    const pendingPayableCents = thirdPartyMonthTxs
      .filter((t) => t.type === "third_party_payable" && t.status !== "paid")
      .reduce((acc, t) => acc + t.amountCents, 0);

    // Lista de lancamentos do mes enriquecida
    const enrichedTxs = monthTxs.map((t) => {
      const cat = t.categoryId ? categoryMap.get(t.categoryId) : undefined;
      const card = t.cardId ? cardMap.get(t.cardId) : undefined;
      const tag = t.responsibleTagId ? tagMap.get(t.responsibleTagId) : undefined;
      return {
        id: t.id,
        description: t.description,
        type: t.type,
        amountCents: t.amountCents,
        date: t.date,
        dueDate: t.dueDate,
        referenceMonth: t.referenceMonth,
        paymentMethod: t.paymentMethod,
        status: t.status,
        computedStatus: computeDisplayStatus(t.status, t.dueDate || t.date),
        categoryId: t.categoryId,
        categoryName: cat?.name ?? (t.type.startsWith("third_party") ? "Terceiros" : "Sem categoria"),
        categoryColor: cat?.color ?? "#64748b",
        cardId: t.cardId,
        cardNickname: card?.nickname ?? null,
        responsibleTagId: t.responsibleTagId,
        responsibleTagName: tag?.name ?? null,
        installmentNumber: t.installmentNumber,
        installmentTotal: t.installmentTotal,
        recurringRuleId: t.recurringRuleId,
        thirdPartyPerson: t.thirdPartyPerson,
        deductFromCardId: t.deductFromCardId,
        isInternalTransfer: t.isInternalTransfer,
        notes: decryptSensitive(t.notesEnc),
      };
    });

    return {
      referenceMonth,
      kpis: {
        realIncomeCents: core.realIncomeCents,
        nonCardExpensesCents: core.nonCardExpensesCents,
        activeCardsNetCents: core.activeCardsNetCents,
        freeBalanceCents: core.freeBalanceCents,
      },
      carryOver,
      emergencyFund: {
        targetAmountCents: efCfg.targetAmountCents,
        suggestedMonthlyCents: efCfg.suggestedMonthlyCents,
        initialBalanceCents: efCfg.initialBalanceCents,
        investmentLabel: efCfg.investmentLabel,
        autoCreateBill: efCfg.autoCreateBill,
        totalAccumulatedCents,
        percentOfGoal,
        essentialMonthlyCostCents,
        monthsCovered,
        contributedThisMonthCents,
        pendingThisMonthCents,
        monthStatus,
      },
      stabilizationVault: {
        pausedCardsCount: core.pausedCards.length,
        totalPausedDebtCents,
        activeAgreementsCount: agreements.length,
      },
      categoryDistribution,
      categoryBudgets,
      recentTransactions: enrichedTxs,
      activeCardsSummary: core.activeCardsSummary,
      pausedCards: core.pausedCards,
      checklist: {
        items: checklistItems,
        totalCount,
        paidCount,
        progressPercent,
        totalAmountCents: checklistItems.reduce((a, b) => a + b.amountCents, 0),
        paidTotalCents: paidItems.reduce((a, b) => a + (b.paidAmountCents ?? b.amountCents), 0),
      },
      thirdPartySummary: {
        totalReceivableCents,
        totalPayableCents,
        netThirdPartyCents: totalReceivableCents - totalPayableCents,
        pendingReceivableCents,
        pendingPayableCents,
      },
    };
  });
}

/**
 * Projecao mes a mes de faturas de todos os cartoes ativos (Aba 5).
 */
export async function getCardsProjectionTable(
  workspaceId: string,
  startMonth: string,
  monthsCount = 6
) {
  const months = Array.from({ length: monthsCount }, (_, i) => addMonths(startMonth, i));

  return await withWorkspaceRLS(workspaceId, async (tx) => {
    const [activeCards, allTxs, allAdj] = await Promise.all([
      tx
        .select()
        .from(cards)
        .where(and(eq(cards.workspaceId, workspaceId), eq(cards.status, "active")))
        .orderBy(asc(cards.nickname)),
      tx.select().from(transactions).where(eq(transactions.workspaceId, workspaceId)),
      tx
        .select()
        .from(cardStatementAdjustments)
        .where(eq(cardStatementAdjustments.workspaceId, workspaceId)),
    ]);

    const rows = activeCards.map((card) => {
      const cells = months.map((m) => {
        const adj = allAdj.find((a) => a.cardId === card.id && a.referenceMonth === m);
        const purchasesSum = allTxs
          .filter(
            (t) =>
              !t.isInternalTransfer &&
              t.cardId === card.id &&
              t.referenceMonth === m &&
              (t.type === "expense" || t.type === "third_party_receivable")
          )
          .reduce((acc, t) => acc + t.amountCents, 0);
        const deductions = allTxs
          .filter(
            (t) =>
              !t.isInternalTransfer &&
              t.deductFromCardId === card.id &&
              t.referenceMonth === m
          )
          .reduce((acc, t) => acc + t.amountCents, 0);

        const gross = adj?.manualAmountCents ?? purchasesSum;
        const net = Math.max(0, gross - deductions);

        return {
          month: m,
          grossCents: gross,
          netCents: net,
          hasManualOverride: adj?.manualAmountCents !== null && adj?.manualAmountCents !== undefined,
          status: adj?.status === "paid" ? "paid" : "pending",
        };
      });

      return {
        cardId: card.id,
        nickname: card.nickname,
        color: card.color,
        creditLimitCents: card.creditLimitCents,
        cells,
      };
    });

    const totalsByMonth = months.map((m, idx) => ({
      month: m,
      totalCents: rows.reduce((acc, r) => acc + r.cells[idx].netCents, 0),
    }));

    return { months, rows, totalsByMonth };
  });
}
