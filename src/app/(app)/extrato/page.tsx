"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Search, CheckCircle2, Clock, AlertCircle, Edit3, Plus } from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { formatBRL, formatMonthLabel } from "@/lib/utils";

function ExtratoContent() {
  const searchParams = useSearchParams();
  const { me, overview, selectedMonth, openTransactionModal, refreshAll, showToast } = useApp();

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>(searchParams.get("type") || "all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [paymentFilter, setPaymentFilter] = useState<string>(searchParams.get("payment") || "all");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const filtered = useMemo(() => {
    const list = overview?.recentTransactions ?? [];
    return list.filter((t) => {
      if (query.trim()) {
        const q = query.toLowerCase();
        const hay = `${t.description} ${t.categoryName} ${t.cardNickname || ""} ${
          t.responsibleTagName || ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (typeFilter === "expense" && t.type !== "expense") return false;
      if (typeFilter === "income" && t.type !== "income") return false;
      if (typeFilter === "third_party" && !t.type.startsWith("third_party")) return false;

      if (categoryFilter !== "all" && t.categoryId !== categoryFilter) return false;

      if (paymentFilter === "non_card" && (t.cardId || t.paymentMethod === "credit_card")) {
        return false;
      } else if (
        paymentFilter === "credit_card" &&
        !t.cardId &&
        t.paymentMethod !== "credit_card"
      ) {
        return false;
      } else if (
        paymentFilter !== "all" &&
        paymentFilter !== "non_card" &&
        paymentFilter !== "credit_card"
      ) {
        if (paymentFilter.startsWith("card:")) {
          if (t.cardId !== paymentFilter.slice(5)) return false;
        } else if (t.paymentMethod !== paymentFilter) {
          return false;
        }
      }

      if (statusFilter !== "all" && t.computedStatus !== statusFilter) return false;

      return true;
    });
  }, [overview, query, typeFilter, categoryFilter, paymentFilter, statusFilter]);

  async function togglePaid(id: string, currentStatus: string) {
    const nextStatus = currentStatus === "paid" ? "pending" : "paid";
    const res = await fetch("/api/transactions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: nextStatus, scope: "single" }),
    });
    if (res.ok) {
      await refreshAll();
      showToast(nextStatus === "paid" ? "Marcado como pago/recebido!" : "Voltou para pendente.");
    }
  }

  const totalFilteredCents = filtered.reduce(
    (acc, t) => acc + (t.type === "income" ? t.amountCents : -t.amountCents),
    0
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Extrato & Lançamentos • {formatMonthLabel(selectedMonth)}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {filtered.length} lançamento(s) • Saldo filtrado:{" "}
            <strong className="tabular-nums">{formatBRL(totalFilteredCents)}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={() => openTransactionModal()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Novo Lançamento
        </button>
      </div>

      {/* Filtros combináveis */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar descrição..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
        >
          <option value="all">Todos os Tipos</option>
          <option value="expense">Despesas</option>
          <option value="income">Receitas</option>
          <option value="third_party">Terceiros</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
        >
          <option value="all">Todas Categorias</option>
          {(me?.categories ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
        >
          <option value="all">Todas Formas / Cartões</option>
          <option value="non_card">Fora de Cartão (Pix/Débito/Boleto)</option>
          <option value="credit_card">Todos Cartões de Crédito</option>
          <option value="pix">Pix</option>
          <option value="debit">Débito</option>
          <option value="boleto">Boleto</option>
          {(me?.cards ?? []).map((c) => (
            <option key={c.id} value={`card:${c.id}`}>
              Cartão: {c.nickname}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
        >
          <option value="all">Todos Status</option>
          <option value="paid">Pago / Recebido</option>
          <option value="pending">Pendente</option>
          <option value="due_today">Vence Hoje</option>
          <option value="overdue">Atrasado</option>
        </select>
      </div>

      {/* Lista */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            Nenhum lançamento encontrado com os filtros atuais.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((tx) => {
              const statusMeta =
                tx.computedStatus === "paid"
                  ? { label: tx.type === "income" ? "Recebido" : "Pago", cls: "bg-emerald-100 text-emerald-800", icon: CheckCircle2 }
                  : tx.computedStatus === "overdue"
                  ? { label: "Atrasado", cls: "bg-rose-100 text-rose-800", icon: AlertCircle }
                  : tx.computedStatus === "due_today"
                  ? { label: "Vence Hoje", cls: "bg-amber-100 text-amber-900", icon: Clock }
                  : { label: "Pendente", cls: "bg-slate-100 text-slate-600", icon: Clock };
              const StatusIcon = statusMeta.icon;

              return (
                <div
                  key={tx.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3.5 hover:bg-slate-50/80 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => togglePaid(tx.id, tx.status)}
                      title="Alternar pago/pendente"
                      className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 cursor-pointer ${statusMeta.cls}`}
                    >
                      <StatusIcon className="h-3.5 w-3.5" />
                      {statusMeta.label}
                    </button>

                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {tx.description}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span>{tx.date.split("-").reverse().join("/")}</span>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: tx.categoryColor }}
                          />
                          {tx.categoryName}
                        </span>
                        <span>•</span>
                        <span>{tx.cardNickname || tx.paymentMethod.toUpperCase()}</span>
                        {tx.responsibleTagName && (
                          <>
                            <span>•</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                              {tx.responsibleTagName}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 pl-2">
                    <span
                      className={`text-sm font-extrabold tabular-nums ${
                        tx.type === "income"
                          ? "text-emerald-700"
                          : tx.type.startsWith("third_party")
                          ? "text-sky-700"
                          : "text-slate-900"
                      }`}
                    >
                      {tx.type === "income" ? "+" : "-"} {formatBRL(tx.amountCents)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openTransactionModal({
                          id: tx.id,
                          description: tx.description,
                          type: tx.type as "expense" | "income",
                          amountCents: tx.amountCents,
                          date: tx.date,
                          dueDate: tx.dueDate,
                          referenceMonth: tx.referenceMonth,
                          paymentMethod: tx.paymentMethod as "pix",
                          categoryId: tx.categoryId,
                          cardId: tx.cardId,
                          responsibleTagId: tx.responsibleTagId,
                          status: tx.status as "paid" | "pending",
                          recurringRuleId: tx.recurringRuleId,
                          thirdPartyPerson: tx.thirdPartyPerson,
                          deductFromCardId: tx.deductFromCardId,
                          notes: tx.notes,
                        })
                      }
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
                      aria-label="Editar lançamento"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ExtratoPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-slate-400">Carregando extrato...</div>}>
      <ExtratoContent />
    </Suspense>
  );
}
