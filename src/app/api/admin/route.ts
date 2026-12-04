import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  getDb,
  users,
  workspaces,
  workspaceMembers,
  subscriptions,
  sessions,
  auditLogs,
  planActivationCodes,
} from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { sha256Hex } from "@/lib/security/crypto";
import { hashPassword, strongPasswordSchema } from "@/lib/security/password";
import { recordAuditLog } from "@/lib/security/audit";
import { provisionWorkspaceDefaults } from "@/lib/finance/workspace-setup";
import { getCurrentMonthYYYYMM } from "@/lib/utils";

async function requireSuperAdmin() {
  const auth = await getAuthContext();
  if (!auth) {
    return { error: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) };
  }
  if (!auth.user.isSuperAdmin) {
    return {
      error: NextResponse.json(
        { error: "Acesso negado: requer perfil de Administrador Master." },
        { status: 403 }
      ),
    };
  }
  return { auth };
}

export async function GET() {
  const check = await requireSuperAdmin();
  if ("error" in check) return check.error;

  const db = await getDb();
  const [allUsers, allWorkspaces, allMembers, allSubs, recentAudits, recentCodes] =
    await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          isSuperAdmin: users.isSuperAdmin,
          totpEnabled: users.totpEnabled,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt)),
      db.select().from(workspaces).orderBy(desc(workspaces.createdAt)),
      db.select().from(workspaceMembers),
      db.select().from(subscriptions),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(50),
      db
        .select({
          id: planActivationCodes.id,
          codePrefix: planActivationCodes.codePrefix,
          plan: planActivationCodes.plan,
          billingCycle: planActivationCodes.billingCycle,
          durationDays: planActivationCodes.durationDays,
          targetEmail: planActivationCodes.targetEmail,
          paymentReference: planActivationCodes.paymentReference,
          usedAt: planActivationCodes.usedAt,
          usedByWorkspaceId: planActivationCodes.usedByWorkspaceId,
          expiresAt: planActivationCodes.expiresAt,
          createdAt: planActivationCodes.createdAt,
        })
        .from(planActivationCodes)
        .orderBy(desc(planActivationCodes.createdAt))
        .limit(30),
    ]);

  const userMap = new Map(allUsers.map((u) => [u.id, u]));
  const subByWs = new Map(allSubs.map((s) => [s.workspaceId, s]));

  const workspaceList = allWorkspaces.map((ws) => {
    const members = allMembers
      .filter((m) => m.workspaceId === ws.id)
      .map((m) => {
        const u = userMap.get(m.userId);
        return {
          memberId: m.id,
          userId: m.userId,
          role: m.role,
          displayLabel: m.displayLabel,
          name: u?.name ?? "Usuário",
          email: u?.email ?? "",
          isSuperAdmin: Boolean(u?.isSuperAdmin),
          totpEnabled: Boolean(u?.totpEnabled),
        };
      });

    const sub = subByWs.get(ws.id);
    return {
      id: ws.id,
      name: ws.name,
      mode: ws.mode,
      carryOverEnabled: ws.carryOverEnabled,
      createdAt: ws.createdAt,
      members,
      subscription: sub
        ? {
            plan: sub.plan,
            status: sub.status,
            billingCycle: sub.billingCycle,
            currentPeriodEnd: sub.currentPeriodEnd,
            aiMessagesUsedMonth: sub.aiMessagesUsedMonth,
          }
        : null,
    };
  });

  const stats = {
    totalUsers: allUsers.length,
    totalWorkspaces: allWorkspaces.length,
    freeCount: allSubs.filter((s) => s.plan === "free").length,
    essentialCount: allSubs.filter((s) => s.plan === "essential").length,
    proCount: allSubs.filter((s) => s.plan === "pro").length,
    activeCount: allSubs.filter((s) => s.status === "active" || s.status === "trialing").length,
  };

  return NextResponse.json({
    activeWorkspaceId: check.auth.workspace.id,
    stats,
    workspaces: workspaceList,
    activationCodes: recentCodes,
    auditLogs: recentAudits,
  });
}

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_subscription"),
    workspaceId: z.string().uuid(),
    plan: z.enum(["free", "essential", "pro"]),
    status: z.enum(["active", "trialing", "past_due", "canceled"]),
    extendDays: z.number().int().min(0).max(3650).optional(),
  }),
  z.object({
    action: z.literal("switch_workspace"),
    workspaceId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("reset_user_password"),
    userId: z.string().uuid(),
    newPassword: strongPasswordSchema,
  }),
  z.object({
    action: z.literal("create_account"),
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().toLowerCase().email(),
    password: strongPasswordSchema,
    workspaceName: z.string().trim().min(2).max(80),
    plan: z.enum(["free", "essential", "pro"]),
    mode: z.enum(["individual", "shared"]),
    durationDays: z.number().int().min(1).max(3650).default(90),
    isSuperAdmin: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("generate_activation_code"),
    plan: z.enum(["essential", "pro"]),
    billingCycle: z.enum(["monthly", "yearly"]).default("monthly"),
    durationDays: z.number().int().min(1).max(3650).default(30),
    expiresInDays: z.number().int().min(1).max(90).default(7),
    targetEmail: z.string().trim().toLowerCase().email().optional().or(z.literal("")),
    paymentReference: z.string().trim().max(120).optional(),
  }),
  z.object({
    action: z.literal("revoke_activation_code"),
    codeId: z.string().uuid(),
  }),
]);

