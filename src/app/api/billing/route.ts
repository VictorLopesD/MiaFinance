import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, subscriptions } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { createCheckoutSession } from "@/lib/billing/providers";
import { PLANS } from "@/lib/billing/plans";
import { recordAuditLog } from "@/lib/security/audit";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  return NextResponse.json({
    current: auth.subscription,
    plans: Object.values(PLANS),
  });
}

const checkoutSchema = z.object({
  plan: z.enum(["free", "essential", "pro"]),
  billingCycle: z.enum(["monthly", "yearly"]).default("monthly"),
  simulateSandboxSwitch: z.boolean().default(false),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const parsed = checkoutSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Plano inválido." }, { status: 400 });
  }

  const { plan, billingCycle, simulateSandboxSwitch } = parsed.data;
  const db = await getDb();

  // Downgrade para plano Gratis ou teste de plano em ambiente sandbox/dev (sem chave real de gateway)
  const hasRealGateway = Boolean(
    process.env.ASAAS_API_KEY?.trim() || process.env.STRIPE_SECRET_KEY?.trim()
  );

  if (plan === "free" || (simulateSandboxSwitch && !hasRealGateway)) {
    const periodEnd =
      plan === "free"
        ? null
        : new Date(
            Date.now() + (billingCycle === "yearly" ? 365 : 30) * 24 * 60 * 60 * 1000
          );

    await db
      .update(subscriptions)
      .set({
        plan,
        billingCycle,
        status: "active",
        currentPeriodEnd: periodEnd,
        updatedAt: new Date(),
      })
      .where(eq(subscriptions.workspaceId, auth.workspace.id));

    await recordAuditLog({
      eventType: "plan_changed",
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      request,
      metadata: { plan, billingCycle, mode: plan === "free" ? "downgrade" : "sandbox" },
    });

    return NextResponse.json({
      ok: true,
      switchedDirectly: true,
      plan,
      billingCycle,
    });
  }

  const session = await createCheckoutSession({
    workspaceId: auth.workspace.id,
    userEmail: auth.user.email,
    userName: auth.user.name,
    plan,
    billingCycle,
  });

  return NextResponse.json({
    ok: true,
    ...session,
  });
}
