import { NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { and, eq, gte } from "drizzle-orm";
import { withWorkspaceRLS, transactions, recurringRules } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { assertWritableSubscription } from "@/lib/billing/plans";
import { encryptSensitive } from "@/lib/security/crypto";
import { buildInstallmentSchedule } from "@/lib/finance/installments";

const createTxSchema = z.object({
  description: z.string().trim().min(1, "Informe a descrição.").max(140),
  type: z.enum(["expense", "income", "third_party_receivable", "third_party_payable"]),
  amountCents: z.number().int().min(1, "Valor deve ser maior que zero.").max(1_000_000_000),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  referenceMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  paymentMethod: z
    .enum(["pix", "debit", "boleto", "cash", "transfer", "credit_card"])
    .default("pix"),
  categoryId: z.string().uuid().nullable().optional(),
  cardId: z.string().uuid().nullable().optional(),
  responsibleTagId: z.string().uuid().nullable().optional(),
  status: z.enum(["pending", "paid"]).default("pending"),
  installments: z.number().int().min(1).max(24).default(1),
  thirdPartyPerson: z.string().trim().max(80).nullable().optional(),
  deductFromCardId: z.string().uuid().nullable().optional(),
  isInternalTransfer: z.boolean().default(false),
  notes: z.string().max(500).optional(),
  makeRecurring: z.boolean().default(false),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const parsed = createTxSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados de lançamento inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const startMonth = d.referenceMonth || d.date.slice(0, 7);
  const dayOfMonth = Number(d.date.slice(8, 10)) || 10;
  const dueDay = d.dueDate ? Number(d.dueDate.slice(8, 10)) : dayOfMonth;
  const notesEnc = d.notes ? encryptSensitive(d.notes) : null;

  const created = await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    if (d.makeRecurring && d.installments === 1 && (d.type === "expense" || d.type === "income")) {
      const [rule] = await tx
        .insert(recurringRules)
        .values({
          workspaceId: auth.workspace.id,
          title: d.description,
          type: d.type,
          categoryId: d.categoryId ?? null,
          paymentMethod: d.paymentMethod === "credit_card" ? "pix" : d.paymentMethod,
          defaultAmountCents: d.amountCents,
          defaultDueDay: dueDay,
          responsibleTagId: d.responsibleTagId ?? null,
          startMonth,
          active: true,
        })
        .returning({ id: recurringRules.id });

      const [row] = await tx
        .insert(transactions)
        .values({
          workspaceId: auth.workspace.id,
          createdBy: auth.user.id,
          responsibleTagId: d.responsibleTagId ?? null,
          type: d.type,
          categoryId: d.categoryId ?? null,
          cardId: null,
          recurringRuleId: rule.id,
          description: d.description,
          notesEnc,
          amountCents: d.amountCents,
          date: d.date,
          referenceMonth: startMonth,
          dueDate: d.dueDate || d.date,
          paymentMethod: d.paymentMethod === "credit_card" ? "pix" : d.paymentMethod,
          status: d.status,
          paidAmountCents: d.status === "paid" ? d.amountCents : null,
          paidAt: d.status === "paid" ? new Date() : null,
          isInternalTransfer: d.isInternalTransfer,
          dataSource: "manual",
        })
        .returning({ id: transactions.id });

      return [row.id];
    }

    const groupId = d.installments > 1 ? crypto.randomUUID() : null;
    const schedule = buildInstallmentSchedule({
      baseDescription: d.description,
      totalAmountCents: d.amountCents,
      installmentsCount: d.installments,
      startMonth,
      dayOfMonth,
      dueDay,
    });

    const rows = await tx
      .insert(transactions)
      .values(
        schedule.map((item, idx) => ({
          workspaceId: auth.workspace.id,
          createdBy: auth.user.id,
          responsibleTagId: d.responsibleTagId ?? null,
          type: d.type,
          categoryId: d.categoryId ?? null,
          cardId: d.paymentMethod === "credit_card" ? d.cardId ?? null : null,
          description: item.description,
          notesEnc,
          amountCents: item.amountCents,
          date: idx === 0 ? d.date : item.date,
          referenceMonth: item.referenceMonth,
          dueDate: idx === 0 ? d.dueDate || d.date : item.dueDate,
          paymentMethod: d.paymentMethod,
          status: idx === 0 ? d.status : "pending",
          paidAmountCents: idx === 0 && d.status === "paid" ? item.amountCents : null,
          paidAt: idx === 0 && d.status === "paid" ? new Date() : null,
          installmentGroupId: groupId,
          installmentNumber: d.installments > 1 ? item.installmentNumber : null,
          installmentTotal: d.installments > 1 ? item.installmentTotal : null,
          thirdPartyPerson: d.thirdPartyPerson ?? null,
          deductFromCardId: d.deductFromCardId ?? null,
          isInternalTransfer: d.isInternalTransfer,
          dataSource: "manual",
        }))
      )
      .returning({ id: transactions.id });

    return rows.map((r) => r.id);
  });

  return NextResponse.json({ ok: true, ids: created }, { status: 201 });
}

