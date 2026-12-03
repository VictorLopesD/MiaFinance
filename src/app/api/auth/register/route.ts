import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, users, workspaces, workspaceMembers, authTokens } from "@/db";
import { hashPassword, strongPasswordSchema } from "@/lib/security/password";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { generateSecureToken, sha256Hex } from "@/lib/security/crypto";
import { createUserSession } from "@/lib/security/session";
import { recordAuditLog } from "@/lib/security/audit";
import { provisionWorkspaceDefaults } from "@/lib/finance/workspace-setup";
import { getCurrentMonthYYYYMM } from "@/lib/utils";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Informe seu nome completo.").max(80),
  email: z.string().trim().toLowerCase().email("E-mail inválido.").max(120),
  password: strongPasswordSchema,
  workspaceName: z.string().trim().min(2).max(80).optional(),
  mode: z.enum(["individual", "shared"]).default("individual"),
  acceptedTerms: z.literal(true, {
    error: "Você precisa aceitar os Termos de Uso e a Política de Privacidade.",
  }),
});

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const ip = getClientIp(request);
  const ipLimit = checkRateLimit(`register:ip:${ip}`, 8, 30 * 60 * 1000);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de cadastro. Aguarde alguns minutos." },
      { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSeconds) } }
    );
  }

  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos." },
        { status: 400 }
      );
    }

    const { name, email, password, mode } = parsed.data;
    const workspaceName =
      parsed.data.workspaceName?.trim() ||
      (mode === "shared" ? `Finanças da Casa (${name.split(" ")[0]})` : `Finanças de ${name.split(" ")[0]}`);

    const db = await getDb();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: "Já existe uma conta cadastrada com este e-mail." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const [newUser] = await db
      .insert(users)
      .values({
        name,
        email,
        passwordHash,
      })
      .returning({ id: users.id, name: users.name, email: users.email });

    const [newWorkspace] = await db
      .insert(workspaces)
      .values({
        name: workspaceName,
        mode,
        carryOverEnabled: false,
        carryOverStartMonth: getCurrentMonthYYYYMM(),
        onboardingCompleted: false,
      })
      .returning({ id: workspaces.id });

    await db.insert(workspaceMembers).values({
      workspaceId: newWorkspace.id,
      userId: newUser.id,
      role: "owner",
      displayLabel: name.split(" ")[0] || "Titular",
    });

    await provisionWorkspaceDefaults(db, {
      workspaceId: newWorkspace.id,
      ownerUserId: newUser.id,
      ownerName: name,
      mode,
    });

    // Token de verificacao de e-mail (24h)
    const verifyToken = generateSecureToken(32);
    await db.insert(authTokens).values({
      userId: newUser.id,
      type: "email_verify",
      tokenHash: sha256Hex(verifyToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    await createUserSession({
      userId: newUser.id,
      workspaceId: newWorkspace.id,
      twoFactorVerified: true,
      request,
    });

    await recordAuditLog({
      eventType: "register",
      userId: newUser.id,
      workspaceId: newWorkspace.id,
      request,
      metadata: { mode },
    });

    return NextResponse.json(
      {
        ok: true,
        user: { id: newUser.id, name: newUser.name, email: newUser.email },
        workspaceId: newWorkspace.id,
        nextUrl: "/onboarding",
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[auth/register] error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      { error: "Não foi possível concluir o cadastro." },
      { status: 500 }
    );
  }
}
