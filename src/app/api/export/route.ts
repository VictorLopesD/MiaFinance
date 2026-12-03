import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { desc, eq } from "drizzle-orm";
import {
  withWorkspaceRLS,
  transactions,
  cards,
  categories,
  responsibilityTags,
  emergencyFundConfigs,
  emergencyFundEntries,
  recurringRules,
  debtAgreements,
} from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { checkFeatureAccess } from "@/lib/billing/plans";
import { sanitizeForSpreadsheetCell } from "@/lib/security/sanitize";
import { decryptSensitive } from "@/lib/security/crypto";
import { recordAuditLog } from "@/lib/security/audit";

/**
 * Exportacao profissional:
 * - ?format=xlsx: Excel com 3 abas (Lancamentos, Resumo_Mensal, Cartoes_e_Dividas)
 *   com sanitizacao obrigatoria contra CSV/Excel Formula Injection (=, +, -, @).
 * - ?format=json: Backup completo portavel (LGPD) — sempre liberado mesmo em modo somente leitura!
 */
export async function GET(request: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const format = searchParams.get("format") === "json" ? "json" : "xlsx";

  // Portabilidade LGPD (.json) e SEMPRE permitida, mesmo em modo somente leitura ou plano gratis.
  // Para Excel (.xlsx), respeita feature gate se conta nao estiver em modo somente leitura (em somente leitura, tambem liberamos para respeitar os dados do cliente!).
  if (format === "xlsx" && !auth.subscription.isReadOnly) {
    const gate = checkFeatureAccess(auth, "exportExcel");
    if (!gate.allowed) {
      return NextResponse.json(
        { error: gate.reason, requiredPlan: gate.requiredPlan },
        { status: 403 }
      );
    }
  }

  const data = await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const [txRows, cardRows, catRows, tagRows, efCfg, efRows, recRows, agrRows] =
      await Promise.all([
        tx
          .select()
          .from(transactions)
          .where(eq(transactions.workspaceId, auth.workspace.id))
          .orderBy(desc(transactions.date)),
        tx.select().from(cards).where(eq(cards.workspaceId, auth.workspace.id)),
        tx.select().from(categories).where(eq(categories.workspaceId, auth.workspace.id)),
        tx
          .select()
          .from(responsibilityTags)
          .where(eq(responsibilityTags.workspaceId, auth.workspace.id)),
        tx
          .select()
          .from(emergencyFundConfigs)
          .where(eq(emergencyFundConfigs.workspaceId, auth.workspace.id)),
        tx
          .select()
          .from(emergencyFundEntries)
          .where(eq(emergencyFundEntries.workspaceId, auth.workspace.id)),
        tx
          .select()
          .from(recurringRules)
          .where(eq(recurringRules.workspaceId, auth.workspace.id)),
        tx
          .select()
          .from(debtAgreements)
          .where(eq(debtAgreements.workspaceId, auth.workspace.id)),
      ]);

    return { txRows, cardRows, catRows, tagRows, efCfg, efRows, recRows, agrRows };
  });

  await recordAuditLog({
    eventType: "export_generated",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
    metadata: { format },
  });

  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === "json") {
    const payload = {
      exportedAt: new Date().toISOString(),
      lgpdPortabilityNotice:
        "Backup completo gerado conforme direito de portabilidade da LGPD (Lei 13.709/2018).",
      workspace: auth.workspace,
      categories: data.catRows,
      responsibilityTags: data.tagRows,
      cards: data.cardRows,
      debtAgreements: data.agrRows,
      recurringRules: data.recRows,
      emergencyFund: {
        config: data.efCfg[0] ?? null,
        entries: data.efRows.map((e) => ({
          ...e,
          notes: decryptSensitive(e.notesEnc),
          notesEnc: undefined,
        })),
      },
      transactions: data.txRows.map((t) => ({
        ...t,
        notes: decryptSensitive(t.notesEnc),
        notesEnc: undefined,
      })),
    };

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="miafinance-backup-${dateStamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Gera Excel (.xlsx) com 3 abas organizadas e sanitizadas contra Formula Injection
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MiaFinance";
  workbook.created = new Date();

  const catMap = new Map(data.catRows.map((c) => [c.id, c.name]));
  const cardMap = new Map(data.cardRows.map((c) => [c.id, c.nickname]));
  const tagMap = new Map(data.tagRows.map((t) => [t.id, t.name]));

  // Aba 1: Lancamentos
  const sheetTx = workbook.addWorksheet("Lancamentos");
  sheetTx.columns = [
    { header: "Data", key: "date", width: 14 },
    { header: "Mês Ref.", key: "month", width: 12 },
    { header: "Tipo", key: "type", width: 20 },
    { header: "Descrição", key: "desc", width: 38 },
    { header: "Categoria", key: "category", width: 22 },
    { header: "Forma / Cartão", key: "method", width: 22 },
    { header: "Responsável", key: "tag", width: 18 },
    { header: "Parcela", key: "inst", width: 10 },
    { header: "Status", key: "status", width: 14 },
    { header: "Valor (R$)", key: "amount", width: 16 },
    { header: "Observações", key: "notes", width: 30 },
  ];
  sheetTx.getRow(1).font = { bold: true };

  for (const t of data.txRows) {
    sheetTx.addRow({
      date: t.date,
      month: t.referenceMonth,
      type: sanitizeForSpreadsheetCell(t.type),
      desc: sanitizeForSpreadsheetCell(t.description),
      category: sanitizeForSpreadsheetCell(
        t.categoryId ? catMap.get(t.categoryId) || "" : ""
      ),
      method: sanitizeForSpreadsheetCell(
        t.cardId ? cardMap.get(t.cardId) || "Cartão" : t.paymentMethod
      ),
      tag: sanitizeForSpreadsheetCell(
        t.responsibleTagId ? tagMap.get(t.responsibleTagId) || "" : ""
      ),
      inst:
        t.installmentNumber && t.installmentTotal
          ? `${t.installmentNumber}/${t.installmentTotal}`
          : "",
      status: t.status === "paid" ? "Pago/Recebido" : "Pendente",
      amount: Number((t.amountCents / 100).toFixed(2)),
      notes: sanitizeForSpreadsheetCell(decryptSensitive(t.notesEnc)),
    });
  }

  // Aba 2: Resumo_Mensal
  const sheetSummary = workbook.addWorksheet("Resumo_Mensal");
  sheetSummary.columns = [
    { header: "Mês", key: "month", width: 14 },
    { header: "Receita Real (R$)", key: "income", width: 20 },
    { header: "Despesas Fora Cartão (R$)", key: "nonCard", width: 24 },
    { header: "Cartões Ativos (R$)", key: "cards", width: 20 },
    { header: "Saldo Livre (R$)", key: "free", width: 20 },
  ];
  sheetSummary.getRow(1).font = { bold: true };

  const activeCardIds = new Set(
    data.cardRows.filter((c) => c.status === "active").map((c) => c.id)
  );
  const byMonth = new Map<
    string,
    { income: number; nonCard: number; cards: number }
  >();

  for (const t of data.txRows) {
    if (t.isInternalTransfer) continue;
    const entry = byMonth.get(t.referenceMonth) ?? { income: 0, nonCard: 0, cards: 0 };
    if (t.type === "income") entry.income += t.amountCents;
    else if (t.type === "expense" && !t.cardId && t.paymentMethod !== "credit_card") {
      entry.nonCard += t.amountCents;
    } else if (t.type === "expense" && t.cardId && activeCardIds.has(t.cardId)) {
      entry.cards += t.amountCents;
    }
    byMonth.set(t.referenceMonth, entry);
  }

  Array.from(byMonth.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .forEach(([m, v]) => {
      const free = v.income - v.nonCard - v.cards;
      sheetSummary.addRow({
        month: m,
        income: Number((v.income / 100).toFixed(2)),
        nonCard: Number((v.nonCard / 100).toFixed(2)),
        cards: Number((v.cards / 100).toFixed(2)),
        free: Number((free / 100).toFixed(2)),
      });
    });

  // Aba 3: Cartoes_e_Dividas
  const sheetCards = workbook.addWorksheet("Cartoes_e_Dividas");
  sheetCards.columns = [
    { header: "Cartão", key: "nickname", width: 24 },
    { header: "Titular", key: "holder", width: 20 },
    { header: "Bandeira", key: "brand", width: 16 },
    { header: "Status", key: "status", width: 22 },
    { header: "Limite (R$)", key: "limit", width: 16 },
    { header: "Fechamento", key: "closing", width: 14 },
    { header: "Vencimento", key: "due", width: 14 },
    { header: "Dívida Pausada / Cofre (R$)", key: "pausedDebt", width: 26 },
  ];
  sheetCards.getRow(1).font = { bold: true };

  for (const c of data.cardRows) {
    sheetCards.addRow({
      nickname: sanitizeForSpreadsheetCell(c.nickname),
      holder: sanitizeForSpreadsheetCell(c.holderName),
      brand: sanitizeForSpreadsheetCell(c.brand),
      status:
        c.status === "paused"
          ? "Pausado (Cofre Estabilização)"
          : "Ativo no Orçamento",
      limit: Number((c.creditLimitCents / 100).toFixed(2)),
      closing: c.closingDay,
      due: c.dueDay,
      pausedDebt: Number((c.pausedDebtCents / 100).toFixed(2)),
    });
  }

  const xlsxBuffer = await workbook.xlsx.writeBuffer();

  return new NextResponse(Buffer.from(xlsxBuffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="miafinance-relatorio-${dateStamp}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
