import { NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import {
  withWorkspaceRLS,
  cards,
  cardStatementAdjustments,
  debtAgreements,
} from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { assertWritableSubscription, checkFeatureAccess, PLANS } from "@/lib/billing/plans";
import { getCardsProjectionTable } from "@/lib/finance/metrics";
import { addMonths, getCurrentMonthYYYYMM } from "@/lib/utils";

export async function GET(request: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const startMonth =
    searchParams.get("month") && /^\d{4}-\d{2}$/.test(searchParams.get("month")!)
      ? searchParams.get("month")!
      : getCurrentMonthYYYYMM();
  const monthsCount = Math.min(12, Math.max(3, Number(searchParams.get("months") || 6)));

  const [projection, agreements] = await Promise.all([
    getCardsProjectionTable(auth.workspace.id, startMonth, monthsCount),
    withWorkspaceRLS(auth.workspace.id, async (tx) =>
      tx
        .select()
        .from(debtAgreements)
        .where(eq(debtAgreements.workspaceId, auth.workspace.id))
        .orderBy(desc(debtAgreements.createdAt))
    ),
  ]);

  return NextResponse.json({ projection, agreements });
}

// ZERO escopo PCI-DSS: nunca aceita numero completo do cartao nem CVV
const createCardSchema = z.object({
  nickname: z.string().trim().min(1, "Informe o apelido do cartão.").max(50),
  holderName: z.string().trim().min(1, "Informe o titular.").max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0f766e"),
  brand: z.string().trim().min(1).max(24).default("Mastercard"),
  creditLimitCents: z.number().int().min(0).max(500_000_000).default(0),
  closingDay: z.number().int().min(1).max(31).default(10),
  dueDay: z.number().int().min(1).max(31).default(17),
  status: z.enum(["active", "paused"]).default("active"),
  pausedDebtCents: z.number().int().min(0).max(500_000_000).default(0),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const parsed = createCardSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados do cartão inválidos." },
      { status: 400 }
    );
  }

  if (parsed.data.status === "paused") {
    const gate = checkFeatureAccess(auth, "stabilizationVault");
    if (!gate.allowed) {
      return NextResponse.json(
        { error: gate.reason, requiredPlan: gate.requiredPlan },
        { status: 403 }
      );
    }
  }

  const maxCards = auth.user.isSuperAdmin ? 999 : PLANS[auth.subscription.plan].maxCards;
  const created = await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const existing = await tx
      .select({ id: cards.id })
      .from(cards)
      .where(eq(cards.workspaceId, auth.workspace.id));

    if (existing.length >= maxCards) {
      return null;
    }

    const [row] = await tx
      .insert(cards)
      .values({
        workspaceId: auth.workspace.id,
        ...parsed.data,
      })
      .returning();

    return row;
  });

  if (!created) {
    return NextResponse.json(
      {
        error: `Seu plano atual permite até ${maxCards} cartões. Faça upgrade para cartões ilimitados.`,
        requiredPlan: "essential",
      },
      { status: 403 }
    );
  }

  return NextResponse.json({ ok: true, card: created }, { status: 201 });
}

