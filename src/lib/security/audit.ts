import { getDb, auditLogs } from "@/db";
import { sha256Hex } from "./crypto";
import { getClientIp } from "./rate-limit";

export type AuditEventType =
  | "register"
  | "login_success"
  | "login_failed"
  | "logout"
  | "password_changed"
  | "password_reset_requested"
  | "password_reset_completed"
  | "email_verified"
  | "2fa_enabled"
  | "2fa_disabled"
  | "2fa_verified"
  | "session_revoked"
  | "member_invited"
  | "member_joined"
  | "member_removed"
  | "import_confirmed"
  | "export_generated"
  | "plan_changed"
  | "plan_activated_by_code"
  | "plan_code_failed"
  | "account_deleted"
  | "admin_action";

const FORBIDDEN_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "secret",
  "cookie",
  "authorization",
  "apikey",
  "amount",
  "description",
  "notes",
]);

function sanitizeAuditMetadata(
  meta?: Record<string, unknown>
): Record<string, unknown> | null {
  if (!meta) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      clean[k] = typeof v === "string" ? v.slice(0, 120) : v;
    }
  }
  return clean;
}

export async function recordAuditLog(params: {
  eventType: AuditEventType;
  userId?: string | null;
  workspaceId?: string | null;
  request?: Request;
  metadata?: Record<string, unknown>;
}) {
  try {
    const db = await getDb();
    const ip = params.request ? getClientIp(params.request) : "internal";
    const userAgent = params.request?.headers.get("user-agent")?.slice(0, 180) ?? null;

    await db.insert(auditLogs).values({
      eventType: params.eventType,
      userId: params.userId ?? null,
      workspaceId: params.workspaceId ?? null,
      ipHash: sha256Hex(ip),
      userAgent,
      metadata: sanitizeAuditMetadata(params.metadata),
    });
  } catch {
    // Nunca quebra fluxo principal por erro secundario de auditoria
  }
}
