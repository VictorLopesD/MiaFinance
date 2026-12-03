import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { MonthlyOverviewResult } from "@/lib/finance/metrics";
import { buildAnonymizedFinancialContext } from "./anonymizer";
import { formatBRL, parseBRLToCents, todayYYYYMMDD } from "@/lib/utils";

export interface DraftTransactionSuggestion {
  description: string;
  type: "expense" | "income";
  amountCents: number;
  paymentMethod: "pix" | "debit" | "boleto" | "cash" | "transfer" | "credit_card";
  categoryNameHint?: string;
  installments: number;
  date: string;
}

export interface MiaChatResponse {
  reply: string;
  draftTransaction?: DraftTransactionSuggestion | null;
  engine: "gemini" | "local_fallback";
}

const draftSchema = z.object({
  description: z.string().min(1).max(120),
  type: z.enum(["expense", "income"]).default("expense"),
  amountCents: z.number().int().min(1).max(1_000_000_000),
  paymentMethod: z
    .enum(["pix", "debit", "boleto", "cash", "transfer", "credit_card"])
    .default("pix"),
  categoryNameHint: z.string().max(50).optional(),
  installments: z.number().int().min(1).max(24).default(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/**
 * Parser deterministico de comandos em linguagem natural (usado como fallback
 * quando GEMINI_API_KEY nao esta configurada em dev).
 */
function tryParseNaturalLanguageCommand(message: string): DraftTransactionSuggestion | null {
  const lower = message.toLowerCase();
  const isIncome = /recebi|ganhei|entrou|sal[aá]rio|freelance/.test(lower);
  const isExpense = /gastei|paguei|comprei|lan[cç]a|despesa|conta de/.test(lower);
  if (!isIncome && !isExpense) return null;

  const amountMatch = message.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:[.,]\d{1,2})?)/i);
  if (!amountMatch) return null;

  const amountCents = parseBRLToCents(amountMatch[1]);
  if (amountCents <= 0) return null;

  let paymentMethod: DraftTransactionSuggestion["paymentMethod"] = "pix";
  if (/cart[aã]o|cr[eé]dito|parcel/.test(lower)) paymentMethod = "credit_card";
  else if (/d[eé]bito/.test(lower)) paymentMethod = "debit";
  else if (/boleto/.test(lower)) paymentMethod = "boleto";
  else if (/dinheiro|esp[eé]cie/.test(lower)) paymentMethod = "cash";

  const instMatch = lower.match(/(\d{1,2})\s*x\b|em\s+(\d{1,2})\s+vezes/);
  const installments = instMatch
    ? Math.min(24, Math.max(1, Number(instMatch[1] || instMatch[2])))
    : 1;

  // Extrai descricao limpa
  let desc = message
    .replace(/(?:gastei|paguei|comprei|recebi|ganhei|lan[cç]ar?)\s*/gi, "")
    .replace(/r\$\s*/gi, "")
    .replace(/\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\b\d+(?:[.,]\d{1,2})?\b/gi, "")
    .replace(/\b(no|na|em|de|com|via|pelo|pela)\s+(pix|d[eé]bito|cr[eé]dito|cart[aã]o|boleto|dinheiro)\b/gi, "")
    .replace(/\b\d{1,2}\s*x\b/gi, "")
    .replace(/^(?:no|na|em|de|do|da|com|para)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (desc.length < 2) desc = isIncome ? "Receita lançada via Mia" : "Despesa lançada via Mia";
  desc = desc.charAt(0).toUpperCase() + desc.slice(1);

  let categoryNameHint: string | undefined;
  if (/mercado|supermercado|a[çc]ougue/.test(lower)) categoryNameHint = "Mercado";
  else if (/ifood|delivery|restaurante|lanche|pizza/.test(lower)) categoryNameHint = "Delivery";
  else if (/uber|99|gasolina|posto|transporte/.test(lower)) categoryNameHint = "Transporte";
  else if (/farm[aá]cia|m[eé]dico|sa[uú]de/.test(lower)) categoryNameHint = "Saúde";
  else if (/pet|ra[çc][aã]o|vet/.test(lower)) categoryNameHint = "Pets";
  else if (/luz|energia|[aá]gua|internet/.test(lower)) categoryNameHint = "Contas da Casa";

  return {
    description: desc.slice(0, 100),
    type: isIncome ? "income" : "expense",
    amountCents,
    paymentMethod,
    categoryNameHint,
    installments,
    date: todayYYYYMMDD(),
  };
}

function buildLocalFallbackResponse(
  message: string,
  overview: MonthlyOverviewResult
): MiaChatResponse {
  const draft = tryParseNaturalLanguageCommand(message);
  if (draft) {
    return {
      engine: "local_fallback",
      draftTransaction: draft,
      reply: `Entendi! Preparei um rascunho de **${
        draft.type === "income" ? "Receita" : "Despesa"
      }**: **${draft.description}** no valor de **${formatBRL(draft.amountCents)}**${
        draft.installments > 1 ? ` em ${draft.installments}x` : ""
      }. Revise e confirme no card abaixo antes de salvar.`,
    };
  }

  const { kpis, emergencyFund, stabilizationVault, categoryBudgets } = overview;
  const exceeded = categoryBudgets.filter((b) => b.alertLevel === "exceeded");
  const lower = message.toLowerCase();

  if (lower.includes("dívida") || lower.includes("divida") || lower.includes("quitar")) {
    const vaultMsg =
      stabilizationVault.pausedCardsCount > 0
        ? `Você tem **${formatBRL(
            stabilizationVault.totalPausedDebtCents
          )}** protegidos no Cofre de Estabilização (${stabilizationVault.pausedCardsCount} cartão(ões) pausado(s)).`
        : "Não há dívidas pausadas no Cofre de Estabilização neste momento.";

    return {
      engine: "local_fallback",
      reply: `**Plano prático de quitação:**\n1. ${vaultMsg}\n2. Seu Saldo Livre do mês atual é **${formatBRL(
        kpis.freeBalanceCents
      )}**. Mantenha primeiro a Reserva de Emergência mínima antes de fechar acordos.\n3. Ao negociar um desconto à vista ou parcelado, use o **Gerador de Acordo Negociado** na aba Cartões para projetar as parcelas sem estourar seu orçamento mensal.`,
    };
  }

  if (lower.includes("aloca") || lower.includes("saldo livre") || lower.includes("sobra")) {
    const free = kpis.freeBalanceCents;
    if (free <= 0) {
      return {
        engine: "local_fallback",
        reply: `Neste mês seu Saldo Livre está em **${formatBRL(
          free
        )}**. Antes de alocar sobras, vale revisar ${
          exceeded.length > 0
            ? `as categorias acima do teto (${exceeded.map((e) => e.name).join(", ")})`
            : "os gastos variáveis e faturas de cartão"
        } para voltar ao azul.`,
      };
    }
    const toReserve = Math.round(free * 0.5);
    const toBuffer = Math.round(free * 0.3);
    const toGoals = free - toReserve - toBuffer;
    return {
      engine: "local_fallback",
      reply: `Com seu Saldo Livre de **${formatBRL(
        free
      )}** em ${overview.referenceMonth}, uma divisão equilibrada de organização seria:\n- **50% (${formatBRL(
        toReserve
      )})** para a Reserva de Emergência (hoje em ${emergencyFund.percentOfGoal}% da meta).\n- **30% (${formatBRL(
        toBuffer
      )})** como colchão de Carry-over / amortização de metas.\n- **20% (${formatBRL(
        toGoals
      )})** para lazer consciente ou objetivos de curto prazo.`,
    };
  }

  // Diagnostico mensal padrao
  const budgetNote =
    exceeded.length > 0
      ? `\n- ⚠️ **Tetos estourados:** ${exceeded
          .map((e) => `${e.name} (${e.percent}%)`)
          .join(", ")}.`
      : "\n- ✅ **Tetos de gastos:** Nenhum teto mensal estourado até o momento.";

  return {
    engine: "local_fallback",
    reply: `**Diagnóstico rápido de ${overview.referenceMonth}:**\n- **Receita Real:** ${formatBRL(
      kpis.realIncomeCents
    )}\n- **Despesas fora de cartão:** ${formatBRL(
      kpis.nonCardExpensesCents
    )}\n- **Cartões ativos:** ${formatBRL(kpis.activeCardsNetCents)}\n- **Saldo Livre:** ${formatBRL(
      kpis.freeBalanceCents
    )}\n- **Reserva de Emergência:** ${formatBRL(
      emergencyFund.totalAccumulatedCents
    )} (${emergencyFund.monthsCovered} meses de custo essencial).${budgetNote}\n\n*Dica: você também pode me dizer algo como "Gastei R$ 120 no mercado no Pix" que eu monto o lançamento para você confirmar.*`,
  };
}

export async function askMiaAssistant(params: {
  message: string;
  overview: MonthlyOverviewResult;
  categoryNames: string[];
}): Promise<MiaChatResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return buildLocalFallbackResponse(params.message, params.overview);
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const anonymizedContext = buildAnonymizedFinancialContext(params.overview);

    const systemInstruction = `Você é a Mia, assistente de organização financeira pessoal do app MiaFinance.
REGRAS OBRIGATÓRIAS:
1. Responda em português do Brasil, de forma acolhedora, clara, objetiva e prática.
2. Você é uma ferramenta de organização financeira pessoal — NUNCA dê recomendação específica de ativos/ações nem consultoria financeira regulamentada pela CVM.
3. Baseie-se EXCLUSIVAMENTE no resumo numérico anonimizado fornecido abaixo. Nunca peça CPF, senhas ou números de cartão.
4. Se o usuário descrever um gasto ou receita para lançar (ex: "Gastei R$ 120 no mercado no Pix"), preencha o campo "draftTransaction" no JSON de resposta para que o usuário revise e confirme no formulário. NUNCA diga que já salvou no banco — diga que preparou o card para confirmação.
5. Categorias existentes do usuário: ${params.categoryNames.join(", ")}.
6. Data de hoje: ${todayYYYYMMDD()}.

Retorne SEMPRE um JSON válido neste formato exato:
{
  "reply": "sua resposta em markdown curto",
  "draftTransaction": null | {
    "description": "string",
    "type": "expense" | "income",
    "amountCents": 12000,
    "paymentMethod": "pix" | "debit" | "boleto" | "cash" | "transfer" | "credit_card",
    "categoryNameHint": "nome da categoria mais proxima",
    "installments": 1,
    "date": "YYYY-MM-DD"
  }
}`;

    const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    const response = await ai.models.generateContent({
      model,
      contents: `RESUMO ANONIMIZADO DO MÊS:\n${anonymizedContext}\n\nPERGUNTA/COMANDO DO USUÁRIO:\n${params.message}`,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        temperature: 0.3,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return buildLocalFallbackResponse(params.message, params.overview);
    }

    const parsedJson = JSON.parse(rawText) as {
      reply?: string;
      draftTransaction?: unknown;
    };

    let validDraft: DraftTransactionSuggestion | null = null;
    if (parsedJson.draftTransaction) {
      const check = draftSchema.safeParse(parsedJson.draftTransaction);
      if (check.success) {
        validDraft = {
          ...check.data,
          date: check.data.date || todayYYYYMMDD(),
        };
      }
    }

    return {
      engine: "gemini",
      reply:
        typeof parsedJson.reply === "string" && parsedJson.reply.trim().length > 0
          ? parsedJson.reply
          : "Aqui está minha análise com base nos números do seu mês.",
      draftTransaction: validDraft,
    };
  } catch (err) {
    console.error("[ai/gemini] fallback triggered:", err instanceof Error ? err.message : "unknown");
    return buildLocalFallbackResponse(params.message, params.overview);
  }
}
