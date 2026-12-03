"use client";

import { useState } from "react";
import {
  Calculator,
  Plus,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Play,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { formatBRL, formatMonthShort, parseBRLToCents } from "@/lib/utils";

interface SimDraftItem {
  id: string;
  title: string;
  paymentType: "debit_pix" | "credit_card";
  cardId: string;
  amountMode: "total" | "installment";
  amountInput: string;
  installments: number;
  startMonth: string;
}

interface SimResult {
  rows: Array<{
    month: string;
    incomeCents: number;
    baseExpensesCents: number;
    simulatedImpactCents: number;
    balanceBeforeCents: number;
    balanceAfterCents: number;
    accumulatedBeforeCents: number;
    accumulatedAfterCents: number;
    isEstimatedMonth: boolean;
    cardLimitAlerts: Array<{
      cardId: string;
      cardNickname: string;
      projectedBillCents: number;
      limitCents: number;
      exceededByCents: number;
    }>;
  }>;
  summary: {
    totalSimulatedCents: number;
    negativeMonths: string[];
    lowestProjectedBalanceCents: number;
    limitAlertsCount: number;
    limitAlerts: Array<{
      month: string;
      cardNickname: string;
      projectedBillCents: number;
      limitCents: number;
      exceededByCents: number;
    }>;
    verdict: "safe" | "caution" | "risk";
  };
}

export default function SimuladorPage() {
  const { me, selectedMonth } = useApp();
  const activeCards = (me?.cards ?? []).filter((c) => c.status === "active");

  const [horizonMonths, setHorizonMonths] = useState(12);
  const [useCarryOver, setUseCarryOver] = useState(true);
  const [estimateEmptyMonths, setEstimateEmptyMonths] = useState(true);
  const [items, setItems] = useState<SimDraftItem[]>([
    {
      id: "item-1",
      title: "Notebook / Celular",
      paymentType: activeCards.length > 0 ? "credit_card" : "debit_pix",
      cardId: activeCards[0]?.id ?? "",
      amountMode: "total",
      amountInput: "2400,00",
      installments: 10,
      startMonth: selectedMonth,
    },
  ]);

  const [result, setResult] = useState<SimResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function addItem() {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        title: "Nova compra simulada",
        paymentType: activeCards.length > 0 ? "credit_card" : "debit_pix",
        cardId: activeCards[0]?.id ?? "",
        amountMode: "total",
        amountInput: "500,00",
        installments: 3,
        startMonth: selectedMonth,
      },
    ]);
  }

  function updateItem(id: string, patch: Partial<SimDraftItem>) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((it) => it.id !== id));
  }

  async function runSimulation() {
    setError("");
    const payloadItems = items
      .map((it) => ({
        id: it.id,
        title: it.title.trim() || "Compra",
        paymentType: it.paymentType,
        cardId: it.paymentType === "credit_card" ? it.cardId || null : null,
        amountMode: it.amountMode,
        amountCents: parseBRLToCents(it.amountInput),
        installments: it.paymentType === "debit_pix" ? 1 : it.installments,
        startMonth: it.startMonth,
      }))
      .filter((it) => it.amountCents > 0);

    if (payloadItems.length === 0) {
      setError("Adicione pelo menos um item com valor maior que zero.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/simulator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseMonth: selectedMonth,
          horizonMonths,
          useCarryOver,
          estimateEmptyMonthsFromBase: estimateEmptyMonths,
          items: payloadItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Não foi possível simular.");
        return;
      }
      setResult(data);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
          Simulador de Compra (Débito & Crédito Parcelado)
        </h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Projete o impacto de uma ou múltiplas compras sobre seus dados reais antes de comprar.
        </p>
      </div>

      {/* Construtor de Cenário */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Calculator className="h-4 w-4 text-emerald-700" /> Itens do Cenário Simulado
          </h2>
          <button
            type="button"
            onClick={addItem}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Adicionar Item
          </button>
        </div>

        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-7 items-end"
            >
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Descrição da Compra
                </label>
                <input
                  type="text"
                  value={item.title}
                  onChange={(e) => updateItem(item.id, { title: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Meio</label>
                <select
                  value={item.paymentType}
                  onChange={(e) =>
                    updateItem(item.id, {
                      paymentType: e.target.value as "debit_pix" | "credit_card",
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="debit_pix">Débito / Pix</option>
                  <option value="credit_card">Cartão Crédito</option>
                </select>
              </div>

              {item.paymentType === "credit_card" ? (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Cartão
                  </label>
                  <select
                    value={item.cardId}
                    onChange={(e) => updateItem(item.id, { cardId: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="">Sem cartão específico</option>
                    {activeCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nickname}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Parcelas
                  </label>
                  <input
                    type="text"
                    disabled
                    value="À vista (1x)"
                    className="w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-2 text-xs text-slate-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Valor ({item.amountMode === "total" ? "Total" : "Parcela"})
                </label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={item.amountInput}
                    onChange={(e) => updateItem(item.id, { amountInput: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold tabular-nums"
                  />
                  <button
                    type="button"
                    title="Alternar valor total / parcela"
                    onClick={() =>
                      updateItem(item.id, {
                        amountMode: item.amountMode === "total" ? "installment" : "total",
                      })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2 text-[10px] font-bold text-slate-600 cursor-pointer"
                  >
                    {item.amountMode === "total" ? "Tot" : "Par"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {item.paymentType === "credit_card" && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Qtd (x)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={item.installments}
                      onChange={(e) =>
                        updateItem(item.id, { installments: Number(e.target.value) || 1 })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                    />
                  </div>
                )}
                <div className={item.paymentType === "debit_pix" ? "col-span-2" : ""}>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Início
                  </label>
                  <input
                    type="month"
                    value={item.startMonth}
                    onChange={(e) => updateItem(item.id, { startMonth: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => removeItem(item.id)}
                  className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  aria-label="Remover item"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Opções de Projeção */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={useCarryOver}
                onChange={(e) => setUseCarryOver(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700"
              />
              Usar Saldo Livre Acumulado (Carry-over)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={estimateEmptyMonths}
                onChange={(e) => setEstimateEmptyMonths(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700"
              />
              Estimar receita/fixas para meses futuros vazios
            </label>
            <label className="flex items-center gap-2">
              Horizonte:
              <select
                value={horizonMonths}
                onChange={(e) => setHorizonMonths(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                <option value={6}>6 meses</option>
                <option value={12}>12 meses</option>
                <option value={18}>18 meses</option>
                <option value={24}>24 meses</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={runSimulation}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            {loading ? "Calculando..." : "Simular Impacto"}
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}
      </div>

      {/* Resultado e Diagnóstico */}
      {result && (
        <div className="space-y-4">
          <div
            className={`rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              result.summary.verdict === "risk"
                ? "border-rose-300 bg-rose-50"
                : result.summary.verdict === "caution"
                ? "border-amber-300 bg-amber-50"
                : "border-emerald-300 bg-emerald-50"
            }`}
          >
            <div className="flex items-start gap-3">
              {result.summary.verdict === "risk" ? (
                <ShieldAlert className="h-6 w-6 text-rose-600 shrink-0" />
              ) : result.summary.verdict === "caution" ? (
                <AlertTriangle className="h-6 w-6 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0" />
              )}
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {result.summary.verdict === "risk"
                    ? "Alerta: este cenário compromete seu orçamento ou limite!"
                    : result.summary.verdict === "caution"
                    ? "Atenção: cabe no orçamento, mas deixa margem apertada."
                    : "Cenário saudável: cabe com folga na sua projeção!"}
                </h3>
                <p className="mt-1 text-xs text-slate-700">
                  Total simulado: <strong>{formatBRL(result.summary.totalSimulatedCents)}</strong> •
                  Menor saldo projetado:{" "}
                  <strong className="tabular-nums">
                    {formatBRL(result.summary.lowestProjectedBalanceCents)}
                  </strong>
                  {result.summary.negativeMonths.length > 0 && (
                    <>
                      {" "}
                      • Meses negativos:{" "}
                      <strong>
                        {result.summary.negativeMonths.map(formatMonthShort).join(", ")}
                      </strong>
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          {result.summary.limitAlerts.length > 0 && (
            <div className="rounded-2xl border border-rose-200 bg-white p-4 space-y-2">
              <p className="text-xs font-bold text-rose-800">
                Alertas de Estouro de Limite de Cartão:
              </p>
              {result.summary.limitAlerts.map((a, idx) => (
                <p key={idx} className="text-xs text-rose-700">
                  • <strong>{formatMonthShort(a.month)}</strong> — {a.cardNickname}: fatura
                  projetada de <strong>{formatBRL(a.projectedBillCents)}</strong> excede o limite de{" "}
                  {formatBRL(a.limitCents)} em <strong>{formatBRL(a.exceededByCents)}</strong>.
                </p>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 overflow-x-auto">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Tabela Mês a Mês (Saldo Antes vs. Depois da Simulação)
            </h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-left">Mês</th>
                  <th className="py-2 text-right">Receita</th>
                  <th className="py-2 text-right">Despesas Base</th>
                  <th className="py-2 text-right">Simulação</th>
                  <th className="py-2 text-right">Saldo Antes</th>
                  <th className="py-2 text-right">Saldo Depois</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows.map((r) => {
                  const afterVal = useCarryOver ? r.accumulatedAfterCents : r.balanceAfterCents;
                  const beforeVal = useCarryOver ? r.accumulatedBeforeCents : r.balanceBeforeCents;
                  return (
                    <tr key={r.month} className={afterVal < 0 ? "bg-rose-50/70" : ""}>
                      <td className="py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                        {formatMonthShort(r.month)}
                        {r.isEstimatedMonth && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500">
                            estimado
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-emerald-700">
                        {formatBRL(r.incomeCents)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-slate-600">
                        {formatBRL(r.baseExpensesCents)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums font-bold text-indigo-700">
                        {r.simulatedImpactCents > 0 ? `− ${formatBRL(r.simulatedImpactCents)}` : "—"}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-slate-700">
                        {formatBRL(beforeVal)}
                      </td>
                      <td
                        className={`py-2.5 text-right tabular-nums font-extrabold ${
                          afterVal < 0 ? "text-rose-700" : "text-emerald-700"
                        }`}
                      >
                        {formatBRL(afterVal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
