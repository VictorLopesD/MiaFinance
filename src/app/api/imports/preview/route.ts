import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { withWorkspaceRLS, categories, categorizationRules, transactions } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { validateUploadedFileBuffer } from "@/lib/security/sanitize";
import { assertWritableSubscription, checkFeatureAccess } from "@/lib/billing/plans";
import { parseStatementFile } from "@/lib/finance/parsers";

/**
 * Etapa 1 -> 2 do Importador: recebe arquivo em memoria, valida magic bytes (<= 5MB),
 * processa sem persistir o arquivo bruto em disco e retorna previa editavel.
 */
export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const readOnlyErr = assertWritableSubscription(auth);
  if (readOnlyErr) return NextResponse.json({ error: readOnlyErr }, { status: 402 });

  const ip = getClientIp(request);
  const rl = checkRateLimit(`import:${auth.user.id}:${ip}`, 20, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite temporário de importações atingido. Aguarde alguns minutos." },
      { status: 429 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const targetCardIdRaw = formData.get("targetCardId");
    const referenceMonthRaw = formData.get("referenceMonth");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Selecione um arquivo para importar." }, { status: 400 });
    }

    const arrayBuf = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);

    const validation = validateUploadedFileBuffer(file.name, buffer);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    // Feature gate no servidor por formato
    const requiredFeature =
      validation.format === "pdf" ? "importPdfAi" : "importOfxCsvXlsx";
    const gate = checkFeatureAccess(auth, requiredFeature);
    if (!gate.allowed) {
      return NextResponse.json(
        { error: gate.reason, requiredPlan: gate.requiredPlan },
        { status: 403 }
      );
    }

    const targetCardId =
      typeof targetCardIdRaw === "string" && /^[0-9a-f-]{36}$/i.test(targetCardIdRaw)
        ? targetCardIdRaw
        : null;
    const referenceMonthOverride =
      typeof referenceMonthRaw === "string" && /^\d{4}-\d{2}$/.test(referenceMonthRaw)
        ? referenceMonthRaw
        : null;

    const { existingHashes, wsCategories, wsRules } = await withWorkspaceRLS(
      auth.workspace.id,
      async (tx) => {
        const [txHashes, cats, rules] = await Promise.all([
          tx
            .select({ dedupHash: transactions.dedupHash })
            .from(transactions)
            .where(eq(transactions.workspaceId, auth.workspace.id)),
          tx
            .select({ id: categories.id, name: categories.name, type: categories.type })
            .from(categories)
            .where(eq(categories.workspaceId, auth.workspace.id)),
          tx
            .select({
              patternNormalized: categorizationRules.patternNormalized,
              categoryId: categorizationRules.categoryId,
            })
            .from(categorizationRules)
            .where(eq(categorizationRules.workspaceId, auth.workspace.id)),
        ]);

        return {
          existingHashes: new Set(
            txHashes.map((t) => t.dedupHash).filter((v): v is string => Boolean(v))
          ),
          wsCategories: cats,
          wsRules: rules,
        };
      }
    );

    const parsed = await parseStatementFile({
      format: validation.format,
      buffer,
      workspaceId: auth.workspace.id,
      targetCardId,
      referenceMonthOverride,
      existingDedupHashes: existingHashes,
      categories: wsCategories,
      rules: wsRules,
    });

    // O buffer e descartado automaticamente ao final da requisicao (nunca salvo em disco)
    return NextResponse.json({
      ok: true,
      format: validation.format,
      totalParsed: parsed.rows.length,
      duplicatesCount: parsed.rows.filter((r) => r.isDuplicate).length,
      internalTransfersCount: parsed.rows.filter((r) => r.isInternalTransfer).length,
      installmentsDetectedCount: parsed.rows.filter((r) => r.detectedInstallmentTotal !== null).length,
      rows: parsed.rows,
      privacyNotice:
        "Arquivo validado e processado exclusivamente em memória. O arquivo original foi descartado imediatamente.",
    });
  } catch (err) {
    console.error("[imports/preview] error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      { error: "Não foi possível ler o arquivo. Verifique se o formato está íntegro." },
      { status: 400 }
    );
  }
}
