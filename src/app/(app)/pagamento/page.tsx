"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CreditCard,
  Info,
  Lock,
  QrCode,
  Receipt,
  ShieldCheck,
  TicketCheck,
  AlertTriangle,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { PLANS, type PlanId } from "@/lib/billing/plans";
import { formatBRL } from "@/lib/utils";

const PLAN_RANK: Record<PlanId, number> = {
  free: 0,
  essential: 1,
  pro: 2,
};

function parsePlanId(raw: string | null): PlanId {
  if (raw === "free" || raw === "essential" || raw === "pro") return raw;
  return "pro";
}

function parseCycle(raw: string | null): "monthly" | "yearly" {
  return raw === "monthly" ? "monthly" : "yearly";
}

function PagamentoContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, refreshAll, showToast } = useApp();

  const initialPlan = parsePlanId(searchParams.get("plan"));
  const initialCycle = parseCycle(searchParams.get("cycle"));

  const [targetPlan, setTargetPlan] = useState<PlanId>(initialPlan);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">(initialCycle);
  const [paymentMethod, setPaymentMethod] = useState<"pix" | "card" | "boleto">("pix");

  // Código de verificação de pagamento (já funcional para liberações confirmadas)
  const [activationCode, setActivationCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [codeError, setCodeError] = useState("");
  const [codeSuccess, setCodeSuccess] = useState("");

  useEffect(() => {
    setTargetPlan(parsePlanId(searchParams.get("plan")));
    setBillingCycle(parseCycle(searchParams.get("cycle")));
  }, [searchParams]);

  const currentPlan: PlanId = (me?.subscription.plan as PlanId) ?? "free";
  const currentPlanDef = PLANS[currentPlan];
  const targetPlanDef = PLANS[targetPlan];

  const isUpgrade = PLAN_RANK[targetPlan] > PLAN_RANK[currentPlan];
  const isDowngrade = PLAN_RANK[targetPlan] < PLAN_RANK[currentPlan];
  const isSamePlan = targetPlan === currentPlan;

  const isOwner = me?.role === "owner" || me?.user.isSuperAdmin;
  const priceCents =
    targetPlan === "free"
      ? 0
      : billingCycle === "yearly"
        ? targetPlanDef.yearlyPriceCents
        : targetPlanDef.monthlyPriceCents;

  const currentPeriodEndFormatted = me?.subscription.currentPeriodEnd
    ? new Date(me.subscription.currentPeriodEnd).toLocaleDateString("pt-BR")
    : null;

  async function handleRedeemCode(e: React.FormEvent) {
    e.preventDefault();
    setCodeError("");
    setCodeSuccess("");
    setRedeeming(true);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "redeem_code",
          code: activationCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCodeError(data.error || "Código de verificação inválido.");
        return;
      }
      setActivationCode("");
      await refreshAll();
      setCodeSuccess(`Pagamento verificado! Plano ${data.planName} ativado com sucesso.`);
      showToast(`Plano ${data.planName} ativado!`);
    } finally {
      setRedeeming(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/configuracoes"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Configurações
          </Link>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {isDowngrade
              ? "Alteração / Regressão de Plano"
              : isUpgrade
                ? "Checkout & Pagamento da Assinatura"
                : "Detalhes de Pagamento do Plano"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Revise os detalhes da troca de plano e as regras de vigência antes de concluir.
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
            isDowngrade
              ? "bg-amber-100 text-amber-900"
              : "bg-emerald-100 text-emerald-900"
          }`}
        >
          {isDowngrade ? (
            <>
              <AlertTriangle className="h-3.5 w-3.5" /> Regressão de Plano
            </>
          ) : (
            <>
              <ShieldCheck className="h-3.5 w-3.5" /> Upgrade Seguro
            </>
          )}
        </span>
      </div>

      {/* Aviso Obrigatório de Vigência (30 dias) */}
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
        <CalendarClock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs text-amber-950">
          <p className="font-bold text-sm">
            Aviso sobre vigência do plano anterior
          </p>
          <p>
            Após adquirir ou confirmar a troca para o novo plano, o seu{" "}
            <strong>
              plano antigo ({currentPlanDef.name}) permanece ativo até o vencimento (30 dias após
              ter sido adquirido)
            </strong>
            . Somente após o término da vigência atual o novo plano entra em vigor sem perda de
            dados.
          </p>
          {currentPeriodEndFormatted && (
            <p className="font-semibold text-amber-900">
              Vencimento atual registrado na sua conta: {currentPeriodEndFormatted}.
            </p>
          )}
        </div>
      </div>

      {!isOwner && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 flex items-center gap-2">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            Apenas o titular do workspace pode contratar ou alterar o plano da assinatura.
          </span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Coluna Esquerda: Pagamento (Visual / Em breve) */}
        <div className="lg:col-span-3 space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-emerald-700" /> Forma de Pagamento
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                Em breve
              </span>
            </div>

            {targetPlan !== "free" && (
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <span className="text-xs font-semibold text-slate-700">Ciclo de cobrança</span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setBillingCycle("monthly")}
                    className={`rounded-md px-3 py-1 cursor-pointer ${
                      billingCycle === "monthly"
                        ? "bg-slate-900 text-white"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Mensal
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle("yearly")}
                    className={`rounded-md px-3 py-1 cursor-pointer ${
                      billingCycle === "yearly"
                        ? "bg-emerald-700 text-white"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    Anual (OFF)
                  </button>
                </div>
              </div>
            )}

            <div className="grid sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setPaymentMethod("pix")}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  paymentMethod === "pix"
                    ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <QrCode className="h-4 w-4 text-emerald-700 mb-1.5" />
                <p className="text-xs font-bold text-slate-900">Pix</p>
                <p className="text-[11px] text-slate-500">Aprovação imediata</p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod("card")}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  paymentMethod === "card"
                    ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <CreditCard className="h-4 w-4 text-emerald-700 mb-1.5" />
                <p className="text-xs font-bold text-slate-900">Cartão</p>
                <p className="text-[11px] text-slate-500">Crédito recorrente</p>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod("boleto")}
                className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                  paymentMethod === "boleto"
                    ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <Receipt className="h-4 w-4 text-emerald-700 mb-1.5" />
                <p className="text-xs font-bold text-slate-900">Boleto</p>
                <p className="text-[11px] text-slate-500">Compensação 1–2d</p>
              </button>
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-3.5 flex items-start gap-2.5 text-xs text-sky-950">
              <Info className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Checkout online em implantação</p>
                <p className="mt-0.5 text-sky-900">
                  O pagamento automatizado por{" "}
                  {paymentMethod === "pix"
                    ? "Pix"
                    : paymentMethod === "card"
                      ? "Cartão de Crédito"
                      : "Boleto"}{" "}
                  será ativado em breve. Por enquanto, nenhuma cobrança é realizada nesta tela e a
                  troca de plano só ocorre após verificação de pagamento.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled
              className="w-full rounded-xl bg-slate-200 py-3 text-xs font-bold text-slate-500 flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <Lock className="h-4 w-4" />
              {targetPlan === "free"
                ? "Confirmar mudança de plano (em breve)"
                : `Finalizar pagamento · ${formatBRL(priceCents)} (em breve)`}
            </button>
          </div>

          {/* Verificação por Código de Pagamento */}
          {isOwner && targetPlan !== "free" && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex items-start gap-2.5">
                <TicketCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Já efetuou o pagamento? Use seu Código de Verificação
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Insira o código único recebido após a confirmação do pagamento para liberar o
                    plano imediatamente.
                  </p>
                </div>
              </div>

              {codeSuccess && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                  {codeSuccess}
                </div>
              )}
              {codeError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  {codeError}
                </div>
              )}

              <form onSubmit={handleRedeemCode} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={activationCode}
                  onChange={(e) => setActivationCode(e.target.value.toUpperCase())}
                  placeholder="Ex: MIA-PRO-XXXX-XXXX-XXXX"
                  className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs font-mono tracking-wider uppercase"
                />
                <button
                  type="submit"
                  disabled={redeeming}
                  className="rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  {redeeming ? "Verificando..." : "Verificar e Ativar"}
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Coluna Direita: Resumo da Troca de Plano */}
        <div className="lg:col-span-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 sticky top-6">
            <h2 className="text-sm font-bold text-slate-900">Resumo do Pedido</h2>

            <div className="space-y-2 text-xs border-b border-slate-100 pb-3">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Plano atual</span>
                <span className="font-bold text-slate-800">{currentPlanDef.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Novo plano selecionado</span>
                <span className="font-bold text-emerald-800">{targetPlanDef.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Tipo de alteração</span>
                <span className="font-semibold text-slate-700">
                  {isUpgrade ? "Upgrade" : isDowngrade ? "Regressão (Downgrade)" : "Mesmo plano"}
                </span>
              </div>
              {targetPlan !== "free" && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Periodicidade</span>
                  <span className="font-semibold text-slate-700">
                    {billingCycle === "yearly" ? "Anual" : "Mensal"}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold text-slate-600">Total</span>
              <div className="text-right">
                <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
                  {priceCents === 0 ? "R$ 0,00" : formatBRL(priceCents)}
                </p>
                {priceCents > 0 && (
                  <p className="text-[11px] text-slate-500">
                    por {billingCycle === "yearly" ? "ano" : "mês"}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-100">
              <p className="text-[11px] font-bold text-slate-700">
                Incluído no plano {targetPlanDef.name}:
              </p>
              <ul className="space-y-1.5 text-xs text-slate-600">
                {targetPlanDef.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>

            {isSamePlan && (
              <p className="rounded-lg bg-slate-100 px-3 py-2 text-[11px] text-slate-600">
                Este já é o seu plano ativo atualmente.
              </p>
            )}

            <button
              type="button"
              onClick={() => router.push("/configuracoes")}
              className="w-full rounded-xl border border-slate-300 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancelar e voltar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PagamentoPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Carregando tela de pagamento...
        </div>
      }
    >
      <PagamentoContent />
    </Suspense>
  );
}
