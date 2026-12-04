import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { getDb, subscriptions, planActivationCodes } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { sha256Hex } from "@/lib/security/crypto";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import {
  createCheckoutSession,
  hasConfiguredPaymentGateway,
} from "@/lib/billing/providers";
import { PLANS, type PlanId } from "@/lib/billing/plans";
import { recordAuditLog } from "@/lib/security/audit";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  return NextResponse.json({
    current: auth.subscription,
    plans: Object.values(PLANS),
    hasPaymentGateway: hasConfiguredPaymentGateway(),
    canManageBilling: auth.role === "owner" || auth.user.isSuperAdmin,
  });
}

const billingActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("downgrade_free"),
  }),
  z.object({
    action: z.literal("checkout"),
    plan: z.enum(["essential", "pro"]),
    billingCycle: z.enum(["monthly", "yearly"]).default("monthly"),
  }),
  z.object({
    action: z.literal("redeem_code"),
    code: z.string().trim().min(6, "Informe um código de verificação válido.").max(64),
  }),
]);

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  if (auth.role !== "owner" && !auth.user.isSuperAdmin) {
    return NextResponse.json(
      { error: "Apenas o titular do workspace pode gerenciar ou alterar o plano." },
      { status: 403 }
    );
  }

  const parsed = billingActionSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Requisição de assinatura inválida." },
      { status: 400 }
    );
  }

  const db = await getDb();
  const body = parsed.data;

  // 1. Downgrade explícito para plano Grátis
  if (body.action === "downgrade_free") {
    await db
      .update(subscriptions)
      .set({
        plan: "free",
        billingCycle: "monthly",
        status: "active",
        currentPeriodEnd: null,
        updatedAt: new Date(),
      })
      .where(eq(subscriptions.workspaceId, auth.workspace.id));

    await recordAuditLog({
      eventType: "plan_changed",
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      request,
      metadata: { plan: "free", mode: "downgrade" },
    });

    return NextResponse.json({
      ok: true,
      switchedDirectly: true,
      plan: "free",
      billingCycle: "monthly",
    });
  }

  // 2. Resgate de Código de Verificação de Pagamento (uso único, hash SHA-256)
  if (body.action === "redeem_code") {
    const ip = getClientIp(request);
    const userLimit = checkRateLimit(`billing:redeem:user:${auth.user.id}`, 5, 15 * 60 * 1000);
    const ipLimit = checkRateLimit(`billing:redeem:ip:${ip}`, 15, 15 * 60 * 1000);
    if (!userLimit.allowed || !ipLimit.allowed) {
      const retryAfter = Math.max(userLimit.retryAfterSeconds, ipLimit.retryAfterSeconds);
      return NextResponse.json(
        {
          error:
            "Muitas tentativas de verificação de código. Aguarde alguns minutos antes de tentar novamente.",
        },
        { status: 429, headers: { "Retry-After": String(retryAfter) } }
      );
    }

    const normalizedCode = body.code.trim().toUpperCase();
    const codeHash = sha256Hex(normalizedCode);

    const [found] = await db
      .select()
      .from(planActivationCodes)
      .where(eq(planActivationCodes.codeHash, codeHash))
      .limit(1);

    if (!found) {
      await recordAuditLog({
        eventType: "plan_code_failed",
        userId: auth.user.id,
        workspaceId: auth.workspace.id,
        request,
        metadata: { reason: "not_found" },
      });
      return NextResponse.json(
        { error: "Código de verificação de pagamento inválido." },
        { status: 400 }
      );
    }

    if (found.usedAt) {
      return NextResponse.json(
        { error: "Este código de verificação já foi utilizado." },
        { status: 409 }
      );
    }

    if (new Date(found.expiresAt).getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Este código de verificação expirou. Solicite um novo ao suporte." },
        { status: 410 }
      );
    }

    if (
      found.targetEmail &&
      found.targetEmail.trim().toLowerCase() !== auth.user.email.trim().toLowerCase()
    ) {
      return NextResponse.json(
        {
          error:
            "Este código de verificação está vinculado a outro e-mail de comprador e não pode ser usado nesta conta.",
        },
        { status: 403 }
      );
    }

    const targetPlan = (
      found.plan === "pro" ? "pro" : "essential"
    ) as Exclude<PlanId, "free">;
    const targetCycle = found.billingCycle === "yearly" ? "yearly" : "monthly";
    const durationDays = Math.max(1, found.durationDays || (targetCycle === "yearly" ? 365 : 30));

    // Se ja existe periodo ativo futuro no mesmo plano, soma a partir do vencimento atual; caso contrario a partir de agora
    const nowMs = Date.now();
    const existingEndMs = auth.subscription.currentPeriodEnd
      ? new Date(auth.subscription.currentPeriodEnd).getTime()
      : 0;
    const baseMs =
      auth.subscription.plan === targetPlan && existingEndMs > nowMs ? existingEndMs : nowMs;
    const newPeriodEnd = new Date(baseMs + durationDays * 24 * 60 * 60 * 1000);

    // Consumo atomico para impedir uso duplo em requisicoes concorrentes
    const claimed = await db
      .update(planActivationCodes)
      .set({
        usedAt: new Date(),
        usedByUserId: auth.user.id,
        usedByWorkspaceId: auth.workspace.id,
      })
      .where(and(eq(planActivationCodes.id, found.id), isNull(planActivationCodes.usedAt)))
      .returning({ id: planActivationCodes.id });

    if (claimed.length === 0) {
      return NextResponse.json(
        { error: "Este código de verificação já foi utilizado." },
        { status: 409 }
      );
    }

    await db
      .update(subscriptions)
      .set({
        plan: targetPlan,
        billingCycle: targetCycle,
        status: "active",
        currentPeriodEnd: newPeriodEnd,
        updatedAt: new Date(),
      })
      .where(eq(subscriptions.workspaceId, auth.workspace.id));

    await recordAuditLog({
      eventType: "plan_activated_by_code",
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      request,
      metadata: {
        codePrefix: found.codePrefix,
        plan: targetPlan,
        billingCycle: targetCycle,
        durationDays,
        paymentReference: found.paymentReference,
      },
    });

    return NextResponse.json({
      ok: true,
      activated: true,
      plan: targetPlan,
      planName: PLANS[targetPlan].name,
      billingCycle: targetCycle,
      currentPeriodEnd: newPeriodEnd.toISOString(),
    });
  }

  // 3. Checkout de plano pago — NUNCA ativa o plano diretamente!
  if (!hasConfiguredPaymentGateway()) {
    return NextResponse.json(
      {
        error:
          "A ativação de planos pagos exige pagamento confirmado. Após realizar o pagamento, insira o Código de Verificação de Pagamento abaixo para liberar o plano.",
        requiresPaymentVerification: true,
      },
      { status: 402 }
    );
  }

  try {
    const session = await createCheckoutSession({
      workspaceId: auth.workspace.id,
      userEmail: auth.user.email,
      userName: auth.user.name,
      plan: body.plan,
      billingCycle: body.billingCycle,
    });

    return NextResponse.json({
      ok: true,
      ...session,
    });
  } catch (err) {
    console.error("[billing/checkout] error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      {
        error:
          "Não foi possível iniciar o checkout automático agora. Caso já tenha pago, utilize o Código de Verificação de Pagamento.",
        requiresPaymentVerification: true,
      },
      { status: 503 }
    );
  }
}