const patchCardSchema = z.object({
  action: z
    .enum(["update_card", "adjust_statement", "pay_statement", "update_due_date"])
    .default("update_card"),
  cardId: z.string().uuid(),
  // update_card
  nickname: z.string().trim().min(1).max(50).optional(),
  holderName: z.string().trim().min(1).max(60).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  brand: z.string().trim().min(1).max(24).optional(),
  creditLimitCents: z.number().int().min(0).optional(),
  closingDay: z.number().int().min(1).max(31).optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  status: z.enum(["active", "paused"]).optional(),
  pausedDebtCents: z.number().int().min(0).optional(),
  // adjust_statement (mes unico, repetir N meses, ou grade rapida de varios meses)
  referenceMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  manualAmountCents: z.number().int().min(0).nullable().optional(),
  repeatMonths: z.number().int().min(1).max(24).optional(),
  monthGrid: z
    .array(
      z.object({
        month: z.string().regex(/^\d{4}-\d{2}$/),
        manualAmountCents: z.number().int().min(0).nullable(),
      })
    )
    .optional(),
  // pay_statement
  statementStatus: z.enum(["pending", "paid"]).optional(),
  paidAmountCents: z.number().int().min(0).nullable().optional(),
  paidAt: z.string().nullable().optional(),
  dueDateOverride: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export async function PATCH(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const parsed = patchCardSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;

  await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    if (d.action === "update_card") {
      const update: Partial<typeof cards.$inferInsert> = {};
      if (d.nickname !== undefined) update.nickname = d.nickname;
      if (d.holderName !== undefined) update.holderName = d.holderName;
      if (d.color !== undefined) update.color = d.color;
      if (d.brand !== undefined) update.brand = d.brand;
      if (d.creditLimitCents !== undefined) update.creditLimitCents = d.creditLimitCents;
      if (d.closingDay !== undefined) update.closingDay = d.closingDay;
      if (d.dueDay !== undefined) update.dueDay = d.dueDay;
      if (d.status !== undefined) update.status = d.status;
      if (d.pausedDebtCents !== undefined) update.pausedDebtCents = d.pausedDebtCents;

      await tx
        .update(cards)
        .set(update)
        .where(and(eq(cards.id, d.cardId), eq(cards.workspaceId, auth.workspace.id)));
      return;
    }

    const upsertAdjustment = async (
      month: string,
      values: Partial<typeof cardStatementAdjustments.$inferInsert>
    ) => {
      const [existing] = await tx
        .select()
        .from(cardStatementAdjustments)
        .where(
          and(
            eq(cardStatementAdjustments.workspaceId, auth.workspace.id),
            eq(cardStatementAdjustments.cardId, d.cardId),
            eq(cardStatementAdjustments.referenceMonth, month)
          )
        )
        .limit(1);

      if (existing) {
        await tx
          .update(cardStatementAdjustments)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(cardStatementAdjustments.id, existing.id));
      } else {
        await tx.insert(cardStatementAdjustments).values({
          workspaceId: auth.workspace.id,
          cardId: d.cardId,
          referenceMonth: month,
          ...values,
        });
      }
    };

    if (d.action === "adjust_statement") {
      if (d.monthGrid && d.monthGrid.length > 0) {
        for (const entry of d.monthGrid) {
          await upsertAdjustment(entry.month, {
            manualAmountCents: entry.manualAmountCents,
          });
        }
      } else if (d.referenceMonth) {
        const count = d.repeatMonths ?? 1;
        for (let i = 0; i < count; i++) {
          const m = addMonths(d.referenceMonth, i);
          await upsertAdjustment(m, {
            manualAmountCents: d.manualAmountCents ?? null,
          });
        }
      }
      return;
    }

    if (d.action === "pay_statement" && d.referenceMonth) {
      const status = d.statementStatus ?? "paid";
      await upsertAdjustment(d.referenceMonth, {
        status,
        paidAmountCents: status === "paid" ? d.paidAmountCents ?? null : null,
        paidAt: status === "paid" ? (d.paidAt ? new Date(d.paidAt) : new Date()) : null,
      });
      return;
    }

    if (d.action === "update_due_date" && d.referenceMonth) {
      await upsertAdjustment(d.referenceMonth, {
        dueDateOverride: d.dueDateOverride ?? null,
      });
    }
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const schema = z.object({ cardId: z.string().uuid() });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Cartão inválido." }, { status: 400 });

  await withWorkspaceRLS(auth.workspace.id, async (tx) =>
    tx
      .delete(cards)
      .where(and(eq(cards.id, parsed.data.cardId), eq(cards.workspaceId, auth.workspace.id)))
  );

  return NextResponse.json({ ok: true });
}
