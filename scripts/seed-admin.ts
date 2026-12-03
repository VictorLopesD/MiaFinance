import { eq } from "drizzle-orm";
import {
  getDb,
  users,
  workspaces,
  workspaceMembers,
  subscriptions,
} from "../src/db";
import { hashPassword } from "../src/lib/security/password";
import { provisionWorkspaceDefaults } from "../src/lib/finance/workspace-setup";
import { getCurrentMonthYYYYMM } from "../src/lib/utils";

const ADMIN_EMAIL = "admin@miafinance.com";
const ADMIN_PASSWORD = "MiaAdmin!2026#Master";

async function main() {
  const db = await getDb();
  const currentMonth = getCurrentMonthYYYYMM();
  const tenYearsFromNow = new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000);

  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.email, ADMIN_EMAIL))
    .limit(1);

  if (existing) {
    const passwordHash = await hashPassword(ADMIN_PASSWORD);
    await db
      .update(users)
      .set({
        isSuperAdmin: true,
        passwordHash,
        emailVerifiedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, existing.id));

    console.log("Administrador Master atualizado com sucesso!");
    process.exit(0);
  }

  const passwordHash = await hashPassword(ADMIN_PASSWORD);
  const [adminUser] = await db
    .insert(users)
    .values({
      name: "Administrador Master",
      email: ADMIN_EMAIL,
      passwordHash,
      emailVerifiedAt: new Date(),
      isSuperAdmin: true,
    })
    .returning();

  const [adminWs] = await db
    .insert(workspaces)
    .values({
      name: "MiaFinance Admin Master",
      mode: "shared",
      carryOverEnabled: true,
      carryOverStartMonth: currentMonth,
      onboardingCompleted: true,
    })
    .returning();

  await db.insert(workspaceMembers).values({
    workspaceId: adminWs.id,
    userId: adminUser.id,
    role: "owner",
    displayLabel: "Admin",
  });

  await provisionWorkspaceDefaults(db, {
    workspaceId: adminWs.id,
    ownerUserId: adminUser.id,
    ownerName: "Admin",
    mode: "shared",
  });

  await db
    .update(subscriptions)
    .set({
      plan: "pro",
      billingCycle: "yearly",
      status: "active",
      currentPeriodEnd: tenYearsFromNow,
      aiMessagesUsedMonth: 0,
      aiQuotaResetMonth: currentMonth,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.workspaceId, adminWs.id));

  console.log(`Administrador Master criado: ${ADMIN_EMAIL} (acesso irrestrito + Painel /admin)`);
  process.exit(0);
}

main().catch((err) => {
  console.error("Erro ao criar administrador:", err);
  process.exit(1);
});
