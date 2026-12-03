"use client";

import { useEffect, useState } from "react";
import {
  CreditCard,
  Plus,
  ShieldAlert,
  PauseCircle,
  PlayCircle,
  SlidersHorizontal,
  Trophy,
  Handshake,
  X,
  Trash2,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import type { CardMonthlySummary } from "@/lib/finance/metrics";
import {
  addMonths,
  formatBRL,
  formatMonthLabel,
  formatMonthShort,
  parseBRLToCents,
} from "@/lib/utils";

interface ProjectionData {
  months: string[];
  rows: Array<{
    cardId: string;
    nickname: string;
    color: string;
    creditLimitCents: number;
    cells: Array<{
      month: string;
      grossCents: number;
      netCents: number;
      hasManualOverride: boolean;
      status: string;
    }>;
  }>;
  totalsByMonth: Array<{ month: string; totalCents: number }>;
}

const CARD_COLORS = [
  "#0f766e",
  "#4f46e5",
  "#7c3aed",
  "#0284c7",
  "#be123c",
  "#d97706",
  "#1e293b",
  "#059669",
];

export default function CartoesPage() {
  const { me, overview, selectedMonth, openTransactionModal, refreshAll, showToast } = useApp();
  const [projection, setProjection] = useState<ProjectionData | null>(null);
  const [agreements, setAgreements] = useState<
    Array<{
      id: string;
      title: string;
      totalNegotiatedCents: number;
      installmentsCount: number;
      startMonth: string;
      status: string;
    }>
  >([]);

  // Modal Novo Cartão (ZERO dados PCI)
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [nickname, setNickname] = useState("");
  const [holderName, setHolderName] = useState("");
  const [brand, setBrand] = useState("Mastercard");
  const [color, setColor] = useState("#0f766e");
  const [limitInput, setLimitInput] = useState("5000,00");
  const [closingDay, setClosingDay] = useState("10");
  const [dueDay, setDueDay] = useState("17");
  const [cardStatus, setCardStatus] = useState<"active" | "paused">("active");
  const [pausedDebtInput, setPausedDebtInput] = useState("0,00");
  const [formError, setFormError] = useState("");

  // Modal Ajuste Manual de Fatura (mês único, repetir N meses, grade rápida)
  const [adjustTarget, setAdjustTarget] = useState<{
    cardId: string;
    nickname: string;
    month: string;
    currentCents: number;
  } | null>(null);
  const [adjustMode, setAdjustMode] = useState<"single" | "repeat" | "grid">("single");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [repeatMonths, setRepeatMonths] = useState("3");
  const [gridValues, setGridValues] = useState<Record<string, string>>({});

  // Modal Acordo Negociado (Cofre)
  const [agreementCard, setAgreementCard] = useState<CardMonthlySummary | null>(null);
  const [agTitle, setAgTitle] = useState("");
  const [agTotal, setAgTotal] = useState("");
  const [agInstallments, setAgInstallments] = useState("6");
  const [agStartMonth, setAgStartMonth] = useState(addMonths(selectedMonth, 1));
  const [agDueDay, setAgDueDay] = useState("10");

  async function loadProjection() {
    const res = await fetch(`/api/cards?month=${encodeURIComponent(selectedMonth)}&months=6`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      setProjection(data.projection);
      setAgreements(data.agreements || []);
    }
  }

  useEffect(() => {
    loadProjection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMonth, overview]);

  const activeCards = overview?.activeCardsSummary ?? [];
  const pausedCards = overview?.pausedCards ?? [];

  const totalActiveBills = activeCards.reduce((a, c) => a + c.netCents, 0);
  const totalPurchases = activeCards.reduce((a, c) => a + c.purchaseCount, 0);
  const avgPerCard = activeCards.length > 0 ? Math.round(totalActiveBills / activeCards.length) : 0;
  const ranking = [...activeCards].sort((a, b) => b.netCents - a.netCents);
  const maxCardBill = Math.max(1, ranking[0]?.netCents ?? 1);

  async function handleCreateCard(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    const res = await fetch("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nickname: nickname.trim(),
        holderName: holderName.trim() || me?.user.name || "Titular",
        brand,
        color,
        creditLimitCents: parseBRLToCents(limitInput),
        closingDay: Number(closingDay) || 10,
        dueDay: Number(dueDay) || 17,
        status: cardStatus,
        pausedDebtCents: cardStatus === "paused" ? parseBRLToCents(pausedDebtInput) : 0,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFormError(data.error || "Não foi possível salvar o cartão.");
      return;
    }
    setCardModalOpen(false);
    setNickname("");
    await Promise.all([refreshAll(), loadProjection()]);
    showToast("Cartão cadastrado!");
  }

  async function toggleCardStatus(card: CardMonthlySummary) {
    const nextStatus = card.status === "active" ? "paused" : "active";
    await fetch("/api/cards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_card",
        cardId: card.cardId,
        status: nextStatus,
        pausedDebtCents: nextStatus === "paused" ? card.netCents || card.pausedDebtCents : 0,
      }),
    });
    await Promise.all([refreshAll(), loadProjection()]);
    showToast(
      nextStatus === "paused"
        ? "Cartão movido para o Cofre de Estabilização."
        : "Cartão reativado no orçamento mensal!"
    );
  }

  async function deleteCard(cardId: string) {
    await fetch("/api/cards", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cardId }),
    });
    await Promise.all([refreshAll(), loadProjection()]);
    showToast("Cartão removido.");
  }

  function openAdjustModal(cardId: string, nicknameVal: string, month: string, currentCents: number) {
    setAdjustTarget({ cardId, nickname: nicknameVal, month, currentCents });
    setAdjustMode("single");
    setAdjustAmount((currentCents / 100).toFixed(2).replace(".", ","));
    const grid: Record<string, string> = {};
    for (let i = 0; i < 6; i++) {
      const m = addMonths(month, i);
      grid[m] = i === 0 ? (currentCents / 100).toFixed(2).replace(".", ",") : "";
    }
    setGridValues(grid);
  }

  async function saveStatementAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;

    const payload: Record<string, unknown> = {
      action: "adjust_statement",
      cardId: adjustTarget.cardId,
      referenceMonth: adjustTarget.month,
    };

    if (adjustMode === "grid") {
      payload.monthGrid = Object.entries(gridValues)
        .filter(([, v]) => v.trim() !== "")
        .map(([month, v]) => ({
          month,
          manualAmountCents: parseBRLToCents(v),
        }));
    } else {
      payload.manualAmountCents = adjustAmount.trim() ? parseBRLToCents(adjustAmount) : null;
      payload.repeatMonths = adjustMode === "repeat" ? Number(repeatMonths) || 1 : 1;
    }

    await fetch("/api/cards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setAdjustTarget(null);
    await Promise.all([refreshAll(), loadProjection()]);
    showToast("Fatura ajustada com sucesso!");
  }

  async function handleCreateAgreement(e: React.FormEvent) {
    e.preventDefault();
    if (!agreementCard) return;
    const res = await fetch("/api/cards/agreements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cardId: agreementCard.cardId,
        title: agTitle.trim() || agreementCard.nickname,
        totalNegotiatedCents: parseBRLToCents(agTotal),
        installmentsCount: Number(agInstallments) || 6,
        startMonth: agStartMonth,
        dueDay: Number(agDueDay) || 10,
        paymentMethod: "boleto",
        reducePausedDebt: true,
      }),
    });
    if (res.ok) {
      setAgreementCard(null);
      await Promise.all([refreshAll(), loadProjection()]);
      showToast("Acordo parcelado projetado nos meses futuros!");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Cartões & Cofre de Estabilização • {formatMonthLabel(selectedMonth)}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Zero risco PCI-DSS: nunca pedimos número completo de cartão nem código CVV.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setHolderName(me?.user.name || "");
            setCardModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Novo Cartão
        </button>
      </div>

      {/* Dashboard Geral de Cartões (KPIs & Ranking) */}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">Total Faturas Ativas no Mês</p>
            <p className="mt-1 text-2xl font-extrabold text-indigo-700 tabular-nums">
              {formatBRL(totalActiveBills)}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500">Compras no Mês</p>
              <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                {totalPurchases}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold text-slate-500">Média por Cartão</p>
              <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                {formatBRL(avgPerCard)}
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
            <Trophy className="h-4 w-4 text-amber-500" /> Ranking Comparativo de Faturas Ativas
          </h2>
          {ranking.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              Cadastre seus cartões ativos para ver o ranking comparativo.
            </p>
          ) : (
            <div className="space-y-3">
              {ranking.map((card, idx) => (
                <div key={card.cardId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">
                      {idx + 1}º • {card.nickname}{" "}
                      <span className="text-slate-400 font-normal">({card.holderName})</span>
                    </span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatBRL(card.netCents)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(4, Math.round((card.netCents / maxCardBill) * 100))}%`,
                        backgroundColor: card.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Grid de Cartões Ativos com Visual Realista */}
      <div>
        <h2 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-emerald-700" />
          Cartões Ativos (Entram no Orçamento Mensal)
        </h2>

        {activeCards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
            Nenhum cartão ativo ainda. Clique em &quot;+ Novo Cartão&quot; para começar.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {activeCards.map((card) => {
              const usedPercent =
                card.creditLimitCents > 0
                  ? Math.min(100, Math.round((card.netCents / card.creditLimitCents) * 100))
                  : 0;
              return (
                <div
                  key={card.cardId}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs flex flex-col"
                >
                  {/* Visual Realista do Cartão */}
                  <div
                    className="p-5 text-white relative overflow-hidden"
                    style={{
                      background: `linear-gradient(135deg, ${card.color} 0%, #0f172a 140%)`,
                    }}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-white/75">
                          {card.brand}
                        </p>
                        <h3 className="text-lg font-extrabold">{card.nickname}</h3>
                      </div>
                      <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold">
                        Fecha {card.closingDay} • Vence {card.dueDay}
                      </span>
                    </div>

                    <div className="mt-5 flex items-end justify-between">
                      <div>
                        <p className="text-[10px] text-white/75">Fatura Líquida ({formatMonthShort(selectedMonth)})</p>
                        <p className="text-2xl font-extrabold tabular-nums">
                          {formatBRL(card.netCents)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] text-white/75">Titular</p>
                        <p className="text-xs font-semibold">{card.holderName}</p>
                      </div>
                    </div>

                    {card.creditLimitCents > 0 && (
                      <div className="mt-3">
                        <div className="flex justify-between text-[10px] text-white/80 mb-1">
                          <span>Limite: {formatBRL(card.creditLimitCents)}</span>
                          <span>{usedPercent}% usado</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-white"
                            style={{ width: `${usedPercent}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Detalhes Bruto vs Abatimentos vs Líquida */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-2.5 text-center">
                      <div>
                        <p className="text-[10px] text-slate-500">Bruto</p>
                        <p className="text-xs font-bold text-slate-900 tabular-nums">
                          {formatBRL(card.grossCents)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-sky-700">Abat. 3ºs</p>
                        <p className="text-xs font-bold text-sky-700 tabular-nums">
                          − {formatBRL(card.thirdPartyDeductionCents)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-emerald-700">Líquida</p>
                        <p className="text-xs font-bold text-emerald-800 tabular-nums">
                          {formatBRL(card.netCents)}
                        </p>
                      </div>
                    </div>

                    {card.categoryBreakdown.length > 0 && (
                      <div className="space-y-1">
                        {card.categoryBreakdown.slice(0, 3).map((cat, i) => (
                          <div
                            key={cat.categoryId || i}
                            className="flex items-center justify-between text-[11px] text-slate-600"
                          >
                            <span className="truncate">{cat.categoryName}</span>
                            <span className="font-semibold tabular-nums">
                              {formatBRL(cat.totalCents)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() =>
                          openTransactionModal({
                            type: "expense",
                            paymentMethod: "credit_card",
                            cardId: card.cardId,
                          })
                        }
                        className="flex-1 rounded-lg bg-emerald-700 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                      >
                        + Compra
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openAdjustModal(
                            card.cardId,
                            card.nickname,
                            selectedMonth,
                            card.grossCents
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Ajustar
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCardStatus(card)}
                        title="Mover para Cofre de Estabilização"
                        className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-700 hover:bg-amber-100 cursor-pointer"
                      >
                        <PauseCircle className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCard(card.cardId)}
                        title="Excluir cartão"
                        className="rounded-lg border border-slate-200 p-2 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tabela de Projeção Mês a Mês das Faturas */}
      {projection && projection.rows.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Projeção Mês a Mês das Faturas Ativas
            </h2>
            <p className="text-xs text-slate-500">
              Clique em qualquer célula para visualizar ou ajustar a fatura daquele mês.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 text-left font-semibold">Cartão</th>
                  {projection.months.map((m) => (
                    <th key={m} className="py-2 px-2 text-right font-semibold">
                      {formatMonthShort(m)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projection.rows.map((row) => (
                  <tr key={row.cardId}>
                    <td className="py-2.5 pr-3 font-semibold text-slate-800 whitespace-nowrap">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full mr-2"
                        style={{ backgroundColor: row.color }}
                      />
                      {row.nickname}
                    </td>
                    {row.cells.map((cell) => (
                      <td key={cell.month} className="py-2 px-1 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            openAdjustModal(row.cardId, row.nickname, cell.month, cell.grossCents)
                          }
                          className={`rounded-lg px-2 py-1 tabular-nums font-semibold transition-colors cursor-pointer ${
                            cell.hasManualOverride
                              ? "bg-indigo-50 text-indigo-800 border border-indigo-200"
                              : cell.netCents > 0
                              ? "hover:bg-slate-100 text-slate-900"
                              : "text-slate-300 hover:bg-slate-50"
                          }`}
                        >
                          {formatBRL(cell.netCents)}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-extrabold text-slate-900">
                  <td className="py-2.5 pr-3">Total Mensal</td>
                  {projection.totalsByMonth.map((t) => (
                    <td key={t.month} className="py-2.5 px-2 text-right tabular-nums">
                      {formatBRL(t.totalCents)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cofre de Regularização Futura (Cartões Pausados & Dívidas Congeladas) */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-amber-950">
                Cofre de Regularização Futura (Modo Estabilização)
              </h2>
              <p className="text-xs text-amber-900">
                Cartões pausados e dívidas congeladas ficam isolados fora do seu Saldo Livre mensal
                e fora do Checklist até você fechar um acordo negociado.
              </p>
            </div>
          </div>
          <span className="rounded-xl bg-amber-100 px-3 py-1.5 text-xs font-extrabold text-amber-950 tabular-nums">
            Total no Cofre: {formatBRL(overview?.stabilizationVault.totalPausedDebtCents ?? 0)}
          </span>
        </div>

        {pausedCards.length === 0 ? (
          <p className="text-xs text-amber-800/80 bg-white/70 rounded-xl p-4 border border-amber-200/60">
            Nenhum cartão pausado no momento. Clique no ícone de pausa em um cartão ativo ou
            cadastre uma dívida diretamente no Cofre.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {pausedCards.map((card) => (
              <div
                key={card.cardId}
                className="rounded-xl border border-amber-200 bg-white p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                      Pausado / Isolado
                    </span>
                    <h3 className="mt-1 text-sm font-bold text-slate-900">{card.nickname}</h3>
                    <p className="text-xs text-slate-500">Titular: {card.holderName}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-slate-500">Saldo Congelado</p>
                    <p className="text-lg font-extrabold text-amber-700 tabular-nums">
                      {formatBRL(card.pausedDebtCents)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAgreementCard(card);
                      setAgTitle(card.nickname);
                      setAgTotal((card.pausedDebtCents / 100).toFixed(2).replace(".", ","));
                      setAgStartMonth(addMonths(selectedMonth, 1));
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    <Handshake className="h-3.5 w-3.5" /> Gerar Acordo Parcelado
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleCardStatus(card)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                  >
                    <PlayCircle className="h-3.5 w-3.5" /> Reativar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {agreements.length > 0 && (
          <div className="pt-2 border-t border-amber-200/70">
            <p className="text-xs font-bold text-amber-950 mb-2">Acordos Negociados Projetados</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {agreements.map((ag) => (
                <div
                  key={ag.id}
                  className="rounded-xl bg-white border border-amber-200 px-3.5 py-2.5 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">{ag.title}</p>
                    <p className="text-slate-500">
                      {ag.installmentsCount}x a partir de {formatMonthShort(ag.startMonth)}
                    </p>
                  </div>
                  <span className="font-extrabold text-emerald-800 tabular-nums">
                    {formatBRL(ag.totalNegotiatedCents)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Modal Novo Cartão */}
      {cardModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Cadastrar Cartão</h3>
              <button
                type="button"
                onClick={() => setCardModalOpen(false)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
              Segurança PCI-DSS: informe apenas apelido, titular, limite e datas. Nunca digite
              número do cartão ou CVV.
            </p>
            {formError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700">
                {formError}
              </div>
            )}
            <form onSubmit={handleCreateCard} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Apelido</label>
                  <input
                    type="text"
                    required
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Ex: Nubank Roxinho"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Titular</label>
                  <input
                    type="text"
                    required
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bandeira</label>
                  <select
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                  >
                    <option>Mastercard</option>
                    <option>Visa</option>
                    <option>Elo</option>
                    <option>Amex</option>
                    <option>Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Limite Total (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={limitInput}
                    onChange={(e) => setLimitInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dia Fechamento
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={closingDay}
                    onChange={(e) => setClosingDay(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dia Vencimento
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={dueDay}
                    onChange={(e) => setDueDay(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Cor do Cartão</label>
                <div className="flex gap-2">
                  {CARD_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      className={`h-7 w-7 rounded-full cursor-pointer ${
                        color === c ? "ring-2 ring-offset-2 ring-slate-900" : ""
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Modo</label>
                <select
                  value={cardStatus}
                  onChange={(e) => setCardStatus(e.target.value as "active" | "paused")}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                >
                  <option value="active">Cartão Ativo (entra no orçamento mensal)</option>
                  <option value="paused">Pausado no Cofre de Estabilização (dívida congelada)</option>
                </select>
              </div>

              {cardStatus === "paused" && (
                <div>
                  <label className="block text-xs font-semibold text-amber-800 mb-1">
                    Saldo Devedor Congelado no Cofre (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={pausedDebtInput}
                    onChange={(e) => setPausedDebtInput(e.target.value)}
                    className="w-full rounded-xl border border-amber-300 px-3 py-2 text-xs tabular-nums"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCardModalOpen(false)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Salvar Cartão
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ajuste Manual de Fatura */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Ajustar Fatura: {adjustTarget.nickname}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: "single", label: "Mês Único" },
                { id: "repeat", label: "Repetir N Meses" },
                { id: "grid", label: "Grade 6 Meses" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAdjustMode(m.id as typeof adjustMode)}
                  className={`rounded-xl py-2 text-xs font-semibold border cursor-pointer ${
                    adjustMode === m.id
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <form onSubmit={saveStatementAdjustment} className="space-y-3">
              {adjustMode !== "grid" ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Valor Bruto Manual para {formatMonthShort(adjustTarget.month)} (deixe vazio
                      para usar soma das compras)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={adjustAmount}
                      onChange={(e) => setAdjustAmount(e.target.value)}
                      placeholder="Ex: 1450,00"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                    />
                  </div>
                  {adjustMode === "repeat" && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Repetir por quantos meses?
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        value={repeatMonths}
                        onChange={(e) => setRepeatMonths(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {Object.keys(gridValues).map((m) => (
                    <div key={m}>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {formatMonthShort(m)}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={gridValues[m]}
                        onChange={(e) =>
                          setGridValues((prev) => ({ ...prev, [m]: e.target.value }))
                        }
                        placeholder="Automático"
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Salvar Ajuste
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Gerador de Acordo Negociado */}
      {agreementCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Gerador de Acordo Negociado ({agreementCard.nickname})
              </h3>
              <button
                type="button"
                onClick={() => setAgreementCard(null)}
                className="p-1 text-slate-400 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateAgreement} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Título do Acordo
                </label>
                <input
                  type="text"
                  required
                  value={agTitle}
                  onChange={(e) => setAgTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Valor Total Negociado (R$)
                  </label>
                  <input
                    type="text"
                    required
                    value={agTotal}
                    onChange={(e) => setAgTotal(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parcelas (1x a 24x)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={agInstallments}
                    onChange={(e) => setAgInstallments(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mês da 1ª Parcela
                  </label>
                  <input
                    type="month"
                    value={agStartMonth}
                    onChange={(e) => setAgStartMonth(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dia Vencimento
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={agDueDay}
                    onChange={(e) => setAgDueDay(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAgreementCard(null)}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-amber-600 px-5 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                >
                  Projetar Parcelas do Acordo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