export async function PATCH(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const check = await requireSuperAdmin();
  if ("error" in check) return check.error;

  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Dados inválidos." },
      { status: 400 }
    );
  }

  const db = await getDb();
  const d = parsed.data;

  if (d.action === "update_subscription") {
    const update: Partial<typeof subscriptions.$inferInsert> = {
      plan: d.plan,
      status: d.status,
      updatedAt: new Date(),
    };
    if (d.extendDays && d.extendDays > 0) {
      update.currentPeriodEnd = new Date(Date.now() + d.extendDays * 24 * 60 * 60 * 1000);
    }

    await db
      .update(subscriptions)
      .set(update)
      .where(eq(subscriptions.workspaceId, d.workspaceId));

    await recordAuditLog({
      eventType: "admin_action",
      userId: check.auth.user.id,
      workspaceId: d.workspaceId,
      request,
      metadata: { action: "update_subscription", plan: d.plan, status: d.status },
    });

    return NextResponse.json({ ok: true });
  }

  if (d.action === "switch_workspace") {
    const [target] = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, d.workspaceId))
      .limit(1);

    if (!target) {
      return NextResponse.json({ error: "Workspace não encontrado." }, { status: 404 });
    }

    await db
      .update(sessions)
      .set({ activeWorkspaceId: d.workspaceId })
      .where(eq(sessions.id, check.auth.sessionId));

    await recordAuditLog({
      eventType: "admin_action",
      userId: check.auth.user.id,
      workspaceId: d.workspaceId,
      request,
      metadata: { action: "switch_workspace" },
    });

    return NextResponse.json({ ok: true });
  }

  if (d.action === "reset_user_password") {
    const passwordHash = await hashPassword(d.newPassword);
    await db
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, d.userId));

    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.userId, d.userId));

    await recordAuditLog({
      eventType: "admin_action",
      userId: check.auth.user.id,
      request,
      metadata: { action: "reset_user_password", targetUserId: d.userId },
    });

    return NextResponse.json({ ok: true });
  }

  if (d.action === "create_account") {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, d.email))
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json({ error: "E-mail já cadastrado." }, { status: 409 });
    }

    const passwordHash = await hashPassword(d.password);
    const [u] = await db
      .insert(users)
      .values({
        name: d.name,
        email: d.email,
        passwordHash,
        emailVerifiedAt: new Date(),
        isSuperAdmin: d.isSuperAdmin,
      })
      .returning();

    const [ws] = await db
      .insert(workspaces)
      .values({
        name: d.workspaceName,
        mode: d.mode,
        carryOverEnabled: d.plan !== "free",
        carryOverStartMonth: getCurrentMonthYYYYMM(),
        onboardingCompleted: true,
      })
      .returning();

    await db.insert(workspaceMembers).values({
      workspaceId: ws.id,
      userId: u.id,
      role: "owner",
      displayLabel: d.name.split(" ")[0] || "Titular",
    });

    await provisionWorkspaceDefaults(db, {
      workspaceId: ws.id,
      ownerUserId: u.id,
      ownerName: d.name,
      mode: d.mode,
    });

    await db
      .update(subscriptions)
      .set({
        plan: d.plan,
        status: "active",
        currentPeriodEnd: new Date(Date.now() + d.durationDays * 24 * 60 * 60 * 1000),
      })
      .where(eq(subscriptions.workspaceId, ws.id));

    await recordAuditLog({
      eventType: "admin_action",
      userId: check.auth.user.id,
      workspaceId: ws.id,
      request,
      metadata: { action: "create_account", plan: d.plan, isSuperAdmin: d.isSuperAdmin },
    });

    return NextResponse.json({ ok: true, workspaceId: ws.id }, { status: 201 });
  }

  if (d.action === "generate_activation_code") {
    const rawHex = crypto.randomBytes(6).toString("hex").toUpperCase();
    const tag = d.plan === "pro" ? "PRO" : "ESS";
    const plainCode = `MIA-${tag}-${rawHex.slice(0, 4)}-${rawHex.slice(4, 8)}-${rawHex.slice(8, 12)}`;
    const codeHash = sha256Hex(plainCode);
    const codePrefix = `MIA-${tag}-${rawHex.slice(0, 4)}-****-****`;
    const expiresAt = new Date(Date.now() + d.expiresInDays * 24 * 60 * 60 * 1000);
    const targetEmail = d.targetEmail?.trim() ? d.targetEmail.trim().toLowerCase() : null;
    const paymentReference = d.paymentReference?.trim() || null;

    const [created] = await db
      .insert(planActivationCodes)
      .values({
        codeHash,
        codePrefix,
        plan: d.plan,
        billingCycle: d.billingCycle,
        durationDays: d.durationDays,
        targetEmail,
        paymentReference,
        createdBy: check.auth.user.id,
        expiresAt,
      })
      .returning({ id: planActivationCodes.id });

    await recordAuditLog({
      eventType: "admin_action",
      userId: check.auth.user.id,
      request,
      metadata: {
        action: "generate_activation_code",
        codePrefix,
        plan: d.plan,
        billingCycle: d.billingCycle,
        durationDays: d.durationDays,
        targetEmail,
        paymentReference,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        id: created.id,
        code: plainCode,
        plan: d.plan,
        billingCycle: d.billingCycle,
        durationDays: d.durationDays,
        targetEmail,
        expiresAt: expiresAt.toISOString(),
      },
      { status: 201 }
    );
  }

  if (d.action === "revoke_activation_code") {
    const deleted = await db
      .delete(planActivationCodes)
      .where(and(eq(planActivationCodes.id, d.codeId), isNull(planActivationCodes.usedAt)))
      .returning({ id: planActivationCodes.id, codePrefix: planActivationCodes.codePrefix });

    if (deleted.length === 0) {
      return NextResponse.json(
        { error: "Código não encontrado ou já utilizado." },
        { status: 404 }
      );
    }

    await recordAuditLog({
      eventType: "admin_action",
      userId: check.auth.user.id,
      request,
      metadata: { action: "revoke_activation_code", codePrefix: deleted[0].codePrefix },
    });

    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
}

export async function DELETE(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const check = await requireSuperAdmin();
  if ("error" in check) return check.error;

  const schema = z.object({ workspaceId: z.string().uuid() });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "ID inválido." }, { status: 400 });

  if (parsed.data.workspaceId === check.auth.workspace.id) {
    return NextResponse.json(
      { error: "Não é possível excluir o workspace ativo na sua sessão." },
      { status: 400 }
    );
  }

  const db = await getDb();
  await db.delete(workspaces).where(eq(workspaces.id, parsed.data.workspaceId));

  await recordAuditLog({
    eventType: "admin_action",
    userId: check.auth.user.id,
    request,
    metadata: { action: "delete_workspace", targetWorkspaceId: parsed.data.workspaceId },
  });

  return NextResponse.json({ ok: true });
}
