"use client";

import { useEffect, useState } from "react";
import {
  PiggyBank,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Trash2,
  Settings2,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { formatBRL, parseBRLToCents, todayYYYYMMDD } from "@/lib/utils";

interface EfEntry {
  id: string;
  type: "deposit" | "withdrawal";
  amountCents: number;
  date: string;
  status: "confirmed" | "pending";
  notes: string;
}

export default function ReservaPage() {
  const { overview, refreshAll, showToast } = useApp();
  const [entries, setEntries] = useState<EfEntry[]>([]);
  const [showConfig, setShowConfig] = useState(false);

  // Form config
  const [targetInput, setTargetInput] = useState("15000,00");
  const [monthlyInput, setMonthlyInput] = useState("500,00");
  const [initialInput, setInitialInput] = useState("0,00");
  const [labelInput, setLabelInput] = useState("CDB 100% CDI / Tesouro Selic");
  const [autoBill, setAutoBill] = useState(false);

  // Form entry
  const [entryType, setEntryType] = useState<"deposit" | "withdrawal">("deposit");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryDate, setEntryDate] = useState(todayYYYYMMDD());
  const [entryStatus, setEntryStatus] = useState<"confirmed" | "pending">("confirmed");
  const [entryNotes, setEntryNotes] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadDetails() {
    const res = await fetch("/api/emergency-fund", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setEntries(data.entries || []);
      if (data.config) {
        setTargetInput((data.config.targetAmountCents / 100).toFixed(2).replace(".", ","));
        setMonthlyInput((data.config.suggestedMonthlyCents / 100).toFixed(2).replace(".", ","));
        setInitialInput((data.config.initialBalanceCents / 100).toFixed(2).replace(".", ","));
        setLabelInput(data.config.investmentLabel);
        setAutoBill(Boolean(data.config.autoCreateBill));
      }
    }
  }

  useEffect(() => {
    loadDetails();
  }, []);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/emergency-fund", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetAmountCents: parseBRLToCents(targetInput),
          suggestedMonthlyCents: parseBRLToCents(monthlyInput),
          initialBalanceCents: parseBRLToCents(initialInput),
          investmentLabel: labelInput.trim() || "CDB 100% CDI / Tesouro Selic",
          autoCreateBill: autoBill,
        }),
      });
      if (res.ok) {
        await Promise.all([loadDetails(), refreshAll()]);
        setShowConfig(false);
        showToast("Configurações da Reserva atualizadas!");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleAddEntry(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseBRLToCents(entryAmount);
    if (amountCents <= 0) return;
    setSaving(true);
    try {
      const res = await fetch("/api/emergency-fund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: entryType,
          amountCents,
          date: entryDate,
          status: entryStatus,
          notes: entryNotes,
        }),
      });
      if (res.ok) {
        setEntryAmount("");
        setEntryNotes("");
        await Promise.all([loadDetails(), refreshAll()]);
        showToast(entryType === "deposit" ? "Aporte registrado!" : "Resgate registrado!");
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleConfirm(entry: EfEntry) {
    await fetch("/api/emergency-fund", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: entry.id,
        status: entry.status === "confirmed" ? "pending" : "confirmed",
      }),
    });
    await Promise.all([loadDetails(), refreshAll()]);
  }

  async function deleteEntry(id: string) {
    await fetch("/api/emergency-fund", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await Promise.all([loadDetails(), refreshAll()]);
  }

  const ef = overview?.emergencyFund;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Reserva de Emergência (“Pague-se Primeiro”)
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Onde está aplicada: <strong>{ef?.investmentLabel || labelInput}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowConfig((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Settings2 className="h-4 w-4" /> Configurar Meta
        </button>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 p-5 text-white shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-100">Total Acumulado</span>
            <PiggyBank className="h-5 w-5 text-emerald-100" />
          </div>
          <p className="mt-2 text-3xl font-extrabold tabular-nums">
            {formatBRL(ef?.totalAccumulatedCents ?? 0)}
          </p>
          <p className="mt-1 text-xs text-emerald-100">
            Meta: {formatBRL(ef?.targetAmountCents ?? 0)} ({ef?.percentOfGoal ?? 0}%)
          </p>
          <div className="mt-3 h-2 w-full rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full rounded-full bg-white transition-all"
              style={{ width: `${Math.min(100, ef?.percentOfGoal ?? 0)}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-semibold text-slate-500">Cobertura de Custo Essencial</p>
          <p className="mt-2 text-3xl font-extrabold text-slate-900 tabular-nums">
            {ef?.monthsCovered ?? 0} <span className="text-base font-semibold text-slate-500">meses</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Base de custo essencial fixo: {formatBRL(ef?.essentialMonthlyCostCents ?? 0)}/mês
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-semibold text-slate-500">Aporte Sugerido Mensal</p>
          <p className="mt-2 text-3xl font-extrabold text-emerald-700 tabular-nums">
            {formatBRL(ef?.suggestedMonthlyCents ?? 0)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Confirmado neste mês: <strong>{formatBRL(ef?.contributedThisMonthCents ?? 0)}</strong>
          </p>
        </div>
      </div>

      {/* Formulário de Configuração */}
      {showConfig && (
        <form
          onSubmit={handleSaveConfig}
          className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-4"
        >
          <h2 className="text-sm font-bold text-emerald-950">Configurar Meta da Reserva</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Meta Financeira (R$)
              </label>
              <input
                type="text"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Aporte Mensal Sugerido (R$)
              </label>
              <input
                type="text"
                value={monthlyInput}
                onChange={(e) => setMonthlyInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Saldo Inicial Já Guardado (R$)
              </label>
              <input
                type="text"
                value={initialInput}
                onChange={(e) => setInitialInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Onde está aplicado
              </label>
              <input
                type="text"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-emerald-950 cursor-pointer">
            <input
              type="checkbox"
              checked={autoBill}
              onChange={(e) => setAutoBill(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-700"
            />
            Criar automaticamente como conta fixa prioritária no Checklist mensal (“Pague-se Primeiro”)
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              Salvar Configuração
            </button>
          </div>
        </form>
      )}

      {/* Ação Rápida + Histórico */}
      <div className="grid gap-5 lg:grid-cols-5">
        <form
          onSubmit={handleAddEntry}
          className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 h-fit"
        >
          <h2 className="text-sm font-bold text-slate-900">Registrar Aporte ou Resgate</h2>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setEntryType("deposit")}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold cursor-pointer ${
                entryType === "deposit"
                  ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 text-slate-600"
              }`}
            >
              <ArrowDownLeft className="h-4 w-4" /> Aporte (+)
            </button>
            <button
              type="button"
              onClick={() => setEntryType("withdrawal")}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold cursor-pointer ${
                entryType === "withdrawal"
                  ? "border-rose-600 bg-rose-50 text-rose-800"
                  : "border-slate-200 text-slate-600"
              }`}
            >
              <ArrowUpRight className="h-4 w-4" /> Resgate (−)
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Valor (R$)</label>
            <input
              type="text"
              inputMode="decimal"
              required
              value={entryAmount}
              onChange={(e) => setEntryAmount(e.target.value)}
              placeholder="500,00"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold tabular-nums"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Data</label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={entryStatus}
                onChange={(e) => setEntryStatus(e.target.value as "confirmed" | "pending")}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="confirmed">Confirmado</option>
                <option value="pending">Pendente</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Observação</label>
            <input
              type="text"
              value={entryNotes}
              onChange={(e) => setEntryNotes(e.target.value)}
              placeholder="Ex: Aporte do salário / CDB liquidez diária"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-emerald-700 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
          >
            {entryType === "deposit" ? "Registrar Aporte" : "Registrar Resgate"}
          </button>
        </form>

        <div className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Histórico da Reserva</h2>
          {entries.length === 0 ? (
            <p className="text-xs text-slate-400 py-10 text-center">
              Nenhuma movimentação registrada ainda.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {entries.map((entry) => (
                <div key={entry.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <span>{entry.type === "deposit" ? "Aporte" : "Resgate"}</span>
                      <button
                        type="button"
                        onClick={() => toggleConfirm(entry)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                          entry.status === "confirmed"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {entry.status === "confirmed" ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {entry.status === "confirmed" ? "Confirmado" : "Pendente"}
                      </button>
                    </p>
                    <p className="text-xs text-slate-500">
                      {entry.date.split("-").reverse().join("/")}
                      {entry.notes ? ` • ${entry.notes}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        entry.type === "deposit" ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {entry.type === "deposit" ? "+" : "-"} {formatBRL(entry.amountCents)}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteEntry(entry.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
