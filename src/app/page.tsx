import Link from "next/link";
import {
  ShieldCheck,
  Sparkles,
  Users,
  CreditCard,
  PiggyBank,
  FileSpreadsheet,
  Calculator,
  Smartphone,
  Check,
  ArrowRight,
  Lock,
} from "lucide-react";
import { PLANS } from "@/lib/billing/plans";
import { formatBRL } from "@/lib/utils";
import { getAuthContext } from "@/lib/security/session";

export default async function LandingPage() {
  const auth = await getAuthContext();
  const planList = [PLANS.free, PLANS.essential, PLANS.pro];

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/70 via-white to-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-800 text-white font-bold shadow-sm">
              M
            </div>
            <div>
              <span className="text-lg font-extrabold tracking-tight text-slate-900">
                Mia<span className="text-emerald-700">Finance</span>
              </span>
              <span className="hidden sm:inline-block ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                Desktop & Mobile PWA
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#recursos" className="hover:text-emerald-700 transition-colors">
              Recursos
            </a>
            <a href="#seguranca" className="hover:text-emerald-700 transition-colors">
              Segurança
            </a>
            <a href="#planos" className="hover:text-emerald-700 transition-colors">
              Planos
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            {auth ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
              >
                Abrir Painel <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  Entrar
                </Link>
                <Link
                  href="/cadastro"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
                >
                  Começar Grátis
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-6xl px-4 pt-12 pb-16 sm:px-6 sm:pt-20 sm:pb-24">
        <div className="mx-auto max-w-3xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 mb-6">
            <Sparkles className="h-3.5 w-3.5" />
            14 dias grátis do Plano Pro • Instalável no celular e no computador
          </div>

          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl leading-tight">
            Paz financeira de verdade —{" "}
            <span className="bg-gradient-to-r from-emerald-700 to-teal-600 bg-clip-text text-transparent">
              sozinho ou em casal
            </span>
          </h1>

          <p className="mt-5 text-base text-slate-600 sm:text-lg leading-relaxed">
            O único controle financeiro que une <strong>Cofre de Estabilização</strong> (para
            pausar dívidas sem distorcer seu mês), <strong>Finanças Compartilhadas</strong>,{" "}
            <strong>Importação de Extratos/Faturas</strong>,{" "}
            <strong>Simulador de Parcelas</strong> e a consultora de IA <strong>Mia</strong> com
            segurança bancária.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/cadastro"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3.5 text-base font-semibold text-white shadow-md shadow-emerald-700/20 hover:bg-emerald-800 transition-all"
            >
              Criar minha conta segura <ArrowRight className="h-4 w-4" />
            </Link>
            <a
              href="#planos"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-base font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Ver planos e preços
            </a>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-emerald-600" /> Nunca pedimos senha do banco nem CVV
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> PostgreSQL RLS + 2FA TOTP
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-emerald-600" /> App instalável (PWA)
            </span>
          </div>
        </div>
      </section>

      {/* Recursos */}
      <section id="recursos" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            8 módulos integrados em uma única fonte de verdade
          </h2>
          <p className="mt-3 text-slate-600">
            Cada lançamento atualiza automaticamente o Dashboard, o Checklist de Contas, a
            projeção de Cartões e o Simulador.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              icon: PiggyBank,
              title: "Reserva Pague-se Primeiro + Carry-over",
              desc: "Acompanhe quantos meses de custo essencial sua reserva já cobre e acumule automaticamente sobras positivas para meses futuros.",
            },
            {
              icon: CreditCard,
              title: "Cartões Ativos & Cofre de Estabilização",
              desc: "Isole dívidas ou cartões pausados fora do fluxo mensal para recuperar o fôlego e gere acordos parcelados negociados quando estiver pronto.",
            },
            {
              icon: Users,
              title: "Modo Casal & Terceiros Isolados",
              desc: "Convide seu parceiro(a) por link seguro, etiquete gastos por responsável e abata reembolsos de terceiros direto da fatura sem inflar sua receita.",
            },
            {
              icon: FileSpreadsheet,
              title: "Importação Inteligente (OFX, CSV, XLSX, PDF)",
              desc: "Deduplicação automática por hash, detecção de compras parceladas (02/10) e remoção imediata do arquivo original após a revisão.",
            },
            {
              icon: Calculator,
              title: "Simulador de Compras & Parcelas",
              desc: "Teste comprar no Pix ou parcelado no cartão antes de passar na maquininha e veja em qual mês o saldo ou limite ficaria comprometido.",
            },
            {
              icon: Sparkles,
              title: "Consultora IA Mia (100% Anonimizada)",
              desc: "Peça diagnósticos mensais ou digite 'Gastei R$ 120 no mercado no Pix' para gerar um card de confirmação — sem enviar dados pessoais à IA.",
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-md transition-shadow"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 mb-4">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Segurança */}
      <section id="seguranca" className="bg-slate-900 text-white py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-2 items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" /> Cibersegurança de Nível Financeiro
              </span>
              <h2 className="mt-4 text-2xl sm:text-3xl font-bold">
                Construído desde o dia 1 para proteger dados financeiros reais
              </h2>
              <p className="mt-3 text-slate-300 text-sm sm:text-base leading-relaxed">
                Nada de dados sensíveis em <code>localStorage</code> ou chaves expostas no navegador.
                Cada conta vive em um workspace isolado com múltiplas camadas de defesa.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                "Isolamento Multi-Tenant com PostgreSQL Row Level Security (RLS)",
                "Senhas com Argon2id, Cookies HttpOnly e 2FA (TOTP + códigos de recuperação)",
                "Criptografia AES-256-GCM para notas privadas e segredos",
                "Zero escopo PCI-DSS: nunca coletamos número completo de cartão ou CVV",
                "Arquivos de extrato validados por magic bytes e descartados após importação",
                "Conformidade LGPD: exportação Excel/JSON e exclusão definitiva a 1 clique",
              ].map((feat) => (
                <div
                  key={feat}
                  className="flex items-start gap-2.5 rounded-xl bg-white/5 border border-white/10 p-3.5 text-xs sm:text-sm text-slate-200"
                >
                  <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Planos */}
      <section id="planos" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            Planos transparentes, sem surpresas
          </h2>
          <p className="mt-3 text-slate-600">
            Comece com 14 dias grátis do plano Pro. Se decidir não renovar, seus dados continuam
            visíveis e exportáveis em Excel e JSON.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          {planList.map((plan) => {
            const isPopular = plan.id === "essential";
            return (
              <div
                key={plan.id}
                className={`relative flex flex-col rounded-2xl border p-6 bg-white ${
                  isPopular
                    ? "border-emerald-600 shadow-lg ring-1 ring-emerald-600"
                    : "border-slate-200 shadow-sm"
                }`}
              >
                {isPopular && (
                  <span className="absolute -top-3 left-6 rounded-full bg-emerald-700 px-3 py-1 text-xs font-semibold text-white">
                    Mais escolhido por casais
                  </span>
                )}
                <h3 className="text-lg font-bold text-slate-900">{plan.name}</h3>
                <p className="mt-1 text-xs text-slate-500">{plan.tagline}</p>

                <div className="mt-5 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
                    {plan.monthlyPriceCents === 0 ? "R$ 0" : formatBRL(plan.monthlyPriceCents)}
                  </span>
                  {plan.monthlyPriceCents > 0 && (
                    <span className="text-sm text-slate-500">/mês</span>
                  )}
                </div>
                {plan.yearlyPriceCents > 0 && (
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    ou {formatBRL(plan.yearlyPriceCents)}/ano (até 25% OFF)
                  </p>
                )}

                <ul className="mt-6 space-y-2.5 flex-1">
                  {plan.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2 text-sm text-slate-700">
                      <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  href="/cadastro"
                  className={`mt-6 inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                    isPopular
                      ? "bg-emerald-700 text-white hover:bg-emerald-800"
                      : "bg-slate-100 text-slate-900 hover:bg-slate-200"
                  }`}
                >
                  {plan.monthlyPriceCents === 0 ? "Criar conta grátis" : "Testar 14 dias grátis"}
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <p>
            © {new Date().getFullYear()} MiaFinance. Ferramenta de organização financeira pessoal —
            não constitui consultoria de investimentos regulamentada (CVM).
          </p>
          <div className="flex items-center gap-4">
            <Link href="/termos" className="hover:text-emerald-700">
              Termos de Uso
            </Link>
            <Link href="/privacidade" className="hover:text-emerald-700">
              Privacidade & LGPD
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
