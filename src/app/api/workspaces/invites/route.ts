import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, gt, isNull } from "drizzle-orm";
import {
  getDb,
  withWorkspaceRLS,
  workspaceInvites,
  workspaceMembers,
  workspaces,
  sessions,
  responsibilityTags,
} from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { generateSecureToken, sha256Hex } from "@/lib/security/crypto";
import { checkFeatureAccess, PLANS } from "@/lib/billing/plans";
import { recordAuditLog } from "@/lib/security/audit";

// POST: Titular gera link/token assinado de convite com expiracao (72h)
export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (auth.role !== "owner") {
    return NextResponse.json(
      { error: "Apenas o titular do workspace pode convidar membros." },
      { status: 403 }
    );
  }

  const gate = checkFeatureAccess(auth, "sharedMode");
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.reason, requiredPlan: gate.requiredPlan },
      { status: 403 }
    );
  }

  const schema = z.object({
    email: z.string().trim().toLowerCase().email("Informe um e-mail válido."),
  });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const db = await getDb();
  const currentMembers = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, auth.workspace.id));

  const maxMembers = PLANS[auth.subscription.plan].maxMembers;
  if (currentMembers.length >= maxMembers) {
    return NextResponse.json(
      { error: `Seu plano permite até ${maxMembers} membro(s) no workspace.` },
      { status: 403 }
    );
  }

  const rawToken = generateSecureToken(32);
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

  await db.insert(workspaceInvites).values({
    workspaceId: auth.workspace.id,
    invitedEmail: parsed.data.email,
    tokenHash: sha256Hex(rawToken),
    invitedBy: auth.user.id,
    expiresAt,
  });

  // Garante modo compartilhado
  if (auth.workspace.mode !== "shared") {
    await db
      .update(workspaces)
      .set({ mode: "shared", updatedAt: new Date() })
      .where(eq(workspaces.id, auth.workspace.id));
  }

  await recordAuditLog({
    eventType: "member_invited",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
  });

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return NextResponse.json({
    ok: true,
    inviteUrl: `${baseUrl}/convite/${rawToken}`,
    expiresAt,
  });
}

// PUT: Usuario logado aceita convite por token
export async function PUT(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Faça login ou crie sua conta antes de aceitar o convite." }, { status: 401 });

  const schema = z.object({ token: z.string().min(16).max(128) });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Token de convite inválido." }, { status: 400 });
  }

  const db = await getDb();
  const [invite] = await db
    .select()
    .from(workspaceInvites)
    .where(
      and(
        eq(workspaceInvites.tokenHash, sha256Hex(parsed.data.token)),
        isNull(workspaceInvites.acceptedAt),
        gt(workspaceInvites.expiresAt, new Date())
      )
    )
    .limit(1);

  if (!invite) {
    return NextResponse.json({ error: "Convite inválido, já utilizado ou expirado." }, { status: 400 });
  }

  if (invite.invitedEmail.toLowerCase() !== auth.user.email.toLowerCase()) {
    return NextResponse.json(
      { error: "Este convite foi enviado para outro endereço de e-mail." },
      { status: 403 }
    );
  }

  const existing = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, invite.workspaceId),
        eq(workspaceMembers.userId, auth.user.id)
      )
    )
    .limit(1);

  if (existing.length === 0) {
    await db.insert(workspaceMembers).values({
      workspaceId: invite.workspaceId,
      userId: auth.user.id,
      role: "member",
      displayLabel: auth.user.name.split(" ")[0] || "Membro",
    });

    await withWorkspaceRLS(invite.workspaceId, async (tx) => {
      await tx.insert(responsibilityTags).values({
        workspaceId: invite.workspaceId,
        name: auth.user.name.split(" ")[0] || "Parceiro(a)",
        color: "#6366f1",
        linkedUserId: auth.user.id,
      });
    });
  }

  await db
    .update(workspaceInvites)
    .set({ acceptedAt: new Date() })
    .where(eq(workspaceInvites.id, invite.id));

  await db
    .update(sessions)
    .set({ activeWorkspaceId: invite.workspaceId })
    .where(eq(sessions.id, auth.sessionId));

  await recordAuditLog({
    eventType: "member_joined",
    userId: auth.user.id,
    workspaceId: invite.workspaceId,
    request,
  });

  return NextResponse.json({ ok: true, workspaceId: invite.workspaceId });
}

// DELETE: Titular remove membro do workspace
export async function DELETE(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (auth.role !== "owner") {
    return NextResponse.json({ error: "Apenas o titular pode remover membros." }, { status: 403 });
  }

  const schema = z.object({ memberId: z.string().uuid() });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Membro inválido." }, { status: 400 });
  }

  const db = await getDb();
  const [target] = await db
    .select()
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.id, parsed.data.memberId),
        eq(workspaceMembers.workspaceId, auth.workspace.id)
      )
    )
    .limit(1);

  if (!target || target.role === "owner") {
    return NextResponse.json({ error: "Não é possível remover o titular." }, { status: 400 });
  }

  await db.delete(workspaceMembers).where(eq(workspaceMembers.id, target.id));

  await recordAuditLog({
    eventType: "member_removed",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
  });

  return NextResponse.json({ ok: true });
}
