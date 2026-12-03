"use client";

import { useState } from "react";
import {
  UploadCloud,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  FileSpreadsheet,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { formatBRL } from "@/lib/utils";
import type { ParsedImportRow } from "@/lib/finance/parsers";

interface EditableRow extends ParsedImportRow {
  include: boolean;
  categoryId: string;
  responsibleTagId: string;
}

export default function ImportarPage() {
  const { me, selectedMonth, refreshAll, showToast } = useApp();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [file, setFile] = useState<File | null>(null);
  const [targetCardId, setTargetCardId] = useState<string>("");
  const [referenceMonthOverride, setReferenceMonthOverride] = useState<string>("");
  const [format, setFormat] = useState<"ofx" | "csv" | "xlsx" | "pdf">("csv");
  const [privacyNotice, setPrivacyNotice] = useState("");
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [learnRules, setLearnRules] = useState(true);
  const [confirmResult, setConfirmResult] = useState<{
    importedCount: number;
    skippedCount: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const activeCards = (me?.cards ?? []).filter((c) => c.status === "active");

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Selecione um arquivo OFX, CSV, XLSX ou PDF.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (targetCardId) formData.append("targetCardId", targetCardId);
      if (referenceMonthOverride) formData.append("referenceMonth", referenceMonthOverride);

      const res = await fetch("/api/imports/preview", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Não foi possível processar o arquivo.");
        return;
      }

      setFormat(data.format);
      setPrivacyNotice(data.privacyNotice || "");
      setRows(
        (data.rows as ParsedImportRow[]).map((r) => ({
          ...r,
          include: !r.isDuplicate,
          categoryId: r.suggestedCategoryId || "",
          responsibleTagId: me?.tags[0]?.id || "",
        }))
      );
      setStep(2);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirm() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/imports/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceFormat: format,
          targetCardId: targetCardId || null,
          learnCategorizationRules: learnRules,
          rows: rows.map((r) => ({
            include: r.include,
            date: r.date,
            referenceMonth: r.referenceMonth,
            description: r.description,
            amountCents: r.amountCents,
            type: r.type,
            paymentMethod: r.paymentMethod,
            categoryId: r.categoryId || null,
            responsibleTagId: r.responsibleTagId || null,
            isInternalTransfer: r.isInternalTransfer,
            dedupHash: r.dedupHash,
            detectedInstallmentNumber: r.detectedInstallmentNumber,
            detectedInstallmentTotal: r.detectedInstallmentTotal,
            projectRemainingInstallments: r.projectRemainingInstallments,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Erro ao confirmar importação.");
        return;
      }

      setConfirmResult({
        importedCount: data.importedCount,
        skippedCount: data.skippedCount,
      });
      setStep(3);
      await refreshAll();
      showToast(`${data.importedCount} lançamento(s) importado(s) com segurança!`);
    } finally {
      setLoading(false);
    }
  }

  function resetAll() {
    setStep(1);
    setFile(null);
    setRows([]);
    setConfirmResult(null);
    setError("");
  }

  const includedCount = rows.filter((r) => r.include).length;
  const dupCount = rows.filter((r) => r.isDuplicate).length;
  const instCount = rows.filter((r) => r.detectedInstallmentTotal !== null).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Importar Extratos Bancários & Faturas de Cartão
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Fluxo seguro em 3 etapas: Upload → Pré-visualização/Revisão → Confirmação.
          </p>
        </div>

        {/* Stepper */}
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          {[
            { num: 1, label: "1. Upload" },
            { num: 2, label: "2. Revisão" },
            { num: 3, label: "3. Concluído" },
          ].map((s) => (
            <span
              key={s.num}
              className={`rounded-full px-3 py-1 ${
                step === s.num
                  ? "bg-emerald-700 text-white"
                  : step > s.num
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-slate-200 text-slate-500"
              }`}
            >
              {s.label}
            </span>
          ))}
        </div>
      </div>

      {/* Banner de Privacidade */}
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3 text-xs text-emerald-900">
        <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold">Privacidade Zero Retenção + Validação Magic Bytes</p>
          <p className="mt-0.5 text-emerald-800">
            Aceitamos <strong>OFX, CSV, XLSX e PDF</strong> (até 5 MB — Nubank, Itaú, Inter,
            Bradesco, Santander, Mercado Pago, C6, BB e Caixa). Macros VBA e executáveis são
            bloqueados automaticamente, e o arquivo original é processado apenas em memória e{" "}
            <strong>excluído imediatamente</strong>.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* ETAPA 1: UPLOAD */}
      {step === 1 && (
        <form
          onSubmit={handlePreview}
          className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5"
        >
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Origem do Arquivo
              </label>
              <select
                value={targetCardId}
                onChange={(e) => setTargetCardId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
              >
                <option value="">Extrato de Conta Bancária (Pix / Débito / TED)</option>
                {activeCards.map((c) => (
                  <option key={c.id} value={c.id}>
                    Fatura do Cartão: {c.nickname} ({c.holderName})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Forçar Mês da Fatura (Opcional)
              </label>
              <input
                type="month"
                value={referenceMonthOverride}
                onChange={(e) => setReferenceMonthOverride(e.target.value)}
                placeholder={selectedMonth}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Deixe em branco para usar o mês da data de cada lançamento.
              </p>
            </div>
          </div>

          <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-8 text-center hover:border-emerald-500 hover:bg-emerald-50/30 transition-colors cursor-pointer">
            <UploadCloud className="h-10 w-10 text-emerald-700 mb-3" />
            <p className="text-sm font-bold text-slate-900">
              {file ? file.name : "Clique para selecionar seu arquivo OFX, CSV, XLSX ou PDF"}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {file
                ? `${(file.size / 1024).toFixed(1)} KB pronto para análise`
                : "Tamanho máximo: 5 MB"}
            </p>
            <input
              type="file"
              accept=".ofx,.csv,.xlsx,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="hidden"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
              Fase 2 (Open Finance Brasil via Pluggy/Belvo) já prevista na arquitetura{" "}
              <code>data_source</code>.
            </div>
            <button
              type="submit"
              disabled={loading || !file}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {loading ? "Analisando arquivo..." : "Analisar e Pré-visualizar"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>
      )}

      {/* ETAPA 2: PRÉ-VISUALIZAÇÃO & REVISÃO */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-800">
                Total lido: {rows.length}
              </span>
              <span className="rounded-lg bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                Selecionados: {includedCount}
              </span>
              {dupCount > 0 && (
                <span className="rounded-lg bg-amber-100 px-2.5 py-1 font-semibold text-amber-900">
                  Duplicados ignorados: {dupCount}
                </span>
              )}
              {instCount > 0 && (
                <span className="rounded-lg bg-indigo-100 px-2.5 py-1 font-semibold text-indigo-800">
                  Parcelados detectados: {instCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Cancelar
              </button>
              <button
                type="button"
                disabled={loading || includedCount === 0}
                onClick={handleConfirm}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                {loading ? "Importando..." : `Confirmar ${includedCount} Lançamento(s)`}
              </button>
            </div>
          </div>

          {privacyNotice && (
            <p className="text-[11px] text-emerald-700 px-1">{privacyNotice}</p>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-700 px-1 cursor-pointer">
            <input
              type="checkbox"
              checked={learnRules}
              onChange={(e) => setLearnRules(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-700"
            />
            Salvar minhas categorias escolhidas como regras automáticas para próximas importações
          </label>

          {rows.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              Nenhuma linha financeira reconhecida neste arquivo. Verifique se o formato contém
              colunas de data, descrição e valor.
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="p-3 text-left">Usar</th>
                    <th className="p-3 text-left">Data</th>
                    <th className="p-3 text-left">Descrição & Alertas</th>
                    <th className="p-3 text-left">Categoria</th>
                    <th className="p-3 text-left">Responsável</th>
                    <th className="p-3 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r, idx) => (
                    <tr
                      key={r.tempId}
                      className={
                        r.isDuplicate
                          ? "bg-amber-50/50 opacity-75"
                          : r.isInternalTransfer
                          ? "bg-slate-50/70"
                          : ""
                      }
                    >
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={r.include}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, include: e.target.checked } : item
                              )
                            )
                          }
                          className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                        />
                      </td>
                      <td className="p-3 whitespace-nowrap text-slate-600">{r.date}</td>
                      <td className="p-3 min-w-[220px]">
                        <input
                          type="text"
                          value={r.description}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, description: e.target.value } : item
                              )
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium"
                        />
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {r.isDuplicate && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              <AlertTriangle className="h-3 w-3" /> Duplicado (já existe)
                            </span>
                          )}
                          {r.isInternalTransfer && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                              Transferência / Pgto Fatura (sem dupla contagem)
                            </span>
                          )}
                          {r.detectedInstallmentNumber && r.detectedInstallmentTotal && (
                            <label className="inline-flex items-center gap-1 rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={r.projectRemainingInstallments}
                                onChange={(e) =>
                                  setRows((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            projectRemainingInstallments: e.target.checked,
                                          }
                                        : item
                                    )
                                  )
                                }
                              />
                              Parcela {r.detectedInstallmentNumber}/{r.detectedInstallmentTotal} —
                              projetar futuras
                            </label>
                          )}
                        </div>
                      </td>
                      <td className="p-3">
                        <select
                          value={r.categoryId}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, categoryId: e.target.value } : item
                              )
                            )
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                        >
                          <option value="">Sem categoria</option>
                          {(me?.categories ?? [])
                            .filter((c) => c.type === r.type)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="p-3">
                        <select
                          value={r.responsibleTagId}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, responsibleTagId: e.target.value } : item
                              )
                            )
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                        >
                          <option value="">Geral</option>
                          {(me?.tags ?? []).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td
                        className={`p-3 text-right font-bold tabular-nums whitespace-nowrap ${
                          r.type === "income" ? "text-emerald-700" : "text-slate-900"
                        }`}
                      >
                        {r.type === "income" ? "+" : "-"} {formatBRL(r.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ETAPA 3: CONFIRMAÇÃO */}
      {step === 3 && confirmResult && (
        <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center space-y-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 mx-auto">
            <FileSpreadsheet className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">Importação concluída!</h2>
          <p className="text-sm text-slate-600">
            <strong>{confirmResult.importedCount}</strong> lançamento(s) gravado(s) com segurança e{" "}
            <strong>{confirmResult.skippedCount}</strong> ignorado(s)/deduplicado(s).
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={resetAll}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Importar outro arquivo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
