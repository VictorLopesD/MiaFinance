"use client";

import { Users, Plus, CheckCircle2, Clock, CreditCard } from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { formatBRL, formatMonthLabel } from "@/lib/utils";

export default function TerceirosPage() {
  const { me, overview, selectedMonth, openTransactionModal, refreshAll, showToast } = useApp();

  const summary = overview?.thirdPartySummary;
  const thirdPartyTxs = (overview?.recentTransactions ?? []).filter((t) =>
    t.type.startsWith("third_party")
  );
  const cardMap = new Map((me?.cards ?? []).map((c) => [c.id, c.nickname]));

  async function toggleStatus(id: string, current: string) {
    await fetch("/api/transactions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id,
        status: current === "paid" ? "pending" : "paid",
        scope: "single",
      }),
    });
    await refreshAll();
    showToast("Status atualizado!");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Terceiros & Empréstimos • {formatMonthLabel(selectedMonth)}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Área isolada: compras para amigos/familiares e repasses não contaminam sua receita real
            nem seu custo de vida.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() =>
              openTransactionModal({
                type: "third_party_receivable",
                paymentMethod: "pix",
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Registrar Terceiro / Abatimento
          </button>
        </div>
      </div>

      {/* 3 KPIs de Terceiros */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-semibold text-slate-500">Total a Receber</p>
          <p className="mt-2 text-2xl font-extrabold text-emerald-700 tabular-nums">
            {formatBRL(summary?.totalReceivableCents ?? 0)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Pendente: {formatBRL(summary?.pendingReceivableCents ?? 0)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-semibold text-slate-500">Total a Repassar</p>
          <p className="mt-2 text-2xl font-extrabold text-rose-700 tabular-nums">
            {formatBRL(summary?.totalPayableCents ?? 0)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Pendente: {formatBRL(summary?.pendingPayableCents ?? 0)}
          </p>
        </div>

        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-5">
          <p className="text-xs font-semibold text-sky-900">Saldo Líquido de Terceiros</p>
          <p className="mt-2 text-2xl font-extrabold text-sky-950 tabular-nums">
            {formatBRL(summary?.netThirdPartyCents ?? 0)}
          </p>
          <p className="mt-1 text-xs text-sky-800">A Receber − A Repassar</p>
        </div>
      </div>

      {/* Lista */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5 flex items-center gap-2">
          <Users className="h-4 w-4 text-sky-700" />
          <h2 className="text-sm font-bold text-slate-900">Movimentações de Terceiros no Mês</h2>
        </div>

        {thirdPartyTxs.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 px-4">
            Nenhum lançamento de terceiros neste mês. Você pode registrar uma compra no cartão para
            um familiar ou um reembolso vinculado para abater automaticamente da fatura líquida.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {thirdPartyTxs.map((tx) => (
              <div
                key={tx.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        tx.type === "third_party_receivable"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {tx.type === "third_party_receivable" ? "A Receber" : "A Repassar"}
                    </span>
                    <span className="text-sm font-bold text-slate-900">{tx.description}</span>
                    {tx.thirdPartyPerson && (
                      <span className="text-xs text-slate-500">({tx.thirdPartyPerson})</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{tx.date.split("-").reverse().join("/")}</span>
                    {tx.deductFromCardId && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                        <CreditCard className="h-3 w-3" /> Abate na fatura:{" "}
                        {cardMap.get(tx.deductFromCardId) || "Cartão"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                    {formatBRL(tx.amountCents)}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleStatus(tx.id, tx.status)}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      tx.status === "paid"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {tx.status === "paid" ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Acertado
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5" /> Pendente
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
