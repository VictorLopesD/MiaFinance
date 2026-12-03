"use client";

import { useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Users, CheckCircle2 } from "lucide-react";

export default function AceitarConvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function acceptInvite() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/workspaces/invites", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Não foi possível aceitar o convite.");
        return;
      }
      setDone(true);
      setTimeout(() => {
        router.push("/dashboard");
        router.refresh();
      }, 1200);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-lg text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 mx-auto mb-4">
          {done ? <CheckCircle2 className="h-6 w-6" /> : <Users className="h-6 w-6" />}
        </div>
        <h1 className="text-xl font-bold text-slate-900">
          {done ? "Convite aceito!" : "Convite para Workspace Compartilhado"}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {done
            ? "Redirecionando você para o painel financeiro compartilhado..."
            : "Você foi convidado(a) para gerenciar finanças em conjunto no MiaFinance. Certifique-se de estar logado com o e-mail convidado."}
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        {!done && (
          <div className="mt-6 space-y-3">
            <button
              onClick={acceptInvite}
              disabled={loading}
              className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              {loading ? "Conectando..." : "Aceitar convite e entrar"}
            </button>
            <div className="flex items-center justify-center gap-4 text-xs text-slate-500">
              <Link href="/login" className="text-emerald-700 font-semibold hover:underline">
                Fazer login
              </Link>
              <span>•</span>
              <Link href="/cadastro" className="text-emerald-700 font-semibold hover:underline">
                Criar conta primeiro
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
