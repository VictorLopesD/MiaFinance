import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import {
  getDb,
  withWorkspaceRLS,
  workspaces,
  categories,
  responsibilityTags,
} from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { assertWritableSubscription, checkFeatureAccess } from "@/lib/billing/plans";

const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  mode: z.enum(["individual", "shared"]).optional(),
  carryOverEnabled: z.boolean().optional(),
  carryOverStartMonth: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
  onboardingCompleted: z.boolean().optional(),
  categoryBudgets: z
    .array(
      z.object({
        id: z.string().uuid(),
        monthlyBudgetCents: z.number().int().min(0).max(500_000_000).nullable(),
        isEssential: z.boolean().optional(),
        name: z.string().trim().min(1).max(50).optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      })
    )
    .optional(),
  newCategory: z
    .object({
      name: z.string().trim().min(1).max(50),
      type: z.enum(["expense", "income"]).default("expense"),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#059669"),
      isEssential: z.boolean().default(false),
      monthlyBudgetCents: z.number().int().min(0).nullable().optional(),
    })
    .optional(),
  deleteCategoryId: z.string().uuid().optional(),
  newTag: z
    .object({
      name: z.string().trim().min(1).max(40),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0ea5e9"),
    })
    .optional(),
  deleteTagId: z.string().uuid().optional(),
});

export async function PATCH(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyError = assertWritableSubscription(auth);
  if (readOnlyError) {
    return NextResponse.json({ error: readOnlyError }, { status: 402 });
  }

  const parsed = updateWorkspaceSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados inválidos." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.mode === "shared") {
    const gate = checkFeatureAccess(auth, "sharedMode");
    if (!gate.allowed) {
      return NextResponse.json({ error: gate.reason, requiredPlan: gate.requiredPlan }, { status: 403 });
    }
  }

  const db = await getDb();
  const wsUpdate: Partial<typeof workspaces.$inferInsert> = { updatedAt: new Date() };
  if (data.name !== undefined) wsUpdate.name = data.name;
  if (data.mode !== undefined) wsUpdate.mode = data.mode;
  if (data.carryOverEnabled !== undefined) wsUpdate.carryOverEnabled = data.carryOverEnabled;
  if (data.carryOverStartMonth !== undefined) wsUpdate.carryOverStartMonth = data.carryOverStartMonth;
  if (data.onboardingCompleted !== undefined) wsUpdate.onboardingCompleted = data.onboardingCompleted;

  if (Object.keys(wsUpdate).length > 1) {
    await db.update(workspaces).set(wsUpdate).where(eq(workspaces.id, auth.workspace.id));
  }

  await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    if (data.categoryBudgets) {
      for (const cb of data.categoryBudgets) {
        const updatePayload: Partial<typeof categories.$inferInsert> = {
          monthlyBudgetCents: cb.monthlyBudgetCents,
        };
        if (cb.isEssential !== undefined) updatePayload.isEssential = cb.isEssential;
        if (cb.name !== undefined) updatePayload.name = cb.name;
        if (cb.color !== undefined) updatePayload.color = cb.color;

        await tx
          .update(categories)
          .set(updatePayload)
          .where(and(eq(categories.id, cb.id), eq(categories.workspaceId, auth.workspace.id)));
      }
    }

    if (data.newCategory) {
      await tx.insert(categories).values({
        workspaceId: auth.workspace.id,
        name: data.newCategory.name,
        type: data.newCategory.type,
        color: data.newCategory.color,
        isEssential: data.newCategory.isEssential,
        monthlyBudgetCents: data.newCategory.monthlyBudgetCents ?? null,
      });
    }

    if (data.deleteCategoryId) {
      await tx
        .delete(categories)
        .where(
          and(eq(categories.id, data.deleteCategoryId), eq(categories.workspaceId, auth.workspace.id))
        );
    }

    if (data.newTag) {
      await tx.insert(responsibilityTags).values({
        workspaceId: auth.workspace.id,
        name: data.newTag.name,
        color: data.newTag.color,
      });
    }

    if (data.deleteTagId) {
      await tx
        .delete(responsibilityTags)
        .where(
          and(
            eq(responsibilityTags.id, data.deleteTagId),
            eq(responsibilityTags.workspaceId, auth.workspace.id)
          )
        );
    }
  });

  return NextResponse.json({ ok: true });
}
