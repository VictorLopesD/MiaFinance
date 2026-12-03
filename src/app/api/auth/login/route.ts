import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, users, workspaceMembers } from "@/db";
import { verifyPassword } from "@/lib/security/password";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { createUserSession } from "@/lib/security/session";
import { recordAuditLog } from "@/lib/security/audit";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
  password: z.string().min(1, "Informe sua senha.").max(128),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const ip = getClientIp(request);
  const ipLimit = checkRateLimit(`login:ip:${ip}`, 15, 15 * 60 * 1000);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de login deste IP. Aguarde antes de tentar novamente." },
      { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSeconds) } }
    );
  }

  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Credenciais inválidas." }, { status: 400 });
    }

    const { email, password } = parsed.data;
    const acctLimit = checkRateLimit(`login:email:${email}`, 6, 15 * 60 * 1000);
    if (!acctLimit.allowed) {
      return NextResponse.json(
        { error: "Conta temporariamente protegida por excesso de tentativas. Tente em alguns minutos." },
        { status: 429, headers: { "Retry-After": String(acctLimit.retryAfterSeconds) } }
      );
    }

    const db = await getDb();
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      await recordAuditLog({
        eventType: "login_failed",
        request,
        metadata: { reason: "invalid_credentials" },
      });
      return NextResponse.json({ error: "E-mail ou senha incorretos." }, { status: 401 });
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      await recordAuditLog({
        eventType: "login_failed",
        userId: user.id,
        request,
        metadata: { reason: "invalid_password" },
      });
      return NextResponse.json({ error: "E-mail ou senha incorretos." }, { status: 401 });
    }

    const [membership] = await db
      .select({ workspaceId: workspaceMembers.workspaceId })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, user.id))
      .limit(1);

    if (!membership) {
      return NextResponse.json(
        { error: "Nenhum workspace encontrado para esta conta." },
        { status: 403 }
      );
    }

    const requires2FA = Boolean(user.totpEnabled && user.totpSecretEnc);

    await createUserSession({
      userId: user.id,
      workspaceId: membership.workspaceId,
      twoFactorVerified: !requires2FA,
      request,
    });

    await recordAuditLog({
      eventType: "login_success",
      userId: user.id,
      workspaceId: membership.workspaceId,
      request,
      metadata: { requires2FA },
    });

    return NextResponse.json({
      ok: true,
      requires2FA,
      nextUrl: requires2FA ? "/verificar-2fa" : "/dashboard",
    });
  } catch (err) {
    console.error("[auth/login] error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "Erro interno ao autenticar." }, { status: 500 });
  }
}
