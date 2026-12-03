"use client";

import { useState } from "react";
import { Sparkles, X, Send, ShieldCheck, CheckCircle2 } from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { formatBRL } from "@/lib/utils";
import type { DraftTransactionSuggestion } from "@/lib/ai/gemini";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  draft?: DraftTransactionSuggestion | null;
}

const QUICK_PROMPTS = [
  "Faça um diagnóstico completo do meu mês atual",
  "Monte um plano prático para quitar dívidas e usar o Cofre",
  "Como alocar meu saldo livre deste mês?",
  "Gastei R$ 120 no mercado no Pix",
];

export function MiaChatDrawer() {
  const { me, selectedMonth, miaOpen, setMiaOpen, openTransactionModal, refreshAll } = useApp();
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [quota, setQuota] = useState<{ used: number; limit: number } | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Olá! Eu sou a **Mia**, sua assistente de organização financeira. Analiso apenas totais agregados e anonimizados do mês. Você pode pedir diagnósticos ou dizer algo como *\"Gastei R$ 85 na farmácia no Pix\"*.",
    },
  ]);

  if (!miaOpen) return null;

  const usedCount = quota?.used ?? me?.subscription.aiMessagesUsedMonth ?? 0;
  const limitCount = quota?.limit ?? me?.subscription.aiLimit ?? 5;

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          referenceMonth: selectedMonth,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            content: data.error || "Não consegui responder agora. Tente novamente.",
          },
        ]);
        return;
      }

      if (data.quota) setQuota(data.quota);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: data.reply,
          draft: data.draftTransaction ?? null,
        },
      ]);
      refreshAll();
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: "Falha de conexão com o backend seguro da Mia.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleConfirmDraft(draft: DraftTransactionSuggestion) {
    const matchedCat = me?.categories.find(
      (c) =>
        draft.categoryNameHint &&
        c.name.toLowerCase().includes(draft.categoryNameHint.toLowerCase())
    );
    openTransactionModal({
      description: draft.description,
      type: draft.type,
      amountCents: draft.amountCents,
      paymentMethod: draft.paymentMethod,
      categoryId: matchedCat?.id ?? null,
      installments: draft.installments || 1,
      date: draft.date,
      status: draft.paymentMethod === "credit_card" ? "pending" : "paid",
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-l border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-emerald-700 to-teal-700 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold leading-tight">Mia — Consultora IA</h2>
              <p className="text-[11px] text-emerald-100">
                Cota mensal: {usedCount}/{limitCount} mensagens
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMiaOpen(false)}
            className="rounded-lg p-1.5 text-white/80 hover:bg-white/15 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Badge de privacidade */}
        <div className="flex items-center gap-1.5 bg-emerald-50 border-b border-emerald-100 px-4 py-2 text-[11px] text-emerald-800">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>Dados anonimizados no backend (zero CPF, e-mail ou nomes enviados à IA).</span>
        </div>

        {/* Mensagens */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/70">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                  m.role === "user"
                    ? "bg-emerald-700 text-white rounded-br-sm"
                    : "bg-white text-slate-800 border border-slate-200 shadow-xs rounded-bl-sm"
                }`}
              >
                {m.content}
              </div>

              {m.draft && (
                <div className="mt-2 w-[88%] rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 shadow-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                      Pré-lançamento detectado
                    </span>
                    <span className="text-sm font-extrabold text-emerald-900 tabular-nums">
                      {formatBRL(m.draft.amountCents)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 font-medium">
                    {m.draft.description} • {m.draft.paymentMethod.toUpperCase()}
                    {m.draft.installments > 1 ? ` (${m.draft.installments}x)` : ""}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleConfirmDraft(m.draft!)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Revisar e Confirmar Lançamento
                  </button>
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="text-xs text-slate-400 italic px-2">Mia está analisando...</div>
          )}
        </div>

        {/* Prompts rapidos */}
        <div className="border-t border-slate-100 bg-white px-4 pt-3 pb-2">
          <div className="flex gap-1.5 overflow-x-auto pb-1.5">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                onClick={() => sendMessage(qp)}
                className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 cursor-pointer"
              >
                {qp}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="mt-1.5 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Pergunte ou diga "Gastei R$ 90 no mercado"...'
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              aria-label="Enviar mensagem"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>

          <p className="mt-2 text-[10px] text-slate-400 text-center">
            Organização financeira pessoal — não constitui recomendação de investimentos (CVM).
          </p>
        </div>
      </div>
    </div>
  );
}
