import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, gt, isNull, ne } from "drizzle-orm";
import { getDb, users, sessions, authTokens } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { hashPassword, strongPasswordSchema, verifyPassword } from "@/lib/security/password";
import { generateSecureToken, sha256Hex } from "@/lib/security/crypto";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { recordAuditLog } from "@/lib/security/audit";

// POST: Alterar senha autenticado (revoga outras sessoes automaticamente)
export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: strongPasswordSchema,
  });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados inválidos." },
      { status: 400 }
    );
  }

  const db = await getDb();
  const [userRow] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, auth.user.id))
    .limit(1);

  if (!userRow || !(await verifyPassword(parsed.data.currentPassword, userRow.passwordHash))) {
    return NextResponse.json({ error: "Senha atual incorreta." }, { status: 401 });
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  await db
    .update(users)
    .set({ passwordHash: newHash, updatedAt: new Date() })
    .where(eq(users.id, auth.user.id));

  // Encerra outras sessoes ativas por seguranca
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, auth.user.id), ne(sessions.id, auth.sessionId)));

  await recordAuditLog({
    eventType: "password_changed",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
  });

  return NextResponse.json({ ok: true });
}

// PUT: Solicitar ou concluir recuperacao de senha
export async function PUT(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const ip = getClientIp(request);
  const rl = checkRateLimit(`pwreset:ip:${ip}`, 5, 30 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas solicitações de recuperação. Aguarde antes de tentar novamente." },
      { status: 429 }
    );
  }

  const body = await request.json();
  const db = await getDb();

  // Fluxo 2: Confirmar nova senha com token
  if (body.token && body.newPassword) {
    const confirmSchema = z.object({
      token: z.string().min(16).max(128),
      newPassword: strongPasswordSchema,
    });
    const parsed = confirmSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos." },
        { status: 400 }
      );
    }

    const tokenHash = sha256Hex(parsed.data.token);
    const [tokenRow] = await db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.type, "password_reset"),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, new Date())
        )
      )
      .limit(1);

    if (!tokenRow) {
      return NextResponse.json(
        { error: "Token de recuperação inválido ou expirado." },
        { status: 400 }
      );
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await db
      .update(users)
      .set({ passwordHash: newHash, updatedAt: new Date() })
      .where(eq(users.id, tokenRow.userId));

    await db
      .update(authTokens)
      .set({ usedAt: new Date() })
      .where(eq(authTokens.id, tokenRow.id));

    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.userId, tokenRow.userId));

    await recordAuditLog({
      eventType: "password_reset_completed",
      userId: tokenRow.userId,
      request,
    });

    return NextResponse.json({ ok: true });
  }

  // Fluxo 1: Solicitar link de recuperacao (resposta sempre generica contra enumeracao de e-mail)
  const reqSchema = z.object({ email: z.string().trim().toLowerCase().email() });
  const parsed = reqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
  }

  const [userRow] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);

  let devResetToken: string | undefined;
  if (userRow) {
    const rawToken = generateSecureToken(32);
    await db.insert(authTokens).values({
      userId: userRow.id,
      type: "password_reset",
      tokenHash: sha256Hex(rawToken),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    await recordAuditLog({
      eventType: "password_reset_requested",
      userId: userRow.id,
      request,
    });

    if (process.env.NODE_ENV !== "production" && !process.env.RESEND_API_KEY) {
      devResetToken = rawToken;
    }
  }

  return NextResponse.json({
    ok: true,
    message:
      "Se o e-mail estiver cadastrado, enviamos as instruções de recuperação com validade de 1 hora.",
    ...(devResetToken ? { devResetToken } : {}),
  });
}
