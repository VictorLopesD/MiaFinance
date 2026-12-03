import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import {
  getDb,
  sessions,
  users,
  workspaces,
  workspaceMembers,
  subscriptions,
} from "@/db";
import { generateSecureToken, sha256Hex } from "./crypto";
import { getClientIp } from "./rate-limit";

export const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === "production" ? "__Host-mia_session" : "mia_session";

const SESSION_DURATION_MS = 14 * 24 * 60 * 60 * 1000; // 14 dias

export interface AuthContext {
  sessionId: string;
  user: {
    id: string;
    name: string;
    email: string;
    emailVerifiedAt: Date | null;
    totpEnabled: boolean;
    isSuperAdmin: boolean;
  };
  twoFactorVerified: boolean;
  workspace: {
    id: string;
    name: string;
    mode: "individual" | "shared";
    carryOverEnabled: boolean;
    carryOverStartMonth: string | null;
    onboardingCompleted: boolean;
  };
  role: "owner" | "member";
  displayLabel: string;
  subscription: {
    plan: "free" | "essential" | "pro";
    billingCycle: "monthly" | "yearly";
    status: "active" | "trialing" | "past_due" | "canceled";
    currentPeriodEnd: Date | null;
    aiMessagesUsedMonth: number;
    aiQuotaResetMonth: string | null;
    isReadOnly: boolean;
  };
}

export async function createUserSession(params: {
  userId: string;
  workspaceId: string;
  twoFactorVerified: boolean;
  request?: Request;
}): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const db = await getDb();
  const token = generateSecureToken(32);
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  const ip = params.request ? getClientIp(params.request) : "unknown";
  const userAgent = params.request?.headers.get("user-agent")?.slice(0, 180) ?? null;

  const [created] = await db
    .insert(sessions)
    .values({
      userId: params.userId,
      tokenHash,
      activeWorkspaceId: params.workspaceId,
      ipHash: sha256Hex(ip),
      userAgent,
      twoFactorVerified: params.twoFactorVerified,
      expiresAt,
    })
    .returning({ id: sessions.id });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  return { token, sessionId: created.id, expiresAt };
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getAuthContext(options?: {
  allowPending2FA?: boolean;
}): Promise<AuthContext | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = sha256Hex(rawToken);
  const db = await getDb();
  const now = new Date();

  const [row] = await db
    .select({
      sessionId: sessions.id,
      activeWorkspaceId: sessions.activeWorkspaceId,
      twoFactorVerified: sessions.twoFactorVerified,
      userId: users.id,
      userName: users.name,
      userEmail: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      totpEnabled: users.totpEnabled,
      isSuperAdmin: users.isSuperAdmin,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now)
      )
    )
    .limit(1);

  if (!row) return null;

  if (row.totpEnabled && !row.twoFactorVerified && !options?.allowPending2FA) {
    return null;
  }

  // Busca membership validada no servidor (NUNCA confia em workspace_id da requisicao)
  const memberships = await db
    .select({
      workspaceId: workspaceMembers.workspaceId,
      role: workspaceMembers.role,
      displayLabel: workspaceMembers.displayLabel,
      wsName: workspaces.name,
      wsMode: workspaces.mode,
      carryOverEnabled: workspaces.carryOverEnabled,
      carryOverStartMonth: workspaces.carryOverStartMonth,
      onboardingCompleted: workspaces.onboardingCompleted,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(eq(workspaceMembers.userId, row.userId));

  let selected =
    memberships.find((m) => m.workspaceId === row.activeWorkspaceId) ?? memberships[0];

  // Super Admin pode alternar para qualquer workspace da plataforma para suporte/inspecao
  if (!selected && !row.isSuperAdmin) return null;
  if (
    row.isSuperAdmin &&
    row.activeWorkspaceId &&
    (!selected || selected.workspaceId !== row.activeWorkspaceId)
  ) {
    const [targetWs] = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, row.activeWorkspaceId))
      .limit(1);
    if (targetWs) {
      selected = {
        workspaceId: targetWs.id,
        role: "owner",
        displayLabel: "Admin",
        wsName: targetWs.name,
        wsMode: targetWs.mode,
        carryOverEnabled: targetWs.carryOverEnabled,
        carryOverStartMonth: targetWs.carryOverStartMonth,
        onboardingCompleted: targetWs.onboardingCompleted,
      };
    }
  }

  if (!selected) return null;

  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.workspaceId, selected.workspaceId))
    .limit(1);

  const subStatus = (sub?.status ?? "trialing") as AuthContext["subscription"]["status"];
  const subPlan = (sub?.plan ?? "pro") as AuthContext["subscription"]["plan"];
  const periodEnd = sub?.currentPeriodEnd ?? null;

  // Regra de respeito em inadimplencia/cancelamento: modo somente leitura, nunca apaga dados
  const isExpiredPaid =
    subPlan !== "free" &&
    (subStatus === "past_due" || subStatus === "canceled") &&
    (!periodEnd || periodEnd.getTime() < Date.now());

  return {
    sessionId: row.sessionId,
    user: {
      id: row.userId,
      name: row.userName,
      email: row.userEmail,
      emailVerifiedAt: row.emailVerifiedAt,
      totpEnabled: row.totpEnabled,
      isSuperAdmin: Boolean(row.isSuperAdmin),
    },
    twoFactorVerified: row.twoFactorVerified,
    workspace: {
      id: selected.workspaceId,
      name: selected.wsName,
      mode: (selected.wsMode === "shared" ? "shared" : "individual"),
      carryOverEnabled: selected.carryOverEnabled,
      carryOverStartMonth: selected.carryOverStartMonth,
      onboardingCompleted: selected.onboardingCompleted,
    },
    role: selected.role === "owner" ? "owner" : "member",
    displayLabel: selected.displayLabel,
    subscription: {
      plan: subPlan,
      billingCycle: (sub?.billingCycle === "yearly" ? "yearly" : "monthly"),
      status: subStatus,
      currentPeriodEnd: periodEnd,
      aiMessagesUsedMonth: sub?.aiMessagesUsedMonth ?? 0,
      aiQuotaResetMonth: sub?.aiQuotaResetMonth ?? null,
      isReadOnly: row.isSuperAdmin ? false : isExpiredPaid,
    },
  };
}
