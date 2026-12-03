import { NextResponse } from "next/server";
import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import { getDb, sessions, auditLogs } from "@/db";
import { getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { recordAuditLog } from "@/lib/security/audit";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const db = await getDb();
  const [activeSessions, recentAudit] = await Promise.all([
    db
      .select({
        id: sessions.id,
        userAgent: sessions.userAgent,
        createdAt: sessions.createdAt,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, auth.user.id),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, new Date())
        )
      )
      .orderBy(desc(sessions.createdAt)),
    db
      .select({
        id: auditLogs.id,
        eventType: auditLogs.eventType,
        userAgent: auditLogs.userAgent,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(eq(auditLogs.userId, auth.user.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(20),
  ]);

  return NextResponse.json({
    sessions: activeSessions.map((s) => ({
      ...s,
      isCurrent: s.id === auth.sessionId,
    })),
    auditLogs: recentAudit,
  });
}

export async function DELETE(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const db = await getDb();
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, auth.user.id), ne(sessions.id, auth.sessionId)));

  await recordAuditLog({
    eventType: "session_revoked",
    userId: auth.user.id,
    workspaceId: auth.workspace.id,
    request,
    metadata: { scope: "other_sessions" },
  });

  return NextResponse.json({ ok: true });
}
