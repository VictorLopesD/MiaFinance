import { NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { withWorkspaceRLS, debtAgreements, transactions, cards } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { assertWritableSubscription, checkFeatureAccess } from "@/lib/billing/plans";
import { buildInstallmentSchedule } from "@/lib/finance/installments";

const createAgreementSchema = z.object({
  cardId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(100),
  totalNegotiatedCents: z.number().int().min(100).max(500_000_000),
  installmentsCount: z.number().int().min(1).max(24),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/),
  dueDay: z.number().int().min(1).max(31).default(10),
  paymentMethod: z.enum(["boleto", "pix", "debit", "transfer"]).default("boleto"),
  reducePausedDebt: z.boolean().default(true),
});

/**
 * Gerador de Acordo Negociado parcelado para meses futuros
 * a partir de uma divida/cartao no Cofre de Estabilizacao.
 */
export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const gate = checkFeatureAccess(auth, "stabilizationVault");
  if (!gate.allowed) {
    return NextResponse.json({ error: gate.reason, requiredPlan: gate.requiredPlan }, { status: 403 });
  }

  const parsed = createAgreementSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados do acordo inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const schedule = buildInstallmentSchedule({
    baseDescription: `Acordo: ${d.title}`,
    totalAmountCents: d.totalNegotiatedCents,
    installmentsCount: d.installmentsCount,
    startMonth: d.startMonth,
    dayOfMonth: d.dueDay,
    dueDay: d.dueDay,
  });

  const groupId = crypto.randomUUID();

  const agreement = await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const [created] = await tx
      .insert(debtAgreements)
      .values({
        workspaceId: auth.workspace.id,
        cardId: d.cardId ?? null,
        title: d.title,
        totalNegotiatedCents: d.totalNegotiatedCents,
        installmentsCount: d.installmentsCount,
        startMonth: d.startMonth,
        dueDay: d.dueDay,
        status: "active",
      })
      .returning();

    await tx.insert(transactions).values(
      schedule.map((item) => ({
        workspaceId: auth.workspace.id,
        createdBy: auth.user.id,
        type: "expense",
        agreementId: created.id,
        description: item.description,
        amountCents: item.amountCents,
        date: item.date,
        referenceMonth: item.referenceMonth,
        dueDate: item.dueDate,
        paymentMethod: d.paymentMethod,
        status: "pending",
        installmentGroupId: groupId,
        installmentNumber: item.installmentNumber,
        installmentTotal: item.installmentTotal,
        isInternalTransfer: false,
        dataSource: "manual",
      }))
    );

    if (d.cardId && d.reducePausedDebt) {
      await tx
        .update(cards)
        .set({ pausedDebtCents: 0 })
        .where(and(eq(cards.id, d.cardId), eq(cards.workspaceId, auth.workspace.id)));
    }

    return created;
  });

  return NextResponse.json({ ok: true, agreement }, { status: 201 });
}
