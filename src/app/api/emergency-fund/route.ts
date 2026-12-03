import { NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import {
  withWorkspaceRLS,
  emergencyFundConfigs,
  emergencyFundEntries,
  recurringRules,
} from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { assertWritableSubscription } from "@/lib/billing/plans";
import { decryptSensitive, encryptSensitive } from "@/lib/security/crypto";
import { getCurrentMonthYYYYMM } from "@/lib/utils";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const data = await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const [cfg] = await tx
      .select()
      .from(emergencyFundConfigs)
      .where(eq(emergencyFundConfigs.workspaceId, auth.workspace.id))
      .limit(1);

    const entries = await tx
      .select()
      .from(emergencyFundEntries)
      .where(eq(emergencyFundEntries.workspaceId, auth.workspace.id))
      .orderBy(desc(emergencyFundEntries.date), desc(emergencyFundEntries.createdAt));

    return {
      config: cfg ?? {
        targetAmountCents: 1500000,
        suggestedMonthlyCents: 50000,
        initialBalanceCents: 0,
        investmentLabel: "CDB 100% CDI / Tesouro Selic",
        autoCreateBill: false,
      },
      entries: entries.map((e) => ({
        ...e,
        notes: decryptSensitive(e.notesEnc),
      })),
    };
  });

  return NextResponse.json(data);
}

const configSchema = z.object({
  targetAmountCents: z.number().int().min(0).max(5_000_000_000),
  suggestedMonthlyCents: z.number().int().min(0).max(500_000_000),
  initialBalanceCents: z.number().int().min(0).max(5_000_000_000),
  investmentLabel: z.string().trim().min(1).max(80),
  autoCreateBill: z.boolean().default(false),
});

export async function PATCH(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const parsed = configSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Configuração inválida." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const existing = await tx
      .select({ id: emergencyFundConfigs.id })
      .from(emergencyFundConfigs)
      .where(eq(emergencyFundConfigs.workspaceId, auth.workspace.id))
      .limit(1);

    if (existing.length > 0) {
      await tx
        .update(emergencyFundConfigs)
        .set({ ...d, updatedAt: new Date() })
        .where(eq(emergencyFundConfigs.workspaceId, auth.workspace.id));
    } else {
      await tx.insert(emergencyFundConfigs).values({
        workspaceId: auth.workspace.id,
        ...d,
      });
    }

    // Opcionalmente sincroniza conta fixa prioritaria mensal ("Pague-se Primeiro")
    const [existingRule] = await tx
      .select()
      .from(recurringRules)
      .where(
        and(
          eq(recurringRules.workspaceId, auth.workspace.id),
          eq(recurringRules.isEmergencyContribution, true)
        )
      )
      .limit(1);

    if (d.autoCreateBill && d.suggestedMonthlyCents > 0) {
      if (existingRule) {
        await tx
          .update(recurringRules)
          .set({
            defaultAmountCents: d.suggestedMonthlyCents,
            active: true,
          })
          .where(eq(recurringRules.id, existingRule.id));
      } else {
        await tx.insert(recurringRules).values({
          workspaceId: auth.workspace.id,
          title: "Aporte Reserva de Emergência (Pague-se Primeiro)",
          type: "expense",
          paymentMethod: "transfer",
          defaultAmountCents: d.suggestedMonthlyCents,
          defaultDueDay: 5,
          isEmergencyContribution: true,
          startMonth: getCurrentMonthYYYYMM(),
          active: true,
        });
      }
    } else if (existingRule && !d.autoCreateBill) {
      await tx
        .update(recurringRules)
        .set({ active: false })
        .where(eq(recurringRules.id, existingRule.id));
    }
  });

  return NextResponse.json({ ok: true });
}

const entrySchema = z.object({
  type: z.enum(["deposit", "withdrawal"]),
  amountCents: z.number().int().min(1).max(1_000_000_000),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["confirmed", "pending"]).default("confirmed"),
  notes: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const parsed = entrySchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Movimentação inválida." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const [created] = await withWorkspaceRLS(auth.workspace.id, async (tx) =>
    tx
      .insert(emergencyFundEntries)
      .values({
        workspaceId: auth.workspace.id,
        createdBy: auth.user.id,
        type: d.type,
        amountCents: d.amountCents,
        date: d.date,
        referenceMonth: d.date.slice(0, 7),
        status: d.status,
        notesEnc: d.notes ? encryptSensitive(d.notes) : null,
      })
      .returning()
  );

  return NextResponse.json({ ok: true, entry: created }, { status: 201 });
}

export async function PUT(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const schema = z.object({
    id: z.string().uuid(),
    status: z.enum(["confirmed", "pending"]),
  });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });

  await withWorkspaceRLS(auth.workspace.id, async (tx) =>
    tx
      .update(emergencyFundEntries)
      .set({ status: parsed.data.status })
      .where(
        and(
          eq(emergencyFundEntries.id, parsed.data.id),
          eq(emergencyFundEntries.workspaceId, auth.workspace.id)
        )
      )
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
      .delete(emergencyFundEntries)
      .where(
        and(
          eq(emergencyFundEntries.id, parsed.data.id),
          eq(emergencyFundEntries.workspaceId, auth.workspace.id)
        )
      )
  );

  return NextResponse.json({ ok: true });
}
