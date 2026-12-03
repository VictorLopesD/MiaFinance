"use client";

import { useEffect, useState } from "react";
import { X, Repeat, CreditCard, Trash2 } from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { formatBRL, parseBRLToCents, todayYYYYMMDD, buildDueDateForMonth } from "@/lib/utils";
import { splitInstallmentAmounts } from "@/lib/finance/installments";

export function TransactionModal() {
  const {
    me,
    selectedMonth,
    txModalOpen,
    txModalPrefill,
    closeTransactionModal,
    refreshAll,
    showToast,
  } = useApp();

  const isEditing = Boolean(txModalPrefill?.id);
  const isRecurringEdit = Boolean(txModalPrefill?.id && txModalPrefill?.recurringRuleId);

  const [description, setDescription] = useState("");
  const [type, setType] = useState<
    "expense" | "income" | "third_party_receivable" | "third_party_payable"
  >("expense");
  const [amountInput, setAmountInput] = useState("");
  const [date, setDate] = useState(todayYYYYMMDD());
  const [dueDate, setDueDate] = useState(todayYYYYMMDD());
  const [paymentMethod, setPaymentMethod] = useState<
    "pix" | "debit" | "boleto" | "cash" | "transfer" | "credit_card"
  >("pix");
  const [categoryId, setCategoryId] = useState("");
  const [cardId, setCardId] = useState("");
  const [responsibleTagId, setResponsibleTagId] = useState("");
  const [status, setStatus] = useState<"pending" | "paid">("pending");
  const [installments, setInstallments] = useState(1);
  const [makeRecurring, setMakeRecurring] = useState(false);
  const [thirdPartyPerson, setThirdPartyPerson] = useState("");
  const [deductFromCardId, setDeductFromCardId] = useState("");
  const [notes, setNotes] = useState("");
  const [recurringScope, setRecurringScope] = useState<"single" | "from_here" | "all">("single");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const activeCards = (me?.cards ?? []).filter((c) => c.status === "active");
  const filteredCategories = (me?.categories ?? []).filter((c) =>
    type === "income" ? c.type === "income" : c.type === "expense"
  );

  useEffect(() => {
    if (!txModalOpen) return;
    setError("");
    const defaultDate =
      selectedMonth === todayYYYYMMDD().slice(0, 7)
        ? todayYYYYMMDD()
        : buildDueDateForMonth(selectedMonth, 10);

    setDescription(txModalPrefill?.description ?? "");
    setType(txModalPrefill?.type ?? "expense");
    setAmountInput(
      txModalPrefill?.amountCents ? (txModalPrefill.amountCents / 100).toFixed(2).replace(".", ",") : ""
    );
    setDate(txModalPrefill?.date ?? defaultDate);
    setDueDate(txModalPrefill?.dueDate ?? txModalPrefill?.date ?? defaultDate);
    setPaymentMethod(txModalPrefill?.paymentMethod ?? "pix");
    setCategoryId(txModalPrefill?.categoryId ?? "");
    setCardId(txModalPrefill?.cardId ?? activeCards[0]?.id ?? "");
    setResponsibleTagId(txModalPrefill?.responsibleTagId ?? me?.tags[0]?.id ?? "");
    setStatus(txModalPrefill?.status ?? "pending");
    setInstallments(txModalPrefill?.installments ?? 1);
    setMakeRecurring(false);
    setThirdPartyPerson(txModalPrefill?.thirdPartyPerson ?? "");
    setDeductFromCardId(txModalPrefill?.deductFromCardId ?? "");
    setNotes(txModalPrefill?.notes ?? "");
    setRecurringScope("single");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txModalOpen, txModalPrefill]);

  if (!txModalOpen) return null;

  const amountCents = parseBRLToCents(amountInput);
  const installmentPreview =
    !isEditing && installments > 1 && amountCents > 0
      ? splitInstallmentAmounts(amountCents, installments)
      : [];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (amountCents <= 0) {
      setError("Informe um valor maior que zero.");
      return;
    }
    if (paymentMethod === "credit_card" && !cardId) {
      setError("Selecione um cartão ativo (ou cadastre um cartão na aba Cartões).");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(isEditing ? { id: txModalPrefill?.id, scope: recurringScope } : {}),
        description: description.trim(),
        type,
        amountCents,
        date,
        dueDate: dueDate || date,
        referenceMonth: date.slice(0, 7),
        paymentMethod,
        categoryId: categoryId || null,
        cardId: paymentMethod === "credit_card" ? cardId || null : null,
        responsibleTagId: responsibleTagId || null,
        status,
        installments: isEditing ? 1 : installments,
        makeRecurring: isEditing ? false : makeRecurring,
        thirdPartyPerson: type.startsWith("third_party") ? thirdPartyPerson || null : null,
        deductFromCardId: type.startsWith("third_party") ? deductFromCardId || null : null,
        notes,
      };

      const res = await fetch("/api/transactions", {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Não foi possível salvar.");
        return;
      }

      await refreshAll();
      showToast(
        isEditing
          ? "Lançamento atualizado!"
          : installments > 1
          ? `${installments} parcelas projetadas com sucesso!`
          : "Lançamento registrado!"
      );
      closeTransactionModal();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!txModalPrefill?.id) return;
    setSaving(true);
    try {
      const res = await fetch("/api/transactions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: txModalPrefill.id }),
      });
      if (res.ok) {
        await refreshAll();
        showToast("Lançamento excluído.");
        closeTransactionModal();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            {isEditing ? "Editar Lançamento" : "Novo Lançamento"}
          </h2>
          <button
            type="button"
            onClick={closeTransactionModal}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {/* Tipo */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {[
              { id: "expense", label: "Despesa" },
              { id: "income", label: "Receita" },
              { id: "third_party_receivable", label: "3º a Receber" },
              { id: "third_party_payable", label: "3º a Repassar" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setType(opt.id as typeof type)}
                className={`rounded-xl border py-2 px-2 text-xs font-semibold transition-all cursor-pointer ${
                  type === opt.id
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição</label>
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex: Supermercado, Aluguel, Salário..."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Valor {installments > 1 && !isEditing ? "Total (R$)" : "(R$)"}
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0,00"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Forma de Pagamento
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-emerald-600 focus:outline-none"
              >
                <option value="pix">Pix</option>
                <option value="debit">Débito</option>
                <option value="credit_card">Cartão de Crédito</option>
                <option value="boleto">Boleto</option>
                <option value="transfer">Transferência</option>
                <option value="cash">Dinheiro</option>
              </select>
            </div>

            {paymentMethod === "credit_card" && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  <CreditCard className="inline h-3.5 w-3.5 mr-1 text-emerald-700" />
                  Cartão Ativo
                </label>
                {activeCards.length === 0 ? (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                    Nenhum cartão ativo cadastrado. Adicione um cartão na aba Cartões.
                  </p>
                ) : (
                  <select
                    value={cardId}
                    onChange={(e) => setCardId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
                  >
                    {activeCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nickname} ({c.holderName})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Data do Lançamento
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  if (!isEditing) setDueDate(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Vencimento
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Categoria</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
              >
                <option value="">Sem categoria</option>
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Responsável / Etiqueta
              </label>
              <select
                value={responsibleTagId}
                onChange={(e) => setResponsibleTagId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white"
              >
                <option value="">Geral</option>
                {(me?.tags ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Campos especificos de Terceiros */}
          {type.startsWith("third_party") && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-sky-900 mb-1">
                  Nome / Apelido do Terceiro
                </label>
                <input
                  type="text"
                  value={thirdPartyPerson}
                  onChange={(e) => setThirdPartyPerson(e.target.value)}
                  placeholder="Ex: Amigo, Familiar..."
                  className="w-full rounded-xl border border-sky-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-sky-900 mb-1">
                  Abater automaticamente da fatura de qual cartão? (Opcional)
                </label>
                <select
                  value={deductFromCardId}
                  onChange={(e) => setDeductFromCardId(e.target.value)}
                  className="w-full rounded-xl border border-sky-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Não abater de cartão</option>
                  {activeCards.map((c) => (
                    <option key={c.id} value={c.id}>
                      Abater na fatura do {c.nickname}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Parcelamento 1x a 24x (somente criacao) */}
          {!isEditing && (
            <div className="grid sm:grid-cols-2 gap-3 items-center rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Parcelamento (1x a 24x)
                </label>
                <select
                  value={installments}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setInstallments(v);
                    if (v > 1) setMakeRecurring(false);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? "À vista (1x)" : `${n}x parcelas mensais`}
                    </option>
                  ))}
                </select>
              </div>

              {installments === 1 && (type === "expense" || type === "income") && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-4 sm:pt-5">
                  <input
                    type="checkbox"
                    checked={makeRecurring}
                    onChange={(e) => setMakeRecurring(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  <Repeat className="h-3.5 w-3.5 text-emerald-700" />
                  Conta fixa recorrente mensal
                </label>
              )}

              {installmentPreview.length > 1 && (
                <div className="sm:col-span-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  Projeção automática: <strong>{installments - 1}x de {formatBRL(installmentPreview[0])}</strong>{" "}
                  + última parcela de{" "}
                  <strong>{formatBRL(installmentPreview[installmentPreview.length - 1])}</strong>{" "}
                  (centavos ajustados na última).
                </div>
              )}
            </div>
          )}

          {/* Escopo de edicao para conta recorrente */}
          {isRecurringEdit && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2">
              <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <Repeat className="h-3.5 w-3.5" /> Esta é uma conta fixa recorrente. Aplicar
                alteração em:
              </p>
              <div className="grid sm:grid-cols-3 gap-2">
                {[
                  { id: "single", label: "Apenas neste mês" },
                  { id: "from_here", label: "Deste mês em diante" },
                  { id: "all", label: "Em todos os meses" },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRecurringScope(opt.id as typeof recurringScope)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                      recurringScope === opt.id
                        ? "border-amber-600 bg-white text-amber-900 shadow-xs"
                        : "border-amber-200/80 text-amber-800 hover:bg-amber-100/60"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={status === "paid"}
                onChange={(e) => setStatus(e.target.checked ? "paid" : "pending")}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700"
              />
              {type === "income" ? "Já recebido" : "Já pago"}
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Observações privadas (criptografadas AES-256-GCM)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Opcional..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div className="sticky bottom-0 -mx-5 -mb-5 px-5 py-3.5 bg-white/95 backdrop-blur-xs flex items-center justify-between gap-2 border-t border-slate-100">
            {isEditing ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" /> Excluir
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeTransactionModal}
                className="rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
              >
                {saving ? "Salvando..." : isEditing ? "Salvar alterações" : "Registrar"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
