import crypto from "crypto";
import { timingSafeEqualStr } from "@/lib/security/crypto";
import { PLANS, type PlanId } from "./plans";

export interface CheckoutSessionResult {
  checkoutUrl: string;
  provider: "asaas" | "stripe";
  message?: string;
}

export function hasConfiguredPaymentGateway(): boolean {
  const preferred = (process.env.BILLING_PROVIDER || "asaas").toLowerCase();
  if (preferred === "stripe") {
    return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  }
  return Boolean(process.env.ASAAS_API_KEY?.trim() || process.env.STRIPE_SECRET_KEY?.trim());
}

export async function createCheckoutSession(params: {
  workspaceId: string;
  userEmail: string;
  userName: string;
  plan: PlanId;
  billingCycle: "monthly" | "yearly";
}): Promise<CheckoutSessionResult> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const preferred = (process.env.BILLING_PROVIDER || "asaas").toLowerCase();
  const planDef = PLANS[params.plan];
  const priceCents =
    params.billingCycle === "yearly" ? planDef.yearlyPriceCents : planDef.monthlyPriceCents;

  // Integracao real Stripe (quando STRIPE_SECRET_KEY configurada)
  if (preferred === "stripe" && process.env.STRIPE_SECRET_KEY) {
    const priceIdKey = `STRIPE_PRICE_${params.plan.toUpperCase()}_${params.billingCycle.toUpperCase()}`;
    const priceId = process.env[priceIdKey];
    if (priceId) {
      const form = new URLSearchParams({
        mode: "subscription",
        "line_items[0][price]": priceId,
        "line_items[0][quantity]": "1",
        customer_email: params.userEmail,
        success_url: `${appUrl}/configuracoes?billing=success`,
        cancel_url: `${appUrl}/configuracoes?billing=canceled`,
        "metadata[workspace_id]": params.workspaceId,
        "metadata[plan]": params.plan,
        "metadata[billing_cycle]": params.billingCycle,
      });

      const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });

      if (res.ok) {
        const json = (await res.json()) as { url?: string };
        if (json.url) {
          return { checkoutUrl: json.url, provider: "stripe" };
        }
      }
    }
  }

  // Integracao real Asaas (quando ASAAS_API_KEY configurada)
  if (preferred === "asaas" && process.env.ASAAS_API_KEY) {
    const baseUrl = process.env.ASAAS_API_BASE_URL || "https://sandbox.asaas.com/api/v3";
    const res = await fetch(`${baseUrl}/paymentLinks`, {
      method: "POST",
      headers: {
        access_token: process.env.ASAAS_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: `MiaFinance ${planDef.name} (${
          params.billingCycle === "yearly" ? "Anual" : "Mensal"
        })`,
        billingType: "UNDEFINED", // Permite Pix, Boleto ou Cartao
        chargeType: "RECURRENT",
        subscriptionCycle: params.billingCycle === "yearly" ? "YEARLY" : "MONTHLY",
        value: Number((priceCents / 100).toFixed(2)),
        externalReference: `${params.workspaceId}|${params.plan}|${params.billingCycle}`,
      }),
    });

    if (res.ok) {
      const json = (await res.json()) as { url?: string };
      if (json.url) {
        return { checkoutUrl: json.url, provider: "asaas" };
      }
    }
  }

  throw new Error(
    "Gateway de pagamento automático não configurado ou indisponível no momento. Utilize um código de verificação de pagamento."
  );
}

/**
 * Valida assinatura criptografica do webhook Stripe (HMAC-SHA256)
 * ou token secreto do webhook Asaas em tempo constante.
 */
export function verifyBillingWebhookSignature(params: {
  provider: "stripe" | "asaas";
  rawBody: string;
  headers: Headers;
}): boolean {
  if (params.provider === "asaas") {
    const expected = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
    const received = params.headers.get("asaas-access-token")?.trim();
    if (!expected || !received) return false;
    return timingSafeEqualStr(expected, received);
  }

  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  const sigHeader = params.headers.get("stripe-signature");
  if (!secret || !sigHeader) return false;

  const parts = Object.fromEntries(
    sigHeader.split(",").map((kv) => {
      const [k, v] = kv.split("=");
      return [k, v];
    })
  );
  if (!parts.t || !parts.v1) return false;

  // Protecao contra replay (> 5 min)
  const ts = Number(parts.t);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
    return false;
  }

  const signedPayload = `${parts.t}.${params.rawBody}`;
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(signedPayload, "utf8")
    .digest("hex");

  return timingSafeEqualStr(expectedSig, parts.v1);
}
