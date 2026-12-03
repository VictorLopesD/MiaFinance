"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Repeat,
  Plus,
  Trash2,
  Calendar,
  X,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import type { ChecklistItem } from "@/lib/finance/metrics";
import { formatBRL, formatMonthLabel, parseBRLToCents, todayYYYYMMDD } from "@/lib/utils";

interface RecurringRuleRow {
  id: string;
  title: string;
  type: string;
  defaultAmountCents: number;
  defaultDueDay: number;
  paymentMethod: string;
  active: boolean;
}

export default function ContasPage() {
  const { me, overview, selectedMonth, refreshAll, showToast } = useApp();
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "paid" | "overdue">("all");
  const [rules, setRules] = useState<RecurringRuleRow[]>([]);

  // Modal de Validação de Pagamento
  const [validatingItem, setValidatingItem] = useState<ChecklistItem | null>(null);
  const [paidAmountInput, setPaidAmountInput] = useState("");
  const [paidDateInput, setPaidDateInput] = useState(todayYYYYMMDD());
  const [dueDateEdit, setDueDateEdit] = useState("");

  // Nova Conta Recorrente
  const [recTitle, setRecTitle] = useState("");
  const [recAmount, setRecAmount] = useState("");
  const [recDay, setRecDay] = useState("10");
  const [recMethod, setRecMethod] = useState<"pix" | "boleto" | "debit">("boleto");
  const [recCatId, setRecCatId] = useState("");

  async function loadRules() {
    const res = await fetch("/api/recurring", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setRules(data.rules || []);
    }
  }

  useEffect(() => {
    loadRules();
  }, []);

  const checklist = overview?.checklist;
  const items = (checklist?.items ?? []).filter((item) => {
    if (statusFilter === "all") return true;
    if (statusFilter === "paid") return item.status === "paid";
    if (statusFilter === "overdue") return item.status === "overdue";
    return item.status !== "paid";
  });

  function openValidateModal(item: ChecklistItem) {
    setValidatingItem(item);
    setPaidAmountInput(
      ((item.paidAmountCents ?? item.amountCents) / 100).toFixed(2).replace(".", ",")
    );
    setPaidDateInput(todayYYYYMMDD());
    setDueDateEdit(item.dueDate);
  }

  async function confirmPayment(markAsPaid: boolean) {
    if (!validatingItem) return;
    const paidAmountCents = parseBRLToCents(paidAmountInput);

    if (validatingItem.kind === "card_statement" && validatingItem.cardId) {
      await fetch("/api/cards", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pay_statement",
          cardId: validatingItem.cardId,
          referenceMonth: selectedMonth,
          statementStatus: markAsPaid ? "paid" : "pending",
          paidAmountCents: markAsPaid ? paidAmountCents : null,
          paidAt: markAsPaid ? paidDateInput : null,
        }),
      });
      if (dueDateEdit && dueDateEdit !== validatingItem.dueDate) {
        await fetch("/api/cards", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_due_date",
            cardId: validatingItem.cardId,
            referenceMonth: selectedMonth,
            dueDateOverride: dueDateEdit,
          }),
        });
      }
    } else if (validatingItem.transactionId) {
      await fetch("/api/transactions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: validatingItem.transactionId,
          scope: "single",
          status: markAsPaid ? "paid" : "pending",
          paidAmountCents: markAsPaid ? paidAmountCents : null,
          paidAt: markAsPaid ? paidDateInput : null,
          dueDate: dueDateEdit || validatingItem.dueDate,
        }),
      });
    }

    setValidatingItem(null);
    await refreshAll();
    showToast(markAsPaid ? "Pagamento validado!" : "Conta atualizada.");
  }

  async function createRecurringRule(e: React.FormEvent) {
    e.preventDefault();
    const defaultAmountCents = parseBRLToCents(recAmount);
    if (!recTitle.trim() || defaultAmountCents <= 0) return;
    const res = await fetch("/api/recurring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: recTitle.trim(),
        type: "expense",
        defaultAmountCents,
        defaultDueDay: Number(recDay) || 10,
        paymentMethod: recMethod,
        categoryId: recCatId || null,
        startMonth: selectedMonth,
      }),
    });
    if (res.ok) {
      setRecTitle("");
      setRecAmount("");
      await Promise.all([loadRules(), refreshAll()]);
      showToast("Conta recorrente cadastrada!");
    }
  }

  async function deleteRule(id: string) {
    await fetch("/api/recurring", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await loadRules();
    showToast("Regra recorrente removida.");
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
          Contas & Pagamentos • {formatMonthLabel(selectedMonth)}
        </h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Checklist sincronizado com o Extrato: despesas fora de cartão + faturas líquidas dos
          cartões ativos (cartões pausados ficam de fora).
        </p>
      </div>

      {/* Barra de Progresso */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold text-slate-900">
            {checklist?.paidCount ?? 0} de {checklist?.totalCount ?? 0} contas pagas —{" "}
            <span className="text-emerald-700">{checklist?.progressPercent ?? 0}%</span>
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            Pago: <strong>{formatBRL(checklist?.paidTotalCents ?? 0)}</strong> de{" "}
            <strong>{formatBRL(checklist?.totalAmountCents ?? 0)}</strong>
          </p>
        </div>
        <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 transition-all"
            style={{ width: `${checklist?.progressPercent ?? 0}%` }}
          />
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {[
            { id: "all", label: "Todas" },
            { id: "pending", label: "Pendentes" },
            { id: "paid", label: "Pagas" },
            { id: "overdue", label: "Atrasadas" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id as typeof statusFilter)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                statusFilter === f.id
                  ? "bg-emerald-700 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lista do Checklist */}
      <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
        {items.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            Nenhuma conta neste filtro para o mês selecionado.
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 hover:bg-slate-50"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                    item.status === "paid"
                      ? "bg-emerald-100 text-emerald-700"
                      : item.status === "overdue"
                      ? "bg-rose-100 text-rose-700"
                      : "bg-amber-100 text-amber-700"
                  }`}
                >
                  {item.status === "paid" ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : item.status === "overdue" ? (
                    <AlertCircle className="h-4 w-4" />
                  ) : (
                    <Clock className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate flex items-center gap-2">
                    {item.title}
                    {item.kind === "card_statement" && (
                      <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                        Fatura Consolidada
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" /> Vence{" "}
                      {item.dueDate.split("-").reverse().join("/")}
                    </span>
                    <span>•</span>
                    <span>{item.categoryName}</span>
                    {item.responsibleTagName && (
                      <>
                        <span>•</span>
                        <span>{item.responsibleTagName}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3">
                <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {formatBRL(item.amountCents)}
                </span>
                <button
                  type="button"
                  onClick={() => openValidateModal(item)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                    item.status === "paid"
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      : "bg-emerald-700 text-white hover:bg-emerald-800"
                  }`}
                >
                  {item.status === "paid" ? "Ver / Reabrir" : "Validar Pagamento"}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Gestão de Contas Recorrentes */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Repeat className="h-4 w-4 text-emerald-700" />
          <h2 className="text-sm font-bold text-slate-900">
            Contas Fixas Recorrentes (Vencimento e Valor Padrão)
          </h2>
        </div>

        <form onSubmit={createRecurringRule} className="grid gap-2.5 sm:grid-cols-6">
          <input
            type="text"
            required
            value={recTitle}
            onChange={(e) => setRecTitle(e.target.value)}
            placeholder="Ex: Aluguel, Internet, Energia"
            className="sm:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            required
            inputMode="decimal"
            value={recAmount}
            onChange={(e) => setRecAmount(e.target.value)}
            placeholder="Valor R$"
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs tabular-nums"
          />
          <input
            type="number"
            min={1}
            max={31}
            value={recDay}
            onChange={(e) => setRecDay(e.target.value)}
            placeholder="Dia"
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={recCatId}
            onChange={(e) => setRecCatId(e.target.value)}
            className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white"
          >
            <option value="">Categoria</option>
            {(me?.categories ?? [])
              .filter((c) => c.type === "expense")
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Cadastrar
          </button>
        </form>

        {rules.length > 0 && (
          <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
            {rules.map((r) => (
              <div key={r.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{r.title}</span>
                  <span className="text-slate-500 ml-2">
                    Dia {r.defaultDueDay} • {r.paymentMethod.toUpperCase()}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-slate-800 tabular-nums">
                    {formatBRL(r.defaultAmountCents)}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteRule(r.id)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal de Validação de Pagamento */}
      {validatingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Validar Pagamento: {validatingItem.title}
              </h3>
              <button
                type="button"
                onClick={() => setValidatingItem(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Valor Efetivamente Pago (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={paidAmountInput}
                  onChange={(e) => setPaidAmountInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data do Pagamento
                  </label>
                  <input
                    type="date"
                    value={paidDateInput}
                    onChange={(e) => setPaidDateInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Alterar Vencimento
                  </label>
                  <input
                    type="date"
                    value={dueDateEdit}
                    onChange={(e) => setDueDateEdit(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-between gap-2 pt-2">
              {validatingItem.status === "paid" ? (
                <button
                  type="button"
                  onClick={() => confirmPayment(false)}
                  className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 cursor-pointer"
                >
                  Marcar Pendente
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setValidatingItem(null)}
                  className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => confirmPayment(true)}
                  className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Confirmar Pagamento
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
