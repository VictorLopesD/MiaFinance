import Link from "next/link";

export default function PrivacidadePage() {
  return (
    <div className="min-h-screen bg-slate-50 py-12 px-4">
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 shadow-sm space-y-5">
        <Link href="/" className="text-sm font-semibold text-emerald-700 hover:underline">
          ← Voltar ao MiaFinance
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">Política de Privacidade & LGPD</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Tratamos seus dados pessoais em conformidade com a Lei Geral de Proteção de Dados (Lei nº
          13.709/2018 — LGPD).
        </p>
        <ul className="list-disc pl-5 space-y-2 text-sm text-slate-600">
          <li>
            <strong>Isolamento Multi-Tenant (RLS):</strong> Seus registros financeiros ficam isolados
            por workspace no banco PostgreSQL com Row Level Security ativo.
          </li>
          <li>
            <strong>Importação de Extratos/Faturas:</strong> Arquivos enviados (OFX, CSV, XLSX, PDF)
            são processados exclusivamente em memória no servidor e descartados imediatamente após a
            confirmação ou cancelamento.
          </li>
          <li>
            <strong>Uso da IA Financeira (Mia):</strong> Enviamos apenas totais agregados e
            anonimizados do mês atual. Nunca enviamos CPF, e-mail, nomes completos de terceiros ou
            notas privadas à API de IA.
          </li>
          <li>
            <strong>Portabilidade e Esquecimento:</strong> Você pode exportar um backup completo em
            JSON/Excel ou excluir definitivamente sua conta e todos os seus dados em{" "}
            <em>Configurações → Segurança & LGPD</em>.
          </li>
        </ul>
      </div>
    </div>
  );
}
