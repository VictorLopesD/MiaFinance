import assert from "assert";
import crypto from "crypto";
import { eq } from "drizzle-orm";
import { getDb, withWorkspaceRLS, users, workspaces, workspaceMembers, transactions } from "../src/db";
import { hashPassword, verifyPassword } from "../src/lib/security/password";
import { encryptSensitive, decryptSensitive } from "../src/lib/security/crypto";
import {
  sanitizeForSpreadsheetCell,
  validateUploadedFileBuffer,
} from "../src/lib/security/sanitize";
import { splitInstallmentAmounts } from "../src/lib/finance/installments";
import { detectInstallmentFromDescription, isLikelyInternalTransfer } from "../src/lib/finance/parsers";

async function main() {
  console.log("1) Testando Argon2id hash & verify...");
  const hash = await hashPassword("SenhaForte!2026");
  assert(hash.startsWith("argon2id$") || hash.startsWith("scrypt$"), "Algoritmo forte esperado");
  assert(await verifyPassword("SenhaForte!2026", hash), "Senha correta deve validar");
  assert(!(await verifyPassword("SenhaErrada!2026", hash)), "Senha errada deve falhar");

  console.log("2) Testando AES-256-GCM criptografia de campos sensíveis...");
  const secretNote = "Nota privada financeira confidencial";
  const enc = encryptSensitive(secretNote);
  assert(enc !== secretNote && enc.split(":").length === 3, "Payload AES-256-GCM esperado");
  assert.strictEqual(decryptSensitive(enc), secretNote, "Decifragem exata esperada");

  console.log("3) Testando sanitização anti-Formula Injection e validação magic bytes...");
  assert.strictEqual(sanitizeForSpreadsheetCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.strictEqual(sanitizeForSpreadsheetCell("+SUM(A1:A2)"), "'+SUM(A1:A2)");
  assert.strictEqual(sanitizeForSpreadsheetCell("Supermercado"), "Supermercado");

  const fakeExe = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
  assert.strictEqual(validateUploadedFileBuffer("extrato.csv", fakeExe).ok, false, "Deve bloquear MZ exe");

  const fakeMacroXlsx = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from("xl/vbaProject.bin"),
  ]);
  assert.strictEqual(
    validateUploadedFileBuffer("fatura.xlsx", fakeMacroXlsx).ok,
    false,
    "Deve bloquear XLSX com macro VBA"
  );

  const validCsv = Buffer.from("Data;Descricao;Valor\n01/12/2026;Mercado;-120,50\n", "utf8");
  assert.strictEqual(validateUploadedFileBuffer("extrato.csv", validCsv).ok, true, "CSV válido deve passar");

  console.log("4) Testando parcelamento exato em centavos e detecção de parcelas...");
  assert.deepStrictEqual(splitInstallmentAmounts(10000, 3), [3333, 3333, 3334]);
  const det = detectInstallmentFromDescription("MAGAZINE LUIZA 02/10");
  assert.strictEqual(det.current, 2);
  assert.strictEqual(det.total, 10);
  assert.strictEqual(isLikelyInternalTransfer("PAGAMENTO DE FATURA NUBANK"), true);

  console.log("5) Testando isolamento Multi-Tenant com PostgreSQL Row Level Security (RLS)...");
  const db = await getDb();
  const suffix = crypto.randomBytes(4).toString("hex");
  const [userA] = await db
    .insert(users)
    .values({
      name: "Tenant A",
      email: `tenanta-${suffix}@test.local`,
      passwordHash: hash,
    })
    .returning();
  const [userB] = await db
    .insert(users)
    .values({
      name: "Tenant B",
      email: `tenantb-${suffix}@test.local`,
      passwordHash: hash,
    })
    .returning();

  const [wsA] = await db.insert(workspaces).values({ name: "WS A", mode: "individual" }).returning();
  const [wsB] = await db.insert(workspaces).values({ name: "WS B", mode: "individual" }).returning();

  await db.insert(workspaceMembers).values([
    { workspaceId: wsA.id, userId: userA.id, role: "owner", displayLabel: "A" },
    { workspaceId: wsB.id, userId: userB.id, role: "owner", displayLabel: "B" },
  ]);

  await withWorkspaceRLS(wsA.id, async (tx) => {
    await tx.insert(transactions).values({
      workspaceId: wsA.id,
      createdBy: userA.id,
      type: "expense",
      description: "Segredo Financeiro do Tenant A",
      amountCents: 99900,
      date: "2026-12-03",
      referenceMonth: "2026-12",
      paymentMethod: "pix",
      status: "paid",
    });
  });

  // Tentativa de leitura IDOR: contexto RLS do Workspace B tentando ler TODAS as linhas (sem WHERE)
  const leakedRows = await withWorkspaceRLS(wsB.id, async (tx) =>
    tx.select().from(transactions)
  );
  assert.strictEqual(
    leakedRows.filter((r) => r.workspaceId === wsA.id).length,
    0,
    "RLS FALHOU: Tenant B conseguiu ler dados do Tenant A!"
  );

  // Leitura legítima pelo Tenant A
  const ownRows = await withWorkspaceRLS(wsA.id, async (tx) =>
    tx.select().from(transactions)
  );
  assert.strictEqual(ownRows.length, 1, "Tenant A deve enxergar seu próprio lançamento");

  // Limpeza dos registros de teste
  await db.delete(workspaces).where(eq(workspaces.id, wsA.id));
  await db.delete(workspaces).where(eq(workspaces.id, wsB.id));
  await db.delete(users).where(eq(users.id, userA.id));
  await db.delete(users).where(eq(users.id, userB.id));

  console.log("TODOS OS TESTES DE SEGURANÇA, RLS E CORE FINANCEIRO PASSARAM COM SUCESSO!");
  process.exit(0);
}

main().catch((err) => {
  console.error("FALHA NA VERIFICAÇÃO:", err);
  process.exit(1);
});
