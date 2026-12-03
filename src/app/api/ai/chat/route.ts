import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, withWorkspaceRLS, categories, subscriptions } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { checkFeatureAccess, PLANS } from "@/lib/billing/plans";
import { getMonthlyOverview } from "@/lib/finance/metrics";
import { askMiaAssistant } from "@/lib/ai/gemini";
import { getCurrentMonthYYYYMM } from "@/lib/utils";

const chatSchema = z.object({
  message: z.string().trim().min(1).max(600),
  referenceMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const gate = checkFeatureAccess(auth, "aiAssistant");
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.reason, requiredPlan: gate.requiredPlan },
      { status: 403 }
    );
  }

  // Rate limit por IP e conta
  const ip = getClientIp(request);
  const rl = checkRateLimit(`ai:${auth.user.id}:${ip}`, 25, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas mensagens em sequência. Aguarde alguns instantes." },
      { status: 429 }
    );
  }

  const parsed = chatSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Mensagem inválida." }, { status: 400 });
  }

  // Verifica cota mensal do plano no servidor
  const currentMonth = getCurrentMonthYYYYMM();
  const planLimit = auth.user.isSuperAdmin
    ? 99999
    : PLANS[auth.subscription.plan]?.aiMessagesPerMonth ?? 5;
  const usedThisMonth =
    auth.subscription.aiQuotaResetMonth === currentMonth
      ? auth.subscription.aiMessagesUsedMonth
      : 0;

  if (usedThisMonth >= planLimit) {
    return NextResponse.json(
      {
        error: `Você atingiu o limite de ${planLimit} mensagens/mês do plano ${
          PLANS[auth.subscription.plan].name
        }. Faça upgrade para continuar conversando com a Mia.`,
        requiredPlan: "pro",
      },
      { status: 403 }
    );
  }

  const refMonth = parsed.data.referenceMonth || currentMonth;
  const [overview, wsCategories] = await Promise.all([
    getMonthlyOverview({
      workspaceId: auth.workspace.id,
      referenceMonth: refMonth,
      carryOverEnabled: auth.workspace.carryOverEnabled,
      carryOverStartMonth: auth.workspace.carryOverStartMonth,
      userId: auth.user.id,
    }),
    withWorkspaceRLS(auth.workspace.id, async (tx) =>
      tx
        .select({ name: categories.name })
        .from(categories)
        .where(eq(categories.workspaceId, auth.workspace.id))
    ),
  ]);

  const aiResult = await askMiaAssistant({
    message: parsed.data.message,
    overview,
    categoryNames: wsCategories.map((c) => c.name),
  });

  // Incrementa cota no servidor
  const db = await getDb();
  await db
    .update(subscriptions)
    .set({
      aiMessagesUsedMonth: usedThisMonth + 1,
      aiQuotaResetMonth: currentMonth,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.workspaceId, auth.workspace.id));

  return NextResponse.json({
    ok: true,
    reply: aiResult.reply,
    draftTransaction: aiResult.draftTransaction ?? null,
    engine: aiResult.engine,
    quota: {
      used: usedThisMonth + 1,
      limit: planLimit,
    },
  });
}
