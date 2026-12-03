import { NextResponse } from "next/server";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { withWorkspaceRLS, recurringRules } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { assertWritableSubscription } from "@/lib/billing/plans";
import { getCurrentMonthYYYYMM } from "@/lib/utils";
import { ensureRecurringMaterializedForMonth } from "@/lib/finance/metrics";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const rules = await withWorkspaceRLS(auth.workspace.id, async (tx) =>
    tx
      .select()
      .from(recurringRules)
      .where(eq(recurringRules.workspaceId, auth.workspace.id))
      .orderBy(asc(recurringRules.defaultDueDay), asc(recurringRules.title))
  );

  return NextResponse.json({ rules });
}

const createRuleSchema = z.object({
  title: z.string().trim().min(1).max(120),
  type: z.enum(["expense", "income"]).default("expense"),
  categoryId: z.string().uuid().nullable().optional(),
  paymentMethod: z.enum(["pix", "debit", "boleto", "cash", "transfer"]).default("pix"),
  defaultAmountCents: z.number().int().min(1).max(1_000_000_000),
  defaultDueDay: z.number().int().min(1).max(31).default(10),
  responsibleTagId: z.string().uuid().nullable().optional(),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  endMonth: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const parsed = createRuleSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Regra inválida." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const startMonth = d.startMonth || getCurrentMonthYYYYMM();

  const [created] = await withWorkspaceRLS(auth.workspace.id, async (tx) =>
    tx
      .insert(recurringRules)
      .values({
        workspaceId: auth.workspace.id,
        title: d.title,
        type: d.type,
        categoryId: d.categoryId ?? null,
        paymentMethod: d.paymentMethod,
        defaultAmountCents: d.defaultAmountCents,
        defaultDueDay: d.defaultDueDay,
        responsibleTagId: d.responsibleTagId ?? null,
        startMonth,
        endMonth: d.endMonth ?? null,
        active: true,
      })
      .returning()
  );

  await ensureRecurringMaterializedForMonth(auth.workspace.id, startMonth, auth.user.id);
  return NextResponse.json({ ok: true, rule: created }, { status: 201 });
}

export async function PATCH(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const schema = z.object({
    id: z.string().uuid(),
    title: z.string().trim().min(1).max(120).optional(),
    defaultAmountCents: z.number().int().min(1).optional(),
    defaultDueDay: z.number().int().min(1).max(31).optional(),
    active: z.boolean().optional(),
    categoryId: z.string().uuid().nullable().optional(),
    paymentMethod: z.enum(["pix", "debit", "boleto", "cash", "transfer"]).optional(),
  });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  }

  const { id, ...rest } = parsed.data;
  await withWorkspaceRLS(auth.workspace.id, async (tx) =>
    tx
      .update(recurringRules)
      .set(rest)
      .where(and(eq(recurringRules.id, id), eq(recurringRules.workspaceId, auth.workspace.id)))
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const schema = z.object({ id: z.string().uuid() });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "ID inválido." }, { status: 400 });

  await withWorkspaceRLS(auth.workspace.id, async (tx) =>
    tx
      .delete(recurringRules)
      .where(
        and(eq(recurringRules.id, parsed.data.id), eq(recurringRules.workspaceId, auth.workspace.id))
      )
  );

  return NextResponse.json({ ok: true });
}
