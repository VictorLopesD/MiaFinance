import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { getDb, users, sessions, totpRecoveryCodes } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { encryptSensitive, decryptSensitive } from "@/lib/security/crypto";
import {
  generateTotpSetup,
  generateQrCodeDataUrl,
  verifyTotpCode,
  generateRecoveryCodes,
  hashRecoveryCode,
} from "@/lib/security/totp";
import { verifyPassword } from "@/lib/security/password";
import { recordAuditLog } from "@/lib/security/audit";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

// GET: Gera segredo temporario + QR Code para configurar app autenticador
export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const setup = generateTotpSetup(auth.user.email);
  const qrDataUrl = await generateQrCodeDataUrl(setup.otpauthUrl);

  return NextResponse.json({
    secretBase32: setup.secretBase32,
    qrDataUrl,
  });
}

// POST: Confirma ativacao do 2FA e gera codigos de recuperacao hasheados
export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const schema = z.object({
    secretBase32: z.string().min(16).max(128),
    code: z.string().min(6).max(8),
  });

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Código TOTP inválido." }, { status: 400 });
  }

  if (!verifyTotpCode(parsed.data.secretBase32, parsed.data.code)) {
    return NextResponse.json(
      { error: "Código do autenticador incorreto. Verifique o horário do celular." },
      { status: 400 }
    );
  }

  const db = await getDb();
  const encryptedSecret = encryptSensitive(parsed.data.secretBase32);
  const recovery = generateRecoveryCodes(8);

  await db
    .update(users)
    .set({
      totpSecretEnc: encryptedSecret,
      totpEnabled: true,
      updatedAt: new Date(),
    })
    .where(eq(users.id, auth.user.id));

  await db.delete(totpRecoveryCodes).where(eq(totpRecoveryCodes.userId, auth.user.id));
  await db.insert(totpRecoveryCodes).values(
    recovery.hashes.map((codeHash) => ({
      userId: auth.user.id,
      codeHash,
    }))
  );

  await db
    .update(sessions)
    .set({ twoFactorVerified: true })
    .where(eq(sessions.id, auth.sessionId));

  await recordAuditLog({
    eventType: "2fa_enabled",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
  });

  return NextResponse.json({
    ok: true,
    recoveryCodes: recovery.plain,
  });
}

// PUT: Verifica 2FA durante o login (codigo TOTP ou codigo de recuperacao)
export async function PUT(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const ip = getClientIp(request);
  const rl = checkRateLimit(`2fa:verify:${ip}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Muitas tentativas de 2FA. Aguarde alguns minutos." },
      { status: 429 }
    );
  }

  const auth = await getAuthContext({ allowPending2FA: true });
  if (!auth) return NextResponse.json({ error: "Sessão expirada." }, { status: 401 });

  const schema = z.object({ code: z.string().trim().min(6).max(20) });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Informe o código 2FA." }, { status: 400 });
  }

  const db = await getDb();
  const [userRow] = await db
    .select({ totpSecretEnc: users.totpSecretEnc })
    .from(users)
    .where(eq(users.id, auth.user.id))
    .limit(1);

  if (!userRow?.totpSecretEnc) {
    return NextResponse.json({ error: "2FA não configurado." }, { status: 400 });
  }

  const secret = decryptSensitive(userRow.totpSecretEnc);
  let valid = verifyTotpCode(secret, parsed.data.code);

  // Tenta codigo de recuperacao de uso unico se TOTP nao bateu
  if (!valid) {
    const candidateHash = hashRecoveryCode(parsed.data.code);
    const [recoveryRow] = await db
      .select()
      .from(totpRecoveryCodes)
      .where(
        and(
          eq(totpRecoveryCodes.userId, auth.user.id),
          eq(totpRecoveryCodes.codeHash, candidateHash),
          isNull(totpRecoveryCodes.usedAt)
        )
      )
      .limit(1);

    if (recoveryRow) {
      valid = true;
      await db
        .update(totpRecoveryCodes)
        .set({ usedAt: new Date() })
        .where(eq(totpRecoveryCodes.id, recoveryRow.id));
    }
  }

  if (!valid) {
    return NextResponse.json({ error: "Código 2FA ou de recuperação inválido." }, { status: 401 });
  }

  await db
    .update(sessions)
    .set({ twoFactorVerified: true })
    .where(eq(sessions.id, auth.sessionId));

  await recordAuditLog({
    eventType: "2fa_verified",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
  });

  return NextResponse.json({ ok: true, nextUrl: "/dashboard" });
}

// DELETE: Desativa 2FA exigindo senha atual
export async function DELETE(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const schema = z.object({ currentPassword: z.string().min(1) });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Informe sua senha atual." }, { status: 400 });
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

  await db
    .update(users)
    .set({ totpEnabled: false, totpSecretEnc: null, updatedAt: new Date() })
    .where(eq(users.id, auth.user.id));
  await db.delete(totpRecoveryCodes).where(eq(totpRecoveryCodes.userId, auth.user.id));

  await recordAuditLog({
    eventType: "2fa_disabled",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
  });

  return NextResponse.json({ ok: true });
}
