import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { checkFeatureAccess } from "@/lib/billing/plans";
import { runPurchaseSimulation } from "@/lib/finance/simulator";
import { getMonthlyOverview } from "@/lib/finance/metrics";
import { getCurrentMonthYYYYMM } from "@/lib/utils";

const simSchema = z.object({
  baseMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  horizonMonths: z.number().int().min(3).max(24).default(12),
  useCarryOver: z.boolean().default(true),
  estimateEmptyMonthsFromBase: z.boolean().default(true),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(60),
        title: z.string().trim().min(1).max(100),
        paymentType: z.enum(["debit_pix", "credit_card"]),
        cardId: z.string().uuid().nullable().optional(),
        amountMode: z.enum(["total", "installment"]).default("total"),
        amountCents: z.number().int().min(1).max(500_000_000),
        installments: z.number().int().min(1).max(24).default(1),
        startMonth: z.string().regex(/^\d{4}-\d{2}$/),
      })
    )
    .max(20),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const gate = checkFeatureAccess(auth, "simulator");
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.reason, requiredPlan: gate.requiredPlan },
      { status: 403 }
    );
  }

  const parsed = simSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Cenário inválido." },
      { status: 400 }
    );
  }

  const baseMonth = parsed.data.baseMonth || getCurrentMonthYYYYMM();
  let initialCarryOverCents = 0;

  if (parsed.data.useCarryOver && auth.workspace.carryOverEnabled) {
    const ov = await getMonthlyOverview({
      workspaceId: auth.workspace.id,
      referenceMonth: baseMonth,
      carryOverEnabled: true,
      carryOverStartMonth: auth.workspace.carryOverStartMonth,
      userId: auth.user.id,
    });
    initialCarryOverCents = ov.carryOver.previousAccumulatedCents;
  }

  const result = await runPurchaseSimulation({
    workspaceId: auth.workspace.id,
    baseMonth,
    horizonMonths: parsed.data.horizonMonths,
    useCarryOver: parsed.data.useCarryOver,
    initialCarryOverCents,
    estimateEmptyMonthsFromBase: parsed.data.estimateEmptyMonthsFromBase,
    items: parsed.data.items,
  });

  return NextResponse.json(result);
}
