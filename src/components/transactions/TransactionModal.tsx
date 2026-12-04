"use client";

import { useEffect, useState } from "react";
import { X, Repeat, CreditCard, Trash2, CheckCircle2, Clock, Lock } from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  formatMonthShort,
  parseBRLToCents,
  todayYYYYMMDD,
  buildDueDateForMonth,
} from "@/lib/utils";
import { computeCardBillingCycle, splitInstallmentAmounts } from "@/lib/finance/installments";

type TxType = "expense" | "income" | "third_party_receivable" | "third_party_payable";
type PaymentMethod = "pix" | "debit" | "boleto" | "cash" | "transfer" | "credit_card";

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

  const [type, setType] = useState<TxType>("expense");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [cardId, setCardId] = useState("");
  const [description, setDescription] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [dueDate, setDueDate] = useState(todayYYYYMMDD());
  const [referenceMonth, setReferenceMonth] = useState(todayYYYYMMDD().slice(0, 7));
  const [refMonthManual, setRefMonthManual] = useState(false);
  const [installments, setInstallments] = useState(1);
  const [makeRecurring, setMakeRecurring] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [responsibleTagId, setResponsibleTagId] = useState("");
  const [status, setStatus] = useState<"pending" | "paid">("pending");
  const [thirdPartyPerson, setThirdPartyPerson] = useState("");
  const [deductFromCardId, setDeductFromCardId] = useState("");
  const [notes, setNotes] = useState("");
  const [recurringScope, setRecurringScope] = useState<"single" | "from_here" | "all">("single");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const allCards = me?.cards ?? [];
  const activeCards = allCards.filter((c) => c.status === "active");
  const selectedCard = allCards.find((c) => c.id === cardId) ?? null;
  const isCardMode = paymentMethod === "credit_card" && Boolean(selectedCard);

  const filteredCategories = (me?.categories ?? []).filter((c) =>
    type === "income" ? c.type === "income" : c.type === "expense"
  );

  function getCardDefaultCycle(
    card: { closingDay: number; dueDay: number },
    explicitPurchaseDate?: string
  ) {
    const today = todayYYYYMMDD();
    const currentMonth = today.slice(0, 7);

    if (explicitPurchaseDate) {
      return computeCardBillingCycle({
        referenceDate: explicitPurchaseDate,
        closingDay: card.closingDay,
        dueDay: card.dueDay,
      });
    }

    if (selectedMonth === currentMonth) {
      return computeCardBillingCycle({
        referenceDate: today,
        closingDay: card.closingDay,
        dueDay: card.dueDay,
      });
    }

    return {
      referenceMonth: selectedMonth,
      dueDate: buildDueDateForMonth(selectedMonth, card.dueDay),
    };
  }

  useEffect(() => {
    if (!txModalOpen) return;
    setError("");
    setRefMonthManual(false);

    const today = todayYYYYMMDD();
    const defaultDate =
      selectedMonth === today.slice(0, 7)
        ? today
        : buildDueDateForMonth(selectedMonth, 10);

    const initType: TxType = txModalPrefill?.type ?? "expense";
    const initPaymentMethod: PaymentMethod = txModalPrefill?.paymentMethod ?? "pix";
    const initCardId = txModalPrefill?.cardId ?? activeCards[0]?.id ?? "";
    const initCard = allCards.find((c) => c.id === initCardId) ?? null;

    let initRefMonth =
      txModalPrefill?.referenceMonth ??
      (txModalPrefill?.dueDate
        ? txModalPrefill.dueDate.slice(0, 7)
        : txModalPrefill?.date
        ? txModalPrefill.date.slice(0, 7)
        : selectedMonth);
    let initDueDate = txModalPrefill?.dueDate ?? txModalPrefill?.date ?? defaultDate;

    if (initPaymentMethod === "credit_card" && initCard) {
      if (isEditing) {
        initDueDate = buildDueDateForMonth(initRefMonth, initCard.dueDay);
      } else if (txModalPrefill?.referenceMonth) {
        initRefMonth = txModalPrefill.referenceMonth;
        initDueDate = buildDueDateForMonth(initRefMonth, initCard.dueDay);
      } else {
        const cycle = getCardDefaultCycle(initCard, txModalPrefill?.date);
        initRefMonth = cycle.referenceMonth;
        initDueDate = cycle.dueDate;
      }
    }

    setType(initType);
    setPaymentMethod(initPaymentMethod);
    setCardId(initCardId);
    setDescription(txModalPrefill?.description ?? "");
    setAmountInput(
      txModalPrefill?.amountCents
        ? (txModalPrefill.amountCents / 100).toFixed(2).replace(".", ",")
        : ""
    );
    setDueDate(initDueDate);
    setReferenceMonth(initRefMonth);
    setInstallments(txModalPrefill?.installments ?? 1);
    setMakeRecurring(false);
    setCategoryId(txModalPrefill?.categoryId ?? "");
    setResponsibleTagId(txModalPrefill?.responsibleTagId ?? me?.tags[0]?.id ?? "");
    setStatus(txModalPrefill?.status ?? "pending");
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

  const effectiveDueDate =
    isCardMode && selectedCard && /^\d{4}-\d{2}$/.test(referenceMonth)
      ? buildDueDateForMonth(referenceMonth, selectedCard.dueDay)
      : dueDate;

  const lastInstallmentMonth =
    installments > 1 && /^\d{4}-\d{2}$/.test(referenceMonth)
      ? addMonths(referenceMonth, installments - 1)
      : referenceMonth;

  function handleTypeChange(nextType: TxType) {
    setType(nextType);
    const validForNext = (me?.categories ?? []).some(
      (c) =>
        c.id === categoryId &&
        (nextType === "income" ? c.type === "income" : c.type === "expense")
    );
    if (!validForNext) {
      setCategoryId("");
    }
  }

  function handlePaymentMethodChange(nextMethod: PaymentMethod) {
    setPaymentMethod(nextMethod);
    if (nextMethod === "credit_card") {
      setMakeRecurring(false);
      const targetCardId = cardId || activeCards[0]?.id || "";
      setCardId(targetCardId);
      const card = allCards.find((c) => c.id === targetCardId) ?? null;
      if (card) {
        const cycle = getCardDefaultCycle(card);
        setReferenceMonth(cycle.referenceMonth);
        setDueDate(cycle.dueDate);
      }
      if (!isEditing) {
        setStatus("pending");
      }
    }
  }

  function handleCardChange(nextCardId: string) {
    setCardId(nextCardId);
    const card = allCards.find((c) => c.id === nextCardId) ?? null;
    if (card) {
      const cycle = getCardDefaultCycle(card);
      setReferenceMonth(cycle.referenceMonth);
      setDueDate(cycle.dueDate);
    }
  }

  function handleDueDateChange(nextDueDate: string) {
    setDueDate(nextDueDate);
    if (!refMonthManual && /^\d{4}-\d{2}-\d{2}$/.test(nextDueDate)) {
      setReferenceMonth(nextDueDate.slice(0, 7));
    }
  }

  function handleReferenceMonthChange(nextMonth: string) {
    setReferenceMonth(nextMonth);
    setRefMonthManual(true);
    if (paymentMethod === "credit_card" && selectedCard && /^\d{4}-\d{2}$/.test(nextMonth)) {
      setDueDate(buildDueDateForMonth(nextMonth, selectedCard.dueDay));
    }
  }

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
    if (!/^\d{4}-\d{2}$/.test(referenceMonth)) {
      setError("Informe um mês de referência válido.");
      return;
    }

    const finalDueDate = effectiveDueDate || buildDueDateForMonth(referenceMonth, 10);

    setSaving(true);
    try {
      const payload = {
        ...(isEditing ? { id: txModalPrefill?.id, scope: recurringScope } : {}),
        description: description.trim(),
        type,
        amountCents,
        date: isCardMode
          ? finalDueDate
          : isEditing
          ? txModalPrefill?.date ?? finalDueDate
          : finalDueDate,
        dueDate: finalDueDate,
        referenceMonth,
        paymentMethod,
        categoryId: categoryId || null,
        cardId: paymentMethod === "credit_card" ? cardId || null : null,
        responsibleTagId: responsibleTagId || null,
        status,
        installments: isEditing ? 1 : installments,
        makeRecurring: isEditing || paymentMethod === "credit_card" ? false : makeRecurring,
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
          : isCardMode && selectedCard
          ? installments > 1
            ? `${installments}x parcelas adicionadas na fatura do ${selectedCard.nickname} (${formatMonthShort(
                referenceMonth
              )} a ${formatMonthShort(lastInstallmentMonth)})!`
            : `Lançamento adicionado na fatura de ${formatMonthShort(referenceMonth)} (${
                selectedCard.nickname
              })!`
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

  const paidStatusLabel =
    type === "income"
      ? "Recebido"
      : type.startsWith("third_party")
      ? "Acertado"
      : "Pago";

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200">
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

          {/* 1. Tipo de Movimentação */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tipo de Movimentação
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: "expense", label: "Despesa" },
                  { id: "income", label: "Receita" },
                  { id: "third_party_receivable", label: "3º a Receber" },
                  { id: "third_party_payable", label: "3º a Repassar" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleTypeChange(opt.id)}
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
          </div>

          {/* 2. Forma de Pagamento (+ Cartão quando Cartão de Crédito) */}
          <div className={`grid gap-3 ${paymentMethod === "credit_card" ? "sm:grid-cols-2" : ""}`}>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Forma de Pagamento
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => handlePaymentMethodChange(e.target.value as PaymentMethod)}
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
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  <CreditCard className="inline h-3.5 w-3.5 mr-1 text-emerald-700" />
                  Cartão de Crédito
                </label>
                {activeCards.length === 0 ? (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                    Nenhum cartão ativo cadastrado. Adicione um cartão na aba Cartões.
                  </p>
                ) : (
                  <select
                    value={cardId}
                    onChange={(e) => handleCardChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-emerald-600 focus:outline-none"
                  >
                    {activeCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nickname} ({c.holderName}) • Fecha {c.closingDay} / Vence {c.dueDay}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          {isCardMode && selectedCard && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900 flex items-center justify-between gap-2 flex-wrap">
              <span className="font-semibold flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-indigo-700 shrink-0" />
                Fatura {selectedCard.nickname}: {formatMonthLabel(referenceMonth)}
              </span>
              <span className="text-[11px] text-indigo-700">
                Fecha dia {selectedCard.closingDay} • Vence dia {selectedCard.dueDay}
              </span>
            </div>
          )}

          {/* 3. Descrição */}
          <div>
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

          {/* 4. Valor / Data de Vencimento / Mês de Referência */}
          <div className="grid sm:grid-cols-3 gap-3">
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
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold tabular-nums focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                Data de Vencimento
                {isCardMode && <Lock className="h-3 w-3 text-indigo-600" />}
              </label>
              <input
                type="date"
                required
                readOnly={isCardMode}
                value={effectiveDueDate}
                onChange={(e) => {
                  if (!isCardMode) handleDueDateChange(e.target.value);
                }}
                className={`w-full rounded-xl border px-3 py-2.5 text-sm ${
                  isCardMode
                    ? "border-indigo-200 bg-indigo-50/50 text-indigo-950 font-medium cursor-not-allowed"
                    : "border-slate-300 bg-white focus:border-emerald-600 focus:outline-none"
                }`}
              />
              {isCardMode && selectedCard && (
                <p className="mt-1 text-[10px] text-indigo-700">
                  Segue vencimento do cartão (dia {selectedCard.dueDay})
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mês de Referência
              </label>
              <input
                type="month"
                required
                value={referenceMonth}
                onChange={(e) => handleReferenceMonthChange(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none ${
                  isCardMode ? "border-indigo-200 bg-indigo-50/30 text-indigo-950" : "border-slate-300 bg-white"
                }`}
              />
              {isCardMode && selectedCard && (
                <p className="mt-1 text-[10px] text-indigo-700">
                  Ciclo da fatura ({formatMonthShort(referenceMonth)})
                </p>
              )}
            </div>
          </div>

          {/* 5. Parcelamento (1x a 24x) — somente criação */}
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

              {isCardMode && selectedCard ? (
                <div className="text-xs text-indigo-900 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                  {installments === 1 ? (
                    <>
                      Será adicionado na fatura de{" "}
                      <strong>{formatMonthShort(referenceMonth)}</strong> do cartão{" "}
                      <strong>{selectedCard.nickname}</strong>.
                    </>
                  ) : (
                    <>
                      As <strong>{installments} parcelas</strong> serão lançadas nas faturas do
                      cartão <strong>{selectedCard.nickname}</strong> (
                      {formatMonthShort(referenceMonth)} a {formatMonthShort(lastInstallmentMonth)}
                      ).
                    </>
                  )}
                </div>
              ) : (
                installments === 1 &&
                (type === "expense" || type === "income") && (
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-2 sm:pt-5">
                    <input
                      type="checkbox"
                      checked={makeRecurring}
                      onChange={(e) => setMakeRecurring(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                    />
                    <Repeat className="h-3.5 w-3.5 text-emerald-700" />
                    Conta fixa recorrente mensal
                  </label>
                )
              )}

              {installmentPreview.length > 1 && (
                <div className="sm:col-span-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  Projeção automática:{" "}
                  <strong>
                    {installments - 1}x de {formatBRL(installmentPreview[0])}
                  </strong>{" "}
                  + última parcela de{" "}
                  <strong>{formatBRL(installmentPreview[installmentPreview.length - 1])}</strong>{" "}
                  {isCardMode && selectedCard
                    ? `(na fatura do ${selectedCard.nickname}, venc. todo dia ${selectedCard.dueDay}).`
                    : `(de ${formatMonthShort(referenceMonth)} até ${formatMonthShort(
                        lastInstallmentMonth
                      )}).`}
                </div>
              )}
            </div>
          )}

          {/* 6. Categoria / Responsável */}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Categoria</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-emerald-600 focus:outline-none"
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
                Responsável
              </label>
              <select
                value={responsibleTagId}
                onChange={(e) => setResponsibleTagId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-emerald-600 focus:outline-none"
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

          {/* 7. Status de Lançamento */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Status de Lançamento
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStatus("pending")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2.5 px-3 text-xs font-semibold transition-all cursor-pointer ${
                  status === "pending"
                    ? "border-amber-500 bg-amber-50 text-amber-900"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Clock className="h-4 w-4" /> Pendente
              </button>
              <button
                type="button"
                onClick={() => setStatus("paid")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2.5 px-3 text-xs font-semibold transition-all cursor-pointer ${
                  status === "paid"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                <CheckCircle2 className="h-4 w-4" /> {paidStatusLabel}
              </button>
            </div>
          </div>

          {/* Campos específicos de Terceiros */}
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

          {/* Escopo de edição para conta recorrente */}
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
