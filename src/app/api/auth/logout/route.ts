import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, sessions } from "@/db";
import { clearSessionCookie, getAuthContext } from "@/lib/security/session";
import { verifyCsrfOrigin } from "@/lib/security/csrf";
import { recordAuditLog } from "@/lib/security/audit";

export async function POST(request: Request) {
  const csrfError = verifyCsrfOrigin(request);
  if (csrfError) return csrfError;

  const auth = await getAuthContext({ allowPending2FA: true });
  if (auth) {
    const db = await getDb();
    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.id, auth.sessionId));

    await recordAuditLog({
      eventType: "logout",
      userId: auth.user.id,
      workspaceId: auth.workspace.id,
      request,
    });
  }

  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
