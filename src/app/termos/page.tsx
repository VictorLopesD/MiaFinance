import Link from "next/link";

export default function TermosPage() {
  return (
    <div className="min-h-screen bg-slate-50 py-12 px-4">
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 shadow-sm space-y-5">
        <Link href="/" className="text-sm font-semibold text-emerald-700 hover:underline">
          ← Voltar ao MiaFinance
        </Link>
        <h1 className="text-2xl font-bold text-slate-900">Termos de Uso & Aviso Legal (CVM)</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          O <strong>MiaFinance</strong> é uma plataforma SaaS voltada exclusivamente para organização
          financeira pessoal e familiar. As projeções, simulações de parcelamento e respostas da
          assistente de IA <strong>Mia</strong> possuem caráter estritamente educativo e organizacional.
        </p>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>Aviso Legal (CVM):</strong> O MiaFinance não presta consultoria financeira
          regulamentada, gestão de carteira ou recomendação de compra/venda de valores mobiliários.
        </div>
        <h2 className="text-lg font-bold text-slate-900">1. Assinaturas e Regra de Respeito aos Dados</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Em caso de cancelamento ou atraso de assinatura paga, seus dados nunca são apagados nem
          sequestrados. O workspace entra em modo somente leitura, mantendo livre acesso para
          consulta e exportação completa em Excel (.xlsx) e JSON (.json).
        </p>
        <h2 className="text-lg font-bold text-slate-900">2. Segurança de Credenciais e Dados Bancários</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          O MiaFinance nunca solicita senhas bancárias, números completos de cartão de crédito ou
          códigos CVV. Recomendamos ativar a autenticação em dois fatores (2FA) em Configurações.
        </p>
      </div>
    </div>
  );
}
