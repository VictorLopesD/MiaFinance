import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, users, workspaces, workspaceMembers } from "@/db";
import { clearSessionCookie, getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { verifyPassword } from "@/lib/security/password";
import { recordAuditLog } from "@/lib/security/audit";

/**
 * Exclusao definitiva da conta e dados (Direito ao Esquecimento - LGPD).
 */
export async function DELETE(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const schema = z.object({
    password: z.string().min(1, "Confirme sua senha."),
    confirmationText: z.literal("EXCLUIR MINHA CONTA", {
      error: 'Digite exatamente "EXCLUIR MINHA CONTA" para confirmar.',
    }),
  });

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Confirmação inválida." },
      { status: 400 }
    );
  }

  const db = await getDb();
  const [userRow] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, auth.user.id))
    .limit(1);

  if (!userRow || !(await verifyPassword(parsed.data.password, userRow.passwordHash))) {
    return NextResponse.json({ error: "Senha incorreta." }, { status: 401 });
  }

  await recordAuditLog({
    eventType: "account_deleted",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
    metadata: { role: auth.role },
  });

  // Se o usuario for titular unico do workspace, exclui tambem o workspace e todos os dados em cascata
  const members = await db
    .select({ userId: workspaceMembers.userId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, auth.workspace.id));

  if (auth.role === "owner" && members.length <= 1) {
    await db.delete(workspaces).where(eq(workspaces.id, auth.workspace.id));
  }

  await db.delete(users).where(eq(users.id, auth.user.id));
  await clearSessionCookie();

  return NextResponse.json({ ok: true });
}