const patchTxSchema = z.object({
  id: z.string().uuid(),
  scope: z.enum(["single", "from_here", "all"]).default("single"),
  description: z.string().trim().min(1).max(140).optional(),
  type: z.enum(["expense", "income", "third_party_receivable", "third_party_payable"]).optional(),
  amountCents: z.number().int().min(1).max(1_000_000_000).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  paymentMethod: z
    .enum(["pix", "debit", "boleto", "cash", "transfer", "credit_card"])
    .optional(),
  categoryId: z.string().uuid().nullable().optional(),
  cardId: z.string().uuid().nullable().optional(),
  responsibleTagId: z.string().uuid().nullable().optional(),
  status: z.enum(["pending", "paid"]).optional(),
  paidAmountCents: z.number().int().min(0).nullable().optional(),
  paidAt: z.string().nullable().optional(),
  thirdPartyPerson: z.string().trim().max(80).nullable().optional(),
  deductFromCardId: z.string().uuid().nullable().optional(),
  isInternalTransfer: z.boolean().optional(),
  notes: z.string().max(500).optional(),
});

export async function PATCH(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const parsed = patchTxSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;

  const ok = await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const [existing] = await tx
      .select()
      .from(transactions)
      .where(and(eq(transactions.id, d.id), eq(transactions.workspaceId, auth.workspace.id)))
      .limit(1);

    if (!existing) return false;

    const updateFields: Partial<typeof transactions.$inferInsert> = {};
    if (d.description !== undefined) updateFields.description = d.description;
    if (d.type !== undefined) updateFields.type = d.type;
    if (d.amountCents !== undefined) updateFields.amountCents = d.amountCents;
    if (d.date !== undefined) {
      updateFields.date = d.date;
      updateFields.referenceMonth = d.date.slice(0, 7);
    }
    if (d.dueDate !== undefined) updateFields.dueDate = d.dueDate;
    if (d.paymentMethod !== undefined) updateFields.paymentMethod = d.paymentMethod;
    if (d.categoryId !== undefined) updateFields.categoryId = d.categoryId;
    if (d.cardId !== undefined) updateFields.cardId = d.cardId;
    if (d.responsibleTagId !== undefined) updateFields.responsibleTagId = d.responsibleTagId;
    if (d.thirdPartyPerson !== undefined) updateFields.thirdPartyPerson = d.thirdPartyPerson;
    if (d.deductFromCardId !== undefined) updateFields.deductFromCardId = d.deductFromCardId;
    if (d.isInternalTransfer !== undefined) updateFields.isInternalTransfer = d.isInternalTransfer;
    if (d.notes !== undefined) updateFields.notesEnc = d.notes ? encryptSensitive(d.notes) : null;

    if (d.status !== undefined) {
      updateFields.status = d.status;
      if (d.status === "paid") {
        updateFields.paidAmountCents = d.paidAmountCents ?? d.amountCents ?? existing.amountCents;
        updateFields.paidAt = d.paidAt ? new Date(d.paidAt) : new Date();
      } else {
        updateFields.paidAmountCents = null;
        updateFields.paidAt = null;
      }
    }

    // Escopo de conta recorrente: single | from_here | all
    if (existing.recurringRuleId && d.scope !== "single") {
      const ruleUpdate: Partial<typeof recurringRules.$inferInsert> = {};
      if (d.description !== undefined) ruleUpdate.title = d.description;
      if (d.amountCents !== undefined) ruleUpdate.defaultAmountCents = d.amountCents;
      if (d.categoryId !== undefined) ruleUpdate.categoryId = d.categoryId;
      if (d.responsibleTagId !== undefined) ruleUpdate.responsibleTagId = d.responsibleTagId;
      if (d.paymentMethod && d.paymentMethod !== "credit_card") {
        ruleUpdate.paymentMethod = d.paymentMethod;
      }
      if (d.dueDate) {
        ruleUpdate.defaultDueDay = Number(d.dueDate.slice(8, 10)) || 10;
      }

      if (Object.keys(ruleUpdate).length > 0) {
        await tx
          .update(recurringRules)
          .set(ruleUpdate)
          .where(
            and(
              eq(recurringRules.id, existing.recurringRuleId),
              eq(recurringRules.workspaceId, auth.workspace.id)
            )
          );
      }

      const bulkUpdate: Partial<typeof transactions.$inferInsert> = {};
      if (d.description !== undefined) bulkUpdate.description = d.description;
      if (d.amountCents !== undefined) bulkUpdate.amountCents = d.amountCents;
      if (d.categoryId !== undefined) bulkUpdate.categoryId = d.categoryId;
      if (d.responsibleTagId !== undefined) bulkUpdate.responsibleTagId = d.responsibleTagId;
      if (d.paymentMethod !== undefined) bulkUpdate.paymentMethod = d.paymentMethod;

      if (d.scope === "from_here") {
        await tx
          .update(transactions)
          .set(bulkUpdate)
          .where(
            and(
              eq(transactions.workspaceId, auth.workspace.id),
              eq(transactions.recurringRuleId, existing.recurringRuleId),
              gte(transactions.referenceMonth, existing.referenceMonth)
            )
          );
      } else if (d.scope === "all") {
        await tx
          .update(transactions)
          .set(bulkUpdate)
          .where(
            and(
              eq(transactions.workspaceId, auth.workspace.id),
              eq(transactions.recurringRuleId, existing.recurringRuleId)
            )
          );
      }

      // Garante aplicacao de campos pontuais (como status/data) no proprio registro
      await tx
        .update(transactions)
        .set(updateFields)
        .where(and(eq(transactions.id, d.id), eq(transactions.workspaceId, auth.workspace.id)));
      return true;
    }

    await tx
      .update(transactions)
      .set(updateFields)
      .where(and(eq(transactions.id, d.id), eq(transactions.workspaceId, auth.workspace.id)));

    return true;
  });

  if (!ok) {
    return NextResponse.json({ error: "Lançamento não encontrado." }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const schema = z.object({
    id: z.string().uuid(),
    deleteInstallmentGroup: z.boolean().default(false),
  });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "ID inválido." }, { status: 400 });
  }

  await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const [existing] = await tx
      .select({ id: transactions.id, installmentGroupId: transactions.installmentGroupId })
      .from(transactions)
      .where(
        and(eq(transactions.id, parsed.data.id), eq(transactions.workspaceId, auth.workspace.id))
      )
      .limit(1);

    if (!existing) return;

    if (parsed.data.deleteInstallmentGroup && existing.installmentGroupId) {
      await tx
        .delete(transactions)
        .where(
          and(
            eq(transactions.workspaceId, auth.workspace.id),
            eq(transactions.installmentGroupId, existing.installmentGroupId)
          )
        );
    } else {
      await tx
        .delete(transactions)
        .where(
          and(eq(transactions.id, existing.id), eq(transactions.workspaceId, auth.workspace.id))
        );
    }
  });

  return NextResponse.json({ ok: true });
}
