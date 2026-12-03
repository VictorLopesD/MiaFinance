import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb, subscriptions, webhookEvents } from "@/db";
import { verifyBillingWebhookSignature } from "@/lib/billing/providers";
import { recordAuditLog } from "@/lib/security/audit";

/**
 * Endpoint assinado para receber eventos de cobranca do Stripe ou Asaas.
 * Valida assinatura criptografica + idempotencia antes de alterar a tabela subscriptions.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  const provider: "stripe" | "asaas" = request.headers.has("stripe-signature")
    ? "stripe"
    : "asaas";

  const isValid = verifyBillingWebhookSignature({
    provider,
    rawBody,
    headers: request.headers,
  });

  if (!isValid) {
    return NextResponse.json({ error: "Assinatura de webhook inválida." }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody) as Record<string, unknown>;
    const db = await getDb();

    const externalEventId = String(payload.id || payload.event || Date.now());
    const eventType = String(payload.type || payload.event || "unknown");

    // Idempotencia: ignora evento ja processado
    const already = await db
      .select({ id: webhookEvents.id })
      .from(webhookEvents)
      .where(
        and(
          eq(webhookEvents.provider, provider),
          eq(webhookEvents.externalEventId, externalEventId)
        )
      )
      .limit(1);

    if (already.length > 0) {
      return NextResponse.json({ ok: true, deduplicated: true });
    }

    let workspaceId: string | null = null;
    let newStatus: "active" | "trialing" | "past_due" | "canceled" | null = null;
    let newPlan: "free" | "essential" | "pro" | null = null;
    let newCycle: "monthly" | "yearly" | null = null;
    let periodEnd: Date | null = null;

    if (provider === "stripe") {
      const dataObj = (payload.data as { object?: Record<string, unknown> })?.object;
      const meta = (dataObj?.metadata as Record<string, string> | undefined) ?? {};
      workspaceId = meta.workspace_id || null;
      if (meta.plan === "essential" || meta.plan === "pro") newPlan = meta.plan;
      if (meta.billing_cycle === "yearly" || meta.billing_cycle === "monthly") {
        newCycle = meta.billing_cycle;
      }

      if (eventType === "checkout.session.completed" || eventType === "invoice.paid") {
        newStatus = "active";
        periodEnd = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000);
      } else if (eventType === "invoice.payment_failed") {
        newStatus = "past_due";
      } else if (eventType === "customer.subscription.deleted") {
        newStatus = "canceled";
      }
    } else {
      // Asaas webhook format
      const payment = (payload.payment as Record<string, unknown> | undefined) ?? {};
      const extRef = String(payment.externalReference || "");
      const [wsId, planPart, cyclePart] = extRef.split("|");
      if (wsId && /^[0-9a-f-]{36}$/i.test(wsId)) workspaceId = wsId;
      if (planPart === "essential" || planPart === "pro") newPlan = planPart;
      if (cyclePart === "yearly" || cyclePart === "monthly") newCycle = cyclePart;

      if (eventType === "PAYMENT_CONFIRMED" || eventType === "PAYMENT_RECEIVED") {
        newStatus = "active";
        periodEnd = new Date(
          Date.now() + (newCycle === "yearly" ? 365 : 31) * 24 * 60 * 60 * 1000
        );
      } else if (eventType === "PAYMENT_OVERDUE") {
        newStatus = "past_due";
      } else if (eventType === "SUBSCRIPTION_DELETED") {
        newStatus = "canceled";
      }
    }

    if (workspaceId && newStatus) {
      const update: Partial<typeof subscriptions.$inferInsert> = {
        status: newStatus,
        provider,
        updatedAt: new Date(),
      };
      if (newPlan) update.plan = newPlan;
      if (newCycle) update.billingCycle = newCycle;
      if (periodEnd) update.currentPeriodEnd = periodEnd;

      await db
        .update(subscriptions)
        .set(update)
        .where(eq(subscriptions.workspaceId, workspaceId));

      await recordAuditLog({
        eventType: "plan_changed",
        workspaceId,
        request,
        metadata: { provider, eventType, newStatus, newPlan },
      });
    }

    await db.insert(webhookEvents).values({
      provider,
      externalEventId,
      eventType,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[webhooks/billing] error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "Erro ao processar webhook." }, { status: 400 });
  }
}
