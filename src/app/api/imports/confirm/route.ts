import { NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { withWorkspaceRLS, importBatches, transactions, categorizationRules } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { assertWritableSubscription } from "@/lib/billing/plans";
import { normalizeDescription, sanitizeImportedText } from "@/lib/security/sanitize";
import { addMonths, buildDueDateForMonth } from "@/lib/utils";
import { detectInstallmentFromDescription } from "@/lib/finance/parsers";
import { recordAuditLog } from "@/lib/security/audit";

const confirmImportSchema = z.object({
  sourceFormat: z.enum(["ofx", "csv", "xlsx", "pdf"]),
  targetCardId: z.string().uuid().nullable().optional(),
  institutionHint: z.string().max(60).optional(),
  learnCategorizationRules: z.boolean().default(true),
  rows: z
    .array(
      z.object({
        include: z.boolean(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        referenceMonth: z.string().regex(/^\d{4}-\d{2}$/),
        description: z.string().min(1).max(140),
        amountCents: z.number().int().min(1).max(1_000_000_000),
        type: z.enum(["expense", "income"]),
        paymentMethod: z.enum(["pix", "debit", "boleto", "cash", "transfer", "credit_card"]),
        categoryId: z.string().uuid().nullable().optional(),
        responsibleTagId: z.string().uuid().nullable().optional(),
        isInternalTransfer: z.boolean().default(false),
        dedupHash: z.string().min(16).max(128),
        detectedInstallmentNumber: z.number().int().min(1).max(24).nullable().optional(),
        detectedInstallmentTotal: z.number().int().min(2).max(24).nullable().optional(),
        projectRemainingInstallments: z.boolean().default(false),
      })
    )
    .max(500),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const parsed = confirmImportSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados de confirmação inválidos." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const selectedRows = d.rows.filter((r) => r.include);
  const skippedCount = d.rows.length - selectedRows.length;

  const result = await withWorkspaceRLS(auth.workspace.id, async (tx) => {
    const [batch] = await tx
      .insert(importBatches)
      .values({
        workspaceId: auth.workspace.id,
        createdBy: auth.user.id,
        sourceFormat: d.sourceFormat,
        institutionHint: d.institutionHint ?? null,
        targetCardId: d.targetCardId ?? null,
        totalRows: d.rows.length,
        importedRows: 0,
        skippedDuplicates: skippedCount,
        status: "confirmed",
      })
      .returning();

    let insertedCount = 0;
    const learnedPatterns = new Set<string>();

    for (const row of selectedRows) {
      const cleanDesc = sanitizeImportedText(row.description);
      const groupId =
        row.projectRemainingInstallments &&
        row.detectedInstallmentNumber &&
        row.detectedInstallmentTotal
          ? crypto.randomUUID()
          : null;

      await tx.insert(transactions).values({
        workspaceId: auth.workspace.id,
        createdBy: auth.user.id,
        responsibleTagId: row.responsibleTagId ?? null,
        type: row.type,
        categoryId: row.categoryId ?? null,
        cardId: row.paymentMethod === "credit_card" ? d.targetCardId ?? null : null,
        description: cleanDesc,
        amountCents: row.amountCents,
        date: row.date,
        referenceMonth: row.referenceMonth,
        dueDate: row.date,
        paymentMethod: row.paymentMethod,
        status: row.paymentMethod === "credit_card" ? "pending" : "paid",
        paidAmountCents: row.paymentMethod === "credit_card" ? null : row.amountCents,
        paidAt: row.paymentMethod === "credit_card" ? null : new Date(),
        installmentGroupId: groupId,
        installmentNumber: row.detectedInstallmentNumber ?? null,
        installmentTotal: row.detectedInstallmentTotal ?? null,
        isInternalTransfer: row.isInternalTransfer,
        dataSource: "import_file",
        importBatchId: batch.id,
        dedupHash: row.dedupHash,
      });
      insertedCount++;

      // Projeta parcelas restantes nos meses futuros se solicitado
      if (
        row.projectRemainingInstallments &&
        row.detectedInstallmentNumber &&
        row.detectedInstallmentTotal &&
        row.detectedInstallmentNumber < row.detectedInstallmentTotal
      ) {
        const inst = detectInstallmentFromDescription(cleanDesc);
        const day = Number(row.date.slice(8, 10)) || 10;

        for (
          let nextNum = row.detectedInstallmentNumber + 1;
          nextNum <= row.detectedInstallmentTotal;
          nextNum++
        ) {
          const offset = nextNum - row.detectedInstallmentNumber;
          const futureMonth = addMonths(row.referenceMonth, offset);
          const futureDate = buildDueDateForMonth(futureMonth, day);

          await tx.insert(transactions).values({
            workspaceId: auth.workspace.id,
            createdBy: auth.user.id,
            responsibleTagId: row.responsibleTagId ?? null,
            type: row.type,
            categoryId: row.categoryId ?? null,
            cardId: row.paymentMethod === "credit_card" ? d.targetCardId ?? null : null,
            description: `${inst.cleanBase} (${nextNum}/${row.detectedInstallmentTotal})`,
            amountCents: row.amountCents,
            date: futureDate,
            referenceMonth: futureMonth,
            dueDate: futureDate,
            paymentMethod: row.paymentMethod,
            status: "pending",
            installmentGroupId: groupId,
            installmentNumber: nextNum,
            installmentTotal: row.detectedInstallmentTotal,
            isInternalTransfer: row.isInternalTransfer,
            dataSource: "import_file",
            importBatchId: batch.id,
          });
          insertedCount++;
        }
      }

      // Aprende regra de categorizacao para futuras importacoes
      if (d.learnCategorizationRules && row.categoryId) {
        const norm = normalizeDescription(cleanDesc).split(" ").slice(0, 2).join(" ");
        if (norm.length >= 4 && !learnedPatterns.has(norm)) {
          learnedPatterns.add(norm);
          await tx.insert(categorizationRules).values({
            workspaceId: auth.workspace.id,
            patternNormalized: norm,
            categoryId: row.categoryId,
            responsibleTagId: row.responsibleTagId ?? null,
            priority: 10,
          });
        }
      }
    }

    return { batchId: batch.id, insertedCount };
  });

  await recordAuditLog({
    eventType: "import_confirmed",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
    metadata: {
      format: d.sourceFormat,
      importedRows: result.insertedCount,
      skippedRows: skippedCount,
    },
  });

  return NextResponse.json({
    ok: true,
    batchId: result.batchId,
    importedCount: result.insertedCount,
    skippedCount,
  });
}
