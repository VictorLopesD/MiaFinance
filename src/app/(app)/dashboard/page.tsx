"use client";

import { useState } from "react";
import Link from "next/link";
import {
  TrendingUp,
  Wallet,
  CreditCard,
  Sparkles,
  PiggyBank,
  ShieldAlert,
  SlidersHorizontal,
  Edit3,
  Layers,
  X,
  ArrowUpRight,
} from "lucide-react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { useApp } from "@/components/providers/AppProvider";
import { formatBRL, formatMonthLabel, parseBRLToCents } from "@/lib/utils";

export default function DashboardPage() {
  const { me, overview, selectedMonth, loading, openTransactionModal, refreshAll, showToast } =
    useApp();

  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [budgetDrafts, setBudgetDrafts] = useState<Record<string, string>>({});
  const [savingBudgets, setSavingBudgets] = useState(false);
  const [carryOverOpen, setCarryOverOpen] = useState(false);
  const [carryOverStart, setCarryOverStart] = useState(
    me?.workspace.carryOverStartMonth || selectedMonth
  );

  if (loading || !overview || !me) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-200/70" />
          ))}
        </div>
        <div className="h-64 rounded-2xl bg-slate-200/70" />
      </div>
    );
  }

  const { kpis, carryOver, emergencyFund, stabilizationVault, categoryDistribution, categoryBudgets } =
    overview;

  function openBudgetModal() {
    const map: Record<string, string> = {};
    for (const c of me!.categories.filter((cat) => cat.type === "expense")) {
      map[c.id] = c.monthlyBudgetCents
        ? (c.monthlyBudgetCents / 100).toFixed(2).replace(".", ",")
        : "";
    }
    setBudgetDrafts(map);
    setBudgetModalOpen(true);
  }

  async function saveBudgets(e: React.FormEvent) {
    e.preventDefault();
    setSavingBudgets(true);
    try {
      const payload = Object.entries(budgetDrafts).map(([id, val]) => ({
        id,
        monthlyBudgetCents: val.trim() ? parseBRLToCents(val) : null,
      }));
      const res = await fetch("/api/workspaces", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryBudgets: payload }),
      });
      if (res.ok) {
        await refreshAll();
        setBudgetModalOpen(false);
        showToast("Tetos mensais atualizados!");
      }
    } finally {
      setSavingBudgets(false);
    }
  }

  async function toggleCarryOver(enabled: boolean, startMonth?: string) {
    const res = await fetch("/api/workspaces", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        carryOverEnabled: enabled,
        carryOverStartMonth: startMonth || me?.workspace.carryOverStartMonth || selectedMonth,
      }),
    });
    if (res.ok) {
      await refreshAll();
      setCarryOverOpen(false);
      showToast(enabled ? "Modo Carry-over ativado!" : "Modo Carry-over desativado.");
    }
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            Visão Mensal • {formatMonthLabel(selectedMonth)}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Clique em qualquer indicador para abrir o extrato já filtrado.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCarryOverStart(me.workspace.carryOverStartMonth || selectedMonth);
            setCarryOverOpen((v) => !v);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            carryOver.enabled
              ? "border-emerald-300 bg-emerald-50 text-emerald-800"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Carry-over: {carryOver.enabled ? "Ativo" : "Desativado"}
        </button>
      </div>

      {/* Configurador rápido de Carry-over */}
      {carryOverOpen && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1 max-w-xl">
            <p className="text-sm font-bold text-emerald-950">
              Modo Saldo Livre Acumulado (Carry-over)
            </p>
            <p className="text-xs text-emerald-800">
              Sobras positivas acumulam para os meses seguintes e cobrem automaticamente déficits
              futuros. Escolha o mês inicial da acumulação:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={carryOverStart}
              onChange={(e) => setCarryOverStart(e.target.value)}
              className="rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold"
            />
            <button
              type="button"
              onClick={() => toggleCarryOver(true, carryOverStart)}
              className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              Ativar / Salvar
            </button>
            {carryOver.enabled && (
              <button
                type="button"
                onClick={() => toggleCarryOver(false)}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Desativar
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4 KPIs Operacionais (clicáveis -> Extrato filtrado) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Link
          href="/extrato?type=income"
          className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-emerald-300 hover:shadow-md transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Receita Líquida Real</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
            {formatBRL(kpis.realIncomeCents)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 flex items-center justify-between">
            <span>Exclui repasses de terceiros</span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-emerald-600" />
          </p>
        </Link>

        <Link
          href="/extrato?type=expense&payment=non_card"
          className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-sky-300 hover:shadow-md transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Contas Fixas + Variáveis</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatBRL(kpis.nonCardExpensesCents)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 flex items-center justify-between">
            <span>Pix, débito, boleto e dinheiro</span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-sky-600" />
          </p>
        </Link>

        <Link
          href="/extrato?type=expense&payment=credit_card"
          className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs hover:border-indigo-300 hover:shadow-md transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Cartões Ativos no Mês</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <CreditCard className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-extrabold text-indigo-700 tabular-nums">
            {formatBRL(kpis.activeCardsNetCents)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 flex items-center justify-between">
            <span>{overview.activeCardsSummary.length} cartão(ões) líquido(s)</span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-indigo-600" />
          </p>
        </Link>

        <Link
          href="/extrato"
          className={`group rounded-2xl border p-4 shadow-2xs hover:shadow-md transition-all ${
            kpis.freeBalanceCents >= 0
              ? "border-emerald-200 bg-gradient-to-br from-emerald-600 to-teal-700 text-white"
              : "border-rose-200 bg-gradient-to-br from-rose-600 to-red-700 text-white"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white/85">Saldo Livre do Mês</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15">
              <Sparkles className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-extrabold tabular-nums">
            {formatBRL(kpis.freeBalanceCents)}
          </p>
          <p className="mt-1 text-[11px] text-white/80">
            Receita Real − Contas − Cartões Ativos
          </p>
        </Link>
      </div>

      {/* Painel Carry-over (quando ativo) */}
      {carryOver.enabled && (
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Layers className="h-4 w-4 text-emerald-700" />
              Saldo Livre Acumulado (Carry-over desde {carryOver.startMonth})
            </h2>
            {carryOver.usedFromAccumulatedCents > 0 && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                Déficit coberto pela reserva acumulada
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-[11px] text-slate-500">Saldo Acumulado Anterior</p>
              <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                {formatBRL(carryOver.previousAccumulatedCents)}
              </p>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <p className="text-[11px] text-amber-800">Usado da Reserva Acumulada</p>
              <p className="mt-1 text-base font-bold text-amber-900 tabular-nums">
                {formatBRL(carryOver.usedFromAccumulatedCents)}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3">
              <p className="text-[11px] text-emerald-800">Receita Efetiva</p>
              <p className="mt-1 text-base font-bold text-emerald-900 tabular-nums">
                {formatBRL(carryOver.effectiveIncomeCents)}
              </p>
            </div>
            <div className="rounded-xl bg-teal-50 p-3">
              <p className="text-[11px] text-teal-800">Saldo Acumulado Final</p>
              <p className="mt-1 text-base font-bold text-teal-900 tabular-nums">
                {formatBRL(carryOver.finalAccumulatedCents)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Banners Prioritários: Reserva de Emergência & Cofre de Estabilização */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Link
          href="/reserva"
          className="rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50/70 p-4 flex items-center justify-between gap-4 hover:shadow-sm transition-shadow"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <PiggyBank className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-bold text-emerald-950">
                  Reserva de Emergência (“Pague-se Primeiro”)
                </p>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    emergencyFund.monthStatus === "done"
                      ? "bg-emerald-200 text-emerald-900"
                      : emergencyFund.monthStatus === "pending"
                      ? "bg-amber-200 text-amber-900"
                      : "bg-white text-slate-600 border border-slate-200"
                  }`}
                >
                  {emergencyFund.monthStatus === "done"
                    ? "Aporte do mês concluído"
                    : emergencyFund.monthStatus === "pending"
                    ? "Aporte em andamento"
                    : "Aporte pendente no mês"}
                </span>
              </div>
              <p className="mt-1 text-xs text-emerald-800">
                Acumulado: <strong>{formatBRL(emergencyFund.totalAccumulatedCents)}</strong> (
                {emergencyFund.percentOfGoal}% da meta • cobre{" "}
                <strong>{emergencyFund.monthsCovered} meses</strong> essenciais)
              </p>
            </div>
          </div>
          <ArrowUpRight className="h-5 w-5 text-emerald-700 shrink-0" />
        </Link>

        <Link
          href="/cartoes"
          className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50/60 p-4 flex items-center justify-between gap-4 hover:shadow-sm transition-shadow"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950">
                Cofre de Regularização Futura (Modo Estabilização)
              </p>
              <p className="mt-1 text-xs text-amber-900">
                {stabilizationVault.pausedCardsCount > 0 ? (
                  <>
                    <strong>{formatBRL(stabilizationVault.totalPausedDebtCents)}</strong> congelados
                    em {stabilizationVault.pausedCardsCount} cartão(ões) pausado(s) —{" "}
                    <em>protegidos fora do seu Saldo Livre mensal</em>.
                  </>
                ) : (
                  "Nenhuma dívida/cartão pausado no Cofre. Você pode isolar cartões em renegociação na aba Cartões."
                )}
              </p>
            </div>
          </div>
          <ArrowUpRight className="h-5 w-5 text-amber-700 shrink-0" />
        </Link>
      </div>

      {/* Gráfico de Rosca + Tetos Mensais */}
      <div className="grid gap-5 lg:grid-cols-5">
        {/* Gráfico de Rosca (Doughnut) */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 mb-3">
            Distribuição de Gastos por Categoria
          </h2>

          {categoryDistribution.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-56 text-center text-xs text-slate-400">
              <p>Nenhuma despesa registrada neste mês.</p>
              <button
                type="button"
                onClick={() => openTransactionModal()}
                className="mt-3 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                + Adicionar primeiro gasto
              </button>
            </div>
          ) : (
            <>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryDistribution}
                      dataKey="totalCents"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {categoryDistribution.map((entry, idx) => (
                        <Cell key={entry.categoryId || idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value) => formatBRL(Number(value))}
                      contentStyle={{
                        borderRadius: "12px",
                        border: "1px solid #e2e8f0",
                        fontSize: "12px",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {categoryDistribution.map((cat, idx) => (
                  <div
                    key={cat.categoryId || idx}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="flex items-center gap-2 text-slate-700 truncate">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums shrink-0 ml-2">
                      {formatBRL(cat.totalCents)}{" "}
                      <span className="text-slate-400 font-normal">({cat.percentage}%)</span>
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Tetos Mensais de Gastos */}
        <div className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Tetos Mensais de Gastos (Orçamentos)
              </h2>
              <p className="text-xs text-slate-500">
                Alerta amarelo a partir de 80% e vermelho ao estourar 100%.
              </p>
            </div>
            <button
              type="button"
              onClick={openBudgetModal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> Editar Metas
            </button>
          </div>

          {categoryBudgets.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              Nenhum teto configurado. Clique em &quot;Editar Metas&quot; para definir limites por
              categoria.
            </p>
          ) : (
            <div className="space-y-3.5 max-h-80 overflow-y-auto pr-1">
              {categoryBudgets.map((b) => {
                const barColor =
                  b.alertLevel === "exceeded"
                    ? "bg-rose-600"
                    : b.alertLevel === "warning"
                    ? "bg-amber-500"
                    : "bg-emerald-600";
                const badgeClass =
                  b.alertLevel === "exceeded"
                    ? "bg-rose-100 text-rose-800"
                    : b.alertLevel === "warning"
                    ? "bg-amber-100 text-amber-800"
                    : "bg-emerald-50 text-emerald-800";

                return (
                  <div key={b.categoryId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: b.color }}
                        />
                        {b.name}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600 tabular-nums">
                          <strong>{formatBRL(b.spentCents)}</strong> / {formatBRL(b.budgetCents)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${badgeClass}`}
                        >
                          {b.percent}%
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${Math.min(100, b.percent)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Últimos Lançamentos do Mês */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-bold text-slate-900">Últimos Lançamentos do Mês</h2>
          <Link href="/extrato" className="text-xs font-semibold text-emerald-700 hover:underline">
            Ver extrato completo →
          </Link>
        </div>

        {overview.recentTransactions.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            Nenhum lançamento neste mês ainda. Use &quot;+ Novo Lançamento&quot; ou importe um
            extrato OFX/CSV/PDF.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {overview.recentTransactions.slice(0, 8).map((tx) => (
              <div
                key={tx.id}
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
                className="flex items-center justify-between gap-3 py-3 hover:bg-slate-50 -mx-2 px-2 rounded-xl transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate flex items-center gap-1.5">
                    {tx.description}
                    {tx.isInternalTransfer && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                        Transferência interna
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {tx.date.split("-").reverse().join("/")} • {tx.categoryName}
                    {tx.cardNickname ? ` • ${tx.cardNickname}` : ` • ${tx.paymentMethod.toUpperCase()}`}
                    {tx.responsibleTagName ? ` • ${tx.responsibleTagName}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      tx.type === "income"
                        ? "text-emerald-700"
                        : tx.type.startsWith("third_party")
                        ? "text-sky-700"
                        : "text-slate-900"
                    }`}
                  >
                    {tx.type === "income" ? "+" : "-"} {formatBRL(tx.amountCents)}
                  </span>
                  <Edit3 className="h-3.5 w-3.5 text-slate-400" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal de Edição de Metas / Tetos */}
      {budgetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h3 className="text-sm font-bold text-slate-900">Editar Tetos Mensais por Categoria</h3>
              <button
                type="button"
                onClick={() => setBudgetModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={saveBudgets} className="p-5 space-y-3">
              {me.categories
                .filter((c) => c.type === "expense")
                .map((cat) => (
                  <div key={cat.id} className="flex items-center justify-between gap-3">
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      {cat.name}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={budgetDrafts[cat.id] ?? ""}
                      onChange={(e) =>
                        setBudgetDrafts((prev) => ({ ...prev, [cat.id]: e.target.value }))
                      }
                      placeholder="Sem teto"
                      className="w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-right tabular-nums"
                    />
                  </div>
                ))}
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBudgetModalOpen(false)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingBudgets}
                  className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  {savingBudgets ? "Salvando..." : "Salvar Tetos"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
